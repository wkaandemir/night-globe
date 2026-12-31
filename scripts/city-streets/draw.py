"""Draws the cities: python draw.py work [processes]  ->  work/drawings/<city>.json

Main roads (rank 1 to 3) and some side streets are read from the prediction. Where the picture does not
show the streets of a quarter, made-up ones fill it: they follow the direction of its blocks and are not real.
"""
import json
import math
import os
import sys
import zlib
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path

os.environ.setdefault("OMP_NUM_THREADS", "1")
import numpy as np  # noqa: E402
from numba import njit  # noqa: E402
from pyproj import Transformer  # noqa: E402
from scipy import ndimage  # noqa: E402
from scipy.ndimage import gaussian_filter as blur  # noqa: E402
from skimage.filters import apply_hysteresis_threshold as between  # noqa: E402
from skimage.measure import approximate_polygon, find_contours  # noqa: E402
from skimage.morphology import remove_small_holes, remove_small_objects, skeletonize  # noqa: E402

from ways import FULL, bridge, disk, lead_on, length, network, paint, prune, sample, smooth, thin  # noqa: E402

PIXEL = 15.0  # metres
UNIT = 8  # units of the drawing per pixel
MARGIN = 1.2  # km that are left out all around, where the network saw less
LEAST_ROAD = 60  # pixels; shorter dead ends are dropped
LEAST_RANK = 90  # pixels a road keeps one rank at least
APART = (17, 23)  # pixels between side streets, along and across


def twice(values, size):
    return np.repeat(np.repeat(values, 2, 0), 2, 1)[:size, :size]


def straighten(square):
    """The prediction in a box along the meridian: chances, wetness, box (south, west, north, east)."""
    lat, lon, half = float(square["lat"]), float(square["lon"]), float(square["half"]) - MARGIN
    size = int(2 * half * 1000 / PIXEL)
    high, wide = half / 111.2, half / (111.32 * math.cos(math.radians(lat)))
    south, west, north, east = (round(value, 4) for value in (lat - high, lon - wide, lat + high, lon + wide))
    knots = 65
    grid_lat, grid_lon = np.meshgrid(np.linspace(north, south, knots), np.linspace(west, east, knots), indexing="ij")
    x, y = Transformer.from_crs(4326, str(square["crs"]), always_xy=True).transform(grid_lon, grid_lat)
    steps = ((np.arange(size) + 0.5) / size * (knots - 1)).astype("f4")
    at = np.meshgrid(steps, steps, indexing="ij")
    row = ndimage.map_coordinates(((float(square["top"]) - y) / PIXEL).astype("f4"), at, order=1, output="f4") - 0.5
    column = ndimage.map_coordinates(((x - float(square["left"])) / PIXEL).astype("f4"), at, order=1, output="f4") - 0.5
    chance = np.stack([ndimage.map_coordinates(one, (row, column), order=1, mode="nearest", output="f4") for one in square["chance"]]) / 255
    wet = ndimage.map_coordinates(square["wet"].astype("f4") / 250, (row / 2 - 0.25, column / 2 - 0.25), order=1, mode="nearest")
    return chance, wet, (south, west, north, east), size


def find_water(wet, street):
    """Shadows of towers look a little like water, but there the network sees streets."""
    soft, street = blur(wet, 1.2), blur(street, 1.5)
    water = ((soft > 0.05) & (street < 0.3)) | (soft > 0.2)
    labels, count = ndimage.label(water, FULL)
    if not count:
        return water
    sure = ndimage.mean((soft > 0.09) & (street < 0.3), labels, np.arange(1, count + 1))
    water = np.r_[False, (np.bincount(labels.ravel())[1:] >= 25) & (sure > 0.25)][labels]
    water = ndimage.binary_dilation(water, FULL, iterations=8, mask=water | (soft > 0.03))  # under bridges
    water |= ndimage.binary_closing(water, disk(5)) & (soft > -0.2)
    # Small water is dropped, but not the pieces of one river between its bridges.
    groups, _ = ndimage.label(ndimage.maximum_filter(water, 15))
    enough = np.bincount(groups.ravel(), water.ravel()) >= 300
    return remove_small_holes(water & enough[groups], max_size=119)


def find_town(streets, land):
    """Where the picture is full of streets, at half the size."""
    share = blur(streets * land, 7) / np.maximum(blur(land.astype("f4"), 7), 0.25)
    town = between(share, 0.3, 0.45) & land
    town = ndimage.binary_closing(ndimage.binary_opening(town, disk(3)), disk(5)) & land
    return remove_small_holes(remove_small_objects(town, max_size=499), max_size=349) & land


