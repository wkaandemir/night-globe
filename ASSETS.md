# Assets and credits

The code is MIT licensed (see `LICENSE`). The files below are not covered by that license; they come from the sources listed here.

## Textures (`public/textures/`)

| File | Size | Source | License / credit |
|---|---|---|---|
| `earth-blue-marble.jpg` | 4096x2048 JPEG | NASA Blue Marble Next Generation, "w/ Topography and Bathymetry", October 2004: https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography-bathymetry/october/world.topo.bathy.200410.3x5400x2700.jpg (5400x2700 original, downscaled with Lanczos, JPEG quality 88) | NASA imagery, public domain in the US. Credit: NASA Earth Observatory (Blue Marble Next Generation; NASA image by Robert Simmon and Reto Stockli). Used for land relief and the ocean mask. |
| `earth-night-8k.jpg` | 8192x4096, grayscale JPEG | Derived from `BlackMarble_2016_3km_gray.jpg` (13500x6750): https://assets.science.nasa.gov/content/dam/science/esd/eo/images/imagerecords/144000/144897/BlackMarble_2016_3km_gray.jpg | NASA Earth Observatory / NASA Goddard Space Flight Center. Black Marble 2016: Miguel Roman (NASA/GSFC), Joshua Stevens (SSAI), Suomi NPP VIIRS data (https://svs.gsfc.nasa.gov/30876). Resized. |
| `earth-night-2k.jpg` | 2048x1024, grayscale JPEG | Same source, Lanczos downscale (used on small screens and for the demo's population weighting) | Same as above. |
| `nasa-clouds-2048.jpg` | 2048x1024 JPEG | NASA Blue Marble `cloud_combined_2048`: https://assets.science.nasa.gov/content/dam/science/esd/eo/content-feature/bluemarble/images/cloud_combined_2048.jpg (page: https://science.nasa.gov/earth/earth-observatory/the-blue-marble-true-color-global-imagery-at-1km-resolution/) | NASA Earth Observatory, public domain. Credit: "Clouds: NASA Earth Observatory, Blue Marble". |

Notes:

- The night textures are read as raw grayscale values (not decoded as sRGB); they act as the light mask.
- The Milky Way and stars are procedural; they use no texture.
- NASA imagery is generally not copyrighted in the United States. Do not use NASA logos or names in a way that implies endorsement.
- Suggested credit line for the night imagery: "NASA Earth Observatory / NASA Goddard Space Flight Center; Black Marble 2016: Miguel Roman (NASA/GSFC), Joshua Stevens (SSAI), Suomi NPP VIIRS data. Textures resized."

## Place data (`public/geo/`)

- `sehir.json`: Natural Earth `ne_10m_populated_places` (population >= 100,000, national capitals and every province/state capital; a few names corrected, see `AD_DUZELT` in `scripts/veri-hazirla.mjs`), v5.1.2, public domain. Plus 9 Turkish province capitals Natural Earth lacks (Aksaray, Ardahan, Bartın, Bayburt, Düzce, Iğdır, Osmaniye, Şırnak, Yalova): coordinates and population from Wikidata (CC0, item IDs in `EK_SEHIR`). Names are English (`NAME`); the file carries `"lang":"en"`. A Turkish variant (`NAME_TR`, falling back to `NAME`, `"lang":"tr"`) lives in `public/geo/tr/`; select it with `geo: { baseUrl: '.../geo/tr/' }`.
- `ulke.json`: Natural Earth `ne_10m_admin_0_countries_tur` (Turkey point of view), v5.1.2, public domain. English country names (Turkish in `public/geo/tr/`), label points, and a 0.5 degree country grid (RLE).
- `harita.bin` and `kara.bin` (dark data map, opt-in `layers.dataMap`): Natural Earth v5.1.2, public domain. No OpenStreetMap or other sources. Layers, processing, file sizes and the point-of-view choice for disputed borders are listed in [`public/geo/LISANS.md`](public/geo/LISANS.md).
  - `harita.bin` (lines, binary `NGB2`): country borders, province/state (admin-1) borders, rivers, motorways and main roads. The coast and district kinds are empty in the file; the coastline is drawn from `kara.bin`.
  - `kara.bin` (areas, binary `NGP1`): land, glaciers, urban areas and lakes as triangles. The data map's coastline is computed in the browser from the land and lake edges, so it adds no separate file.
  - Both formats are written by `scripts/veri-hazirla.mjs` (`haritaCizgi()`, `haritaAlan()`). Language independent: there is no copy in `tr/`.
- Regenerate with `node scripts/veri-hazirla.mjs` (English, `public/geo/`) and `node scripts/veri-hazirla.mjs --lang tr` (Turkish, `public/geo/tr/`) (raw files are downloaded from a pinned tag and are not stored in the repository; coordinates quantized to 0.01 degrees). See [`public/geo/LISANS.md`](public/geo/LISANS.md).

## City streets (`public/geo/sehir/`)

- `v1/<city>.bin` and `v1/index.json` (optional module `src/streets`): © OpenStreetMap contributors, [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). See [`public/geo/sehir/LICENSE.md`](public/geo/sehir/LICENSE.md).
- Source: vector tile package "Shortbread" of Geofabrik, made from OpenStreetMap: https://download.geofabrik.de/europe/turkey/turkey-shortbread-1.0.mbtiles (30 December 2026), for Turkey. For the other countries the world file "osm-vector" of VersaTiles, same schema, also made from OpenStreetMap: https://download.versatiles.org/osm-vector/osm-vector.20261027.versatiles (data of 19 October 2026). The packages are not stored in the repository.
- Regenerate: see the head of `scripts/city-streets/build.mjs`.
- Where the streets are seen, "© OpenStreetMap" has to be seen too, with a link to https://www.openstreetmap.org/copyright. The module does it by itself unless you pass `credit: false`.

## Near-zoom night tiles (NASA GIBS)

Above zoom 3.5 the library requests tiles from NASA GIBS (Global Imagery Browse Services), VIIRS Black Marble, EPSG:4326, 500 m, levels 4-7, 512 px:

`https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/VIIRS_Black_Marble/default/2016-01-01/500m/{z}/{row}/{col}.png`

- NASA GIBS imagery is public domain; attribution is not required, but the following sentence is recommended in your documentation: "We acknowledge the use of imagery provided by services from NASA's Global Imagery Browse Services (GIBS), part of NASA's Earth Science Data and Information System (ESDIS)."
- Limits enforced in code: at most 2000 tile requests per session, 6 concurrent requests, 64 tiles cached in memory.
- Tile red channel is read; it is converted to the night texture unit with `max(r - 0.10, 0) * 0.5` (calibrated against the 8k texture in six regions).

### Mirroring tiles to your own host

Steps and options: [docs/self-hosting.md](docs/self-hosting.md).

`scripts/gece-karo-ayna.py` (Python 3 + Pillow) downloads GIBS tiles and re-encodes them as WebP (quality 90 by default). Measured on a Turkey sample (lon 25..45, lat 35..43, levels 4-7): 70 tiles, 69 with light, PNG 17.3 MB total versus WebP 2.0 MB (11.5 percent). Average per tile at level 7: PNG 237 KB, WebP 26 KB. Tiles with no light (maximum red value <= 26) are not written. A full-world estimate from a random sample of level-7 tiles is about 48 percent lit tiles, roughly 6,100 files and about 54 MB at level 7 alone.

`scripts/gece-karo-manifest.py` builds `manifest.bin` (format `GKM1`: magic, version 1, per-level z/rows/cols, then a row-major bit array where 1 means the tile exists). Rebuild and re-upload it whenever the mirror changes.

When you mirror, respect the free-tier limits of your hosting provider, and keep `sessionLimit` in place.
