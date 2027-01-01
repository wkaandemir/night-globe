# Changelog

Unreleased changes on top of the last commit. The project is not published to npm; there are no version tags yet.

## Unreleased

### Added
- City streets (`src/streets/`, optional, not loaded by `createEarth`): roads, shores and water of a city when the globe comes close. Our own drawing from satellite pictures; many side streets are made up. `density: 'dense'` or `'simple'`, `setDensity()`. Demo: zoom into a city (maximum zoom 24, was 10); **Settings > Display > City streets** or `?streets=simple`. The root address of the demo site keeps the settings of the address.
- People on the globe (`src/people/`, optional, not loaded by `createEarth`): faces grouped by city, small balloons with what they say, and a large balloon with buttons for the chosen city or person. Three levels (world, region, city) that follow zoom and tap. Demo: the **People** button or `?people=1`, with made-up people.
- `layers.daylight` (off by default, lazy chunk `src/daylight.js`): the blue atmosphere rim follows the light instead of circling the whole globe, with a thin sunlit sliver of ground along the bright edge; the rest of the ground, clouds and city lights keep the night look. Demo: `?daylight=1`, `?frame=hero`.
- Auto-rotation now keeps full speed up to zoom 1.6 and stops at 2.0 (was 1.0 and 1.4), so a close framing also turns.
- Cyprus on the dark map: no more tangle of lines. The UK bases (Akrotiri, Dhekelia) and the UN buffer zone are merged into Cyprus, so only the Northern Cyprus border remains; the one-sided province lines of the south and the unrecognized admin-1 lines are dropped (`birlestir`, `atla` in `scripts/veri-hazirla.mjs`).
- City names: every province/state (admin-1) capital is now in the city list regardless of population (3115 -> 4169 cities; Girne, Gazimağusa, Çanakkale, Mardin and others were missing, so users there got the name of the nearest big city). Small capitals stay in the lowest tier and only show when zoomed in.
- City names: outdated Natural Earth names fixed (Icel -> Mersin, Afyon -> Afyonkarahisar, Elâzığ -> Elazığ, Corum -> Çorum, Lemosos -> Limassol, Larnaka -> Larnaca, Ṭarābulus -> Tripoli; Turkish Haseke, İdlib, and the official Turkish abbreviations GKRY and KKTC for the two parts of Cyprus, as the full names ran into neighbouring countries; English Nabatieh, Quneitra, Mansoura; Romanian letters in Turkish names written with the Turkish alphabet: ș as ş, ț as t, ă as a, e.g. Bükreş, Galati, Braila); the duplicate Sakarya/Adapazarı point removed (`AD_DUZELT` in `scripts/veri-hazirla.mjs`).
- City names: 9 Turkish province capitals that are not in Natural Earth at all (Aksaray, Ardahan, Bartın, Bayburt, Düzce, Iğdır, Osmaniye, Şırnak, Yalova) added from Wikidata (CC0) (`EK_SEHIR` in `scripts/veri-hazirla.mjs`; 4178 cities).
- Country names on Cyprus: the UK base areas no longer get their own label (Dhekelia, Akrotiri); their grid cells belong to Cyprus (`birlestir` on the country-name layer).
- `setGeo({ mapStyle })`: change the dark map and single-light style live, without reloading data; the style is fully checked first (also before the map has loaded), then applied; an invalid style goes to `onerror` and nothing changes.
- Demo settings sidebar (`demo/settingsPanel.js`, lazy chunk) with foldable sections: live controls and live `geo.mapStyle` editor; startup options rebuild the globe in the background and swap it in at the same view (no page reload); label language English/Turkish (`?lang=tr`); settings kept in the URL (`?ms=<JSON>`); copyable `createEarth` config and link.
- Dark data map ground: `kara.bin` (land, glaciers, urban areas, lakes as triangles); the coastline is computed from it in the browser.
- More line kinds in `harita.bin`: major and minor rivers, motorways, main roads.
- Exact per-user lights when zoomed in (zoom 2.3 to 2.8): every user becomes one light point (`src/precise.js`, lazy chunk). `getUserStats().precise` reports its state.
- `geo.mapStyle` option: map colors, line strength, the zoom where the map appears, and the exact-light colors.
- `pitchMax` option (maximum camera tilt when zoomed in).
- Tone-mapping compensation (`src/aces.js`) so dark map colors show as written.

### Changed
- Labels (design round 5): a user whose own country-grid cell is empty now gets the nearest filled cell, not the first one found (users in southern Cyprus were labelled Northern Cyprus); country names are centred on their point instead of starting to its right; when user counts are close, bigger cities win the label spot (`TIER_W` in `src/geo/labels.js`; Istanbul no longer loses to Zonguldak); neutral grey label colors to match the neutral map, with a lighter tone and a wider shadow on country names so they read inside light clusters. Country grid (`ulke.json`): a coastal cell whose centre is at sea now takes the country that covers most of its quarter points, so coastal cities such as Larnaca find their own country (the grid is still 0.5 degrees, so points right on a border can land in the neighbour).
- Zoom transition: the blurry night-texture glow fades out in the first half of the exact-light crossfade, so it no longer overlaps the sharp per-user points.
- Labels whose name box would run past the screen edge are skipped instead of drawn cut off.
- Demo: the settings sidebar starts closed (it covered about a fifth of the map), has an opaque header so scrolled content no longer shows behind the Close button, is fully opaque, shows hex values next to color boxes (as a tooltip on line rows, so their names are not cut), dims the speed slider while auto-rotate is off, and always writes view numbers with a decimal point. The bottom hint has a backdrop and uses touch wording on touch screens.
- Demo: the settings sidebar stays closed for returning visitors until they open it with the button (new storage key `ng-settings-open-2`); on phones a touch outside closes it without moving the globe; touch controls are at least 44 px; the closed sidebar is `inert`, so Tab skips it; the Settings and Reset buttons have a darker background; the `?perf=1` box stays visible while the sidebar is open on phones.
- Map palette is neutral near-black; border lines are fainter.
- The map appears later: crossfade at zoom 2.4 to 2.8 (was 2.8 to 3.4).
- Country polygons and borders follow Natural Earth's Turkey point of view (`ne_10m_admin_0_countries_tur`, 10m instead of 50m for `ulke.json`). Some English country names change with it (for example "United States").
- Province/state borders are dropped in countries whose units are too small to read at this scale (`seyrek` in `scripts/veri-hazirla.mjs`).
- The near-zoom night patch no longer downloads tiles while the exact-light mode hides it.

### Removed
- District borders (they cluttered the map). All map data is now Natural Earth only.

### Fixed
- Limits on outside data, against inputs that freeze the tab or allocate huge buffers: the user light mask has a total work limit (very large `count` values no longer make every point scan the whole grid; ordinary data draws exactly as before); `kara.bin` / `harita.bin` counters are checked against the file size and coordinates against their valid range, with a triangle limit when long edges are split; the `ulke.json` grid is limited to 2880 x 1440 cells (its `grid` and `rle` values are not range-checked yet, so load it only from a source you trust).
- Demo: the unused `?wurl=` test parameter is removed (a crafted link could make the page request an image from any address).
- Demo: the `?perf=1` frame-time box is visible again (the settings panel hid it with the old panel stack); it now sits at the top right.
- User lights no longer disappear when the exact-light layer fails to load or gets an invalid color.
- The exact-light layer reuses its GPU buffer instead of allocating a new one on every `setUsers`.