def ranks(motorway, large):
    """Rank along a road; short parts take the rank of their longer neighbour. Rows of [start, end, rank]."""
    mean = [ndimage.uniform_filter1d(chance, 81, mode="nearest") for chance in (motorway, large)]
    rank = np.where(mean[0] > 0.42, 1, np.where(mean[1] > 0.42, 2, 3))
    cuts = [0, *(np.flatnonzero(np.diff(rank)) + 1), len(rank)]
    parts = [[a, b, int(rank[a])] for a, b in zip(cuts, cuts[1:])]
    while len(parts) > 1:
        size = [b - a for a, b, _ in parts]
        i = int(np.argmin(size))
        if size[i] >= LEAST_RANK:
            break
        j = i - 1 if i and (i == len(parts) - 1 or size[i - 1] >= size[i + 1]) else i + 1
        low, high = min(i, j), max(i, j)
        parts[low : high + 1] = [[parts[low][0], parts[high][1], parts[j][2]]]
    return parts


def main_roads(chance, water, size):
    motorway, large, streets, avenue = chance
    avenue = np.maximum(avenue, large)
    score = np.maximum(avenue, 0.35 * streets * (streets - blur(streets, 12) > 0.05))
    score[water] *= 0.7
    sure = remove_small_objects(between(blur(avenue, 0.7), 0.35, 0.6), max_size=44, connectivity=2)
    lines = remove_small_objects(skeletonize(sure), max_size=21, connectivity=2)
    lines = thin(lead_on(thin(bridge(lines, score)), score))
    lines = paint([points for _, _, points in prune(network(lines), size, LEAST_ROAD)], size)
    chains = prune(network(thin(lead_on(lines, score))), size, LEAST_ROAD)
    motorway, large = ndimage.maximum_filter(motorway, 3), ndimage.maximum_filter(large, 3)
    out = []
    for _, _, points in chains:
        wet, big = sample(water, points), sample(large, points)
        if wet.mean() > 0.6 and (big.mean() < 0.35 or wet[0] or wet[-1]):
            continue
        if wet.mean() > 0.25 and length(points) < 130:
            continue
        soft = smooth(points, 2.5)
        out += [(rank, soft[max(0, a - 1) : b]) for a, b, rank in ranks(sample(motorway, points), big)]
    return out


def block_direction(streets, roads, dry, size):
    """The angle of the blocks at every pixel; across is the same as along, so angles count four times."""
    total = 0
    for picture, weight in ((streets, dry), (blur(roads.astype("f4"), 1.5), 0.6)):
        dy, dx = np.gradient(picture)
        total = total + np.hypot(dx, dy) * weight * np.exp(4j * np.arctan2(dy, dx))
    half = total[::2, ::2]
    return twice(np.angle(blur(half.real, 15) + 1j * blur(half.imag, 15)) / 4, size).astype("f4")


def read_side_streets(streets, town, land, near_road, angle, taken, size):
    """Ridges of the street layer along the blocks, best first, not closer than made-up ones would be."""
    ridge = blur(streets, 0.8) - np.maximum(blur(streets, 5), 0.12)
    lines = skeletonize(between(ridge, 0.06, 0.16) & (streets > 0.3) & land) & ~near_road
    found = []
    for _, _, points in prune(network(lines), size, 30, rounds=2):
        far = length(points)
        if far >= (34 if sample(town, points).mean() > 0.5 else 110):
            found.append((far * float(sample(streets, points).mean()), points))
    found.sort(key=lambda one: -one[0])
    disks = [disk(apart) for apart in APART]
    out = []
    for _, points in found:
        way = np.gradient(ndimage.gaussian_filter1d(points, 4, axis=0), axis=0)
        across = np.round((np.arctan2(way[:, 0], way[:, 1]) - sample(angle, points)) / (np.pi / 2)).astype(int) % 2
        at = np.round(points).astype(int)
        if taken[across, at[:, 0], at[:, 1]].mean() > 0.35:
            continue
        out.append(smooth(points, 2))
        for (y, x), side in list(zip(at, across))[::4]:
            r = APART[side]
            top, left = max(0, y - r), max(0, x - r)
            part = taken[side, top : y + r + 1, left : x + r + 1]
            part |= disks[side][top - y + r :, left - x + r :][: part.shape[0], : part.shape[1]]
    return out


