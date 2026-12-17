// Sinir cizgileri (opt-in layers.borders): src/geo/borders.js + layer.js/createEarth baglantisi + public/geo/sinir.bin.
// Beklenen degerler ELLE hesaplandi (yaninda yazili). Kurallar: varsayilan KAPALI, kapaliyken hic istek yok, veri yalniz acik VE
// zoom >= 1 iken bir kez istenir, zoom -> alfa rampasi, NGB1 cozucu (sinirlar() ile gidis-donus), bozuk girdi RangeError.
import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import zlib from 'node:zlib';
import * as THREE from 'three';
import {
  BORDER_LOD, BORDER_R, BORDER_FETCH_ZOOM, rampAt, borderAlpha, decodeBorders, buildBorderGeometry, createBorderLayer,
} from '../src/geo/borders.js';
import { sinirlar } from '../scripts/veri-hazirla.mjs';
import { createEarth } from '../src/createEarth.js';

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
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); delete globalThis.__mkCanvas; });

// ---- sentetik veri: 1 ulke cizgisi + 2 il cizgisi (A+B zincirlenir, C "boundary indicator" elenir, D negatif koordinat)
const ls = (coordinates, FEATURECLA) => ({ properties: { FEATURECLA }, geometry: { type: 'LineString', coordinates } });
const GEO0 = { features: [ls([[30, 40], [31, 41], [32, 40]])] };
const GEO1 = { features: [
  ls([[33, 39], [34, 39.5]], 'Admin-1 boundary'),
  ls([[34, 39.5], [35, 38]], 'Admin-1 statistical boundary'),
  ls([[50, 10], [51, 11]], 'Admin-1 boundary indicator'),
  { properties: { FEATURECLA: 'Admin-1 boundary' }, geometry: { type: 'MultiLineString', coordinates: [[[-10.25, -20.75], [-11, -21]]] } },
] };
const AYAR = { step: 0.01, tol: 0.02, disla: ['Admin-1 boundary indicator'] };
const SENT = sinirlar(GEO0, GEO1, AYAR);
const ab = (buf) => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
const r2 = (a) => Array.from(a, (v) => Math.round(v * 100) / 100);

// ================================================================ zoom -> alfa
describe('borderAlpha / rampAt (zoom -> opaklik)', () => {
  it('rampa duraklari: ulke 1.2 -> 0, 1.8 -> 0.42, 4.5 -> 0.62; il 1.8 -> 0, 2.6 -> 0.3, 4.5 -> 0.46', () => {
    expect(BORDER_LOD.country).toEqual([[1.2, 0], [1.8, 0.42], [4.5, 0.62]]);
    expect(BORDER_LOD.region).toEqual([[1.8, 0], [2.6, 0.3], [4.5, 0.46]]);
  });
  it.each([
    // [zoom, ulke, il] elle: dogrusal ara deger
    [0.82, 0, 0], // varsayilan tam kure: ikisi de gorunmez
    [1.2, 0, 0],
    [1.5, 0.21, 0], // 0.42 * 0.3/0.6
    [1.8, 0.42, 0],
    [2.2, 0.42 + 0.2 * (0.4 / 2.7), 0.15], // ulke 0.44963; il 0.3 * 0.4/0.8
    [2.6, 0.42 + 0.2 * (0.8 / 2.7), 0.3],
    [3.4, 0.42 + 0.2 * (1.6 / 2.7), 0.3 + 0.16 * (0.8 / 1.9)], // kaplamasiz en yakin: ulke 0.53852, il 0.36737
    [4.5, 0.62, 0.46], // dosemeli en yakin
    [9, 0.62, 0.46], // son degerde sabit
  ])('zoom %f -> ulke %f, il %f', (z, c, r) => {
    const a = borderAlpha(z);
    expect(a.country).toBeCloseTo(c, 6);
    expect(a.region).toBeCloseTo(r, 6);
  });
  it('NaN / negatif zoom -> 0 (ilk durak); rampa monoton artar', () => {
    expect(borderAlpha(NaN)).toEqual({ country: 0, region: 0 });
    expect(borderAlpha(-1)).toEqual({ country: 0, region: 0 });
    let p = { country: -1, region: -1 };
    for (let z = 0.5; z <= 5; z += 0.05) {
      const a = borderAlpha(z);
      expect(a.country).toBeGreaterThanOrEqual(p.country);
      expect(a.region).toBeGreaterThanOrEqual(p.region);
      p = a;
    }
  });
  it('rampAt genel: tek durak sabit', () => {
    expect(rampAt([[1, 0.5]], 0)).toBe(0.5);
    expect(rampAt([[1, 0.5]], 7)).toBe(0.5);
  });
  it('veri istegi esigi zoom 1.0 (ulke cizgisinin belirdigi 1.2 den once, tam kure 0.82 den sonra)', () => {
    expect(BORDER_FETCH_ZOOM).toBe(1);
  });
});

