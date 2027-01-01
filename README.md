# night-globe

https://github.com/user-attachments/assets/a07f63d1-97ca-4ded-9921-22030416c08b

*17 s film with sound, showing the optional light-side rim (`layers.daylight`).*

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

**Browser support:** needs WebGL2 (current Chrome, Edge, Firefox and Safari 15+). The canvas is decorative: it has no keyboard navigation or screen-reader description, so give it a text alternative on your page if it carries information.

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

Open `http://localhost:5199/demo/index.html`. It opens with 3000 random test users (fixed seed) and city names off. Useful query parameters: `?users=<n>` (0 - 10000 random users), `?rotate=0`, `?names=1` (city and country labels), `?people=1` (made-up people grouped by city, same as the **People** button; see [People](#people)), `?map=0` (turn off the dark data map, which the demo enables by default), `?zmax=<n>` (maximum zoom; the demo uses 24 instead of the library default 4.5, so that city streets can be seen), `?pitch=<0..1.2>` (camera tilt when zoomed in; the demo uses 0, top-down), `?land=0` (allow random test users over the sea), `?overlay=1` (sample markers), `?haze=0`, `?glints=0` (turn off the warm haze / star glints), `?patch=0` (disable the near-zoom night patch), `?daylight=1` (rim follows the light), `?el=<deg>` (light elevation), `?frame=hero` (close framing), `?perf=1` (frame-time box), `?quality=low|medium|high`.

**Settings sidebar.** The **Settings** button (top left) opens a sidebar for trying the options without writing code; it starts closed (so it does not cover the map) and remembers your choice when you use the button. On phones, a touch outside the sidebar also closes it; on touch screens every control is at least 44 px. Sections fold open and closed (and remember it), so it fits small screens. It also holds the test-user slider. Everything applies without a page reload: display options, the view and every `geo.mapStyle` field (colors, line strength, the zoom where the map appears, the single-light colors) change at once through the live API. Startup settings that `createEarth` reads only once (layers, night patch, `pitchMax`, `zoomRange`, tilt, light azimuth, label language) build a new globe behind the current one and swap it in at the same view when it is ready, keeping the users. Settings are kept in the URL (the map style as `?ms=<JSON>`), so **Copy link** shares them. **Copy config** gives the matching `createEarth` config to paste into your own code, and **Reset all** goes back to the demo defaults. **Labels** switches city and country names between English and Turkish (`?lang=tr`, which loads `geo/tr/`). `?settings=1` opens the sidebar on load; `?clean=1` hides it with the other panels. The sidebar is a lazy chunk (`demo/settingsPanel.js`) and is not part of the library.

## Look and behavior

- **Night view.** The globe shows its night side; there is no full day mode. City lights are lit only at `setUsers` locations; zero users means a dark night side. NASA base city lights (`layers.cities`) are off by default.
- **User lights.** Each user location draws a light point (up to `users.maxPoints`); brightness and size grow with `log(1 + count)`. A 1024 x 512 mask built from all users decides where city lights glow (`buildUserMask` in `src/users.js`). Dense clusters get star-like glints (disable with `layers: { glints: false }`). `layers: { haze: false }` removes the dim warm haze that the user mask spreads over sea and surroundings; the light points stay.
- **Clouds.** NASA Blue Marble cloud texture. If it fails to load, the globe opens without clouds and `onerror` fires once.
- **Camera tilt** follows zoom: flat at zoom <= 1.3, tilting as you zoom in.
- **Light-side rim.** Off by default (`layers: { daylight: true }`, a lazy chunk). The blue atmosphere rim is bright on the side facing `light` and sinks into the dark on the far side, and a thin sliver of ground along the bright edge is sunlit; the rest of the ground, clouds, city lights and sky do not change. It fades back to the full ring between zoom 2.4 and 2.8. Try it in the demo with `?daylight=1&az=125&frame=hero&lat=22&lon=25` (`frame=hero` lets the globe run past the screen edge). If the chunk fails to load, the globe opens with the full ring and `onerror` fires once.
- **Auto-rotation** (`autoRotate`) runs at full speed up to zoom 1.6, slows down and stops at zoom 2.0.
- **Labels.** Off by default (`layers: { cityNames: true }`). No labels on the full globe (zoom < 1.3); country names appear only for countries that have users, city names only where users are. Names come from Natural Earth (`public/geo/`, English; Turkish in `public/geo/tr/`).
- **Dark data map.** Off by default (`layers: { dataMap: true }`). The space view is unchanged up to zoom 2.4. Between 2.4 and 2.8 the globe crossfades into a flat, near-black map (coastline first, then country borders, then province/state borders and rivers as you zoom in). Independently of the data map, from zoom 2.3 to 2.8 the glow switches to one exact light point per user (every user, not limited by `maxPoints`); this is what you see when zoomed in, with or without the map. Clouds, the night-texture glow, star glints and most of the atmosphere haze fade out. Colors, line strength and the zoom where the map appears are all configurable (`geo.mapStyle`, below).

## Config

```js
createEarth(el, {
  center: { lat: 20, lon: 30 }, tilt: 0, zoom: 1,   // opening view = resetView target
  drag: { mode: 'free', sensitivity: 0.25 },          // 'free' (default) | 'return'; false disables gestures
  zoomRange: [0.5, 4.5],                              // [min, max], 0 < min <= max
  quality: 'auto',                                    // 'auto' | 'high' | 'medium' | 'low'
  zoomFade: true,                                     // fade atmosphere/limb/flare when zoomed in
  autoRotate: { enabled: false, speed: 4, resumeMs: 2000 },
  layers: { cityNames: false, dataMap: false, cities: false, bloom: true, stars: true, clouds: true, haze: true, glints: true, daylight: false },
  users: { gainMax: 0, saturation: 1e7, radiusDeg: 2.5, boostMax: 1.0, maxPoints: 64 },
  geo: { baseUrl: '../geo/', maxLabels: 40, dataMapUrl: '../geo/harita.bin', mapStyle: {} }, // mapStyle: see "Dark data map"
  nightPatch: { minZoom: 3.5 },                       // false disables; see "Night patch"
});
```

`pitchMax` (maximum camera tilt when zoomed in, 0..1.2 radians, default 0.95; 0 keeps the camera top-down) is supported. `offset`, `geoScale`, `light`, `theme`, `renderer`, `scene` and `nightVariant` also exist but are unstable / undocumented; do not rely on them.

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
| `getUserStats()` | `{ lit, glints, precise }`; `precise` is the exact-light layer state (`{points, fade, visible}`), or `null` before it loads. |
| `setGeo({cityNames?, dataMap?, mapStyle?})` / `getGeo()` | Toggle city/country labels and the dark data map, or change `geo.mapStyle` live (`null` = defaults); `getGeo()` returns `{cityNames, dataMap}`. |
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
| `maxPoints` | 64 | integer 1..64 | Maximum glow points in the space view (highest `count` first; the zoomed-in exact lights draw every user). Capped at 64 because the fragment shader loops over every point for every pixel. |

`setUsers` validation: `lat`/`lon` finite, `|lat| <= 90`, `|lon| <= 360`; `count` finite and >= 0. Longitudes wrap to (-180, 180]; duplicates (4 decimals) are merged.

### Labels

```js
const earth = createEarth(el, { layers: { cityNames: true }, geo: { baseUrl: '../geo/', maxLabels: 40 } });
earth.setGeo({ cityNames: false });
```

The label code is a separate lazy chunk (`import('./geo/layer.js')`) and is only fetched when labels are enabled; make sure your bundler emits dynamic imports as separate files. If `sehir.json` or `ulke.json` fails to load, the globe keeps working and `onerror` fires once per file.

### People

Faces grouped by city, small balloons with what they say, and a large balloon for the chosen city or person. This is an optional module (`src/people/`) on top of the public API; `createEarth` does not load it.

```js
const earth = createEarth(el, { zoomRange: [0.5, 10], pitchMax: 0, layers: { dataMap: true } });
await earth.ready;

const { createPeopleMap, loadLand } = await import('./src/people/index.js');
const people = createPeopleMap(earth, el, {
  region: { south: 35.8, north: 42.2, west: 25.6, east: 45 },
  cities: [{
    name: 'Ankara', lat: 39.93, lon: 32.86,
    people: [
      { id: 'p1', name: 'Ada Kaya', photo: '/ada.jpg', about: 'Potter', says: 'Coffee on Sunday?' },
      { id: 'p2', name: 'Can Demir' }, // no photo: initials
    ],
  }],
  actions: (person) => [{ label: 'Say hello', main: true, onClick: () => console.log(person.id) }],
  onChange: ({ level, city, person }) => {},
});
people.openCountry('Ankara');
loadLand('/geo/kara.bin').then(people.setLand); // nobody sits in the sea

// later
people.destroy(); // before earth.dispose()
```

There are three levels, and zooming or tapping moves between them:

- `world`: the plain globe. `setUsers` is yours to call if the lights should show the same people.
- `country`: one group of faces with a name and a number per city, in the frame of `region`.
- `city`: everybody in the city has a seat around it. The seats are spread for the eye and say nothing about where somebody lives.

The globe needs a `zoomRange` that goes up to 8 or more (10 is good), `geoScale: 1`, no `offset`, `pitchMax: 0` and `drag.mode: 'free'`. A zoom range, scale or offset that does not fit throws a `RangeError`. The tilt cannot be checked: with another `pitchMax` the faces slide away from their places as you come closer. Turn the globe's own `cityNames` off, because this layer writes the names of its cities.

| Option | Description |
|---|---|
| `cities` | `[{key?, name, lat, lon, people: [{id, name, photo?, initials?, about?, says?, me?}]}]`. `key` defaults to the name. Give every person an id that is unique across all cities. |
| `region` | `{south, north, west, east}` of the country level. Without it, the area around the chosen city. |
| `actions(person, city)` | Buttons in the balloon of a person: `[{label, main?, onClick}]`. |
| `labels`, `locale` | `{you, seePeople}` texts, and how numbers are written. |
| `insets` | `{country, city}`, each `{top, bottom, left, right}` in px, all optional: room for the bars of your page. The chosen city or person stands between them; other faces pass behind them. |
| `home(size)`, `spin` | View of the world level, and whether the globe turns there: `true`, `false` or a function. Without `spin`, the globe's own `autoRotate` decides. |
| `onLand`, `loadPhoto`, `reducedMotion`, `onChange` | Land test, photo loader (`url => Promise<url>`), motion override, and a call for every new level, city or person. |

It returns `level()`, `setCities()`, `openWorld()`, `openCountry(key?)`, `openCity(key)`, `selectPerson(id)`, `setInsets()`, `setLand()`, `setPaused()` and `destroy()`. `destroy()` takes everything off the page and gives the globe its own rotation back; calls after it do nothing. Faces are drawn on a canvas in the font of the element; the large balloon is ordinary HTML with real buttons.

### City streets

Roads, shores and water of a city when the globe comes close. This is an optional module (`src/streets/`) on top of the public API; `createEarth` does not load it. The demo shows them wherever you zoom into a city, with **People** open or not. There are files for 2,996 cities of the world, among them every province of Turkey (the list is in `scripts/city-streets/cities.json`). Everywhere else the globe stays as it is.

```js
const earth = createEarth(el, { zoomRange: [0.5, 24], layers: { dataMap: true } });
await earth.ready;

const { createCityStreets } = await import('./src/streets/index.js');
const streets = createCityStreets(earth, { url: '/geo/sehir/v1/' }); // folder from public/, with the slash

streets.setDensity('simple'); // main roads alone; 'dense' brings the side streets back
streets.destroy(); // before earth.dispose()
```

- **Dense or simple.** `density: 'dense'` (default) draws side streets as well, `density: 'simple'` shores and main roads alone. `setDensity()` changes it at once, without another download. In the demo: **Settings > Display > City streets**, or `?streets=simple`.
- **What is drawn.** The map is our own drawing: a small neural network finds the roads in satellite pictures (15 m per pixel) and a script turns them into lines. Large roads are mostly right, but some are missing, end early or are a little off. Many of the side streets are **not real**: where the picture is not sharp enough, lines that follow the direction of the blocks fill the quarter. Do not use it to find your way.
- **Zoom.** Files are requested from zoom 6; the streets fade in between 7.5 and 10.5, side streets up to 15. 24 shows a whole large city.
- **Size.** One file per city, at most 160 KB gzipped, loaded only when the globe is there. The code is about 7 KB gzipped, the list of cities at most 100 KB.
- **Options.** `onCity(slug)` is called when a city file is there, `onError(error)` when one did not load. The globe needs `geoScale: 1`; another scale throws a `RangeError`.
- **Returns.** `onLand({lat, lon})` (`true`, `false`, or `undefined` where no loaded file knows), `setDensity()`, `stats()` and `destroy()`.
- **More cities.** See `scripts/city-streets/README.md`.

### Dark data map

```js
const earth = createEarth(el, { layers: { dataMap: true } });
earth.setGeo({ dataMap: false });
```

- **Zoom.** Below zoom 2.4 nothing is drawn and the space view is unchanged. From 2.4 to 2.8 the map crossfades in (smoothstep). Lines appear in steps: coastline 2.6-3.0, country borders 2.8-3.2, province/state borders 3.0-3.4, major rivers and motorways 3.0-3.6. Minor rivers and small lakes (4.5-6) and main roads (5-6.5) only appear if you raise `zoomRange` above the default maximum of 4.5; their data is part of `harita.bin` either way.
- **Loading.** The code is a second lazy chunk (`import('./geo/datamap.js')`, about 7 KB gzip), loaded only when `dataMap` is on. Its data is requested once, only when the option is on: `kara.bin` from zoom 2.4 and `harita.bin` from zoom 2.6. Sizes: `harita.bin` (352 KB, 275 KB gzip; borders, rivers, roads) and `kara.bin` (950 KB, 556 KB gzip; land, glaciers, urban areas, lakes). With the option off nothing is downloaded or drawn.
- **Data and license.** All map data is Natural Earth (public domain), prepared by `scripts/veri-hazirla.mjs`. No OpenStreetMap, no tiles, no API key. Country polygons and borders use Natural Earth's Turkey point-of-view layer (`ne_10m_admin_0_countries_tur`); `public/geo/LISANS.md` lists the layers and what differs from the default view.
- **Location.** The default is `geo/harita.bin` (and `geo/kara.bin` next to it) next to the textures folder, independent of `geo.baseUrl`, so `geo/tr/` needs no copy. Override it with `geo: { dataMapUrl }`.

- **Rendering.** The map is one extra sphere mesh that reuses the earth geometry and texture uniforms. All border lines are one indexed line geometry (a single draw call), province lines are solid (the shader still supports a dash pattern). User dots and markers stay on top. While the map is fully faded out, both objects are hidden.
- **Errors.** A load error fires `onerror` once; the dark base map still shows without lines. Turning the option off and on again retries `harita.bin`; a failed `kara.bin` is not retried until the page reloads.

#### Customizing the look: `geo.mapStyle`

Every field is optional; anything you leave out keeps the default. Invalid values (bad color, unknown key, zoom outside 1..6) are reported through `onerror`. A bad map field keeps the map off; a bad `lights` or `zoom` value keeps the space-view glow instead of the exact lights (you may get one report from each layer). Map colors are only checked when `dataMap` is on. The coast color is also used for lake shores, at half the alpha. If you set `dataMapUrl`, put `kara.bin` in the same folder.

```js
createEarth(el, {
  layers: { dataMap: true },
  geo: {
    mapStyle: {
      zoom: 3.2,                       // zoom where the map is fully on (default 2.8); every transition shifts with it
      land: '#111215', sea: '#030304', // ground colors
      coast: ['#2c2f35', 1],           // lines: '#rrggbb' or ['#rrggbb', alpha 0..1]
      country: ['#3f434a', 0.85],
      province: '#202226',             // province / state (admin-1)
      river: '#060708', motorway: '#25282d', road: '#1c1e22',
      urban: '#17191d', glacier: '#16171b', lake: '#030304', // areas; lake defaults to sea
      lights: { core: '#f4e6c8', edge: '#e6b874', halo: '#b88446' }, // exact per-user light when zoomed in
    },
  },
});
```

Dark and muted colors (like the defaults) are shown as written: the renderer compensates for its tone mapping. Very bright or saturated colors cannot be reached exactly and come out paler (for example `#00ff00` shows as about `#93e459`); with bloom on, very bright light colors may also glow.

To change the style after start, call `earth.setGeo({ mapStyle: {...} })`. It replaces the whole style (fields you leave out go back to the defaults; `null` restores all of them) and redraws without reloading data. The style is checked first and applied a moment later (the call returns at once): an invalid style is reported through `onerror` and nothing changes, even before the map has loaded. To check it, the first such call loads the map and exact-light code chunks (not the map data), even if the data map is off.

#### Changing the data

The map files are generated, not hand-made. Edit the `AYAR.harita` layers in `scripts/veri-hazirla.mjs` and run it again to rebuild `public/geo/harita.bin` and `kara.bin`:

- Each line type has a Natural Earth source and a simplification tolerance (`tol`). Set `kaynak: null` to drop a type (district borders are off this way).
- `seyrek` drops province/state borders in countries whose units are too small to read at this scale (for example North Macedonia or Slovenia). Lower it to keep more countries, raise it to drop more. The script logs which countries were dropped.
- `atla` drops province/state borders for listed countries outright (Cyprus: only the south has them in Natural Earth). `birlestir` on the country layer merges units into one country so no border is drawn between them (the UK bases and the UN buffer zone on Cyprus are merged into Cyprus; the Northern Cyprus border stays). The country-name layer has the same option, so the bases don't get their own label.
- `AD_DUZELT` fixes outdated or odd names (key `ADM0_A3:NAME`, per language; `null` drops a point). `EK_SEHIR` adds province capitals missing from Natural Earth (from Wikidata, CC0).
- The coastline in `kara.bin` uses `tol: 0.02` (about 2 km). Finer costs size: 0.01 is +36% (538 -> 733 KB gzip), 0.005 is +86% (999 KB gzip).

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
- City streets: our own drawing, made from Landsat 8 pictures of the U.S. Geological Survey (free of restrictions).

NASA imagery is in the public domain in the United States; no NASA endorsement is implied. Details, URLs, and processing notes are in [ASSETS.md](ASSETS.md).

## License

Code is MIT licensed (see [LICENSE](LICENSE)). MIT does not cover the NASA and Natural Earth assets in `public/textures/` and `public/geo/`; they come with their own terms, see [ASSETS.md](ASSETS.md). The city street files in `public/geo/sehir/` are our own work and MIT licensed like the code.
