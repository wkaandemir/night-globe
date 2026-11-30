#!/usr/bin/env python3
"""NASA GIBS VIIRS_Black_Marble 500 m karolarini (EPSG:4326, 512 px) indirir, WebP'ye cevirir, {z}/{row}/{col}.webp yazar.

Kendi statik barindirmaya (CDN) tasimak icin: src/nightPatch.js urlTemplate'i {z}/{row}/{col} ile ayni duzeni bekler.
Isiksiz (karanlik) karo YAZILMAZ; yukleyici (nightPatch.missingIsBlack) 404'u siyah sayar.

Ornek (Turkiye, seviye 4-7, en cok 4000 istek):
  py -3 -I scripts/gece-karo-ayna.py --lon 25 45 --lat 35 43 --levels 4 7 --out out/gece-karo --max-requests 4000

Yalniz Python standart kutuphane + Pillow. Kaldigi yerden devam eder (var olan .webp ve _karanlik.txt'deki karolar atlanir).
"""
import argparse, io, json, math, os, sys, threading, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor

URL = "https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/VIIRS_Black_Marble/default/2016-01-01/500m/{z}/{row}/{col}.png"
TILE_DEG0 = 288.0
DARK_R = 26  # shader: n = max(r - 0.10, 0) -> r <= 25.5/255 isik vermez


def grid(level):
    d = TILE_DEG0 / 2 ** level
    return d, math.ceil(360 / d - 1e-9), math.ceil(180 / d - 1e-9)


def tiles_for(level, lon0, lon1, lat0, lat1):
    d, cols, rows = grid(level)
    c0 = max(0, math.floor((lon0 + 180) / d)); c1 = min(cols - 1, math.floor((lon1 + 180 - 1e-9) / d))
    r0 = max(0, math.floor((90 - lat1) / d)); r1 = min(rows - 1, math.floor((90 - lat0 - 1e-9) / d))
    return [(level, r, c) for r in range(r0, r1 + 1) for c in range(c0, c1 + 1)]


def main():
    from PIL import Image
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--lon", nargs=2, type=float, default=[-180, 180], metavar=("W", "E"))
    ap.add_argument("--lat", nargs=2, type=float, default=[-90, 90], metavar=("S", "N"))
    ap.add_argument("--levels", nargs=2, type=int, default=[4, 7], metavar=("MIN", "MAX"))
    ap.add_argument("--out", default="out/gece-karo")
    ap.add_argument("--quality", type=int, default=90, help="WebP kalite (0-100); --lossless ile yok sayilir")
    ap.add_argument("--lossless", action="store_true")
    ap.add_argument("--concurrency", type=int, default=2, help="1..4")
    ap.add_argument("--max-requests", type=int, required=True, help="SERT sinir: bu kadar HTTP istegi ve durur (zorunlu)")
    ap.add_argument("--url", default=URL)
    ap.add_argument("--keep-png-dir", default=None, help="verilirse PNG de buraya yazilir (olcum icin)")
    ap.add_argument("--dry-run", action="store_true", help="yalniz karo sayisini yaz")
    a = ap.parse_args()
    if not 1 <= a.concurrency <= 4: ap.error("--concurrency 1..4")
    if a.max_requests < 1: ap.error("--max-requests >= 1")
    if not (1 <= a.levels[0] <= a.levels[1] <= 7): ap.error("--levels 1..7")

    todo = []
    for L in range(a.levels[0], a.levels[1] + 1):
        todo += tiles_for(L, a.lon[0], a.lon[1], a.lat[0], a.lat[1])
    print(f"hedef karo: {len(todo)}", flush=True)
    if a.dry_run: return 0
    os.makedirs(a.out, exist_ok=True)
    dark_path = os.path.join(a.out, "_karanlik.txt")
    dark = set(open(dark_path).read().split()) if os.path.exists(dark_path) else set()
    lock = threading.Lock()
    st = dict(req=0, written=0, skipped=0, dark=0, absent=0, err=0, png=0, webp=0, stop=False)
    manifest = []

    def take():  # istek hakki (sert sinir)
        with lock:
            if st["stop"] or st["req"] >= a.max_requests:
                st["stop"] = True; return False
            st["req"] += 1; return True

    def work(t):
        L, r, c = t
        key = f"{L}/{r}/{c}"
        dst = os.path.join(a.out, str(L), str(r), f"{c}.webp")
        if os.path.exists(dst) or key in dark:
            with lock: st["skipped"] += 1
            return
        url = a.url.replace("{z}", str(L)).replace("{row}", str(r)).replace("{col}", str(c))
        raw = None
        for k in range(3):
            if not take(): return
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "night-globe-mirror/1"}), timeout=30) as resp:
                    raw = resp.read()
                break
            except urllib.error.HTTPError as e:
                if e.code == 404:
                    with lock: st["absent"] += 1
                    return
            except Exception:
                pass
            time.sleep(1 + k)
        if raw is None:
            with lock: st["err"] += 1
            return
        im = Image.open(io.BytesIO(raw)).convert("RGB")
        if im.getchannel("R").getextrema()[1] <= DARK_R:
            with lock:
                st["dark"] += 1; dark.add(key)
                with open(dark_path, "a") as f: f.write(key + "\n")
            return
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        buf = io.BytesIO()
        im.save(buf, "WEBP", lossless=a.lossless, quality=a.quality, method=6)
        tmp = dst + ".tmp"
        with open(tmp, "wb") as f: f.write(buf.getvalue())
        os.replace(tmp, dst)
        if a.keep_png_dir:
            p = os.path.join(a.keep_png_dir, str(L), str(r), f"{c}.png")
            os.makedirs(os.path.dirname(p), exist_ok=True)
            with open(p, "wb") as f: f.write(raw)
        with lock:
            st["written"] += 1; st["png"] += len(raw); st["webp"] += len(buf.getvalue())
            manifest.append((key, len(raw), len(buf.getvalue())))

    with ThreadPoolExecutor(a.concurrency) as ex:
        list(ex.map(work, todo))
    if manifest:
        with open(os.path.join(a.out, "_manifest.jsonl"), "a") as f:
            for k, p, w in manifest: f.write(json.dumps({"k": k, "png": p, "webp": w}) + "\n")
    print(json.dumps({k: v for k, v in st.items() if k != "stop"}), flush=True)
    if st["stop"]: print("UYARI: --max-requests siniri doldu; ayni komutu yeniden calistirmak kaldigi yerden devam eder.", file=sys.stderr)
    return 0 if st["err"] == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
