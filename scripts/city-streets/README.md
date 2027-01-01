# City streets: how the files are made

The files in `public/geo/sehir/v1/` are drawn from satellite pictures. No map service and no map database is used, only sources without restrictions:

| Source | Used for |
| --- | --- |
| Landsat 8 Collection 1 (U.S. Geological Survey), 15 m and 30 m per pixel | the pictures |
| TIGER/Line roads (U.S. Census Bureau) | what the network learns from, US cities only |
| Natural Earth populated places, land and minor islands | which cities get a file, and where no land can be |

## Steps

Python 3.11 or newer with `pip install -r requirements.txt`. A graphics card is needed for training and is much faster for the prediction. The steps for the cities go on where they stopped. `work/` is any empty folder; keep it out of the repository (about 30 GB for 3,000 cities).

```
python places.py ne_10m_populated_places.zip     adds cities to cities.json: [name, latitude, longitude, half side in km]
python scenes.py work                            finds up to three clear pictures per city
python download.py work                          reads the square of every city out of them
python predict.py work                           network -> how much each pixel looks like a road (needs work/roads.pt)
python draw.py work                              lines, water and towns, one JSON file per city
python clean.py work ne_10m_land.zip ne_10m_minor_islands.zip
                                                 takes islands made by clouds out of the sea, one JSON file per city
node build.mjs --from work/clean                 the files of the globe and their index
```

Some cities are nearly empty after that because clouds were over them. `python clearer.py work lima recife` reads them again from the clearest pictures; then run `predict.py`, `draw.py` and `clean.py` once more. The drawing of before is in `work/drawings-before`: keep the one that shows more roads. After putting an old drawing back, run `clean.py` again. A second run for the same city replaces the drawing in that folder.

The network (`work/roads.pt`, about 25 MB, not in the repository) comes from `python labels.py work` and `python train.py work`, which need US cities in `work/us-squares` (`python download.py work --us`). Training takes about 50 minutes on a card with 8 GB.

## What to expect

- Large roads are mostly where they belong. Some are missing, some end early, and a few lines are no roads at all.
- Side streets of kind `made` are not real. They fill a quarter with lines that follow the direction of its blocks, where the picture is not sharp enough to show the streets themselves.
- The pictures are from 2015 to 2021: newer roads are not there.
- Clouds hide roads. Where no picture is clear, roads are missing or the city is nearly empty. Of the published cities 316 were drawn again from clearer pictures. All published files were cleaned by an earlier version of `clean.py`, which also took away a few small islets that are real.