// ================================================================ NGB1 cozucu
describe('decodeBorders (sinirlar() ile gidis-donus)', () => {
  it('kodlayici sayilari: 1 ulke, 2 il (A+B zincirlendi, indicator elendi), 8 nokta', () => {
    expect([SENT.n0, SENT.n1, SENT.np]).toEqual([1, 2, 8]);
    expect(Array.from(SENT.buf.subarray(0, 4))).toEqual([78, 71, 66, 49]); // 'NGB1'
    expect(SENT.buf[4]).toBe(100); // S = 1/0.01, isaretsiz varint (zigzag degil)
  });
  it('cozulen noktalar girdiyle ayni (0.01 derece), cizgi siniri start dizisinde', () => {
    const d = decodeBorders(ab(SENT.buf));
    expect(d.step).toBeCloseTo(0.01, 12);
    expect([d.n0, d.n1]).toEqual([1, 2]);
    expect(Array.from(d.start)).toEqual([0, 3, 6, 8]);
    expect(r2(d.lon)).toEqual([30, 31, 32, 33, 34, 35, -10.25, -11]);
    expect(r2(d.lat)).toEqual([40, 41, 40, 39, 39.5, 38, -20.75, -21]);
  });
  it('Uint8Array ve ArrayBuffer ayni sonucu verir', () => {
    expect(r2(decodeBorders(new Uint8Array(SENT.buf)).lon)).toEqual(r2(decodeBorders(ab(SENT.buf)).lon));
  });
  it('cok baytli varint (|delta| > 63) dogru: 179.99 / -179.99', () => {
    const b = sinirlar({ features: [ls([[179.99, 89], [-179.99, -89]])] }, { features: [] }, AYAR).buf;
    const d = decodeBorders(b);
    expect(r2(d.lon)).toEqual([179.99, -179.99]);
    expect(r2(d.lat)).toEqual([89, -89]);
  });
  it('bos girdi: 0 cizgi', () => {
    const d = decodeBorders(sinirlar({ features: [] }, { features: [] }, AYAR).buf);
    expect([d.n0, d.n1, d.lon.length, d.start.length]).toEqual([0, 0, 0, 1]);
  });
  it('bozuk: sihirli bayt yok / kesik / fazla bayt / k < 2 / olcek 0 -> RangeError', () => {
    const b = new Uint8Array(SENT.buf);
    expect(() => decodeBorders(new Uint8Array([1, 2, 3, 4, 5, 6, 7]))).toThrow(RangeError);
    expect(() => decodeBorders(new Uint8Array(0))).toThrow(RangeError);
    expect(() => decodeBorders(b.slice(0, -1))).toThrow(RangeError);
    expect(() => decodeBorders(new Uint8Array([...b, 0]))).toThrow(RangeError);
    expect(() => decodeBorders(new Uint8Array([78, 71, 66, 49, 100, 1, 0, 1, 0, 0]))).toThrow(RangeError); // k = 1
    expect(() => decodeBorders(new Uint8Array([78, 71, 66, 49, 0, 0, 0]))).toThrow(RangeError); // S = 0
  });
});

