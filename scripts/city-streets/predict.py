"""How much each pixel looks like a road: python predict.py work  ->  work/roads/<city>.npz (squares are removed after use)"""
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import torch

from features import OUTPUTS, RoadNet, features, twice, wetness

TILE, EDGE = 768, 64
device = "cuda" if torch.cuda.is_available() else "cpu"


@torch.no_grad()
def predict(net, seen):
    """Probabilities 0 to 255, the mean over four turns of the picture."""
    size, step = seen.shape[1], TILE - 2 * EDGE
    padded = torch.from_numpy(np.pad(seen.astype("f4"), ((0, 0), (EDGE, EDGE + TILE), (EDGE, EDGE + TILE)), mode="reflect" if size > EDGE + TILE else "edge"))
    out = torch.zeros(len(OUTPUTS), size + TILE, size + TILE)
    corners = [(y, x) for y in range(0, size, step) for x in range(0, size, step)]
    for start in range(0, len(corners), 4):
        some = corners[start : start + 4]
        batch = torch.stack([padded[:, y : y + TILE, x : x + TILE] for y, x in some]).to(device)
        total = 0
        for turn in range(4):
            with torch.autocast(device, enabled=device == "cuda"):
                chance = torch.sigmoid(net(torch.rot90(batch, turn, (2, 3)))).float()
            total = total + torch.rot90(chance, -turn, (2, 3)) / 4
        for (y, x), chance in zip(some, total.cpu()):
            out[:, y : y + step, x : x + step] = chance[:, EDGE : EDGE + step, EDGE : EDGE + step]
    return (out[:, :size, :size].numpy() * 255).astype("u1")


def prepare(path):
    with np.load(path) as square:
        colours = square["colours"]
        seen, wet = features(square["sharp"], colours), wetness(colours)
        place = {key: square[key] for key in ("left", "top", "crs", "lat", "lon", "half")}
    # Some cities are pale in the picture: the net knows streets with the contrast of US cities (0.85).
    edge = 2 * (wet.shape[0] // 4)
    land = twice(wet < 15)[edge:-edge, edge:-edge]
    spread = seen[3].astype("f4")[edge:-edge, edge:-edge][land].std() if land.any() else 1
    return path, seen, dict(wet=wet, seen=colours[1] > 0, **place), float(np.clip(0.85 / max(spread, 0.1), 1, 2.6))


def main(work):
    net = RoadNet().to(device)
    net.load_state_dict(torch.load(work / "roads.pt", map_location=device, weights_only=True))
    net.eval()
    (work / "roads").mkdir(exist_ok=True)
    paths = sorted(work.glob("squares/*.npz"))
    with ThreadPoolExecutor(3) as pool:
        for start in range(0, len(paths), 6):
            for path, seen, rest, contrast in pool.map(prepare, paths[start : start + 6]):
                chance = predict(net, seen)
                if contrast > 1.25:
                    seen[:4] *= contrast
                    chance = (chance * 0.35 + predict(net, seen) * 0.65).astype("u1")
                np.savez_compressed(work / "roads" / path.name, chance=chance, **rest)
                path.unlink()
                print(path.stem, round(contrast, 2), flush=True)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
