// Kullanici verisine bagli isik ve sehir adi: 0 kullanici = isik yok, etiket yok; setUsers([{lat,lon,count,name?}]).
// TEST ONCE yazildi. Beklenenler elle hesaplandi (yaninda yazili). Sahte WebGL: createEarth; DOM sahte.
// Veri sehirleri (fetch sahte): Istanbul (41, 29), Ankara (39.9, 32.9), Izmir (38.4, 27.1), Paris (48.9, 2.35).

import { describe, it, expect, vi, afterEach } from 'vitest';
import { createEarth } from '../src/createEarth.js';
import { userLabelCands, USER_MATCH_DEG, TIER_W } from '../src/geo/labels.js';
import { dotSizeFor } from '../src/lights.js';
import { resolveUsers } from '../src/users.js';

vi.mock('three', async (importOriginal) => {
  const T = await importOriginal();
  class FakeRenderer {
    constructor() { this.domElement = globalThis.__mkCanvas(); this.capabilities = { maxTextureSize: 16384 }; }
    setPixelRatio() {}
    getPixelRatio() { return 1; }
    setSize() {}
    render() {}
    dispose() {}
    forceContextLoss() {}
  }
  class FakeLoader { load(url, onLoad) { queueMicrotask(() => onLoad(new T.Texture())); } }
  return { ...T, WebGLRenderer: FakeRenderer, TextureLoader: FakeLoader };
});

const settle = async () => { for (let i = 0; i < 25; i++) await new Promise((r) => setTimeout(r, 0)); };
const CITIES = [
  { name: 'Istanbul', t: 0, lat: 41, lon: 29 }, { name: 'Ankara', t: 0, lat: 39.9, lon: 32.9 },
  { name: 'Izmir', t: 0, lat: 38.4, lon: 27.1 }, { name: 'Paris', t: 0, lat: 48.9, lon: 2.35 },
];
const SEHIR = { v: 1, step: 0.01, tc: [4, 0, 0], n: CITIES.map((c) => c.name), la: CITIES.map((c) => Math.round(c.lat * 100)), lo: CITIES.map((c) => Math.round(c.lon * 100)) };
// Ulke dosyasi (sahte): 10 derecelik izgara (36 x 18), satir 5 (lat 40..50 -> 40 ile 50 arasi) x 20..22 (lon 20..50) hucreleri = ulke 1 (Turkiye).
const ULKE = { v: 1, step: 0.01, grid: 10, w: 36, h: 18, n: ['Türkiye'], la: [3900], lo: [3500], rle: [0, 200, 1, 3, 0, 445] };
const route = async (url) => ({ ok: true, status: 200, json: async () => (String(url).endsWith('ulke.json') ? ULKE : SEHIR) });

// ---------------------------------------------------------------- saf mantik
describe('userLabelCands (saf)', () => {
  it('0 kullanici -> 0 aday; count 0 olan nokta aday olmaz', () => {
    expect(userLabelCands([], CITIES)).toEqual([]);
    expect(userLabelCands([{ lat: 41, lon: 29, count: 0 }], CITIES)).toEqual([]);
  });
  it('en yakin veri sehri: (40.8, 29.2) Istanbul (0.28 derece); Ankara 3.4 derece uzak; ad ve kademe sehirden', () => {
    const r = userLabelCands([{ lat: 40.8, lon: 29.2, count: 5 }], CITIES);
    expect(r.map((e) => e.name)).toEqual(['Istanbul']);
    expect(r[0].t).toBe(0);
  });
  it('yaricap disi: Istanbul 3 derece uzakta (lat 44) ve baska sehir yok -> etiket yok', () => {
    expect(USER_MATCH_DEG).toBe(2);
    expect(userLabelCands([{ lat: 44, lon: 29, count: 5 }], CITIES)).toEqual([]);
  });
  it('name verilmisse o kullanilir (en yakin sehir adi degil); name yoksa sehir adi', () => {
    const r = userLabelCands([{ lat: 41, lon: 29, count: 9, name: 'Evim' }, { lat: 38.4, lon: 27.1, count: 3 }], CITIES);
    expect(r.map((e) => e.name)).toEqual(['Evim', 'Izmir']);
  });
  it('siralama count a gore; p = -ln(1 + sira) (elle: 0 ve -0.6931)', () => {
    const r = userLabelCands([{ lat: 38.4, lon: 27.1, count: 3 }, { lat: 41, lon: 29, count: 90 }], CITIES);
    expect(r.map((e) => e.name)).toEqual(['Istanbul', 'Izmir']);
    expect(r[0].p).toBeCloseTo(0, 12);
    expect(r[1].p).toBeCloseTo(-Math.LN2, 12);
  });
  it('kademe cezasi: kucuk sehir (kademe 2) count fazla olsa da buyuk sehrin (kademe 0) arkasinda; p = -ln(1+sira) - TIER_W * kademe', () => {
    expect(TIER_W).toBe(3);
    const c = [{ name: 'Buyuk', t: 0, lat: 0, lon: 0 }, { name: 'Kucuk', t: 2, lat: 10, lon: 10 }];
    const r = userLabelCands([{ lat: 10, lon: 10, count: 90 }, { lat: 0, lon: 0, count: 3 }], c);
    expect(r.map((e) => e.name)).toEqual(['Buyuk', 'Kucuk']);
    expect(r[0].p).toBeCloseTo(-Math.LN2, 12); // sira 1, kademe 0
    expect(r[1].p).toBeCloseTo(-6, 12); // sira 0, kademe 2: 0 - 3 * 2
  });
  it('ayni veri sehrine dusen iki adsiz nokta birlesir (tek aday, count toplanir)', () => {
    const r = userLabelCands([{ lat: 41, lon: 29, count: 2 }, { lat: 41.5, lon: 29.5, count: 3 }], CITIES);
    expect(r.length).toBe(1);
    expect(r[0].count).toBe(5);
  });
});

