"""Draws the TIGER/Line roads of the US squares: python labels.py work  ->  work/lessons/<city>.npz

Four pictures per city: motorways, other large roads, all other streets, and avenues: streets of one
name that go on for kilometres. The last one teaches the network the main streets inside a town, which
TIGER does not mark.
"""
import io
import re
import sys
import zipfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import requests
import shapefile
from PIL import Image, ImageDraw
from pyproj import Transformer

from features import features

TIGER = "https://www2.census.gov/geo/tiger/TIGER2023"
CLASSES = {"S1100": 0, "S1630": 0, "S1200": 1, "S1400": 2}
GREAT = re.compile(r"\b(Blvd|Pkwy|Expy|Hwy|Fwy|Tpke|Pike|Avenida|State Rte|US Hwy|Co Rd)\b")
SMALL = re.compile(r"\b(Ct|Cir|Ln|Pl|Trl|Loop|Aly|Way|Cv)\b")
LEAST_KM = {True: 4, False: 9}
CELL_KM = 0.4


def table(folder, kind, name):
    path = folder / f"{name}.zip"
    if not path.exists():
        answer = requests.get(f"{TIGER}/{kind}/{name}.zip", timeout=300)
        answer.raise_for_status()
        draft = path.with_suffix(f".{np.random.default_rng().integers(1e9)}")
        draft.write_bytes(answer.content)
        draft.replace(path)
    with zipfile.ZipFile(path) as files:
        parts = {end: io.BytesIO(files.read(f"{name}.{end}")) for end in ("shp", "shx", "dbf")}
    return shapefile.Reader(**parts, encoding="latin1")


def long_parts(lines, scale, least):
    """The lines of one street name that belong to a part at least `least` km long."""
    cell = lambda x, y: (int(x * scale[0] / CELL_KM), int(y * scale[1] / CELL_KM))
    left = set()
    for line in lines:
        for (ax, ay), (bx, by) in zip(line, line[1:]):
            count = int(np.hypot((bx - ax) * scale[0], (by - ay) * scale[1]) / 0.1) + 2
            left |= {cell(ax + (bx - ax) * t, ay + (by - ay) * t) for t in np.linspace(0, 1, count)}
    good = set()
    while left:
        part = [left.pop()]
        for x, y in part:  # grows while it is read
            around = {(x + i, y + j) for i in (-1, 0, 1) for j in (-1, 0, 1)} & left
            left -= around
            part += around
        if np.hypot(*np.ptp(np.array(part), axis=0)) * CELL_KM >= least:
            good.update(part)
    return [line for line in lines if cell(*line[len(line) // 2]) in good or cell(*line[0]) in good]


def lesson(job):
    path, folder, tiger = job
    square = np.load(path)
    lat, lon = float(square["lat"]), float(square["lon"])
    size = square["sharp"].shape[1]
    high, wide = 0.22, 0.22 / np.cos(np.radians(lat))
    touches = lambda box: box[0] <= lon + wide and box[2] >= lon - wide and box[1] <= lat + high and box[3] >= lat - high
    project = Transformer.from_crs("EPSG:4326", str(square["crs"]), always_xy=True)
    pictures = [Image.new("L", (size, size)) for _ in range(4)]

    def draw(kind, line, width):
        x, y = project.transform(*zip(*line))
        points = [((a - float(square["left"])) / 15, (float(square["top"]) - b) / 15) for a, b in zip(x, y)]
        ImageDraw.Draw(pictures[kind]).line(points, fill=1, width=width)

    named = {}
    for county in table(tiger, "COUNTY", "tl_2023_us_county").iterShapeRecords():
        if not touches(county.shape.bbox):
            continue
        number = county.record["GEOID"]
        if not re.fullmatch(r"[0-9]{5}", number):  # it becomes a file name and an address
            raise ValueError(f"not a county number: {number!r}")
        for road in table(tiger, "ROADS", f"tl_2023_{number}_roads").iterShapeRecords():
            kind = CLASSES.get(road.record["MTFCC"])
            if kind is None or not touches(road.shape.bbox):
                continue
            ends = [*road.shape.parts, len(road.shape.points)]
            for a, b in zip(ends, ends[1:]):
                line = road.shape.points[a:b]
                if len(line) < 2:
                    continue
                draw(kind, line, 2 if kind < 2 else 1)
                name = re.sub(r"^(N|S|E|W|NE|NW|SE|SW) ", "", road.record["FULLNAME"] or "")
                if kind == 2 and name and not SMALL.search(name):
                    named.setdefault(name, []).append(line)
    for name, lines in named.items():
        for line in long_parts(lines, (111.3 * np.cos(np.radians(lat)), 111.2), LEAST_KM[bool(GREAT.search(name))]):
            draw(3, line, 2)
    roads = np.stack([np.array(picture) for picture in pictures])
    np.savez(folder / path.name, seen=features(square["sharp"], square["colours"]), roads=roads, there=square["sharp"][0] > 0)
    return path.stem


def main(work):
    folder, tiger = work / "lessons", work / "tiger"
    folder.mkdir(exist_ok=True)
    tiger.mkdir(exist_ok=True)
    with ProcessPoolExecutor(6) as pool:
        for name in pool.map(lesson, ((path, folder, tiger) for path in sorted(work.glob("us-squares/*.npz")))):
            print(name, flush=True)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
