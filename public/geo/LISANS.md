# public/geo license note

This note is about the files of this folder and of `tr/`. The city street files in `sehir/` come from OpenStreetMap and have another license: see [`sehir/LICENSE.md`](sehir/LICENSE.md).

- Source: Natural Earth (naturalearthdata.com), public domain. No permission or attribution required; commercial use is allowed.
- Version: natural-earth-vector repository, tag `v5.1.2` (GeoJSON).
- Layers: `ne_10m_populated_places` (`sehir.json`, cities with population >= 100,000, national capitals and province/state capitals; 9 Turkish province capitals missing from Natural Earth come from Wikidata, CC0, see `EK_SEHIR` in `scripts/veri-hazirla.mjs`) and `ne_10m_admin_0_countries_tur` (`ulke.json`: country names, label points, 0.5 degree country grid as RLE).
- Point of view: country polygons and country borders use Natural Earth's Turkey point-of-view layer `ne_10m_admin_0_countries_tur`. Compared with the default layer: Cyprus has one line (no UN buffer zone), Western Sahara is part of Morocco, Crimea is part of Ukraine, Kashmir follows the Pakistani claim for most of the area, Somaliland is part of Somalia, the Golan Heights are part of Syria; Kosovo, Northern Cyprus and Taiwan are separate. Some English country names follow that layer (for example "United States", "Republic of Korea").
- Dark data map (`harita.bin` and `kara.bin`, only fetched when `layers.dataMap` is on ; `kara.bin` from zoom 2.4, `harita.bin` from 2.6). All Natural Earth, no OpenStreetMap data:
  - `harita.bin` lines: country borders derived from `ne_10m_admin_0_countries_tur` (every polygon edge that is not coastline; the default `ne_10m_admin_0_countries` is used only to tell coastline from border), `ne_10m_admin_1_states_provinces_lines` (admin-1; `Admin-1 boundary indicator` water lines excluded, countries with very small units dropped), `ne_10m_rivers_lake_centerlines` (rivers), `ne_10m_roads` (motorways and main roads). The district kind is empty.
  - `kara.bin` areas: `ne_10m_land` + `ne_10m_minor_islands` (land; the coastline is drawn from its edges), `ne_10m_glaciated_areas`, `ne_10m_urban_areas`, `ne_10m_lakes`.
  - Processing: Douglas-Peucker simplified (0.015 - 0.03 degrees), quantized, binary `NGB2` (lines) and `NGP1` (areas) formats.
  - Written only by the English run; there is no copy in `tr/`.
- Language: names in this folder are English (`NAME`, `"lang":"en"` in the file). The Turkish variant is in `tr/` (`NAME_TR`, falling back to `NAME`, `"lang":"tr"`).
- Regenerate: `node scripts/veri-hazirla.mjs` (English) or `node scripts/veri-hazirla.mjs --lang tr` (Turkish, written to `tr/`). Raw files are not stored in the repository; they are downloaded from the pinned tag. Coordinates are quantized to 0.01 degrees.
- Sizes (English): `sehir.json` 89,384 bytes, `ulke.json` 42,352 bytes, `harita.bin` 351,575 bytes (275,091 gzip), `kara.bin` 950,042 bytes (556,422 gzip).
