# night-globe

![night-globe: the night side of the Earth slowly rotating, then zooming into glowing city lights (animated WebP, static fallback: docs/hero.png)](docs/hero.webp)

> **Showcase project:** not published to npm, no support guarantees.
>
> Live demo: https://wkaandemir.github.io/night-globe/

A three.js Earth globe with a single, fixed look: the night side of the planet. City lights appear only where you place users, with a thin atmosphere, real NASA clouds, optional city and country labels, and a near-zoom night-light patch streamed from NASA GIBS.

One container, one function: `createEarth(el, config, opts)`.

## Run locally

This package is **not on npm**. Clone the repository and install its dev dependencies (three.js, Vite):

```
git clone https://github.com/wkaandemir/night-globe.git
cd night-globe
npm install
npm run dev   # then open http://localhost:5199/demo/index.html
```

`three` (tested with `~0.170.0`) is a peer dependency and the only runtime dependency. The package is not published to npm; import `src/createEarth.js` directly or copy `src/` and `public/` into your project.

**First load:** about 3.3 MB of textures on desktop (8k night map) or about 2.3 MB on mobile (2k night map, used for containers narrower than 768 px or GPUs without 8192 px textures), plus about 150 KB of gzipped JavaScript in the demo build. Near-zoom night tiles and labels load later, only on demand.

## Quick start

```js
import { createEarth } from './src/createEarth.js';

const el = document.getElementById('globe');
const earth = createEarth(el, {
  zoomRange: [0.5, 4.5],
}, { assetBase: '/textures/' }); // folder that holds the files from public/textures

await earth.ready;

earth.setUsers([
  { lat: 41.01, lon: 28.98, count: 120000 },
  { lat: 48.86, lon: 2.35, count: 8000, name: 'Paris' },
]);
earth.flyTo({ lat: 41, lon: 29, zoom: 3 });

// in a scrolling page, let the wheel scroll the page instead of zooming:
// createEarth(el, { drag: { mode: 'return' } }, { assetBase: '/textures/' });

// later
earth.dispose();
```

Serve `public/textures/` at `assetBase` and `public/geo/` next to it (`textures/` -> `geo/`, `../textures/` -> `../geo/`), or pass `geo: { baseUrl: 'https://.../geo/' }`. Place names are English by default; for Turkish names use `geo: { baseUrl: '../geo/tr/' }`.

## Demo

```
npx vite
```

Open `http://localhost:5199/demo/index.html`. It opens with 3000 random test users (fixed seed) and city names off. Useful query parameters: `?users=<n>` (0 - 10000 random users), `?rotate=0`, `?names=1` (city and country labels), `?map=1` (dark data map when zoomed in), `?overlay=1` (sample markers), `?haze=0`, `?glints=0` (turn off the warm haze / star glints), `?patch=0` (disable the near-zoom night patch), `?perf=1` (frame-time box), `?quality=low|medium|high`.

## Look and behavior

- **Night view only.** There is no day mode. City lights are lit only at `setUsers` locations; zero users means a dark night side. NASA base city lights (`layers.cities`) are off by default.
- **User lights.** Each user location draws a light point; brightness and size grow with `log(1 + count)`. A 1024 x 512 mask built from all users decides where city lights glow (`buildUserMask` in `src/users.js`). Dense clusters get star-like glints (disable with `layers: { glints: false }`). `layers: { haze: false }` removes the dim warm haze that the user mask spreads over sea and surroundings; the light points stay.
- **Clouds.** NASA Blue Marble cloud texture. If it fails to load, the globe opens without clouds and `onerror` fires once.
- **Camera tilt** follows zoom: flat at zoom <= 1.3, tilting as you zoom in.
- **Labels.** Off by default (`layers: { cityNames: true }`). No labels on the full globe (zoom < 1.3); country names appear only for countries that have users, city names only where users are. Names come from Natural Earth (`public/geo/`, English; Turkish in `public/geo/tr/`).
- **Dark data map.** Off by default (`layers: { dataMap: true }`). The space view is unchanged up to zoom 2.8. Between 2.8 and 3.4 the globe crossfades into a flat dark map, which stays through the tiled maximum of 4.5. The map has near-black land, darker sea, a thin grey coastline, gold country borders and dashed province/state (admin-1) borders, with city lights as warm dots on top. Clouds, the night-texture glow, star glints and most of the atmosphere haze are covered or faded out.

## Config

