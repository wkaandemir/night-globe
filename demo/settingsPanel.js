// Demo ayar kenar cubugu (sol). Tembel parca: index.html import() ile yukler, cekirdek gzip'e girmez.
// Sayfa hic yenilenmez:
//  - canli: API ile aninda (otomatik donus, kalite, sehir adlari, karanlik harita, harita stili = setGeo({mapStyle}), gorunum)
//  - acilis ayarlari (katmanlar, gece yamasi, egim, zoom tavani, tilt, isik): createEarth yalniz bir kez okur. Degisince
//    yeni kure ayni yerde ARKADA kurulur; hazir olunca ustteki eskisiyle yer degistirir (kararma yok), gorunum korunur.
// Her degisiklik adres cubuguna da yazilir (history.replaceState): yenileyince ya da baglanti paylasilinca ayni ayarlar gelir.
// Harita stili ?ms=<JSON> (index.html cfg.geo.mapStyle'a koyar). Yalniz varsayilandan farkli alanlar yazilir.
import { createEarth } from '../src/createEarth.js';
import { DEFAULTS } from '../src/math.js';
import { MAP_STYLE, MAP_FULL_ZOOM } from '../src/geo/datamap.js';
import { PRECISE_COLOR } from '../src/precise.js';
import { showStreets } from './cityStreets.js';

// Eski anahtar (ng-settings-open) okunmaz: her acilista yaziliyordu, eski ziyaretcide panel hep acik geliyordu.
const OPEN_KEY = 'ng-settings-open-2';
const LAYERS = ['stars', 'clouds', 'cities', 'bloom', 'haze', 'glints', 'daylight'];
// Harita stili alanlari: [anahtar, etiket, varsayilan renk, varsayilan alfa (cizgi) | null (dolgu)]
const L = MAP_STYLE.lines, A = MAP_STYLE.areas;
const FILLS = [
  ['land', 'Land', MAP_STYLE.land], ['sea', 'Sea', MAP_STYLE.sea], ['lake', 'Lakes', MAP_STYLE.sea],
  ['urban', 'Urban', A[2]], ['glacier', 'Glaciers', A[1]],
];
const LINES = [
  ['coast', 'Coastline', ...L[0]], ['country', 'Countries', ...L[1]], ['province', 'Provinces', ...L[2]],
  ['river', 'Rivers', ...L[4]], ['motorway', 'Motorways', ...L[5]], ['road', 'Main roads', ...L[6]],
];
const LIGHTS = [['core', 'Core'], ['edge', 'Edge'], ['halo', 'Halo']];
// Demo varsayilanlari (index.html ile ayni; parametre yoksa bunlar gecerli)
const DEMO = { pitch: 0, zmax: 24, tilt: -8, az: -8, spin: 4 };