describe('dotSizeFor: log(1 + count), tavanli', () => {
  const u = resolveUsers({});
  it('count artinca boyut/parlaklik artar; saturation ve ustunde tavan 3; count 1 > 1', () => {
    const s = [1, 10, 1e3, 1e5, 1e7].map((c) => dotSizeFor(c, u));
    for (let i = 1; i < s.length; i++) expect(s[i]).toBeGreaterThan(s[i - 1]);
    expect(s[0]).toBeGreaterThan(1);
    expect(s[4]).toBeCloseTo(3, 6); // w = log10(1 + 1e7) / log10(1 + 1e7) = 1 -> 1 + 2
    expect(dotSizeFor(1e12, u)).toBeCloseTo(3, 12);
    // elle: count 99 -> w = log10(100) / log10(1e7 + 1) = 2 / 7 -> 1 + 4 / 7
    expect(dotSizeFor(99, u)).toBeCloseTo(1 + 4 / 7, 6);
  });
});

// ---------------------------------------------------------------- createEarth
function mkNode(tag = 'div') {
  const n = {
    tag, style: {}, dataset: {}, children: [], parent: null, textContent: '',
    appendChild(c) { c.parent = n; n.children.push(c); return c; },
    remove() { if (n.parent) n.parent.children = n.parent.children.filter((x) => x !== n); n.parent = null; },
  };
  return n;
}
const allNodes = (n, out = []) => { n.children.forEach((c) => { out.push(c); allNodes(c, out); }); return out; };
const made = [];
function mkEarth(config = {}) {
  const win = {
    performance: { now: () => 0 }, addEventListener() {}, removeEventListener() {},
    requestAnimationFrame: () => 1, cancelAnimationFrame() {}, getComputedStyle: () => ({ position: 'relative' }), devicePixelRatio: 1,
  };
  const mkDom = () => {
    const el = mkNode('div');
    el.style = {};
    el.ownerDocument = { defaultView: win, createElement: (t) => (t === 'canvas' ? { width: 0, height: 0, getContext: () => null } : mkNode(t)) };
    el.addEventListener = () => {}; el.removeEventListener = () => {};
    el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600 });
    el.clientWidth = 800; el.clientHeight = 600;
    return el;
  };
  globalThis.__mkCanvas = mkDom;
  vi.stubGlobal('window', win);
  const ctx2d = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => ({ addColorStop() {} })), set: (t, k, v) => ((t[k] = v), true) });
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) });
  vi.stubGlobal('fetch', vi.fn(route));
  const el = mkDom();
  const e = createEarth(el, { ...config, layers: { bloom: false, stars: false, clouds: false, ...config.layers } }, { assetBase: '../textures/' });
  made.push(e);
  return { e, el };
}
const dots = (e) => { let p = null; e.scene.traverse((o) => { if (o.userData?.overlay === 'dots') p = o; }); return p; };
const drawn = (e) => (dots(e).visible ? dots(e).geometry.drawRange.count : 0);
const worldUni = (e) => { let u = null; e.scene.traverse((o) => { if (o.material?.uniforms?.dayMap) u = o.material.uniforms; }); return u; };
const labelNodes = (el) => allNodes(el).filter((n) => n.dataset.earthGeoLabel !== undefined && n.style.display !== 'none');
const shownCountries = (el) => labelNodes(el).filter((n) => n.dataset.kind === 'country').map((n) => n.children.find((c) => c.dataset.name !== undefined).textContent).sort();
const shownNames = (el) => labelNodes(el).filter((n) => n.dataset.kind !== 'country')
  .map((n) => n.children.find((c) => c.dataset.name !== undefined).textContent).sort();