```js
createEarth(el, {
  center: { lat: 20, lon: 30 }, tilt: 0, zoom: 1,   // opening view = resetView target
  drag: { mode: 'free', sensitivity: 0.25 },          // 'free' (default) | 'return'; false disables gestures
  zoomRange: [0.5, 4.5],                              // [min, max], 0 < min <= max
  quality: 'auto',                                    // 'auto' | 'high' | 'medium' | 'low'
  zoomFade: true,                                     // fade atmosphere/limb/flare when zoomed in
  autoRotate: { enabled: false, speed: 4, resumeMs: 2000 },
  layers: { cityNames: false, dataMap: false, cities: false, bloom: true, stars: true, clouds: true, haze: true, glints: true },
  users: { gainMax: 0, saturation: 1e7, radiusDeg: 2.5, boostMax: 1.0, maxPoints: 64 },
  geo: { baseUrl: '../geo/', maxLabels: 40, dataMapUrl: '../geo/harita.bin' },
  nightPatch: { minZoom: 3.5 },                       // false disables; see "Night patch"
});
```

`offset`, `geoScale`, `light`, `theme`, `renderer`, `scene` and `nightVariant` also exist but are unstable / undocumented; do not rely on them.

Invalid values throw `TypeError` / `RangeError` before the renderer is created (except `geo`, which reports through `onerror`). Unknown keys are ignored.

- `drag.mode: 'free'`: persistent navigation, wheel and pinch zoom, double-click to fly. `'return'`: snaps back to the opening view on release, wheel/pinch ignored, vertical page scroll passes through.
- With `free` mode the canvas uses `touch-action: none`: vertical page scrolling is disabled on the canvas, and the wheel does not scroll the page. Leave scrollable space outside the globe, or use `drag: { mode: 'return' }`.
- `zoomRange`: zoom is the ratio of the globe's visible radius to half the viewport height. Out-of-range values are clamped.
- `quality: 'auto'` starts at high and steps down (never up) when the median frame time stays above 24 ms for two consecutive 30-frame windows.

## API

| Call | Description |
|---|---|
| `ready` | Promise that resolves when textures are loaded. |
| `getView()` / `setView(partial)` | Current `{lat, lon, zoom}`; set any subset (lat clamped to +-85, zoom to `zoomRange`). |
| `flyTo({lat, lon, zoom}, ms = 1200)` | Smooth flight; `Promise<boolean>` (`false` if interrupted). |
| `resetView(ms)` | Fly back to the configured opening view. |
| `dragPose()` | Deviation from the opening view `{yaw, pitch}` in degrees. |
| `setUsers(points)` / `getUsers()` | `points = [{lat, lon, count, name?}]`. Atomic: invalid input throws and keeps the previous state. `getUsers()` returns `{points, total, dots}`. |
| `getUserStats()` | `{ lit, glints }`. |
| `setGeo({cityNames?, dataMap?})` / `getGeo()` | Toggle city/country labels and the dark data map; `getGeo()` returns `{cityNames, dataMap}`. |
| `addMarker` / `removeMarker` / `markerScreen` | Overlay markers (see `src/overlay.js`). |
| `setAutoRotate({enabled?, speed?})` / `getAutoRotate()` | Automatic rotation (off by default; respects `prefers-reduced-motion`). |
| `setQuality(q)` / `getQuality()` | Manual quality tier or `'auto'`. |
| `getPatchStats()` | Night patch state, or `null` while the patch is not loaded. |
| `onerror` | Assign `(err) => ...`; defaults to `console.warn('[night-globe]', err)`. |
| `render()` / `resize()` / `dispose()` | Manual render, resize, and cleanup. After `dispose()` every call is a safe no-op. |

Navigation gestures: drag rotates (slower when zoomed in), wheel zooms, two-finger pinch zooms, double click/tap flies to the point.

### `users`

| Field | Default | Range | Meaning |
|---|---|---|---|
| `gainMax` | 0 | >= 0, finite | Global brightness gain `1 + gainMax * w(total)`. |
| `saturation` | 1e7 | > 1, finite | Count at which the log weight reaches 1. |
| `radiusDeg` | 2.5 | (0, 30] | Radius of the local glow in degrees. |
| `boostMax` | 1.0 | >= 0, finite | Extra multiplier at the center of a fully weighted point. |
| `maxPoints` | 64 | integer 1..64 | Maximum drawn light points (highest `count` first). Capped at 64 because the fragment shader loops over every point for every pixel. |

`setUsers` validation: `lat`/`lon` finite, `|lat| <= 90`, `|lon| <= 360`; `count` finite and >= 0. Longitudes wrap to (-180, 180]; duplicates (4 decimals) are merged.

