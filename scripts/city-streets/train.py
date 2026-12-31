"""Trains the network on the US squares: python train.py work [minutes]  ->  work/roads.pt"""
import math
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import torch
from torch.nn import functional

from features import INPUTS, OUTPUTS, RoadNet

TEST = {"tucson", "boston", "kansas-city", "fresno"}
# Every second street of these grids has one name for kilometres: nothing to learn about avenues.
GRIDS = {"denver", "chicago", "miami", "minneapolis", "kansas-city"}
SIDE, COUNT = 448, 10
RATE = 2e-3
WEIGHTS = (6.0, 5.0, 1.3, 2.5)  # roads are rare: how much a missed one counts
device = "cuda"


def batch(lessons, names, rng, count=COUNT, change=True):
    seen, roads, masks = [], [], []
    while len(seen) < count:
        name = names[rng.integers(len(names))]
        x, y, there = lessons[name]
        top, left = rng.integers(0, x.shape[1] - SIDE, 2)
        part = (..., slice(top, top + SIDE), slice(left, left + SIDE))
        if there[part].mean() < 0.7:
            continue
        a, b = x[part].astype("f4"), y[part]
        mask = np.repeat(there[part][None], len(OUTPUTS), 0).astype("f4")
        mask[3] *= name not in GRIDS
        if change:
            turn = rng.integers(4)
            a, b, mask = (np.rot90(one, turn, (1, 2)) for one in (a, b, mask))
            if rng.random() < 0.5:
                a, b, mask = a[..., ::-1], b[..., ::-1], mask[..., ::-1]
            a = np.concatenate([a[:3][rng.permutation(3)], a[3:]])
            a = a * rng.uniform(0.7, 1.35, (INPUTS, 1, 1)) + rng.uniform(-0.35, 0.35, (INPUTS, 1, 1))
            if rng.random() < 0.25:
                a[5:] = 0
            a = a + rng.normal(0, rng.uniform(0, 0.15), a.shape)
        seen.append(a.copy())
        roads.append(b.copy())
        masks.append(mask.copy())
    x, y, mask = (torch.from_numpy(np.stack(one)).float().to(device) for one in (seen, roads, masks))
    motorway, large, street, avenue = y.unbind(1)
    large = torch.maximum(motorway, large)
    target = torch.stack([motorway, large, torch.maximum(large, street), torch.maximum(large, avenue)], 1)
    return x.to(memory_format=torch.channels_last), functional.max_pool2d(target, 3, 1, 1), mask


def loss_of(out, target, mask):
    weights = torch.tensor(WEIGHTS, device=device)[None, :, None, None]
    entropy = functional.binary_cross_entropy_with_logits(out, target, weight=mask, pos_weight=weights)
    chance, target = torch.sigmoid(out) * mask, target * mask
    overlap = (2 * (chance * target).sum((0, 2, 3)) + 1) / (chance.sum((0, 2, 3)) + target.sum((0, 2, 3)) + 1)
    return entropy + 1 - overlap.mean()


@torch.no_grad()
def scores(net, lessons, names):
    """F1 and precision per output on cities the network has not seen."""
    rng, sums = np.random.default_rng(5), torch.zeros(3, len(OUTPUTS), device=device)
    net.eval()
    for _ in range(12):
        x, target, mask = batch(lessons, names, rng, 8, False)
        found = (net(x) > 0) * mask
        sums += torch.stack([(found * target).sum((0, 2, 3)), found.sum((0, 2, 3)), (target * mask).sum((0, 2, 3))])
    net.train()
    hit, found, real = sums
    return [(name, round(f1, 2), round(precision, 2)) for name, f1, precision in zip(OUTPUTS, (2 * hit / (found + real)).tolist(), (hit / found.clamp(1)).tolist())]


def main(work, minutes):
    lessons = {}
    for path in sorted(work.glob("lessons/*.npz")):
        with np.load(path) as lesson:
            lessons[path.stem] = (lesson["seen"], lesson["roads"], lesson["there"])
    names, tests = [name for name in lessons if name not in TEST], [name for name in lessons if name in TEST]
    net = RoadNet().to(device, memory_format=torch.channels_last)
    adam = torch.optim.AdamW(net.parameters(), RATE, weight_decay=1e-3)
    scaler = torch.amp.GradScaler()
    seeds = iter(range(10**9))
    start = told = time.time()
    with ThreadPoolExecutor(5) as pool:
        order = lambda: pool.submit(batch, lessons, names, np.random.default_rng(next(seeds)))
        waiting, step = [order() for _ in range(8)], 0
        while (done := (time.time() - start) / 60 / minutes) < 1:
            for group in adam.param_groups:
                group["lr"] = RATE * min(1, step / 200) * (0.02 + 0.98 * 0.5 * (1 + math.cos(math.pi * done)))
            x, target, mask = waiting.pop(0).result()
            waiting.append(order())
            with torch.autocast(device):
                loss = loss_of(net(x), target, mask)
            adam.zero_grad()
            scaler.scale(loss).backward()
            scaler.step(adam)
            scaler.update()
            step += 1
            if time.time() - told > 90:
                print(step, f"{done:.0%}", *scores(net, lessons, tests), flush=True)
                torch.save(net.state_dict(), work / "roads.pt")
                told = time.time()
    torch.save(net.state_dict(), work / "roads.pt")


if __name__ == "__main__":
    main(Path(sys.argv[1]), float(sys.argv[2]) if len(sys.argv) > 2 else 50)
