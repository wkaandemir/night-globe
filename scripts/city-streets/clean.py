"""Takes clouds out of the drawings: python clean.py work ne_10m_land.zip ne_10m_minor_islands.zip  ->  work/clean/<city>.json

Two mistakes at the shore, both checked against the land of Natural Earth:
- A cloud over the sea looks like an island. Small land in water (lakes and rivers too) goes when Natural Earth does not
  know it and no road is on it.
- Where the picture ends over the sea there is no colour, so the drawing shows land. That corner becomes sea.
"""
import json
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import shapefile
from PIL import Image, ImageDraw
from scipy import ndimage

from draw import PIXEL, UNIT, rings, straighten
from ways import disk

LARGEST_ISLAND = 1e8  # square metres; what is larger is no cloud
LEAST_ISLANDS = 8  # a shore with fewer islands is left as it is
LEAST_FALSE = 5  # fewer doubtful ones are real islets
LEAST_CLOUDS = 12  # the same for islands that are dry by their colour
LEAST_ROAD = 250  # metres; shorter lines are drawn on clouds too
LEAST_CORNER = 5e5  # square metres
SHORE = 7  # pixels around known land that stay as they are
# south, west, north, east. Skerries: thousands of real islets that Natural Earth does not know.
SKERRIES = (54, 4, 72, 32)
# The colours of the US pictures are clear: dry islets are real.
CLEAR = (24, -125, 50, -66)
known_land = []


def read_land(archives):
    for archive in archives:
        with shapefile.Reader(archive) as file:
            known_land.extend(file.shapes())


def land_of(box, size):
    """The land of Natural Earth in the square of a drawing."""
    south, west, north, east = box
    image = Image.new("1", (size, size))
    pen = ImageDraw.Draw(image)
    for shape in known_land:
        left, low, right, high = shape.bbox
        if left > east or right < west or low > north or high < south:
            continue
        points = (np.array(shape.points) - (west, north)) * (size / (east - west), size / (south - north))
        for start, end in zip(shape.parts, [*shape.parts[1:], len(points)]):
            ring = points[start:end]
            pen.polygon([tuple(point) for point in ring.tolist()], fill=int(area(ring) > 0))  # y runs down: holes are negative
    return np.array(image)


def area(ring):
    x, y = np.asarray(ring, "f8").T
    return float(x @ np.roll(y, -1) - y @ np.roll(x, -1)) / 2


def is_in(place, box):
    return box[0] < place[0] < box[2] and box[1] < place[1] < box[3]


def length(line):
    return np.hypot(*np.diff(np.array(line, "f8"), axis=0).T).sum() * PIXEL / UNIT


def drop_clouds(drawing, land, wet, size):
    """Takes the false islands and what was drawn on them out of the drawing. Returns how many."""
    areas = [area(ring) * (PIXEL / UNIT) ** 2 for ring in drawing["water"]]
    sea = np.sign(max(areas, key=abs, default=0))
    islands = [i for i, value in enumerate(areas) if value * sea < 0 and abs(value) < LARGEST_ISLAND]
    if len(islands) < LEAST_ISLANDS or is_in(drawing["center"], SKERRIES):
        return 0
    image = Image.new("I", (size, size))
    pen = ImageDraw.Draw(image)
    for number, i in enumerate(islands, 1):
        pen.polygon([(x / UNIT, y / UNIT) for x, y in drawing["water"][i]], fill=number)
    labels = np.array(image)

    def island_at(points):
        x, y = (np.array(points) // UNIT).clip(0, size - 1).T
        return labels[y, x]

    def middles(lines):
        return island_at([line[len(line) // 2] for line in lines]) if lines else np.zeros(0, int)

    roads = [line for some in (*drawing["main"].values(), drawing["side"]) for line in some if length(line) > LEAST_ROAD]
    real = set(np.unique(labels[land])) | set(middles(roads).tolist())
    false, clouds = [], []
    for number, place in enumerate(ndimage.find_objects(labels, len(islands)), 1):
        if number in real or place is None:
            continue
        colour = np.percentile(wet[place][labels[place] == number], 20)
        (false if colour > 0 else clouds).append(number)  # water by its colour: haze and waves
    if len(clouds) >= LEAST_CLOUDS and not is_in(drawing["center"], CLEAR):
        false += clouds
    if len(false) < LEAST_FALSE:
        return 0
    gone = {islands[number - 1] for number in false}
    drawing["water"] = [ring for i, ring in enumerate(drawing["water"]) if i not in gone]
    keep = lambda lines: [line for line, there in zip(lines, ~np.isin(middles(lines), false)) if there]
    drawing["main"] = {rank: keep(lines) for rank, lines in drawing["main"].items()}
    drawing["side"], drawing["made"] = keep(drawing["side"]), keep(drawing["made"])
    drawing["town"] = [ring for ring in drawing["town"] if np.isin(island_at(ring), false).mean() < 0.5]
    return len(false)


def sea_corners(seen, land):
    """Outlines of the sea where the picture has ended."""
    near = ndimage.binary_dilation(land, disk(SHORE))
    labels, _ = ndimage.label(~seen & ~near)
    large = np.bincount(labels.ravel()) * PIXEL**2 > LEAST_CORNER
    large[0] = False
    if not large.any():
        return []
    return rings(ndimage.binary_dilation(large[labels], disk(2 * SHORE)) & ~near, 0.8)  # a little over the edge of the picture


def one_city(path, work):
    drawing = json.loads(path.read_text("utf8"))
    with np.load(work / "roads" / f"{path.stem}.npz") as file:
        square = {key: file[key] for key in ("lat", "lon", "half", "left", "top", "crs", "wet", "seen")} | {"chance": file["chance"][:1]}
    _, wet, box, size = straighten(square)
    seen = straighten(square | {"wet": square["seen"]})[1] > 0.5 / 250
    land = land_of(box, size)
    clouds = drop_clouds(drawing, land, wet, size)
    corners = sea_corners(seen, land)
    drawing["water"] += corners
    draft = work / "clean" / f"{path.stem}.draft"
    draft.write_text(json.dumps(drawing, separators=(",", ":")))
    draft.replace(draft.with_suffix(".json"))
    return path.stem, clouds, len(corners)


def main(work, archives):
    (work / "clean").mkdir(exist_ok=True)
    paths = sorted(work.glob("drawings/*.json"))
    with ProcessPoolExecutor(4, initializer=read_land, initargs=(archives,)) as pool:
        for name, clouds, corners in pool.map(one_city, paths, [work] * len(paths)):
            if clouds or corners:
                print(f"{name}: {clouds} false islands, {corners} corners of sea", flush=True)


if __name__ == "__main__":
    main(Path(sys.argv[1]), sys.argv[2:])