// ================================================================ geometri
describe('buildBorderGeometry', () => {
  const d = decodeBorders(SENT.buf);
  const g = buildBorderGeometry(d);
  it('tek geometri: 8 nokta, (8 - 3 cizgi) x 2 = 10 indeks, Uint16; cizgiler arasi segment yok', () => {
    expect(g.getAttribute('position').count).toBe(8);
    expect(g.index.count).toBe(10);
    expect(g.index.array).toBeInstanceOf(Uint16Array);
    expect(Array.from(g.index.array)).toEqual([0, 1, 1, 2, 3, 4, 4, 5, 6, 7]);
  });
  it('yaricap BORDER_R; aLine.y tur (0 ulke, 1 il); aLine.x cizgi basinda 0, buyuk daire acisi birikir', () => {
    const p = g.getAttribute('position'), l = g.getAttribute('aLine');
    for (let i = 0; i < 8; i++) expect(Math.hypot(p.getX(i), p.getY(i), p.getZ(i))).toBeCloseTo(BORDER_R, 5);
    expect(Array.from({ length: 8 }, (_, i) => l.getY(i))).toEqual([0, 0, 0, 1, 1, 1, 1, 1]);
    expect([l.getX(0), l.getX(3), l.getX(6)]).toEqual([0, 0, 0]);
    // (40N 30E) -> (41N 31E) merkez acisi: cos c = sin40 sin41 + cos40 cos41 cos1 -> c = 0.0230 rad (elle, haversine ile ayni)
    const R = Math.PI / 180, c = Math.acos(Math.sin(40 * R) * Math.sin(41 * R) + Math.cos(40 * R) * Math.cos(41 * R) * Math.cos(R));
    expect(l.getX(1)).toBeCloseTo(c, 4);
    expect(l.getX(2)).toBeGreaterThan(l.getX(1));
  });
  it('65535 ustu nokta -> Uint32 indeks', () => {
    const n = 70000, big = { n0: 1, n1: 0, lon: new Float64Array(n).map((_, i) => (i % 3600) / 10 - 180), lat: new Float64Array(n), start: new Uint32Array([0, n]) };
    expect(buildBorderGeometry(big).index.array).toBeInstanceOf(Uint32Array);
  });
});

// ================================================================ katman (createBorderLayer)
function mkBorder({ zoom = 0.82, body = SENT.buf, status = 200 } = {}) {
  const globe = new THREE.Group();
  const st = { zoom };
  const fetch = vi.fn(async () => ({ ok: status === 200, status, arrayBuffer: async () => ab(body) }));
  const errors = [], renders = vi.fn();
  const layer = createBorderLayer({
    globe, el: { clientHeight: 600 }, win: { fetch }, frame: { c: { x: 0, y: 0, z: 1 }, k: 1 }, url: 'geo/sinir.bin',
    getZoom: () => st.zoom, render: renders, onError: (e) => errors.push(e),
  });
  const mesh = () => globe.children.find((o) => o.isLineSegments);
  return { globe, st, fetch, errors, renders, layer, mesh };
}

describe('createBorderLayer', () => {
  it('kapali (set cagrilmadi / set(false)): hicbir zoomda istek yok, sahne bos', async () => {
    const t = mkBorder({ zoom: 4.5 });
    t.layer.update();
    t.layer.set(false);
    t.layer.update();
    await settle();
    expect(t.fetch).not.toHaveBeenCalled();
    expect(t.globe.children.length).toBe(0);
    expect(t.layer.stats()).toEqual({ state: '', segments: 0, visible: false });
  });
  it('acik ama tam kure (0.82): istek yok; zoom 1.0 a gelince bir kez istenir', async () => {
    const t = mkBorder({ zoom: 0.82 });
    t.layer.set(true);
    t.layer.update();
    await settle();
    expect(t.fetch).not.toHaveBeenCalled();
    t.st.zoom = 1.0;
    t.layer.update();
    t.layer.update();
    await settle();
    expect(t.fetch).toHaveBeenCalledTimes(1);
    expect(t.fetch.mock.calls[0][0]).toBe('geo/sinir.bin');
    expect(t.layer.stats()).toEqual({ state: 'ok', segments: 5, visible: false }); // zoom 1.0 < 1.2: alfa 0 -> cizilmez
  });
  it('tek LineSegments nesnesi, gl.LINES bayraklari, derinlik testi yok, bulutun altinda (renderOrder -1)', async () => {
    const t = mkBorder({ zoom: 3 });
    t.layer.set(true);
    await settle();
    expect(t.globe.children.length).toBe(1);
    const m = t.mesh();
    expect(m.isLine && m.isLineSegments).toBe(true);
    expect(m.material.depthTest).toBe(false);
    expect(m.material.transparent).toBe(true);
    expect(m.renderOrder).toBe(-1);
    expect(m.frustumCulled).toBe(false);
    expect(t.renders).toHaveBeenCalled();
  });
  it('zoom -> uniform: uA0/uA1 = borderAlpha(zoom), uDash = zoom x yukseklik / 2 / (2 + 2.6); gorunurluk', async () => {
    const t = mkBorder({ zoom: 3 });
    t.layer.set(true);
    await settle();
    const u = t.mesh().material.uniforms;
    expect(u.uA0.value).toBeCloseTo(borderAlpha(3).country, 9);
    expect(u.uA1.value).toBeCloseTo(borderAlpha(3).region, 9);
    expect(u.uDash.value).toBeCloseTo((3 * 600) / 2 / 4.6, 9); // 195.652
    expect(u.uOn.value).toBeCloseTo(2 / 4.6, 9);
    expect(t.mesh().visible).toBe(true);
    t.st.zoom = 1.1; t.layer.update();
    expect(t.mesh().visible).toBe(false); // iki alfa da 0
    t.st.zoom = 1.5; t.layer.update();
    expect(t.mesh().visible).toBe(true); // ulke 0.21, il 0
    expect(u.uA1.value).toBe(0);
  });
  it('set(false): gizlenir, yeni istek yok; set(true): yeniden indirmeden gorunur', async () => {
    const t = mkBorder({ zoom: 3 });
    t.layer.set(true);
    await settle();
    t.layer.set(false);
    expect(t.mesh().visible).toBe(false);
    t.layer.set(true);
    await settle();
    expect(t.mesh().visible).toBe(true);
    expect(t.fetch).toHaveBeenCalledTimes(1);
  });
  it('HTTP 404 / bozuk veri: onError bir kez, sahne bos, cokme yok; kapat-ac yeniden dener', async () => {
    for (const o of [{ status: 404 }, { body: new Uint8Array([9, 9, 9]) }]) {
      const t = mkBorder({ zoom: 3, ...o });
      t.layer.set(true);
      await settle();
      t.layer.update();
      expect(t.errors.length).toBe(1);
      expect(t.layer.stats().state).toBe('fail');
      expect(t.globe.children.length).toBe(0);
      t.layer.set(false);
      t.layer.set(true);
      await settle();
      expect(t.fetch).toHaveBeenCalledTimes(2);
    }
  });
  it('dispose: nesne kaldirilir, cift dispose guvenli; indirme sirasinda dispose -> sahneye eklenmez', async () => {
    const t = mkBorder({ zoom: 3 });
    t.layer.set(true);
    await settle();
    t.layer.dispose(); t.layer.dispose();
    expect(t.globe.children.length).toBe(0);
    const u = mkBorder({ zoom: 3 });
    u.layer.set(true);
    u.layer.dispose();
    await settle();
    expect(u.globe.children.length).toBe(0);
    expect(u.errors).toEqual([]);
  });
});

