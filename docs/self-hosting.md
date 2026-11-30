# Self-hosting the night tiles

By default the near-zoom night patch streams tiles from NASA GIBS. GIBS has no SLA, and every request comes from the end user's browser. If you want your own source, mirror the tiles to static hosting (a CDN or object storage) and point the library at it:

```js
createEarth(el, {
  nightPatch: { urlTemplate: 'https://cdn.example.com/night/v1/{z}/{row}/{col}.webp' },
});
```

1. **Mirror.** `python scripts/gece-karo-ayna.py --lon 25 45 --lat 35 43 --levels 4 7 --out out/gece-karo --max-requests 4000` (Python 3 + Pillow). `--max-requests` is a mandatory hard cap; the run is resumable; tiles with no light are not written; `--dry-run` only counts tiles.
2. **Upload** the folder with the same `{z}/{row}/{col}.webp` layout. Serve it with CORS `GET` for your origin and `Cache-Control: public, max-age=31536000, immutable`.
3. **Optional existence manifest.** `python scripts/gece-karo-manifest.py` reads the mirror and writes `manifest.bin` (a small bit array, magic `GKM1`). Upload it next to the tiles root. The client fetches it once and never requests tiles it lists as missing, so the console shows no 404s. If the manifest is missing or corrupt the client silently falls back to requesting every tile.

## Behavior with a custom `urlTemplate`

- `missingIsBlack` defaults to `true`: HTTP 404 means "no light here" and is drawn black, not reported as an error. With the GIBS default it is `false` (GIBS answers 200 for every tile, so a 404 is a real error).
- `manifestUrl` defaults to `manifest.bin` at the part of the template before `{z}`. Pass `manifestUrl: false` to disable it, or set either option explicitly.
- If 32 tiles in a row return 404 with no success while `missingIsBlack` is on, `onerror` warns once that the template may be wrong.

## Limits

At most 2000 tile requests per session (`sessionLimit`, hard stop), 6 concurrent requests, 64 decoded tiles in memory. Failed tiles stay on the 8k texture; `onerror` fires at most once. `nightPatch: false` turns the patch off completely (no request to GIBS or anywhere else).