### Labels

```js
const earth = createEarth(el, { layers: { cityNames: true }, geo: { baseUrl: '../geo/', maxLabels: 40 } });
earth.setGeo({ cityNames: false });
```

The label code is a separate lazy chunk (`import('./geo/layer.js')`) and is only fetched when labels are enabled; make sure your bundler emits dynamic imports as separate files. If `sehir.json` or `ulke.json` fails to load, the globe keeps working and `onerror` fires once per file.

### Dark data map

```js
const earth = createEarth(el, { layers: { dataMap: true } });
earth.setGeo({ dataMap: false });
```

- **Zoom.** Below zoom 2.8 nothing is drawn and the space view is unchanged. From 2.8 to 3.4 the map crossfades in (smoothstep), and it stays fully on up to 4.5.
- **Loading.** The code is a second lazy chunk (`import('./geo/datamap.js')`, about 3.8 KB gzip), loaded only when `dataMap` is on. Its line data, `harita.bin` (164 KB, 122 KB gzip; country and province borders), is requested once, only when the option is on and the zoom reaches 2.4. With the option off nothing is downloaded or drawn.
- **Land, sea and coastline.** These come from the blue-marble day texture the globe already loads (the same ocean mask the earth shader uses), so they add no download. City lights come from the night texture times the user mask, the same as on the globe.
- **Location.** The default is `geo/harita.bin` next to the textures folder, independent of `geo.baseUrl`, so `geo/tr/` needs no copy. Override it with `geo: { dataMapUrl }`.
- **Rendering.** The map is one extra sphere mesh that reuses the earth geometry and texture uniforms. All border lines are one indexed line geometry (a single draw call), and the province dash is computed in the shader. User dots and markers stay on top. While the map is fully faded out, both objects are hidden.
- **Errors.** A load error fires `onerror` once; the dark base map still shows without lines. Turning the option off and on again retries.

## Night patch (near-zoom detail)

Above zoom 3.5 the globe streams real 500 m night-light tiles around the view center and blends them over the 8k night texture. At zoom <= 3.5 there is no network request and the patch code is not loaded.

- Default source: NASA GIBS Black Marble (VIIRS), `GIBS_URL_TEMPLATE` in `src/nightPatch.js` (EPSG:4326, 512 px tiles, levels 4-7). No account or key needed.
- Limits: at most 2000 tile requests per session (`sessionLimit`, hard stop), 6 concurrent requests, 64 decoded tiles in memory. Failed tiles stay on the 8k texture; `onerror` fires at most once.
- **Privacy:** tile requests go from the end user's browser straight to NASA GIBS, so the user's IP address is sent to a third party. `nightPatch: false` turns this off completely.
- `nightPatch: false` disables the patch. `getPatchStats()` returns `{level, tiles, requests, inflight, queued, failed, black, skipped, manifest, shown, limitHit}`.

### Your own tile host

GIBS has no SLA. To serve the tiles from your own static hosting, see [docs/self-hosting.md](docs/self-hosting.md).

## Development

```
npm run dev        # vite dev server on port 5199
npm run dev:lan    # same, on 0.0.0.0:5200 (test on a phone)
npm run test:unit  # vitest
npm run build      # vite build + gzip size gate (limit 150 KB)
npm test           # unit tests + headless browser probe (Playwright)
```

The probe (`scripts/probe.mjs`) needs Playwright's browser (`npx playwright install chromium`).

## Data sources and credits

- Day/relief texture: NASA Earth Observatory, Blue Marble Next Generation (topography and bathymetry, October 2004).
- Night texture: NASA Earth Observatory / Goddard Space Flight Center, Black Marble 2016 (Miguel Roman, NASA/GSFC; Joshua Stevens, SSAI; Suomi NPP VIIRS data). Resized.
- Clouds: NASA Earth Observatory, Blue Marble `cloud_combined_2048`.
- Near-zoom night tiles: NASA GIBS (Global Imagery Browse Services), part of NASA's Earth Science Data and Information System (ESDIS).
- Place names and country grid: Natural Earth v5.1.2 (public domain).

NASA imagery is in the public domain in the United States; no NASA endorsement is implied. Details, URLs, and processing notes are in [ASSETS.md](ASSETS.md).

## License

Code is MIT licensed (see [LICENSE](LICENSE)). MIT does not cover the NASA and Natural Earth assets in `public/textures/` and `public/geo/`; they come with their own terms, see [ASSETS.md](ASSETS.md).
