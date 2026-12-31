"""Lines out of pictures: thin pictures to chains, chains to roads, and the cheapest way over a gap.

A chain is `[start node, end node, points]`; points are rows of (y, x) in pixels.
"""
import heapq
import math

import numpy as np
from numba import njit
from scipy import ndimage
from skimage.draw import line
from skimage.morphology import skeletonize

FULL = np.ones((3, 3), "u1")


def disk(radius):
    y, x = np.mgrid[-radius : radius + 1, -radius : radius + 1]
    return x * x + y * y <= radius * radius


def thin(picture):
    """One pixel wide, with doubled lines grown together."""
    return skeletonize(ndimage.maximum_filter(picture, footprint=np.array([[0, 1, 0], [1, 1, 1], [0, 1, 0]])))


def length(points):
    return float(np.hypot(*np.diff(points, axis=0).T).sum()) if len(points) > 1 else 0.0


def sample(values, points):
    at = np.clip(np.round(points).astype(int), 0, values.shape[0] - 1)
    return values[at[:, 0], at[:, 1]]


def smooth(points, sigma):
    """Softer, with the ends where they were."""
    if len(points) < 8:
        return points
    padded = np.vstack([2 * points[0] - points[6:0:-1], points, 2 * points[-1] - points[-2:-8:-1]])
    out = ndimage.gaussian_filter1d(padded.astype("f4"), sigma, axis=0, mode="nearest")[6:-6]
    out[0], out[-1] = points[0], points[-1]
    return out


def paint(lines, size):
    out = np.zeros((size, size), bool)
    for points in lines:
        corners = np.round(points).astype(int).clip(0, size - 1)
        corners = np.vstack([corners[::3], corners[-1:]])
        for a, b in zip(corners, corners[1:]):
            out[line(*a, *b)] = True
    return out


@njit(cache=True)
def trace(picture):
    """Chains between ends and junctions of a thin picture, then the closed rings."""
    rows, columns = picture.shape
    dy, dx = np.array([0, 0, 1, -1, 1, 1, -1, -1]), np.array([1, -1, 0, 0, 1, -1, 1, -1])
    degree = np.zeros((rows, columns), np.uint8)
    for y in range(1, rows - 1):
        for x in range(1, columns - 1):
            if picture[y, x]:
                degree[y, x] = picture[y - 1 : y + 2, x - 1 : x + 2].sum() - 1
    seen = np.zeros((rows, columns), np.uint8)
    points, starts = [(0, 0)], [0]
    points.pop()
    starts.pop()
    for rings in (False, True):
        for y in range(1, rows - 1):
            for x in range(1, columns - 1):
                if not picture[y, x] or (degree[y, x] == 2) != rings or (rings and seen[y, x]):
                    continue
                for k in range(8):
                    cy, cx = y + dy[k], x + dx[k]
                    if not picture[cy, cx] or seen[cy, cx]:
                        continue
                    if rings and seen[y, x]:
                        break
                    if degree[cy, cx] != 2:
                        if not rings and (cy > y or (cy == y and cx > x)):
                            starts.append(len(points))
                            points.append((y, x))
                            points.append((cy, cx))
                        continue
                    starts.append(len(points))
                    points.append((y, x))
                    py, px = y, x
                    if rings:
                        seen[y, x] = 1
                    while True:
                        points.append((cy, cx))
                        if degree[cy, cx] != 2 or (cy == y and cx == x):
                            break
                        seen[cy, cx] = 1
                        best, ny, nx = 9, -1, -1
                        for q in range(8):
                            u, v = cy + dy[q], cx + dx[q]
                            if not picture[u, v] or (u == py and v == px):
                                continue
                            closes = rings and u == y and v == x and len(points) - starts[-1] > 4
                            if seen[u, v] and not closes:
                                continue
                            rank = int(degree[u, v] == 2) + 3 * int(abs(u - py) <= 1 and abs(v - px) <= 1)
                            if rank < best:
                                best, ny, nx = rank, u, v
                        if ny < 0:
                            break
                        py, px, cy, cx = cy, cx, ny, nx
    starts.append(len(points))
    return points, starts