// ================================================================ createEarth baglantisi (sahte WebGL)
function mkNode(tag = 'div') {
  const n = {
    tag, style: {}, dataset: {}, children: [], parent: null, textContent: '',
    appendChild(c) { c.parent = n; n.children.push(c); return c; },
    remove() { if (n.parent) n.parent.children = n.parent.children.filter((x) => x !== n); n.parent = null; },
  };
  return n;
}
function mkDom(win) {
  const el = mkNode('div');
  el.ownerDocument = { defaultView: win, createElement: (t) => (t === 'canvas' ? { width: 0, height: 0, getContext: () => null } : mkNode(t)) };
  el.addEventListener = () => {}; el.removeEventListener = () => {};
  el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600 });
  el.clientWidth = 800; el.clientHeight = 600;
  return el;
}
const made = [];
function mkEarth(config = {}) {
  const win = {
    performance: { now: () => 0 }, addEventListener() {}, removeEventListener() {},
    requestAnimationFrame: () => 1, cancelAnimationFrame() {}, getComputedStyle: () => ({ position: 'relative' }), devicePixelRatio: 1,
  };
  globalThis.__mkCanvas = () => mkDom(win);
  vi.stubGlobal('window', win);
  const ctx2d = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => ({ addColorStop() {} })), set: (t, k, v) => ((t[k] = v), true) });
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) });
  const e = createEarth(mkDom(win), { ...config, layers: { bloom: false, stars: false, clouds: false, cities: false, ...config.layers } }, { assetBase: '../textures/' });
  made.push(e);
  return e;
}
const mkFetch = () => vi.fn(async (url) => (String(url).endsWith('sinir.bin')
  ? { ok: true, status: 200, arrayBuffer: async () => ab(SENT.buf) }
  : { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0), json: async () => ({}) }));
const urls = (f) => f.mock.calls.map((c) => String(c[0]));
const borderObjs = (e) => { const r = []; e.scene.traverse((o) => { if (o.userData?.overlay === 'borders') r.push(o); }); return r; };
const zoomTo = (e, zoom) => { e.setView({ zoom }); e.render(); };

