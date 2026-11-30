#!/usr/bin/env python3
"""Yerel gece karo aynasindan (out/gece-karo/{z}/{row}/{col}.webp) varlik manifesti uretir: out/gece-karo/manifest.bin.

Istemci (src/nightPatch.js) bunu bir kez ceker; manifest'te 0 olan karoyu hic istemez (tarayici konsolunda 404 olmaz).
CDN'e `gece/v1/manifest.bin` olarak yuklenmeli (karolarla ayni klasor).

Ikili bicim (little-endian):
  0  4B  sihirli "GKM1"
  4  1B  surum (1)
  5  1B  seviye sayisi N
  6  N x (1B z, 2B satir sayisi R, 2B sutun sayisi C)   -- z artan
  .. her seviye icin ceil(R*C / 8) bayt bit dizisi, ayni sirayla; bit i = satir*C + sutun (satir-ana), bayt icinde LSB once; 1 = karo var.
Izgara: GIBS EPSG:4326, karo boyu 288/2^z derece; sutun = ceil(360/boy), satir = ceil(180/boy) (nightPatch.tileGrid ile ayni).

Kullanim: py -3 -I scripts/gece-karo-manifest.py [--dir out/gece-karo]
"""
import argparse, math, os, struct, sys

MAGIC = b"GKM1"
VERSION = 1
TILE_DEG0 = 288.0


def grid(z):
    d = TILE_DEG0 / 2 ** z
    return math.ceil(180 / d - 1e-9), math.ceil(360 / d - 1e-9)  # satir, sutun


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dir", default="out/gece-karo")
    ap.add_argument("--out", default=None, help="varsayilan: <dir>/manifest.bin")
    a = ap.parse_args()
    if not os.path.isdir(a.dir):
        print(f"klasor yok: {a.dir}", file=sys.stderr); return 1
    levels = sorted(int(n) for n in os.listdir(a.dir) if n.isdigit() and os.path.isdir(os.path.join(a.dir, n)))
    if not levels:
        print("seviye klasoru yok", file=sys.stderr); return 1
    head, body, total_all = [], [], 0
    for z in levels:
        rows, cols = grid(z)
        bits = bytearray((rows * cols + 7) // 8)
        n = 0
        for rn in os.listdir(os.path.join(a.dir, str(z))):
            if not rn.isdigit(): continue
            r = int(rn)
            for fn in os.listdir(os.path.join(a.dir, str(z), rn)):
                if not fn.endswith(".webp") or not fn[:-5].isdigit(): continue
                c = int(fn[:-5])
                if r >= rows or c >= cols:
                    print(f"izgara disi karo: {z}/{r}/{c}", file=sys.stderr); return 1
                i = r * cols + c
                if not bits[i >> 3] >> (i & 7) & 1:
                    bits[i >> 3] |= 1 << (i & 7); n += 1
        head.append(struct.pack("<BHH", z, rows, cols)); body.append(bytes(bits))
        total_all += n
        print(f"z{z}: var {n} / toplam {rows * cols}")
    data = MAGIC + struct.pack("<BB", VERSION, len(levels)) + b"".join(head) + b"".join(body)
    out = a.out or os.path.join(a.dir, "manifest.bin")
    with open(out, "wb") as f: f.write(data)
    print(f"toplam var {total_all}; {out} {len(data)} bayt")
    return 0


if __name__ == "__main__":
    sys.exit(main())