def network(picture):
    """Chains of a thin picture; the pixels of one junction are one node."""
    picture = picture.astype("u1")
    picture[[0, -1]] = 0
    picture[:, [0, -1]] = 0
    points, starts = trace(picture)
    if not points:
        return []
    points = np.array(points)
    around = ndimage.correlate(picture, FULL, mode="constant")
    labels, _ = ndimage.label((picture > 0) & (around > 3), FULL)
    at = np.argwhere(labels)
    ids = labels[at[:, 0], at[:, 1]]
    count = np.maximum(np.bincount(ids), 1)
    middle = np.stack([np.bincount(ids, at[:, axis]) / count for axis in (0, 1)], 1)
    chains = []
    for a, b in zip(starts, starts[1:]):
        chain = points[a:b].astype("f4")
        nodes = [int(labels[tuple(points[i])]) for i in (a, b - 1)]
        if nodes[0] and nodes[0] == nodes[1] and len(chain) < 8:
            continue
        names = [("junction", node) if node else tuple(points[i].tolist()) for node, i in zip(nodes, (a, b - 1))]
        if nodes[0]:
            chain[0] = middle[nodes[0]]
        if nodes[1]:
            chain[-1] = middle[nodes[1]]
        chains.append([*names, chain])
    return merge(chains)


def degrees(chains):
    out = {}
    for a, b, _ in chains:
        out[a] = out.get(a, 0) + 1
        out[b] = out.get(b, 0) + 1
    return out


def merge(chains):
    """Joins chains over nodes with two ends; at larger nodes the straightest pairs go on as one road."""
    ends = {}
    for i, (a, b, _) in enumerate(chains):
        ends.setdefault(a, []).append((i, 0))
        ends.setdefault(b, []).append((i, 1))

    def direction(i, side):
        points = chains[i][2][:: -1 if side else 1]
        way = points[min(len(points) - 1, 12)] - points[0]
        return way / (np.hypot(*way) + 1e-6)

    link = {}
    for some in ends.values():
        if len(some) == 2:
            pairs = [(-1, 0, 1)]
        else:
            ways = [direction(*end) for end in some]
            pairs = sorted((float(ways[a] @ ways[b]), a, b) for a in range(len(some)) for b in range(a))
        used = set()
        for turn, a, b in pairs:
            if turn > -0.75:
                break
            if a not in used and b not in used and some[a][0] != some[b][0]:
                used |= {a, b}
                link[some[a]], link[some[b]] = some[b], some[a]
    done, out = set(), []
    for rings in (False, True):
        for i in range(len(chains)):
            free = [side for side in (0, 1) if (i, side) not in link]
            if i in done or not (free or rings):
                continue
            path = [(i, free[0] if free else 0)]
            done.add(i)
            while (following := link.get((path[-1][0], 1 - path[-1][1]))) and following[0] not in done:
                path.append(following)
                done.add(following[0])
            parts = [chains[j][2][:: -1 if side else 1][k > 0 :] for k, (j, side) in enumerate(path)]
            (first, a), (last, b) = path[0], path[-1]
            out.append([chains[first][a], chains[last][1 - b], np.vstack(parts)])
    return out


def prune(chains, size, stub, edge=6, rounds=4):
    """Without the short chains that end nowhere."""
    for _ in range(rounds):
        degree = degrees(chains)

        def loose(node, point, degree=degree):
            return degree[node] == 1 and min(*point, *(size - 1 - point)) >= edge

        kept = [c for c in chains if length(c[2]) >= stub or not (loose(c[0], c[2][0]) or loose(c[1], c[2][-1]))]
        if len(kept) == len(chains):
            break
        chains = merge(kept)
    return chains


@njit(cache=True)
def spread(cost, seeds, targets, limit):
    """Cheapest ways from all seeds at once; stops at the first target. Returns total, source, owner and the target."""
    rows, columns = cost.shape
    total = np.full((rows, columns), np.inf)
    source = np.full((rows, columns), -1, np.int64)
    owner = np.full((rows, columns), -1, np.int32)
    done = np.zeros((rows, columns), np.uint8)
    heap = [(0.0, 0)]
    heap.pop()
    for i in range(len(seeds)):
        y, x, name = seeds[i]
        total[y, x], owner[y, x] = 0, name
        heapq.heappush(heap, (0.0, y * columns + x))
    while heap:
        now, at = heapq.heappop(heap)
        y, x = at // columns, at % columns
        if done[y, x]:
            continue
        if now > limit:
            break
        done[y, x] = 1
        if targets[y, x]:
            return total, source, owner, at
        for i in range(-1, 2):
            for j in range(-1, 2):
                u, v = y + i, x + j
                if (i == 0 and j == 0) or u < 0 or v < 0 or u >= rows or v >= columns or done[u, v]:
                    continue
                then = now + (cost[y, x] + cost[u, v]) / 2 * math.sqrt(i * i + j * j)
                if then < total[u, v]:
                    total[u, v], source[u, v], owner[u, v] = then, at, owner[y, x]
                    heapq.heappush(heap, (then, u * columns + v))
    return total, source, owner, -1


