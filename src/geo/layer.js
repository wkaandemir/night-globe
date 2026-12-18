// Sehir etiketleri (DILIM S2). Ayri parca: createEarth yalniz dinamik import() ile yukler.
// Veri lazy fetch (public/geo): sehir.json (cityNames acik olunca). Karanlik veri haritasi (dataMap, opt-in): ayri parca ./datamap.js,
// yalniz dataMap acilinca import() edilir; cizgi verisi (harita.bin) o parcada, bolge zoomuna yaklasinca istenir.
// Hata -> etiket kapanir, onError(err) bir kez; kapat-ac yeniden dener. Cokme yok.
import * as THREE from 'three';
import { nameLod } from './lod.js';
import { pickLabels, userLabelCands, userCountryCands, parseCountries } from './labels.js';
import { geoDisplayDir } from '../overlayMath.js';

export { resolveGeo, siblingGeoBase } from './config.js';

const FILE = 'sehir.json';
const CFILE = 'ulke.json'; // gece-ornek (11-28): Turkce ulke adlari + ulke izgarasi (Natural Earth, kamu mali)
// Gece-ornek: ulke adi stili (buyuk harf, aralikli, soluk); sehir adinda nokta YOK (ad isigin yanina yazilir).
const COUNTRY_CSS = 'padding-left:0;font:600 11px/14px system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase'; // noktaya ortali (translateX(-50%))
const COUNTRY_CW = 9.6; // ulke adi harf genisligi (px, buyuk harf + aralik): cakisma kutusu
const CITY_CSS = 'height:16px;line-height:16px;font:600 13px/16px system-ui,sans-serif;letter-spacing:.02em'; // sehir adi (11px silikti)
const CITY_CW = 8.3, CITY_H = 16, COUNTRY_H = 14; // cakisma kutusu: sehir 13px harf genisligi/satir yuksekligi; ulke eski kutu
const MIN_F = 0.12; // pickLabels varsayilan minF ile ayni: f <= MIN_F adayi elenir (arka yuz/ufuk)
const HOLD = Math.log(2); // etiket histerezisi: onceki karede gorunen aday siralamada +HOLD puan; p = -ln(1 + sira) oldugundan bu "sira degeri yariya iner" demektir

// Etiket rengi (tasarim tur 5): notr gri (zemin notr), deniz renginde hale; ulke adinda isik kumesi icinde okunsun diye genis hale; sicak renk yalniz kisi.
// Renk/golge katman kokunde CSS degiskeni (THEME_CSS).
const LABEL_CSS = 'position:absolute;left:0;top:0;height:14px;line-height:14px;padding-left:6px;white-space:nowrap;'
  + 'font:500 11px/14px system-ui,sans-serif;letter-spacing:.02em';
// Renk/golge degiskenleri hareket eden etiket kokunde degil metin dugumunde: kokte var() her stil yazimini ~2,8x pahali yapar (40 etiket: 0,229 -> 0,08 ms/kare olculdu); color/text-shadow miras alindigindan gorunum ayni
const TXT_CSS = 'color:var(--eg-c);text-shadow:var(--eg-s)';
const DOT_CSS = 'position:absolute;left:-1px;top:5.5px;width:3px;height:3px;border-radius:50%;background:var(--eg-d)';
const LAYER_CSS = 'position:absolute;inset:0;pointer-events:none;overflow:hidden';
// Tek gece gorunumu: gunduz temasi kaldirildi; renk/golge degiskenleri sabit, katman kokunde bir kez yazilir.
const THEME_CSS = '--eg-c:#cdcfd3;--eg-d:#8b8d92;--eg-s:0 0 2px #030304,0 0 4px rgba(3,3,4,.85);--eg-sc:0 0 2px #030304,0 0 4px #030304,0 0 10px rgba(3,3,4,.95)';