const CSS = `
#ng-set-btn { position: fixed; left: 12px; top: 12px; z-index: 11; font: 13px/1.3 system-ui, sans-serif;
  color: rgba(255,240,220,.9); background: rgba(0,0,0,.85); border: 1px solid rgba(255,240,220,.35);
  border-radius: 6px; padding: 6px 12px; cursor: pointer; }
#ng-set-btn:hover { background: rgba(48,44,40,.92); }
#ng-set { position: fixed; left: 0; top: 0; bottom: 0; z-index: 10; width: min(300px, 100vw); box-sizing: border-box;
  overflow-y: auto; overscroll-behavior: contain; padding: 0 12px 14px; background: #08080a;
  border-right: 1px solid rgba(255,240,220,.18); font: 12px/1.3 system-ui, sans-serif; color: rgba(255,240,220,.88);
  transform: translateX(-100%); transition: transform .2s ease; scrollbar-width: thin; }
#ng-set.open { transform: none; }
#ng-set-st { position: fixed; left: 84px; top: 18px; z-index: 11; font: 11px system-ui, sans-serif; color: #cdcfd3; }
#ng-set .head { position: sticky; top: 0; z-index: 1; height: 46px; margin: 0 -12px; background: #08080a;
  border-bottom: 1px solid rgba(255,240,220,.1); }
#ng-set details { border-top: 1px solid rgba(255,240,220,.1); padding: 2px 0 6px; }
#ng-set summary { cursor: pointer; list-style: none; padding: 7px 0 5px; font-size: 11px; font-weight: 600;
  letter-spacing: .08em; text-transform: uppercase; color: rgba(255,240,220,.7); display: flex; justify-content: space-between; }
#ng-set summary::-webkit-details-marker { display: none; }
#ng-set summary::after { content: '+'; opacity: .6; }
#ng-set details[open] > summary::after { content: '\\2212'; }
#ng-set .row { display: flex; align-items: center; gap: 6px; margin: 3px 0; min-height: 22px; }
#ng-set .row > span { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#ng-set .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0 10px; }
#ng-set .grid3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 0 8px; }
#ng-set label.cb { display: flex; align-items: center; gap: 5px; cursor: pointer; margin: 2px 0; }
#ng-set input[type=range] { width: 110px; margin: 0; }
#ng-set .off { opacity: .45; }
#ng-set .row.ln input[type=range] { width: 80px; }
#ng-set input[inputmode] { width: 56px; }
#ng-set .grid3 .row > span { flex: none; }
#ng-set .grid3 input[inputmode] { width: 100%; min-width: 0; box-sizing: border-box; }
#ng-set .hex { font: 10px ui-monospace, monospace; opacity: .6; }
#ng-set .row.ln .hex { display: none; }
#ng-set input[inputmode], #ng-set select { background: #111; color: inherit;
  border: 1px solid rgba(255,240,220,.25); border-radius: 4px; padding: 1px 4px; font: inherit; }
#ng-set input[type=color] { width: 26px; height: 20px; padding: 0; border: 1px solid rgba(255,240,220,.25); background: none; cursor: pointer; }
#ng-set output { min-width: 30px; text-align: right; font-variant-numeric: tabular-nums; opacity: .75; }
#ng-set button { font: inherit; color: inherit; background: rgba(255,240,220,.06); border: 1px solid rgba(255,240,220,.3);
  border-radius: 5px; padding: 4px 9px; cursor: pointer; }
#ng-set button:hover { background: rgba(255,240,220,.16); }
#ng-set .btns { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 6px; }
#ng-set #users small { display: none; }
#ng-set .note { font-size: 11px; opacity: .55; margin: 3px 0; }
#ng-set .sub { font-size: 10.5px; opacity: .55; margin: 6px 0 1px; text-transform: uppercase; letter-spacing: .06em; }
#ng-set .err { color: #ffb4a0; }
#ng-set #users { background: none; border: 0; padding: 0; font: inherit; text-shadow: none; color: inherit; }
#ng-set #users input[type=range] { width: 100%; }
#ng-set #users button { margin-top: 4px; }
body.ng-set-open #nav { left: calc(min(300px, 100vw) + 12px); }
@media (max-width: 700px) {
  body.ng-set-open #nav { display: none; }
  /* ?perf=1 kutusu panelle ayni yere duser: kutu ustte kalir, panelin ust seridi ona yer acar (stil kutuda satir ici: !important) */
  body.ng-set-open #perfbox { z-index: 12 !important; }
  body:has(#perfbox) #ng-set .head { height: 84px; }
  body.ng-set-open:has(#perfbox) #ng-set-st { left: 12px; top: 62px; }
}
/* Dokunmatik: her denetim en az 44 px (gorunum farede siki kalir). Onay kutusunda dokunulan alan etiketin tamami. */
@media (pointer: coarse) {
  #ng-set-btn, #ng-set button { min-width: 44px; min-height: 44px; }
  #ng-set .head { height: 68px; }
  #ng-set-st { top: 27px; }
  #ng-set summary { box-sizing: border-box; min-height: 44px; align-items: center; }
  #ng-set .row { min-height: 44px; margin: 0; }
  #ng-set label.cb { min-height: 44px; margin: 0; }
  #ng-set input[type=range], #ng-set select, #ng-set input[inputmode] { height: 44px; box-sizing: border-box; }
  #ng-set input[type=color] { width: 44px; height: 44px; }
  #ng-set details > .row + .row { margin-top: 6px; } /* alt alta kutular birbirine degmesin */
  #ng-set #users button { margin-top: 12px; }
}
`;