@njit(cache=True)
def make_side_streets(angle, free, stop, seeds, apart, spacing, taken, most):
    """Follows the blocks from every seed both ways, until another street is near."""
    size = angle.shape[0]
    points = np.empty((3_000_000, 2), np.float32)
    starts, used = [0], 0
    part, count = np.empty((2, most, 2), np.float32), np.zeros(2, np.int64)
    for s in range(len(seeds)):
        y0, x0 = seeds[s]
        across = s % 2
        if taken[across, y0, x0] or stop[y0, x0]:
            continue
        for side in range(2):
            y, x = float(y0), float(x0)
            way = angle[y0, x0] + across * math.pi / 2 + side * math.pi
            count[side] = 0
            for i in range(most):
                turn = angle[int(y), int(x)] + across * math.pi / 2
                turn += round((way - turn) / math.pi) * math.pi
                turn = (turn - way + math.pi) % (2 * math.pi) - math.pi
                if abs(turn) > 0.7:
                    break
                way += min(0.1, max(-0.1, turn))
                y += math.sin(way)
                x += math.cos(way)
                a, b = int(y), int(x)
                if min(a, b) < 2 or max(a, b) >= size - 2 or not free[a, b] or taken[across, a, b]:
                    break
                part[side, i] = y, x
                count[side] = i + 1
                if stop[a, b] and i > 5:
                    break
        total = count[0] + count[1]
        if total < 18 or used + total > len(points):
            continue
        for i in range(count[0]):
            points[used + i] = part[0, count[0] - 1 - i]
        for i in range(count[1]):
            points[used + count[0] + i] = part[1, i]
        r = int(apart[across] * spacing[y0, x0])
        for i in range(used, used + total, 3):
            a, b = int(points[i, 0]), int(points[i, 1])
            for u in range(max(0, a - r), min(size, a + r + 1)):
                for v in range(max(0, b - r), min(size, b + r + 1)):
                    if (u - a) ** 2 + (v - b) ** 2 <= r * r:
                        taken[across, u, v] = 1
        used += total
        starts.append(used)
    return points[:used], starts


def draw(square, seed):
    chance, wet, box, size = straighten(square)
    streets = chance[2]
    water = find_water(wet, streets)
    town = twice(find_town(streets[::2, ::2], ~water[::2, ::2]), size) & ~water
    main = main_roads(chance, water, size)
    roads = paint([points for _, points in main], size)
    near_road = ndimage.binary_dilation(roads, disk(4))
    dry = ndimage.maximum_filter(water, 7) == 0
    angle = block_direction(blur(streets, 0.8), roads, dry, size)
    taken = np.zeros((2, size, size), bool)
    side = read_side_streets(streets, town, ~water, near_road, angle, taken, size)
    rng = np.random.default_rng(seed)
    free = (ndimage.minimum_filter(town, 7) > 0) & dry
    seeds = np.argwhere(free[::3, ::3]) * 3
    rng.shuffle(seeds)
    noise = ndimage.zoom(blur(rng.standard_normal((size // 8 + 1,) * 2), 5), 8, order=1)[:size, :size]
    spacing = (1 + 0.18 * noise / noise.std()).clip(0.8, 1.5).astype("f4")
    points, starts = make_side_streets(angle, free, near_road, seeds.astype("i8"), np.array(APART), spacing, taken, 300)
    made = [points[a:b] for a, b in zip(starts, starts[1:])]
    return dict(box=box, size=size, main=main, side=side, made=made, water=water, town=town)


def rings(mask, softness):
    """Outlines in units, y down; outer rings run one way and holes the other."""
    size, out = mask.shape[0], []
    for ring in find_contours(np.pad(blur(mask.astype("f4"), softness), 1), 0.5):
        ring = np.clip(ring - 0.5, 0, size)
        ring[ring <= 0.51] = 0
        ring[ring >= size - 0.51] = size
        ring = np.round(ring * UNIT).astype(int)
        ring = ring[np.r_[True, (np.diff(ring, axis=0) != 0).any(1)]]
        if len(ring) > 4:
            out.append(ring[:-1, ::-1].tolist())
    return out


def one_city(path, folder):
    with np.load(path) as square:
        city = draw(square, zlib.crc32(path.stem.encode()))
        center = [float(square["lat"]), float(square["lon"])]

    def lines(some, tolerance):
        corners = (approximate_polygon(points.astype("f8"), tolerance) + 0.5 for points in some)
        return [np.round(line * UNIT).astype(int).clip(0, city["size"] * UNIT)[:, ::-1].tolist() for line in corners]

    drawing = dict(slug=path.stem, center=center, box=city["box"], size=city["size"] * UNIT, metre=UNIT / PIXEL)
    drawing |= dict(water=rings(city["water"], 0.8), town=rings(city["town"], 3))
    drawing["main"] = {rank: lines([points for r, points in city["main"] if r == rank], 0.45) for rank in (1, 2, 3)}
    drawing |= dict(side=lines(city["side"], 0.85), made=lines(city["made"], 0.85))
    draft = folder / f"{path.stem}.draft"
    draft.write_text(json.dumps(drawing, separators=(",", ":")))
    draft.replace(folder / f"{path.stem}.json")
    return f"{path.stem}: {len(city['main'])} main roads, {len(city['side'])} side streets, {len(city['made'])} made up"


def main(work, processes):
    folder = work / "drawings"
    folder.mkdir(exist_ok=True)
    paths = [path for path in sorted(work.glob("roads/*.npz")) if not (folder / f"{path.stem}.json").exists()]
    with ProcessPoolExecutor(processes) as pool:
        jobs = {pool.submit(one_city, path, folder): path.stem for path in paths}
        for job in as_completed(jobs):
            print(f"{jobs[job]}: {job.exception()!r}" if job.exception() else job.result(), flush=True)


if __name__ == "__main__":
    main(Path(sys.argv[1]), int(sys.argv[2]) if len(sys.argv) > 2 else 4)