/**
 * @param {object} o {globe, camera, el, win, frame: {c, k}, cfg (resolveGeo), getZoom, render, onError}
 * @returns {{set(w), get(), update(), stats(), dispose()}}
 */
export function createGeoLayer({ globe, camera, el, win, frame, cfg, getZoom, render, onError }) {
  const ac = new AbortController();
  let st = ''; // sehir.json durumu: '' | 'load' | 'ok' | 'fail'
  let want = { cityNames: false, dataMap: false };
  let bl = null, blBusy = false, blDead = false; // veri haritasi parcasi (datamap.js)
  let gone = false;
  let cities = null; // {all: [{name, t, lat, lon}] veri sehirleri, cands: kullanici noktalarindan etiket adaylari}
  let countries = null; // gece-ornek: parseCountries ciktisi
  let dataLang = 'en'; // sehir.json `lang` alani: CSS buyuk harf kurali (tr: i -> I noktali); yoksa en
  let users = []; // normalize kullanici noktalari (createEarth)
  let slot = new Map(), layer = null, prevPos = null, shownN = 0, picks = 0, key = '', prevPick = null;
  const pool = [];
  const v = new THREE.Vector3();

  const fail = (e) => {
    st = 'fail';
    try { onError(e instanceof Error ? e : new Error(String(e))); } catch (_) { /* kullanici geri cagrisi */ }
  };

  function load() {
    st = 'load';
    let p;
    try {
      const host = typeof win?.fetch === 'function' ? win : globalThis;
      p = host.fetch(cfg.baseUrl + FILE, { signal: ac.signal });
    } catch (e) { p = Promise.reject(e); }
    let pc;
    try {
      const host = typeof win?.fetch === 'function' ? win : globalThis;
      pc = host.fetch(cfg.baseUrl + CFILE, { signal: ac.signal });
    } catch (e) { pc = Promise.reject(e); }
    const js = (q, name) => q.then((r) => {
      if (!r.ok) throw new Error(`geo: ${name} HTTP ${r.status}`);
      return r.json();
    });
    // Ulke dosyasi istege bagli: alinamaz/bozuksa sehir adlari surer, hata onError ile bir kez bildirilir (sessiz degil).
    const cerr = (e) => { try { onError(e instanceof Error ? e : new Error(String(e))); } catch (_) { /* kullanici geri cagrisi */ } };
    Promise.all([js(p, FILE), js(pc, CFILE).catch((e) => { cerr(e); return null; })]).then(([d, dc]) => {
      if (gone) return;
      try { countries = dc ? parseCountries(dc) : null; } catch (e) { countries = null; cerr(e); }
      parseCities(d);
      st = 'ok';
      key = '';
      render();
    }).catch((e) => { if (!gone) fail(e); });
  }

  const parseCities = (j) => {
    const ok = j && j.v === 1 && Array.isArray(j.n) && Array.isArray(j.la) && Array.isArray(j.lo) && Array.isArray(j.tc)
      && j.la.length === j.n.length && j.lo.length === j.n.length && j.tc.reduce((a, b) => a + b, 0) === j.n.length;
    if (!ok) throw new RangeError('geo: bozuk sehir dosyasi');
    dataLang = typeof j.lang === 'string' && /^[a-z]{2,3}$/.test(j.lang) ? j.lang : 'en';
    const s = j.step || 0.01, N = j.n.length, all = [];
    let t = 0, left = j.tc[0];
    for (let i = 0; i < N; i++) {
      while (left <= 0 && t < j.tc.length - 1) left = j.tc[++t];
      left--;
      all.push({ name: j.n[i], t, lat: j.la[i] * s, lon: j.lo[i] * s });
    }
    cities = { all, cands: [] };
    rebuildCands();
  };

  // Adaylar yalniz kullanici noktalarindan (0 kullanici = 0 aday). Histerezis: onceki gorunen adlar yeni indekslere tasinir.
  function rebuildCands() {
    if (!cities) return;
    const prevNames = prevPick ? new Set([...prevPick].map((i) => cities.cands[i]?.name)) : null;
    const cc = countries ? userCountryCands(users, countries) : [];
    cities.cands = [...userLabelCands(users, cities.all), ...cc].map((e) => {
      const d = geoDisplayDir(e.lat, e.lon, frame.c, frame.k);
      return { name: e.name, t: e.t, p: e.p, kind: e.kind, cw: e.kind === 'country' ? COUNTRY_CW : CITY_CW, h: e.kind === 'country' ? COUNTRY_H : CITY_H, dir: new THREE.Vector3(d.x, d.y, d.z) };
    });
    prevPick = prevNames ? new Set(cities.cands.flatMap((c, i) => (prevNames.has(c.name) ? [i] : []))) : null;
    key = '';
  }

  function sync() {
    if (gone) return;
    if (want.cityNames && !st) load();
    if (bl) { bl.set(want.dataMap); return; }
    if (!want.dataMap || blBusy || blDead) return;
    blBusy = true;
    import('./datamap.js').then((m) => {
      if (gone) return;
      bl = m.createDataMapLayer({ globe, el, win, frame, url: cfg.dataMapUrl, style: cfg.mapStyle, getZoom, render, onError: fail2 });
      bl.set(want.dataMap);
      render();
    }).catch((e) => { blDead = true; if (!gone) fail2(e); }).finally(() => { blBusy = false; });
  }
  const fail2 = (e) => { try { onError(e instanceof Error ? e : new Error(String(e))); } catch (_) { /* kullanici geri cagrisi */ } };


  function labelLayer() {
    if (layer) return layer;
    if (win.getComputedStyle(el).position === 'static') { prevPos = el.style.position; el.style.position = 'relative'; }
    layer = el.ownerDocument.createElement('div');
    layer.style.cssText = `${LAYER_CSS};${THEME_CSS}`;
    layer.dataset.earthGeoLabels = '';
    layer.lang = dataLang;
    el.appendChild(layer);
    return layer;
  }

  function node(i) {
    if (pool[i]) return pool[i];
    const doc = el.ownerDocument, d = doc.createElement('div'), dot = doc.createElement('span'), tx = doc.createElement('span');
    d.dataset.earthGeoLabel = '';
    d.style.cssText = LABEL_CSS;
    dot.style.cssText = DOT_CSS;
    tx.dataset.name = '';
    tx.style.cssText = TXT_CSS;
    dot.style.display = 'none'; // gece-ornek: sehir merkezinde ayri nokta yok
    d.appendChild(dot); d.appendChild(tx);
    d.style.display = 'none';
    labelLayer().appendChild(d);
    return (pool[i] = { d, tx, name: '', kind: '', ci: -1, tr: '', op: '', shown: false }); // ci: gosterilen aday indeksi; tr/op/shown: son yazilan deger
  }

  const hide = (n) => { n.ci = -1; if (n.shown) { n.d.style.display = 'none'; n.shown = false; } };
  const hideAll = () => { pool.forEach(hide); slot = new Map(); shownN = 0; key = ''; prevPick = null; };

  function updateLabels() {
    if (!want.cityNames || !cities || cfg.maxLabels === 0) { if (shownN) hideAll(); return; }
    const w = el.clientWidth || 1, h = el.clientHeight || 1, zoom = getZoom();
    globe.updateMatrixWorld(true);
    camera.updateMatrixWorld();
    const pe = camera.projectionMatrix.elements;
    const k = [...globe.matrix.elements, camera.position.z, pe[0], pe[5], pe[8], pe[9], w, h, zoom].join(',');
    if (k === key) return;
    key = k;
    picks++;
    const mw = globe.matrixWorld, C = camera.position;
    const out = pickLabels(cities.cands, {
      lod: nameLod(zoom), max: Math.min(cfg.maxLabels, Math.max(8, Math.round((w * h) / 25000))), vw: w, vh: h, prev: prevPick, hold: HOLD, // gece-ornek: alan basina sinir (telefon ~13)
      minF: MIN_F,
      project(s) {
        v.copy(s.dir).applyMatrix4(mw);
        const dx = C.x - v.x, dy = C.y - v.y, dz = C.z - v.z;
        const f = (v.dot(C) - 1) / Math.hypot(dx, dy, dz); // yuzey normali ile kamera yonu kosinusu (ufukta 0)
        if (f <= MIN_F) return { x: 0, y: 0, f }; // elenecek (pickLabels f'ye ilk bakar): izdusum hesabi atlanir
        v.project(camera);
        return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, f };
      },
    });
    prevPick = new Set(out.map((e) => e.i));
    // kararli dugum: gorunmeye devam eden sehir ayni dugumde kalir (metin yeniden yazilmaz); yeni sehir bosalan dugumu alir.
    // Degeri ayni kalan stil yazilmaz (her yazim stil/layout isi uretir).
    const free = [], next = new Map();
    for (const n of pool) {
      if (n.ci >= 0 && !prevPick.has(n.ci)) hide(n);
      if (n.ci < 0) free.push(n);
    }
    for (const e of out) {
      const n = slot.get(e.i) || free.pop() || node(pool.length);
      n.ci = e.i; next.set(e.i, n);
      if (n.name !== e.name) { n.tx.textContent = e.name; n.name = e.name; }
      const kind = cities.cands[e.i].kind === 'country' ? 'country' : 'city';
      if (n.kind !== kind) { n.kind = kind; n.d.style.cssText = kind === 'country' ? `${LABEL_CSS};${COUNTRY_CSS}` : `${LABEL_CSS};${CITY_CSS}`; n.d.dataset.kind = kind; n.tx.style.cssText = kind === 'country' ? 'color:#9a9ca1;text-shadow:var(--eg-sc)' : TXT_CSS; n.tr = n.op = ''; n.shown = false; }
      const tr = kind === 'country' ? `translate(${e.x.toFixed(1)}px, ${(e.y - 7).toFixed(1)}px) translateX(-50%)` : `translate(${e.x.toFixed(1)}px, ${(e.y - 8).toFixed(1)}px)`, op = e.a.toFixed(2);
      if (n.tr !== tr) { n.d.style.transform = tr; n.tr = tr; }
      if (n.op !== op) { n.d.style.opacity = op; n.op = op; }
      if (!n.shown) { n.d.style.display = ''; n.shown = true; }
    }
    slot = next;
    shownN = out.length;
  }

  return {
    set(w) {
      if (gone) return;
      want = { cityNames: !!w.cityNames, dataMap: !!w.dataMap };
      if (!want.cityNames && st === 'fail') st = '';
      sync();
      key = '';
      updateLabels();
      render();
    },
    /** Kullanici noktalari degisti: etiket adaylari yeniden kurulur (sehir verisi gelmediyse gelince kurulur). */
    setUsers(pts) {
      if (gone) return;
      users = pts.map((p) => ({ ...p }));
      rebuildCands();
      updateLabels();
      render();
    },
    get: () => ({ ...want }),
    /** Canli harita stili: veri haritasi parcasina gecer (henuz yoksa acilinca bu stille kurulur). Gecersiz -> firlatir. */
    setStyle(s) {
      if (gone) return;
      bl?.setStyle(s);
      cfg = { ...cfg, mapStyle: s };
    },
    update() {
      if (gone) return;
      bl?.update();
      updateLabels();
    },
    stats: () => ({ picks, labels: shownN, created: pool.length, dataMap: bl ? bl.stats() : null }),
    dispose() {
      if (gone) return;
      gone = true;
      ac.abort();
      bl?.dispose();
      bl = null;
      pool.length = 0;
      if (layer) { layer.remove(); layer = null; if (prevPos !== null) el.style.position = prevPos; }
    },
  };
}
