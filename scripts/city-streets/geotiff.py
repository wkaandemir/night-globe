"""Reads a window of a tiled GeoTIFF over HTTP and fetches only the tiles it needs. Landsat Collection 1: 16 bit, LZW."""
import struct
import threading
import time

import imagecodecs
import numpy as np
import requests

HEAD = 65536
GAP = 16384
SIZES = {1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 12: 8}
CODES = {1: "B", 3: "H", 4: "I", 12: "d"}
local = threading.local()


def fetch(url, start, end):
    if not hasattr(local, "session"):
        local.session = requests.Session()
        local.session.headers["User-Agent"] = "city-map-build/1.0"
    for number in range(6):
        try:
            answer = local.session.get(url, headers={"Range": f"bytes={start}-{end - 1}"}, timeout=(15, 60))
            if answer.status_code == 206 and len(answer.content) <= end - start:
                return answer.content
            if answer.status_code in (403, 404):
                raise FileNotFoundError(url)
        except requests.RequestException:
            pass
        time.sleep(1 + 2 * number)
    raise OSError(f"cannot read {url}")


class GeoTiff:
    def __init__(self, url):
        self.url = url
        head, base = fetch(url, 0, HEAD), 0
        self.order = "<" if head[:2] == b"II" else ">"
        (start,) = struct.unpack(self.order + "I", head[4:8])
        if start + 4096 > len(head):
            head, base = fetch(url, start, start + HEAD), start

        def at(offset, size):
            inside = base <= offset and offset + size <= base + len(head)
            return head[offset - base : offset - base + size] if inside else fetch(url, offset, offset + size)

        tags = {}
        (count,) = struct.unpack(self.order + "H", at(start, 2))
        for number in range(count):
            tag, kind, length, raw = struct.unpack(self.order + "HHI4s", at(start + 2 + 12 * number, 12))
            if kind not in CODES:
                continue
            size = SIZES[kind] * length
            data = raw[:size] if size <= 4 else at(struct.unpack(self.order + "I", raw)[0], size)
            tags[tag] = struct.unpack(f"{self.order}{length}{CODES[kind]}", data)
        if tags[259][0] != 5 or tags[258][0] != 16 or tags.get(317, (1,))[0] not in (1, 2):
            raise ValueError(f"not the kind of file this reader knows: {url}")
        self.width, self.height = tags[256][0], tags[257][0]
        self.tile_width, self.tile_height = tags[322][0], tags[323][0]
        self.offsets, self.sizes = tags[324], tags[325]
        self.differences = tags.get(317, (1,))[0] == 2
        keys = {tags[34735][i]: tags[34735][i + 3] for i in range(4, len(tags[34735]), 4)}
        self.crs = f"EPSG:{keys.get(3072)}"
        self.pixel = tags[33550][0]
        self.left = tags[33922][3] - tags[33922][0] * self.pixel
        self.top = tags[33922][4] + tags[33922][1] * self.pixel
        if keys.get(1025) == 2:  # the point is the middle of the pixel
            self.left -= self.pixel / 2
            self.top += self.pixel / 2

    def read(self, left, top, size, pool):
        """`size` x `size` pixels from the corner `left`, `top` (map units); 0 outside the picture."""
        column = int(np.floor((left - self.left) / self.pixel + 0.5))
        row = int(np.floor((self.top - top) / self.pixel + 0.5))
        across, down = -(-self.width // self.tile_width), -(-self.height // self.tile_height)
        columns = range(max(0, column // self.tile_width), min(across - 1, (column + size - 1) // self.tile_width) + 1)
        rows = range(max(0, row // self.tile_height), min(down - 1, (row + size - 1) // self.tile_height) + 1)
        runs = []  # tiles that lie one after the other in the file come with one request
        for y in rows:
            last = None
            for x in columns:
                tile = y * across + x
                if not self.sizes[tile]:
                    continue
                if last is not None and 0 <= self.offsets[tile] - self.offsets[last] - self.sizes[last] < GAP:
                    runs[-1].append(tile)
                else:
                    runs.append([tile])
                last = tile
        out = np.zeros((size, size), "u2")

        def load(run):
            start = self.offsets[run[0]]
            data = fetch(self.url, start, self.offsets[run[-1]] + self.sizes[run[-1]])
            for tile in run:
                begin = self.offsets[tile] - start
                raw = imagecodecs.lzw_decode(data[begin : begin + self.sizes[tile]])
                block = np.frombuffer(raw, self.order + "u2", count=self.tile_width * self.tile_height).reshape(self.tile_height, self.tile_width)
                if self.differences:
                    block = np.cumsum(block, axis=1, dtype="u2")
                y, x = tile // across * self.tile_height - row, tile % across * self.tile_width - column
                y0, x0, y1, x1 = max(0, y), max(0, x), min(size, y + self.tile_height), min(size, x + self.tile_width)
                out[y0:y1, x0:x1] = block[y0 - y : y1 - y, x0 - x : x1 - x]

        list(pool.map(load, runs))
        return out
