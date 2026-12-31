"""Adds cities to cities.json from the Natural Earth place list: python places.py ne_10m_populated_places.zip

The list is in order of importance: what is there stays, new cities follow by population. A place
inside the square of a city that is already listed is left out.
"""
import io
import json
import math
import re
import sys
import unicodedata
import zipfile
from pathlib import Path

import shapefile

LIST = Path(__file__).with_name("cities.json")
LEAST_PEOPLE = 100_000


def half_side(people):
    """Half the side of the square of a city in km."""
    return 36 if people >= 8e6 else 24 if people >= 1e6 else 18 if people >= 3e5 else 14


def slug_of(name):
    for a, b in zip("ıøłđæß", ("i", "o", "l", "d", "ae", "ss")):
        name = name.replace(a, b)
    plain = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", plain).strip("-") or "city"


def distance_km(a, b):
    east = ((a[1] - b[1] + 180) % 360 - 180) * math.cos(math.radians(a[0]))
    return math.hypot(a[0] - b[0], east) * 111.2


def main(archive):
    with zipfile.ZipFile(archive) as files:
        stem = next(name[:-4] for name in files.namelist() if name.endswith(".shp"))
        parts = {kind: io.BytesIO(files.read(f"{stem}.{kind}")) for kind in ("shp", "shx", "dbf")}
    rows = [record.as_dict() for record in shapefile.Reader(**parts, encoding="utf8").iterRecords()]
    cities = json.loads(LIST.read_text("utf8"))
    names = {city[0] for city in cities}
    for row in sorted(rows, key=lambda row: -row["POP_MAX"]):
        place = (row["LATITUDE"], row["LONGITUDE"])
        if row["POP_MAX"] < LEAST_PEOPLE or abs(place[0]) >= 70:
            continue
        if any(distance_km(place, city[1:3]) < max(city[3] - 7, 8) for city in cities):
            continue
        name = slug_of(row["NAME"])
        if name in names:
            name = f"{name}-{slug_of(row['ADM0_A3'])}"
        tries = [name, *(f"{name}-{number}" for number in range(2, 99))]
        name = next(one for one in tries if one not in names)
        names.add(name)
        cities.append([name, round(place[0], 3), round(place[1], 3), half_side(row["POP_MAX"])])
    lines = ",\n".join(json.dumps(city, separators=(",", ":")) for city in cities)
    LIST.write_text(f"[\n{lines}\n]\n", "utf8", newline="\n")
    print(len(cities), "cities")


if __name__ == "__main__":
    main(sys.argv[1])