const SAMPLE = [{ lat: 41, lon: 29, count: 1000 }, { lat: 38.4, lon: 27.1, count: 50 }];

describe('createEarth: kullanici verisine bagli isik', () => {
  afterEach(() => { while (made.length) made.pop().dispose(); vi.unstubAllGlobals(); delete globalThis.__mkCanvas; });

  it('NASA taban sehir isiklari varsayilan KAPALI (cityOn 0); layers.cities true ile acilir (cityOn 1)', async () => {
    const a = mkEarth().e; await a.ready;
    expect(worldUni(a).cityOn.value).toBe(0);
    const b = mkEarth({ layers: { cities: true } }).e; await b.ready;
    expect(worldUni(b).cityOn.value).toBe(1);
  });
  it('0 kullanici: hic cagri yok -> 0 nokta, getUsers bos; setUsers([]) -> yine 0', async () => {
    const { e } = mkEarth(); await e.ready;
    expect(drawn(e)).toBe(0);
    expect(e.getUsers()).toEqual({ points: [], total: 0, dots: 0 });
    e.setUsers(SAMPLE);
    expect(drawn(e)).toBe(2);
    e.setUsers([]);
    expect(drawn(e)).toBe(0);
    expect(e.getUsers().dots).toBe(0);
  });
  it('setUsers: her konumda bir nokta (3 konum -> 3), yaricap 1.004; getUsers ayni veri; ready ONCESI cagri sonradan cizilir', async () => {
    const { e } = mkEarth();
    e.setUsers([...SAMPLE, { lat: 0, lon: 0, count: 7 }]);
    await e.ready;
    expect(drawn(e)).toBe(3);
    const pos = dots(e).geometry.getAttribute('position');
    for (let i = 0; i < 3; i++) expect(Math.hypot(pos.getX(i), pos.getY(i), pos.getZ(i))).toBeCloseTo(1.004, 5);
    expect(e.getUsers().points.map((p) => p.count)).toEqual([1000, 50, 7]);
    expect(e.getUsers().dots).toBe(3);
  });
  it('count artinca parlaklik (aSize) artar; count 0 nokta cizilmez', async () => {
    const { e } = mkEarth(); await e.ready;
    e.setUsers([{ lat: 10, lon: 10, count: 1 }, { lat: 20, lon: 20, count: 1e4 }, { lat: 30, lon: 30, count: 0 }]);
    expect(drawn(e)).toBe(2);
    const sz = dots(e).geometry.getAttribute('aSize');
    // sirada count 1e4 once; elle: w = 4 / 7 -> 1 + 8 / 7 = 2.1428; count 1: w = 0.30103 / 7 -> 1.086
    expect(sz.getX(0)).toBeCloseTo(1 + 8 / 7, 4);
    expect(sz.getX(1)).toBeGreaterThan(1);
    expect(sz.getX(0)).toBeGreaterThan(sz.getX(1));
  });
  it('setUserCount YOK (kirici degisiklik)', async () => {
    const { e } = mkEarth(); await e.ready;
    expect(e.setUserCount).toBeUndefined();
    expect('setUserCount' in e).toBe(false);
  });
  it('name gecersiz tur -> TypeError, durum degismez', async () => {
    const { e } = mkEarth(); await e.ready;
    e.setUsers(SAMPLE);
    expect(() => e.setUsers([{ lat: 1, lon: 1, count: 1, name: 5 }])).toThrow(TypeError);
    expect(drawn(e)).toBe(2);
  });
});

