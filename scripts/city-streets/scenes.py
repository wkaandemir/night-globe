"""Finds clear Landsat 8 pictures for every city: python scenes.py work [--us]  ->  work/scenes.json

The catalogue (Planetary Computer, STAC) tells which pictures show a place and how cloudy they are; the
pictures themselves are read from the public Landsat archive on Google Cloud, Collection 1.
"""
import json
import math
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests

CATALOGUE = "https://planetarycomputer.microsoft.com/api/stac/v1/search"
BUCKET = "https://storage.googleapis.com/storage/v1/b/gcp-public-data-landsat/o"
YEARS = "2015-01-01/2021-11-30"
# US cities the network learns from.
US = {
    "los-angeles": (34.03, -118.22), "phoenix": (33.47, -112.05), "las-vegas": (36.15, -115.17),
    "denver": (39.74, -104.96), "salt-lake": (40.72, -111.92), "albuquerque": (35.11, -106.62),
    "el-paso": (31.8, -106.4), "san-francisco": (37.72, -122.36), "san-jose": (37.32, -121.9),
    "sacramento": (38.58, -121.45), "fresno": (36.77, -119.78), "san-diego": (32.8, -117.1),
    "dallas": (32.8, -96.85), "houston": (29.76, -95.38), "austin": (30.3, -97.75),
    "san-antonio": (29.45, -98.5), "atlanta": (33.77, -84.38), "miami": (25.82, -80.25),
    "chicago": (41.86, -87.72), "boston": (42.36, -71.1), "new-york": (40.73, -73.95),
    "philadelphia": (39.96, -75.16), "pittsburgh": (40.44, -79.98), "seattle": (47.6, -122.28),
    "tucson": (32.22, -110.93), "reno": (39.53, -119.8), "boise": (43.61, -116.25),
    "minneapolis": (44.97, -93.24), "kansas-city": (39.09, -94.58), "st-louis": (38.63, -90.28),
    "bakersfield": (35.36, -119.04), "portland": (45.51, -122.66),
}

listings, locks, lock = {}, {}, threading.Lock()


def ask(method, url, **options):
    for wait in (2, 6, 15, 30, 60, None):
        answer = requests.request(method, url, timeout=60, **options)
        if answer.ok:
            return answer.json()
        if wait is None:
            answer.raise_for_status()
        time.sleep(wait)


def archive_of(path_row):
    """All pictures of one frame of the archive: {date: name}."""
    with lock:
        own = locks.setdefault(path_row, threading.Lock())
    with own:
        if path_row not in listings:
            found, page = {}, None
            while page != "":
                options = {"prefix": f"LC08/01/{path_row[:3]}/{path_row[3:]}/", "delimiter": "/", "fields": "prefixes,nextPageToken"}
                answer = ask("GET", BUCKET, params=options | ({"pageToken": page} if page else {}))
                for prefix in answer.get("prefixes", []):
                    name = prefix.rstrip("/").split("/")[-1]
                    if name.endswith("_T1") and "L1TP" in name:
                        found[name.split("_")[3]] = name
                page = answer.get("nextPageToken", "")
            listings[path_row] = found
        return listings[path_row]


def is_inside(x, y, ring):
    inside = False
    for (ax, ay), (bx, by) in zip(ring, ring[-1:] + ring[:-1]):
        if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
            inside = not inside
    return inside


def scenes_of(city):
    """Up to three clear summer pictures of one frame, and more frames where the first leaves a corner open."""
    name, lat, lon, half = city
    high = half / 111.2
    wide = high / math.cos(math.radians(lat))
    points = [(lon + wide * i / 4, lat + high * j / 4) for i in range(-4, 5) for j in range(-4, 5)]
    best = None
    for clouds in (2, 8, 25, 45):
        query = {
            "collections": ["landsat-c2-l2"], "bbox": [lon - 0.08, lat - 0.07, lon + 0.08, lat + 0.07], "datetime": YEARS, "limit": 250,
            "query": {"eo:cloud_cover": {"lt": clouds}, "platform": {"eq": "landsat-8"}, "landsat:collection_category": {"eq": "T1"}},
        }
        frames = {}
        for item in ask("POST", CATALOGUE, json=query)["features"]:
            facts = item["properties"]
            if facts.get("view:sun_elevation", 50) < (28 if abs(lat) < 50 else 22):
                continue
            _, _, path_row, date, *_ = item["id"].split("_")
            shape = item["geometry"]["coordinates"][0]
            ring = [point[:2] for point in (shape if item["geometry"]["type"] == "Polygon" else shape[0])]
            seen = frozenset(i for i, point in enumerate(points) if is_inside(*point, ring))
            month = int(date[4:6]) if lat >= 0 else (int(date[4:6]) + 5) % 12 + 1
            order = abs(month - 7) + facts["eo:cloud_cover"] / 4 - (int(date[:4]) - 2018) * 0.3
            if date in archive_of(path_row):
                frames.setdefault(path_row, []).append((order, date, seen))
        if not frames:
            continue
        for pictures in frames.values():
            pictures.sort(key=lambda picture: picture[:2])
        middle = lambda pictures: sorted(len(seen) for *_, seen in pictures)[len(pictures) // 2] / len(points)
        first = max(frames, key=lambda key: round(middle(frames[key]), 2) + 0.04 * min(len(frames[key]), 3))
        chosen = frames[first][:3]
        covered = set.intersection(*(set(seen) for *_, seen in chosen))
        fill = []
        for key in sorted((key for key in frames if key != first), key=lambda key: -len(frames[key][0][2] - covered)):
            _, date, seen = frames[key][0]
            if len(covered) >= 80 or len(fill) == 2:
                break
            if len(seen - covered) > 1:
                fill.append(archive_of(key)[date])
                covered |= seen
        share = len(covered) / len(points)
        found = {"lat": lat, "lon": lon, "half": half, "scenes": [archive_of(first)[date] for _, date, _ in chosen], "fill": fill, "share": round(share, 3)}
        if best is None or share > best["share"] + 0.05 or (len(best["scenes"]) < 2 <= len(found["scenes"]) and share >= best["share"] - 0.02):
            best = found
        if len(best["scenes"]) >= 2 and best["share"] > 0.96:
            break
    return best


def main(work, us):
    out = work / ("us-scenes.json" if us else "scenes.json")
    known = json.loads(out.read_text("utf8")) if out.exists() else {}
    cities = [[name, *place, 24] for name, place in US.items()] if us else json.loads(Path(__file__).with_name("cities.json").read_text("utf8"))
    todo = [city for city in cities if city[0] not in known]
    with ThreadPoolExecutor(6) as pool:  # the catalogue refuses more
        for number, (city, found) in enumerate(zip(todo, pool.map(scenes_of, todo)), 1):
            if found:
                known[city[0]] = found
            else:
                print("no picture:", city[0])
            if number % 50 == 0 or number == len(todo):
                out.write_text(json.dumps(known), "utf8")
                print(number, "of", len(todo), flush=True)


if __name__ == "__main__":
    main(Path(sys.argv[1]), "--us" in sys.argv)
