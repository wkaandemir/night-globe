"""What the network sees of a square, and the network."""
import numpy as np
import torch
from scipy import ndimage
from torch import nn
from torch.nn import functional

INPUTS = 10
OUTPUTS = ("motorway", "large", "all", "avenue")


def twice(values):
    return np.repeat(np.repeat(values, 2, 0), 2, 1)


def features(sharp, colours):
    """10 channels at 15 m: three dates against their surroundings, their median, the brightness, five colour ratios."""
    seen = (sharp > 0).astype("f4")
    light = np.log(np.maximum(sharp, 1).astype("f4"))

    def local(values, mask):
        mean = ndimage.gaussian_filter(values * mask, 20) / np.maximum(ndimage.gaussian_filter(mask, 20), 1e-3)
        return (values - mean) * mask

    dates = [local(*date) for date in zip(light, seen)]
    dates += [dates[0]] * (3 - len(dates))
    fullest = seen.sum((1, 2)).argmax()
    usual = np.median(light[fullest][seen[fullest] > 0]) if seen.any() else 9
    out = [np.clip(date * 5, -3, 3) for date in dates]
    out += [np.clip(np.median(np.stack(dates), 0) * 5, -3, 3), np.clip((light.max(0) - usual) * 2, -3, 3)]
    blue, green, red, near, short, long = np.maximum(colours.astype("f4"), 1)
    for a, b in ((near, red), (green, short), (short, near), (blue, short), (long, short)):
        out.append(twice(np.clip((a - b) / (a + b), -1, 1) * 3))
    return np.stack(out).astype("f2")


def wetness(colours):
    """Green against infrared, -120 to 120 (0.48 = 120), at 30 m; -120 where it cannot be water."""
    _, green, _, near, short, _ = np.maximum(colours.astype("f4"), 1)
    index = np.clip((green - short) / (green + short) * 250, -120, 120)
    return np.where((near < 9500) & (colours[1] > 0), index, -120).astype("i1")


class Block(nn.Sequential):
    def __init__(self, a, b):
        layers = []
        for start in (a, b):
            layers += [nn.Conv2d(start, b, 3, padding=1, bias=False), nn.BatchNorm2d(b), nn.SiLU()]
        super().__init__(*layers)


class RoadNet(nn.Module):
    """A small U-Net with wide holes in the middle, so that a road is followed over gaps."""

    def __init__(self, widths=(32, 64, 128, 192, 256)):
        super().__init__()
        self.d = nn.ModuleList(Block(a, b) for a, b in zip((INPUTS, *widths), widths))
        self.u = nn.ModuleList(nn.ConvTranspose2d(b, a, 2, 2) for a, b in zip(widths, widths[1:]))
        self.c = nn.ModuleList(Block(2 * a, a) for a in widths[:-1])
        last = widths[-1]
        self.mid = nn.Sequential(*(nn.Sequential(nn.Conv2d(last, last, 3, padding=hole, dilation=hole), nn.BatchNorm2d(last), nn.SiLU()) for hole in (2, 4, 8)))
        self.o = nn.Conv2d(widths[0], len(OUTPUTS), 1)

    def forward(self, x):
        steps = []
        for level, block in enumerate(self.d):
            x = block(functional.max_pool2d(x, 2) if level else x)
            steps.append(x)
        x = x + self.mid(x)
        for level in reversed(range(len(self.u))):
            x = self.c[level](torch.cat([self.u[level](x), steps[level]], 1))
        return self.o(x)