describe('createEarth: kullanici verisine bagli sehir adi', () => {
  afterEach(() => { while (made.length) made.pop().dispose(); vi.unstubAllGlobals(); delete globalThis.__mkCanvas; });
  const cfg = { layers: { cityNames: true }, center: { lat: 40, lon: 28 }, zoom: 3.3 }; // sehir adlari zoom >= 2.2 (NAME_LOD); tam kurede yazi yok

  it('cityNames acik ama 0 kullanici: etiket yok; kullanici gelince eklenir; cikinca kalkar', async () => {
    const { e, el } = mkEarth(cfg); await e.ready; await settle();
    e.render();
    expect(shownNames(el)).toEqual([]);
    e.setUsers([SAMPLE[0]]); e.render();
    expect(shownNames(el)).toEqual(['Istanbul']);
    e.setUsers(SAMPLE); e.render();
    expect(shownNames(el)).toEqual(['Istanbul', 'Izmir']);
    e.setUsers([SAMPLE[1]]); e.render();
    expect(shownNames(el)).toEqual(['Izmir']);
    e.setUsers([]); e.render();
    expect(shownNames(el)).toEqual([]);
  });
  it('name onceligi: name verilen nokta Evim gorunur (Istanbul degil); adsiz yakin nokta en yakin sehri alir', async () => {
    const { e, el } = mkEarth(cfg); await e.ready; await settle();
    e.setUsers([{ lat: 41, lon: 29, count: 10, name: 'Evim' }, { lat: 38.5, lon: 27.0, count: 3 }]); e.render();
    expect(shownNames(el)).toEqual(['Evim', 'Izmir']);
  });
  it('veri sehri olmayan yerde adsiz kullanici: nokta var, etiket yok', async () => {
    const { e, el } = mkEarth({ ...cfg, layers: { cityNames: true } }); await e.ready; await settle();
    e.setUsers([{ lat: -10, lon: 10, count: 10 }]); e.render();
    expect(drawn(e)).toBe(1);
    expect(shownNames(el)).toEqual([]);
  });
  it('ulke adi YALNIZ kullanicisi olan ulkede: 0 kullanici -> ulke adi yok; Turkiye kullanicisi gelince "Türkiye"; kullanici cikinca kalkar', async () => {
    const { e, el } = mkEarth(cfg); await e.ready; await settle();
    e.render();
    expect(shownCountries(el)).toEqual([]);
    e.setUsers([SAMPLE[0]]); e.render();
    expect(shownCountries(el)).toEqual(['Türkiye']);
    e.setUsers([{ lat: -10, lon: 10, count: 10 }]); e.render(); // ulke izgarasinda bos hucre (okyanus): ulke adi yok
    expect(shownCountries(el)).toEqual([]);
    e.setUsers([]); e.render();
    expect(shownCountries(el)).toEqual([]);
  });
  it('etiket stili: sehir 600 13px/16px + opak krem + yeni golge, ulke eski 11px/14px + eski golge', async () => {
    const { e, el } = mkEarth(cfg); await e.ready; await settle();
    e.setUsers([SAMPLE[0]]); e.render();
    const txt = (n) => n.children.find((c) => c.dataset.name !== undefined).style.cssText;
    const city = labelNodes(el).find((n) => n.dataset.kind === 'city'), ctry = labelNodes(el).find((n) => n.dataset.kind === 'country');
    expect(city.style.cssText).toContain('font:600 13px/16px system-ui,sans-serif');
    expect(city.style.cssText).toContain('height:16px');
    expect(txt(city)).toContain('text-shadow:var(--eg-s)');
    expect(ctry.style.cssText).toContain('font:600 11px/14px system-ui,sans-serif');
    expect(ctry.style.cssText).toContain('height:14px');
    expect(txt(ctry)).toContain('text-shadow:var(--eg-sc)');
    expect(ctry.style.transform).toMatch(/, [-\d.]+px\)/); // ulke -7, sehir -8: ayni y icin farkli translate
  });
  it('tam kurede (zoom 0.82, varsayilan) HIC yazi yok: kullanici ve ulke olsa da sehir/ulke adi gorunmez', async () => {
    const { e, el } = mkEarth({ layers: { cityNames: true }, center: { lat: 40, lon: 28 } }); await e.ready; await settle();
    e.setUsers(SAMPLE); e.render();
    expect(labelNodes(el)).toEqual([]);
    e.setView({ zoom: 1.2 }); // ulke adi esigi 1.3: hala yok
    expect(labelNodes(el)).toEqual([]);
    e.setView({ zoom: 2 }); // ulke adlari 1.3 -> 1.7 belirdi, sehir adlari (2.2) henuz yok
    expect(shownCountries(el)).toEqual(['Türkiye']);
    expect(shownNames(el)).toEqual([]);
    e.setView({ zoom: 3.3 });
    expect(shownNames(el)).toEqual(['Istanbul', 'Izmir']);
  });
  it('ulke.json yuklenemezse: sehir adlari surer, onerror BIR kez, kure cokmez', async () => {
    const errs = [];
    const { e, el } = mkEarth(cfg);
    vi.stubGlobal('fetch', vi.fn(async (url) => (String(url).endsWith('ulke.json') ? { ok: false, status: 404, json: async () => ({}) } : route(url))));
    e.onerror = (x) => errs.push(String(x.message || x));
    await e.ready; await settle();
    e.setUsers([SAMPLE[0]]); e.render();
    expect(shownNames(el)).toEqual(['Istanbul']);
    expect(shownCountries(el)).toEqual([]);
    expect(errs.length).toBe(1);
    expect(errs[0]).toMatch(/ulke\.json HTTP 404/);
  });
  it('cityNames kapaliyken kullanici olsa da etiket yok', async () => {
    const { e, el } = mkEarth(); await e.ready; await settle();
    e.setUsers(SAMPLE); e.render();
    expect(shownNames(el)).toEqual([]);
  });
});
