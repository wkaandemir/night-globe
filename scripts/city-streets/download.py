"""Reads the square of every city out of its Landsat pictures: python download.py work [--us]  ->  work/squares/<city>.npz

`sharp`: the 15 m band of up to three dates, `colours`: bands 2 to 7 (30 m) of the first one.
"""
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from pyproj import Transformer
from scipy import ndimage

from geotiff import GeoTiff

ARCHIVE = "https://storage.googleapis.com/gcp-public-data-landsat/LC08/01"
COLOURS = (2, 3, 4, 5, 6, 7)
requests_pool = ThreadPoolExecutor(48)


def open_band(scene, band):
    path_row = scene.split("_")[2]
    return GeoTiff(f"{ARCHIVE}/{path_row[:3]}/{path_row[3:]}/{scene}/{scene}_B{band}.TIF")


def read_square(scene, band, left, top, side, crs):
    tiff = open_band(scene, band)
    size = int(side / tiff.pixel)
    if tiff.crs == crs:
        return tiff.read(left, top, size, requests_pool)
    # A picture of the next UTM zone: read a larger square and turn it.
    steps = np.linspace(0, side, 33)
    x, y = Transformer.from_crs(crs, tiff.crs, always_xy=True).transform(*np.meshgrid(left + steps, top - steps))
    corner = (np.floor(x.min() / 30) * 30 - 60, np.ceil(y.max() / 30) * 30 + 60)
    wide = int(max(x.max() - corner[0], corner[1] - y.min()) / tiff.pixel) + 8
    block = tiff.read(*corner, wide, requests_pool)
    smooth = 0 if band == "QA" else 1  # its numbers are bits, there is nothing between two of them
    at = np.meshgrid(*[(np.arange(size) + 0.5) / size * 32] * 2, indexing="ij")
    column, row = (ndimage.map_coordinates(values, at, order=1) / tiff.pixel - 0.5 for values in (x - corner[0], corner[1] - y))
    turned = ndimage.map_coordinates(block.astype("f4"), (row, column), order=smooth)
    empty = ndimage.map_coordinates((block == 0).astype("f4"), (row, column), order=1) > 0
    return np.where(empty, 0, turned).astype("u2")


def load(job):
    name, city, folder = job
    predicted = folder.name == "squares" and (folder.parent / "roads" / f"{name}.npz").exists()
    out = folder / f"{name}.npz"
    if out.exists() or predicted:
        return name, "there"
    first, side = city["scenes"][0], 2000 * city["half"]
    crs = open_band(first, 8).crs
    x, y = Transformer.from_crs("EPSG:4326", crs, always_xy=True).transform(city["lon"], city["lat"])
    left, top = round((x - side / 2) / 30) * 30, round((y + side / 2) / 30) * 30
    read = lambda scene, band: read_square(scene, band, left, top, side, crs)
    sharp = np.stack([read(scene, 8) for scene in city["scenes"]])
    colours = np.stack([read(first, band) for band in COLOURS])
    for scene in city["fill"]:
        more, tones = read(scene, 8), np.stack([read(scene, band) for band in COLOURS])
        sharp = np.where(sharp == 0, more, sharp)
        colours = np.where((colours == 0).any(0), tones, colours)
    draft = out.with_suffix(".part.npz")
    np.savez(draft, sharp=sharp, colours=colours, left=left, top=top, crs=crs, lat=city["lat"], lon=city["lon"], half=city["half"])
    draft.replace(out)
    return name, "read"


def main(work, us):
    scenes = json.loads((work / ("us-scenes.json" if us else "scenes.json")).read_text("utf8"))
    folder = work / ("us-squares" if us else "squares")
    folder.mkdir(exist_ok=True)
    with ThreadPoolExecutor(10) as pool:
        jobs = {name: pool.submit(load, (name, city, folder)) for name, city in scenes.items()}
        for number, (name, job) in enumerate(jobs.items(), 1):
            try:
                print(number, "of", len(jobs), *job.result(), flush=True)
            except Exception as error:  # one broken picture must not stop the others
                print(number, "of", len(jobs), name, "failed:", error, flush=True)


if __name__ == "__main__":
    main(Path(sys.argv[1]), "--us" in sys.argv)
