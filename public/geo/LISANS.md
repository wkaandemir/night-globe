# public/geo license note

- Source: Natural Earth (naturalearthdata.com), public domain. No permission or attribution required; commercial use is allowed.
- Version: natural-earth-vector repository, tag `v5.1.2` (GeoJSON).
- Layers: `ne_10m_populated_places` (`sehir.json`, cities with population >= 100,000 or capitals) and `ne_50m_admin_0_countries` (`ulke.json`: country names, label points, 0.5 degree country grid as RLE).
- Dark data map lines (`harita.bin`, only fetched when `layers.dataMap` is on and zoom >= 2.4):
  - Sources: `ne_10m_admin_0_boundary_lines_land` (country land borders) and `ne_10m_admin_1_states_provinces_lines` (admin-1; `Admin-1 boundary indicator` water lines excluded).
  - Processing: chained, Douglas-Peucker simplified at 0.02 degrees, quantized to 0.01 degrees, binary `NGB2` format (coast kind empty; the coastline is drawn from the day texture).
  - Written only by the English run; there is no copy in `tr/`.
- Language: names in this folder are English (`NAME`, `"lang":"en"` in the file). The Turkish variant is in `tr/` (`NAME_TR`, falling back to `NAME`, `"lang":"tr"`).
- Regenerate: `node scripts/veri-hazirla.mjs` (English) or `node scripts/veri-hazirla.mjs --lang tr` (Turkish, written to `tr/`). Raw files are not stored in the repository; they are downloaded from the pinned tag. Coordinates are quantized to 0.01 degrees.
- Sizes (English): `sehir.json` 66,734 bytes, `ulke.json` 40,955 bytes, `harita.bin` 164,079 bytes (122,187 gzip).
