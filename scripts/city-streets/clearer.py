"""Reads cloudy cities again from clearer pictures: python clearer.py work city [city ...]  ->  work/squares/<city>.npz

scenes.py goes by the cloud share of a whole picture (185 km). This looks at the quality band over the city
itself, leaves out clouds and their shadows and fills the holes from the next pictures. The old drawing moves
to work/drawings-before; predict.py and draw.py make the new one.
"""
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from pyproj import Transformer
from scipy import ndimage

from download import COLOURS, open_band, read_square
from scenes import CATALOGUE, YEARS, archive_of, ask

MOST_COMPARED = 14
MOST_USED = 5
WITH_COLOURS = 4  # of the used ones
SUMMER_ONLY = 28  # degrees from the equator
EDGE = 3  # pixels around a cloud that go with it


def is_cloudy(quality):
    """Collection 1 quality band: fill, cloud, and high confidence of cloud, shadow or cirrus."""
    sure = [(quality >> bit) & 3 == 3 for bit in (5, 7, 11)]
    return (quality == 0) | (quality & 1 > 0) | (quality & 16 > 0) | np.any(sure, axis=0)


def pictures_of(city):
    """Names of all pictures that show the city. The cloud share of the whole picture says little: the clearest ones of Lima come after 40 others."""
    lat, lon = city["lat"], city["lon"]
    query = {
        "collections": ["landsat-c2-l2"], "bbox": [lon - 0.05, lat - 0.05, lon + 0.05, lat + 0.05], "datetime": YEARS, "limit": 400,
        "query": {"eo:cloud_cover": {"lt": 75}, "platform": {"eq": "landsat-8"}, "landsat:collection_category": {"eq": "T1"}},
    }
    names = []
    for item in ask("POST", CATALOGUE, json=query)["features"]:
        _, _, path_row, date, *_ = item["id"].split("_")
        month = int(date[4:6]) if lat >= 0 else (int(date[4:6]) + 5) % 12 + 1
        if (abs(lat) < SUMMER_ONLY or 4 <= month <= 10) and date in archive_of(path_row):
            names.append(archive_of(path_row)[date])
    return list(dict.fromkeys(names + city["scenes"] + city["fill"]))


def choose(clear, weight):
    """Each next picture is the one that adds most ground that is not seen yet, or not three times."""
    share = {name: float((weight * mask).sum() / weight.sum()) for name, mask in clear.items()}
    left = sorted(share, key=share.get, reverse=True)[:MOST_COMPARED]
    chosen, times = [], np.zeros(weight.shape, int)
    while left and len(chosen) < MOST_USED:
        worth = weight * np.where(times == 0, 1, np.where(times < 3, 0.3, 0))
        best = max(left, key=lambda name: share[name] if not chosen else float((worth * clear[name]).sum()))
        left.remove(best)
        chosen.append(best)
        times += clear[best]
    return chosen, float((times > 0).mean())


def load(name, city, folder):
    crs = open_band(city["scenes"][0], 8).crs
    side = 2000 * city["half"]
    x, y = Transformer.from_crs("EPSG:4326", crs, always_xy=True).transform(city["lon"], city["lat"])
    left, top = round((x - side / 2) / 30) * 30, round((y + side / 2) / 30) * 30
    read = lambda scene, band: read_square(scene, band, left, top, side, crs)

    def look(scene):
        try:
            return scene, ~is_cloudy(read(scene, "QA"))
        except (OSError, ValueError):  # not every picture of the list can be read
            return scene, None

    with ThreadPoolExecutor(8) as pool:
        clear = {scene: mask for scene, mask in pool.map(look, pictures_of(city)) if mask is not None}
    size = side // 30
    from_edge = np.minimum(np.arange(size), np.arange(size)[::-1]) / size
    chosen, share = choose(clear, 0.3 + 2 * np.minimum.outer(from_edge, from_edge))  # the middle counts most
    free = [~ndimage.binary_dilation(~clear[scene], iterations=EDGE) for scene in chosen]
    bands = [read(scene, 8) for scene in chosen]
    sharp = np.zeros((3, *bands[0].shape), "u2")
    for band, mask in zip(bands, free):
        mask = np.repeat(np.repeat(mask, 2, 0), 2, 1) & (band > 0)
        for layer in sharp:  # every pixel goes to its first layer that is still empty
            here = mask & (layer == 0)
            layer[here] = band[here]
            mask &= ~here
    sharp[0] = np.where(sharp[0] == 0, bands[0], sharp[0])
    tones = [np.stack([read(scene, band) for band in COLOURS]) for scene in chosen[:WITH_COLOURS]]
    colours = np.zeros_like(tones[0])
    # Clear ground first, then the edges of the clouds; where no picture is clear the cloud stays.
    for masks in (free, [clear[scene] for scene in chosen], [True] * len(chosen)):
        for tone, mask in zip(tones, masks):
            here = (colours[1] == 0) & (tone[1] > 0) & mask
            colours[:, here] = tone[:, here]
    draft = folder / f"{name}.part.npz"
    np.savez(draft, sharp=sharp, colours=colours, left=left, top=top, crs=crs, lat=city["lat"], lon=city["lon"], half=city["half"])
    draft.replace(folder / f"{name}.npz")
    return chosen, share


def main(work, names):
    scenes = json.loads((work / "scenes.json").read_text("utf8"))
    for folder in ("squares", "drawings-before"):
        (work / folder).mkdir(exist_ok=True)
    for name in names:
        try:
            chosen, share = load(name, scenes[name], work / "squares")
        except Exception as error:  # one broken picture must not stop the others
            print(name, "failed:", repr(error), flush=True)
            continue
        drawing = work / "drawings" / f"{name}.json"
        if drawing.exists():
            drawing.replace(work / "drawings-before" / drawing.name)
        print(f"{name}: {share:.0%} of the ground is clear in", *chosen, flush=True)


if __name__ == "__main__":
    main(Path(sys.argv[1]), sys.argv[2:])