describe('createEarth: layers.borders', () => {
  afterEach(() => { while (made.length) made.pop().dispose(); });
  it('varsayilan KAPALI: getGeo borders false; en yakin zoomda bile sinir.bin istenmez, sahnede cizgi yok', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {}); // zoom 4.5: gece yamasi sahte ortamda createImageBitmap bulamaz (ilgisiz uyari)
    const f = mkFetch(); vi.stubGlobal('fetch', f);
    const e = mkEarth();
    await e.ready;
    expect(e.getGeo()).toEqual({ cityNames: false, borders: false });
    zoomTo(e, 4.5);
    await settle();
    expect(f).not.toHaveBeenCalled();
    expect(borderObjs(e).length).toBe(0);
  });
  it('layers.borders true: tam kurede istek yok; yaklasinca yalniz ../geo/sinir.bin (sehir.json yok), tek nesne eklenir', async () => {
    const f = mkFetch(); vi.stubGlobal('fetch', f);
    const e = mkEarth({ layers: { borders: true } });
    const errs = [];
    e.onerror = (x) => errs.push(x);
    await e.ready;
    await settle();
    e.render();
    await settle();
    expect(e.getGeo()).toEqual({ cityNames: false, borders: true });
    expect(f).not.toHaveBeenCalled(); // varsayilan zoom 0.82 < 1.0
    zoomTo(e, 3);
    await settle();
    expect(urls(f)).toEqual(['../geo/sinir.bin']);
    expect(borderObjs(e).length).toBe(1);
    expect(errs).toEqual([]);
  });
  it('setGeo({borders}) ac-kapa: istek bir kez; gecersiz tur TypeError; geo.bordersUrl onceliklidir', async () => {
    const f = mkFetch(); vi.stubGlobal('fetch', f);
    const e = mkEarth({ geo: { bordersUrl: 'https://cdn.test/b/sinir.bin' } });
    await e.ready;
    zoomTo(e, 3);
    e.setGeo({ borders: true });
    await settle();
    e.render();
    await settle();
    expect(urls(f)).toEqual(['https://cdn.test/b/sinir.bin']);
    e.setGeo({ borders: false });
    e.render();
    expect(borderObjs(e)[0].visible).toBe(false);
    e.setGeo({ borders: true });
    e.render();
    await settle();
    expect(borderObjs(e)[0].visible).toBe(true);
    expect(f).toHaveBeenCalledTimes(1);
    expect(() => e.setGeo({ borders: 'evet' })).toThrow(TypeError);
    expect(e.getGeo()).toEqual({ cityNames: false, borders: true });
  });
  it('gecersiz geo.bordersUrl (sayi): onerror TypeError, istek yok', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const f = mkFetch(); vi.stubGlobal('fetch', f);
    const e = mkEarth({ layers: { borders: true }, geo: { bordersUrl: 5 } });
    const errs = [];
    e.onerror = (x) => errs.push(x);
    await e.ready;
    zoomTo(e, 3);
    await settle();
    expect(errs.length).toBe(1);
    expect(errs[0]).toBeInstanceOf(TypeError);
    expect(f).not.toHaveBeenCalled();
  });
});

// ================================================================ public/geo/sinir.bin
describe('public/geo/sinir.bin butunlugu', () => {
  const buf = fs.readFileSync(new URL('../public/geo/sinir.bin', import.meta.url));
  it('boyut butcesi: ham <= 200 KB, gzip <= 140 KB (yalniz borders acilinca indirilir)', () => {
    expect(buf.length).toBeLessThanOrEqual(200 * 1024);
    expect(zlib.gzipSync(buf, { level: 9 }).length).toBeLessThanOrEqual(140 * 1024);
  });
  it('cozulur; ulke > 150, il > 3000 cizgi; koordinatlar gecerli; Turkiye kutusunda il ve ulke noktalari var', () => {
    const d = decodeBorders(buf);
    expect(d.n0).toBeGreaterThan(150);
    expect(d.n1).toBeGreaterThan(3000);
    let tr0 = 0, tr1 = 0, bad = 0;
    for (let i = 0; i < d.n0 + d.n1; i++) {
      for (let j = d.start[i]; j < d.start[i + 1]; j++) {
        if (!(Math.abs(d.lon[j]) <= 180 && Math.abs(d.lat[j]) <= 90)) bad++;
        if (d.lon[j] > 26 && d.lon[j] < 45 && d.lat[j] > 36 && d.lat[j] < 42) i < d.n0 ? tr0++ : tr1++;
      }
    }
    expect(bad).toBe(0);
    expect(tr0).toBeGreaterThan(20); // Bulgaristan/Yunanistan/Gurcistan/Ermenistan/Iran/Irak/Suriye kara sinirlari
    expect(tr1).toBeGreaterThan(500); // 81 il
  });
});