def way_back(source, at):
    out = []
    while at >= 0:
        y, x = divmod(at, source.shape[1])
        out.append((y, x))
        at = int(source[y, x])
    return out


def halves(values):
    size = values.shape[0] // 2
    return values[: size * 2, : size * 2].reshape(size, 2, size, 2).max((1, 3))


def bridge(picture, score, limit=300):
    """Joins the pieces of a thin picture over the cheapest ways between them."""
    labels, count = ndimage.label(picture, FULL)
    if count < 2:
        return picture
    small, score = halves(labels), halves(score)
    at = np.argwhere(small)
    seeds = np.column_stack([at, small[at[:, 0], at[:, 1]]]).astype("i8")
    total, source, owner, _ = spread((1 / (0.04 + score)).astype("f8"), seeds, np.zeros(small.shape, "u1"), limit)
    index = np.arange(small.size).reshape(small.shape)
    found = []
    for a, b in ((np.s_[:, 1:], np.s_[:, :-1]), (np.s_[1:], np.s_[:-1])):
        meet = (owner[a] != owner[b]) & (owner[a] >= 0) & (owner[b] >= 0)
        found.append(np.column_stack([total[a][meet] + total[b][meet], index[a][meet], index[b][meet]]))
    found = np.vstack(found)
    parent = list(range(count + 1))

    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    out = picture.copy()
    for price, p, q in found[np.argsort(found[:, 0], kind="stable")]:
        if price > limit:
            break
        a, b = root(owner.flat[int(p)]), root(owner.flat[int(q)])
        if a == b:
            continue
        parent[a] = b
        way = np.array(way_back(source, int(p))[::-1] + way_back(source, int(q))) * 2 + 1
        for u, v in zip(way, way[1:]):
            out[line(*u, *v)] = True
    return out


def close_gaps(picture, reach=130, least=100):
    """Two long roads that end facing each other are one road, whatever the picture shows between them."""
    chains = network(picture)
    degree = degrees(chains)
    ends = []
    for i, (a, b, points) in enumerate(chains):
        for node, some in ((a, points), (b, points[::-1])):
            if degree[node] == 1 and length(points) >= least:
                way = some[0] - some[min(len(some) - 1, 20)]
                ends.append((i, some[0], way / (np.hypot(*way) + 1e-6)))
    for k, (i, p, way) in enumerate(ends):
        for j, q, other in ends[k + 1 :]:
            far = np.hypot(*(q - p))
            if i != j and 0 < far < reach and way @ (q - p) > 0.94 * far and other @ (p - q) > 0.94 * far:
                picture[line(*np.round(p).astype(int), *np.round(q).astype(int))] = True
    return picture


def lead_on(picture, score, reach=100, limit=300):
    """A road does not stop in the middle of a town: open ends look for a cheap way on to another road."""
    size = picture.shape[0]
    picture = close_gaps(picture)
    for _ in range(2):
        chains = network(picture)
        degree = degrees(chains)
        owner = np.zeros((size, size), np.int32)
        for i, (_a, _b, points) in enumerate(chains):
            at = np.round(points).astype(int).clip(0, size - 1)
            owner[at[:, 0], at[:, 1]] = i + 1
        found = False
        for i, (a, b, points) in enumerate(chains):
            for node, line_ in ((a, points), (b, points[::-1])):
                y, x = np.round(line_[0]).astype(int)
                if degree[node] != 1 or min(y, x, size - 1 - y, size - 1 - x) < 8:
                    continue
                top, left = max(0, y - reach), max(0, x - reach)
                part = np.s_[top : y + reach + 1, left : x + reach + 1]
                others = (owner[part] > 0) & (owner[part] != i + 1)
                if not others.any():
                    continue
                ahead = line_[0] - line_[min(len(line_) - 1, 14)]
                ahead = ahead / (np.hypot(*ahead) + 1e-6)
                dy, dx = np.arange(others.shape[0])[:, None] + top - y, np.arange(others.shape[1])[None] + left - x
                forward = (dy * ahead[0] + dx * ahead[1]) / (np.hypot(dy, dx) + 1e-6)
                cost = np.where(forward < 0.2, 3, 1) / (0.05 + score[part])
                cost[owner[part] == i + 1] = 60
                seeds = np.array([[y - top, x - left, 0]], "i8")
                _, source, _, target = spread(cost.astype("f8"), seeds, others.astype("u1"), limit)
                if target >= 0:
                    way = np.array(way_back(source, target)) + (top, left)
                    picture[way[:, 0], way[:, 1]] = True
                    found = True
        if not found:
            break
        picture = thin(picture)
    return picture
