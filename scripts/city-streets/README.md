# City streets: how the files are made

The files in `public/geo/sehir/v1/` are drawn from satellite pictures. No map service and no map database is used, only sources without restrictions:

| Source | Used for |
| --- | --- |
| Landsat 8 Collection 1 (U.S. Geological Survey), 15 m and 30 m per pixel | the pictures |
| TIGER/Line roads (U.S. Census Bureau) | what the network learns from, US cities only |
| Natural Earth populated places | which cities get a file |

## Steps

1. A small neural network marks the roads in the pictures. It learned from US cities.
2. A script follows the marks and writes lines, water and towns, one JSON file per city.
3. `node build.mjs --from <folder of the JSON files>` writes the files of the globe and their index.

Only step 3 is in this repository. `cities.json` lists the cities: `[name, latitude, longitude, half the side of the square in km]`.

## What to expect

- Large roads are mostly where they belong. Some are missing, some end early, and a few lines are no roads at all.
- Side streets of kind `made` are not real. They fill a quarter with lines that follow the direction of its blocks, where the picture is not sharp enough to show the streets themselves.
- The pictures are from 2015 to 2021: newer roads are not there.
