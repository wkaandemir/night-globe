# public/geo/sehir license note

The files in this folder contain information from OpenStreetMap, made available under the Open Database License (ODbL) 1.0.

- Credit: © OpenStreetMap contributors, https://www.openstreetmap.org/copyright
- License: https://opendatacommons.org/licenses/odbl/1-0/
- Source of the cities in Turkey: Geofabrik, `turkey-shortbread-1.0.mbtiles` of 30 December 2026 (vector tiles made from OpenStreetMap), https://download.geofabrik.de/europe/turkey.html
- Source of all other cities: VersaTiles, `osm-vector.20261027.versatiles` (vector tiles made from OpenStreetMap, data of 19 October 2026), https://download.versatiles.org/
- What was done: roads, railways, shores, water and built-up areas around a city were cut out, simplified and written in a small binary format by `scripts/city-streets/build.mjs`. Places for made-up people were chosen on land; they are not real addresses.
- This derived database is offered under the ODbL 1.0 as well. You may use, change and share it if you keep the credit and publish changed versions of the database under the same license.
- The MIT license of the repository covers the code, not these files.