/**
 * Kenar cubugunu kur.
 * @param earth createEarth api (ilk kure)
 * @param q sayfanin URLSearchParams'i
 * @param baseCfg index.html'in createEarth'e verdigi config (yeniden kurulumda taban)
 * @param onSwap (yeniKure) => void: index.html kullanicilari ve onay kutularini yeni kureye baglar
 */
export function mountSettings(earth, q, baseCfg = {}, onSwap = () => {}) {
  const st = document.createElement('style');
  st.textContent = CSS;
  document.head.append(st);
  const btn = h('button', { id: 'ng-set-btn', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'ng-set' }, 'Settings');
  const status = h('span', { id: 'ng-set-st', role: 'status' });
  const box = h('aside', { id: 'ng-set', 'aria-label': 'Demo settings' });
  box.append(h('div', { class: 'head' })); // kaydirinca icerik Close dugmesinin altina girmesin (opak ust serit)
  document.body.append(box, btn, status);
  // Kaydi burada yazma: yalniz dugme yazar (acilis, ?settings=1 ve disari dokunma kullanicinin secimi degil)
  const setOpen = (o) => {
    if (!o && box.contains(document.activeElement)) btn.focus({ preventScroll: true }); // odak gorunmeyen panelde kalmasin
    box.inert = !o; // kapaliyken Tab ve ekran okuyucu panele girmez
    box.classList.toggle('open', o);
    document.body.classList.toggle('ng-set-open', o); // sol alttaki ipucu + Reset panelin altinda kalmasin
    btn.setAttribute('aria-expanded', String(o));
    btn.textContent = o ? 'Close' : 'Settings';
  };
  const isOpen = () => box.classList.contains('open');
  btn.addEventListener('click', () => { setOpen(!isOpen()); store(OPEN_KEY, isOpen() ? '1' : '0'); });
  closeOnOutsideTouch();
  // Acik/kapali: ?settings=1 > son secim > kapali (tasarim tur 5: acik baslayinca haritanin ~%21'ini kapatiyordu)
  setOpen(q.get('settings') === '1' || load(OPEN_KEY) === '1');

  const num = (k, d) => (q.has(k) && Number.isFinite(Number(q.get(k))) ? Number(q.get(k)) : d);
  let ms = {};
  try { if (q.has('ms')) ms = JSON.parse(q.get('ms')) || {}; } catch { ms = {}; }

  // ---- bolum: kullanicilar (index.html'deki #users kutusu dinleyicileriyle tasinir) ----
  const usersBox = document.getElementById('users');
  if (usersBox) box.append(section('users', 'Users', '', true, usersBox));
  const panels = document.getElementById('panels');
  if (panels) panels.style.display = 'none';

  // ---- bolum: gorunum ayarlari (canli) ----
  const ar = earth.getAutoRotate();
  const rotOn = checkbox('Auto-rotate', ar.enabled, (v) => { earth.setAutoRotate({ enabled: v }); saveUrl(); });
  const spin = range('Speed (deg/s)', 0, 30, 0.5, ar.speed, (v) => { earth.setAutoRotate({ speed: v }); saveUrl(); });
  const spinSync = () => { spin.input.disabled = !rotOn.get(); spin.el.classList.toggle('off', !rotOn.get()); };
  rotOn.input.addEventListener('change', spinSync);
  spinSync();
  const tierOut = h('output', {}, earth.getQuality());
  const qual = select('Quality', ['auto', 'high', 'medium', 'low'], q.get('quality') || 'auto', (v) => {
    tierOut.textContent = earth.setQuality(v);
    saveUrl();
  });
  qual.el.append(tierOut);
  // index.html'deki gizli #gn/#gb onay kutularini surer (isaretci esitlemesi oradaki dinleyicide)
  const proxy = (id) => (v) => { const c = document.getElementById(id); if (c) { c.checked = v; c.dispatchEvent(new Event('change')); } saveUrl(); };
  const names = checkbox('City names', earth.getGeo().cityNames, proxy('gn'));
  const dmap = checkbox('Dark map', earth.getGeo().dataMap, proxy('gb'));
  // ad dili: ayri veri klasoru (geo/tr/), createEarth bir kez okur -> arkada yeniden kurulum
  const lang = select('Labels', ['English', 'Türkçe'], q.get('lang') === 'tr' ? 'Türkçe' : 'English', () => rebuildLater());
  const isTr = () => lang.get() === 'Türkçe';
  // sehir sokaklari: demo/cityStreets.js adresten okur. Kure degisince rebuild() yenisine tasir.
  earth.ready.then(() => showStreets(earth), () => {}); // kure acilmazsa hatayi index.html gosterir
  const tellStreets = () => dispatchEvent(new Event('ng-streets'));
  const streets = select('City streets', ['Dense', 'Simple'], q.get('streets') === 'simple' ? 'Simple' : 'Dense', () => { saveUrl(); tellStreets(); });
  box.append(section('display', 'Display', '', true,
    h('div', { class: 'grid' }, names.el, dmap.el), h('div', { class: 'grid' }, rotOn.el), spin.el, qual.el, lang.el, streets.el, h('div', { class: 'note' }, 'Shown when you zoom into a city')));

  // ---- bolum: harita stili (canli, setGeo({mapStyle})) ----
  const restyle = () => { const s = buildStyle(); earth.setGeo({ mapStyle: Object.keys(s).length ? s : null }); saveUrl(); };
  let styleRaf = 0;
  const styleLater = () => { if (!styleRaf) styleRaf = requestAnimationFrame(() => { styleRaf = 0; restyle(); }); };
  const mz = range('Map appears at zoom', 1, 6, 0.1, Number.isFinite(ms.zoom) ? ms.zoom : MAP_FULL_ZOOM, styleLater);
  const fills = FILLS.map(([k, label, dc]) => [k, dc, swatch(label, ms[k] ?? (k === 'lake' ? ms.sea : undefined) ?? dc, styleLater)]);
  const lines = LINES.map(([k, label, dc, da]) => {
    const raw = ms[k];
    const [c, a] = Array.isArray(raw) ? raw : [raw ?? dc, da];
    return [k, dc, da, lineIn(label, c, a ?? da, styleLater)];
  });
  const lights = LIGHTS.map(([k, label]) => [k, swatch(label, ms.lights?.[k] ?? PRECISE_COLOR[k], styleLater)]);
  box.append(section('style', 'Map style', '', false,
    mz.el,
    h('div', { class: 'sub' }, 'Areas'), ...fills.map((f) => f[2].el),
    h('div', { class: 'sub' }, 'Lines'), ...lines.map((l) => l[3].el),
    h('div', { class: 'sub' }, 'Single lights'), ...lights.map((l) => l[1].el)));

  // ---- bolum: kure ve kamera (acilis ayarlari: arkada yeniden kurulum) ----
  const cur = earth.config.layers;
  const lay = Object.fromEntries(LAYERS.map((k) => [k, checkbox(k, cur[k], () => rebuildLater())]));
  const patch = checkbox('Night patch (500 m)', q.get('patch') !== '0', () => rebuildLater());
  const pitch = range('Max tilt when close', 0, 1.2, 0.05, num('pitch', DEMO.pitch), () => rebuildLater());
  const zmax = range('Max zoom', 4.5, 24, 0.5, num('zmax', DEMO.zmax), () => rebuildLater());
  const tilt = range('Axis tilt (deg)', -30, 30, 1, num('tilt', DEMO.tilt), () => rebuildLater());
  const az = range('Light direction', -180, 180, 1, num('az', DEMO.az), () => rebuildLater());
  box.append(section('globe', 'Globe & camera', '', false,
    h('div', { class: 'grid' }, ...LAYERS.map((k) => lay[k].el)), patch.el, pitch.el, zmax.el, tilt.el, az.el));

  // ---- bolum: gorunum ----
  const v0 = earth.getView();
  const lat = numIn('Lat', -85, 85, 0.1, v0.lat), lon = numIn('Lon', -180, 180, 0.1, v0.lon), zm = numIn('Zoom', 0.5, 24, 0.1, v0.zoom);
  const viewOut = h('div', { class: 'note' });
  box.append(section('view', 'View', '', false,
    h('div', { class: 'grid3' }, lat.el, lon.el, zm.el), viewOut,
    h('div', { class: 'btns' },
      button('Fly here', () => earth.flyTo({ lat: lat.get(), lon: lon.get(), zoom: zm.get() })),
      button('Use current', () => { const v = earth.getView(); lat.set(v.lat); lon.set(v.lon); zm.set(v.zoom); }),
      button('Reset view', () => earth.resetView()))));
  const tick = () => {
    if (!box.isConnected) return;
    if (box.classList.contains('open')) {
      const v = earth.getView(), u = earth.getUserStats();
      viewOut.textContent = `now ${v.lat.toFixed(2)}, ${v.lon.toFixed(2)}, zoom ${v.zoom.toFixed(2)} · lit ${u.lit.toLocaleString('en-US')}${u.precise?.visible ? ` · single lights ${u.precise.points.toLocaleString('en-US')}` : ''}`;
    }
    setTimeout(tick, 300);
  };
  tick();

  // ---- bolum: disari aktar ----
  const out = h('textarea', { readonly: '', 'aria-label': 'createEarth config', hidden: '',
    style: 'width:100%;box-sizing:border-box;height:150px;font:11px/1.3 ui-monospace,monospace;margin-top:6px;background:#111;color:inherit;border:1px solid rgba(255,240,220,.25);border-radius:4px' });
  const showCfg = () => { out.hidden = false; out.value = `createEarth(el, ${JSON.stringify(buildConfig(), null, 2)});`; return out.value; };
  box.append(section('export', 'Config', '', false,
    h('div', { class: 'btns' },
      button('Copy config', () => navigator.clipboard?.writeText(showCfg()).then(() => flash('Config copied')).catch(() => out.select())),
      button('Copy link', () => navigator.clipboard?.writeText(location.href).then(() => flash('Link copied'))),
      button('Reset all', resetAll)),
    out));

  // ---- stil / config / URL uretimi ----
  function buildStyle() {
    const o = {};
    if (Math.abs(mz.get() - MAP_FULL_ZOOM) > 1e-9) o.zoom = mz.get();
    const seaC = fills.find((f) => f[0] === 'sea')[2].get();
    for (const [k, dc, inp] of fills) if (!same(inp.get(), k === 'lake' ? seaC : dc)) o[k] = inp.get(); // gol varsayilani deniz rengi
    for (const [k, dc, da, inp] of lines) {
      const c = inp.get(), a = inp.alpha(), aCh = Math.abs(a - da) > 1e-9;
      if (aCh) o[k] = [c, a]; else if (!same(c, dc)) o[k] = c;
    }
    const li = {};
    for (const [k, inp] of lights) if (!same(inp.get(), PRECISE_COLOR[k])) li[k] = inp.get();
    if (Object.keys(li).length) o.lights = li;
    return o;
  }
  function buildConfig() {
    const c = {}, layers = {};
    for (const k of LAYERS) if (lay[k].get() !== DEFAULTS.layers[k]) layers[k] = lay[k].get();
    if (dmap.get()) layers.dataMap = true;
    if (names.get()) layers.cityNames = true;
    if (Object.keys(layers).length) c.layers = layers;
    c.pitchMax = pitch.get();
    c.tilt = tilt.get();
    c.light = { ...baseCfg.light, azimuth: az.get() };
    c.zoomRange = [0.5, zmax.get()];
    if (rotOn.get()) c.autoRotate = { enabled: true, speed: spin.get() };
    if (qual.get() !== 'auto') c.quality = qual.get();
    if (!patch.get()) c.nightPatch = false;
    const s = buildStyle();
    if (Object.keys(s).length) c.geo = { mapStyle: s };
    if (isTr()) c.geo = { ...c.geo, baseUrl: 'geo/tr/' }; // kendi geo klasorunuzun tr/ alt klasoru
    return c;
  }
  function saveUrl() {
    const p = new URLSearchParams(location.search);
    for (const k of ['lat', 'lon', 'zoom', 'settings']) p.delete(k);
    for (const k of LAYERS) setOrDel(p, k, lay[k].get() === DEFAULTS.layers[k] ? null : lay[k].get() ? '1' : '0');
    setOrDel(p, 'patch', patch.get() ? null : '0');
    setOrDel(p, 'pitch', pitch.get() === DEMO.pitch ? null : pitch.get());
    setOrDel(p, 'zmax', zmax.get() === DEMO.zmax ? null : zmax.get());
    setOrDel(p, 'tilt', tilt.get() === DEMO.tilt ? null : tilt.get());
    setOrDel(p, 'az', az.get() === DEMO.az ? null : az.get());
    setOrDel(p, 'rotate', rotOn.get() ? null : '0');
    setOrDel(p, 'spin', spin.get() === DEMO.spin ? null : spin.get());
    setOrDel(p, 'quality', qual.get() === 'auto' ? null : qual.get());
    setOrDel(p, 'names', names.get() ? '1' : null);
    setOrDel(p, 'map', dmap.get() ? null : '0');
    setOrDel(p, 'lang', isTr() ? 'tr' : null);
    setOrDel(p, 'streets', streets.get() === 'Simple' ? 'simple' : null);
    const s = buildStyle();
    setOrDel(p, 'ms', Object.keys(s).length ? JSON.stringify(s) : null);
    const qs = p.toString();
    history.replaceState(null, '', qs ? `?${qs}` : location.pathname);
  }

  // ---- arkada yeniden kurulum: yeni kure eskisinin altinda kurulur, hazir olunca yer degistirir ----
  let busy = false, again = false, timer = 0;
  function rebuildLater() { saveUrl(); clearTimeout(timer); timer = setTimeout(rebuild, 300); }
  async function rebuild() {
    if (busy) { again = true; return; }
    busy = true;
    status.textContent = 'Rebuilding globe…';
    status.classList.remove('err');
    const oldEl = document.getElementById('earth');
    const el = h('div', { style: 'position:fixed;inset:0;z-index:-1' });
    oldEl.after(el);
    const s = buildStyle();
    const c = {
      ...baseCfg,
      layers: { ...Object.fromEntries(LAYERS.map((k) => [k, lay[k].get()])), cityNames: names.get(), dataMap: dmap.get() },
      pitchMax: pitch.get(), zoomRange: [0.5, zmax.get()], tilt: tilt.get(), light: { ...baseCfg.light, azimuth: az.get() },
      autoRotate: { enabled: rotOn.get(), speed: spin.get() }, quality: qual.get(),
      nightPatch: patch.get() ? undefined : false,
      geo: { ...baseCfg.geo, mapStyle: Object.keys(s).length ? s : undefined, baseUrl: isTr() ? '../geo/tr/' : undefined },
    };
    let next = null;
    try {
      next = createEarth(el, c, { assetBase: '../textures/' });
      await next.ready;
      next.setView(earth.getView());
      await frames(2);
      if (earth.getView().zoom > 2.3) await sleep(500); // yakin zoomda veri haritasi / tek isiklar gelsin (gorunur atlama olmasin)
      next.setView(earth.getView()); // kurulum sirasinda kullanici gezindiyse son gorunum
      const old = earth;
      earth = next;
      onSwap(next); // index.html: kullanicilar + onay kutulari yeni kureye
      showStreets(next); // eskisi dispose edilmeden once
      await frames(2);
      old.dispose();
      oldEl.remove();
      el.id = 'earth';
      el.style.zIndex = '';
      tierOut.textContent = earth.getQuality();
      status.textContent = '';
    } catch (e) {
      console.error(e);
      try { next?.dispose(); } catch { /* yarim kurulum */ }
      el.remove();
      status.textContent = 'Rebuild failed (see console)';
      status.classList.add('err');
    } finally {
      busy = false;
      if (again) { again = false; rebuild(); }
    }
  }

  function resetAll() {
    for (const k of LAYERS) lay[k].set(DEFAULTS.layers[k]);
    patch.set(true); pitch.set(DEMO.pitch); zmax.set(DEMO.zmax); tilt.set(DEMO.tilt); az.set(DEMO.az);
    rotOn.set(true); spin.set(DEMO.spin); spinSync(); qual.set('auto'); lang.set('English'); streets.set('Dense');
    mz.set(MAP_FULL_ZOOM);
    for (const [, dc, inp] of fills) inp.set(dc);
    for (const [, dc, da, inp] of lines) { inp.set(dc); inp.setAlpha(da); }
    for (const [k, inp] of lights) inp.set(PRECISE_COLOR[k]);
    if (names.get()) { names.set(false); proxy('gn')(false); }
    if (!dmap.get()) { dmap.set(true); proxy('gb')(true); }
    earth.setAutoRotate({ enabled: true, speed: DEMO.spin });
    tierOut.textContent = earth.setQuality('auto');
    restyle();
    rebuildLater();
    tellStreets();
  }
  function flash(t) { status.textContent = t; setTimeout(() => { if (status.textContent === t) status.textContent = ''; }, 1500); }

  return { el: box, open: setOpen, buildConfig, buildStyle, rebuild, getEarth: () => earth };

  // Telefonda (dar ya da yatay ekran) panel disina dokunma paneli kapatir. Dokunus kureye hic ulasmaz: pointerdown pencerede,
  // yakalama asamasinda durur (kure dinleyicisi canvas'ta; pointermove/up yalniz pointerdown'u gorulen parmakta calisir).
  // Panel parmak kalkinca kapanir; ardindan gelen mousedown/click de yutulur (o an geri gelen Reset'e basilmasin, odak dugmede kalsin).
  function closeOnOutsideTouch() {
    const phone = matchMedia('(max-width: 700px), (max-height: 500px)');
    let finger = null, closedAt = -Infinity;
    addEventListener('pointerdown', (e) => {
      closedAt = -Infinity;
      if (!isOpen() || e.pointerType === 'mouse' || !phone.matches) return;
      if (box.contains(e.target) || btn.contains(e.target) || document.getElementById('nav')?.contains(e.target)) return;
      e.stopPropagation();
      finger = e.pointerId;
    }, true);
    addEventListener('pointerup', (e) => {
      if (e.pointerId !== finger) return;
      finger = null;
      if (isOpen()) { setOpen(false); closedAt = performance.now(); }
    }, true);
    addEventListener('pointercancel', (e) => { if (e.pointerId === finger) finger = null; }, true);
    for (const type of ['mousedown', 'click']) {
      addEventListener(type, (e) => { if (performance.now() - closedAt < 500) { e.preventDefault(); e.stopPropagation(); } }, true);
    }
  }

  // ---- kucuk yardimcilar (DOM) ----
  function section(id, title, hint, openDef, ...kids) {
    const d = h('details', { 'data-sec': id }, h('summary', {}, title), ...kids);
    const s = load(`ng-sec-${id}`);
    d.open = s == null ? openDef : s === '1';
    d.addEventListener('toggle', () => store(`ng-sec-${id}`, d.open ? '1' : '0'));
    return d;
  }
  function checkbox(label, val, on) {
    const input = h('input', { type: 'checkbox' });
    input.checked = !!val;
    input.addEventListener('change', () => on(input.checked));
    return { input, get: () => input.checked, set: (v) => { input.checked = !!v; }, el: h('label', { class: 'cb' }, input, label) };
  }
  function range(label, min, max, step, val, on) {
    const input = h('input', { type: 'range', min, max, step, 'aria-label': label });
    input.value = String(val);
    const o = h('output', {}, fmt(val));
    input.addEventListener('input', () => { o.textContent = fmt(Number(input.value)); on(Number(input.value)); });
    return { input, get: () => Number(input.value), set: (v) => { input.value = String(v); o.textContent = fmt(v); }, el: h('div', { class: 'row' }, h('span', { title: label }, label), input, o) };
  }
  // Sayi kutusu: type=number tarayici diline gore "3,4" gosteriyordu (durum satiri "3.40"); metin kutusu her zaman nokta yazar, virgulu de okur.
  function numIn(label, min, max, step, val) {
    const input = h('input', { type: 'text', inputmode: 'decimal', 'aria-label': label });
    const set = (v) => { input.value = String(Math.round(v * 100) / 100); };
    set(val);
    const get = () => { const n = Number(input.value.trim().replace(',', '.')); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min; };
    return { get, set, el: h('label', { class: 'row' }, h('span', {}, label), input) };
  }
  function select(label, opts, val, on) {
    const input = h('select', { 'aria-label': label }, ...opts.map((o) => h('option', { value: o }, o)));
    input.value = val;
    input.addEventListener('change', () => on(input.value));
    return { get: () => input.value, set: (v) => { input.value = v; }, el: h('label', { class: 'row' }, h('span', {}, label), input) };
  }
  // Renk kutusu + yaninda hex (siyaha yakin renkler kutudan ayirt edilmiyordu)
  function colorIn(label, color, on) {
    const c = h('input', { type: 'color', 'aria-label': `${label} color` }), x = h('span', { class: 'hex' });
    const show = () => { x.textContent = c.title = c.value.toLowerCase(); }; // cizgi satirinda hex gizli (ad kesiliyordu), title'da
    c.value = color; show();
    c.addEventListener('input', () => { show(); on(); });
    return { c, x, set: (v) => { c.value = v; show(); } };
  }
  function swatch(label, color, on) {
    const { c, x, set } = colorIn(label, color, on);
    return { get: () => c.value, set, el: h('label', { class: 'row' }, h('span', {}, label), x, c) };
  }
  function lineIn(label, color, alpha, on) {
    const { c, x, set } = colorIn(label, color, on);
    const a = h('input', { type: 'range', min: 0, max: 1, step: 0.05, 'aria-label': `${label} opacity` });
    a.value = String(alpha);
    const ao = h('output', {}, fmt(alpha));
    a.addEventListener('input', () => { ao.textContent = fmt(Number(a.value)); on(); });
    return {
      get: () => c.value, set, alpha: () => Number(a.value),
      setAlpha: (v) => { a.value = String(v); ao.textContent = fmt(v); },
      el: h('div', { class: 'row ln' }, h('span', { title: label }, label), a, ao, x, c),
    };
  }
  function button(label, on) {
    const b = h('button', { type: 'button' }, label);
    b.addEventListener('click', on);
    return b;
  }
}

const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const frames = (n) => new Promise((r) => { const f = () => (--n <= 0 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function store(k, v) { try { localStorage.setItem(k, v); } catch { /* gizli mod */ } }
function load(k) { try { return localStorage.getItem(k); } catch { return null; } }
function setOrDel(p, k, v) { if (v == null) p.delete(k); else p.set(k, String(v)); }
function fmt(v) { return Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0$/, ''); }
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, String(v));
  e.append(...kids);
  return e;
}
