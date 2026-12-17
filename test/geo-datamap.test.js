// Karanlik veri haritasi (opt-in layers.dataMap): src/geo/datamap.js + layer.js/createEarth baglantisi + public/geo/harita.bin.
// Beklenen degerler ELLE hesaplandi (yaninda yazili). Kurallar: varsayilan KAPALI, kapaliyken hic istek yok, cizgi verisi yalniz acik VE
// zoom >= 2.4 iken bir kez istenir; gecis 2.8 -> 3.4 (smoothstep), altinda uzay gorunumu aynen (hicbir nesne cizilmez);
// NGB2 cozucu (haritaCizgi() ile gidis-donus), bozuk girdi RangeError.
import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import zlib from 'node:zlib';
import * as THREE from 'three';
import {
  MAP_ZOOM, MAP_FETCH_ZOOM, MAP_STYLE, LINE_R, mapFade, decodeMap, buildLineGeometry, createDataMapLayer,
} from '../src/geo/datamap.js';
import { haritaCizgi } from '../scripts/veri-hazirla.mjs';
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

// ---- sentetik veri: tur 0 (kiyi) bos, 1 ulke cizgisi, 2 il cizgisi (A+B zincirlenir, C "boundary indicator" elenir, D negatif)
const ls = (coordinates, FEATURECLA) => ({ properties: { FEATURECLA }, geometry: { type: 'LineString', coordinates } });
const GEO0 = { features: [ls([[30, 40], [31, 41], [32, 40]])] };
const GEO1 = { features: [
  ls([[33, 39], [34, 39.5]], 'Admin-1 boundary'),
  ls([[34, 39.5], [35, 38]], 'Admin-1 statistical boundary'),
  ls([[50, 10], [51, 11]], 'Admin-1 boundary indicator'),
  { properties: { FEATURECLA: 'Admin-1 boundary' }, geometry: { type: 'MultiLineString', coordinates: [[[-10.25, -20.75], [-11, -21]]] } },
] };
const KAT = (g0 = GEO0, g1 = GEO1) => [
  { geo: { features: [] }, tol: 0.02 },
  { geo: g0, tol: 0.02 },
  { geo: g1, tol: 0.02, disla: ['Admin-1 boundary indicator'] },
];
const SENT = haritaCizgi(KAT(), { step: 0.01 });
const ab = (buf) => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
const r2 = (a) => Array.from(a, (v) => Math.round(v * 100) / 100);

// ================================================================ zoom -> gecis
describe('mapFade (zoom -> harita gecisi)', () => {
  it('sabitler: gecis 2.8 -> 3.4, cizgi istegi 2.4', () => {
    expect(MAP_ZOOM).toEqual([2.8, 3.4]);
    expect(MAP_FETCH_ZOOM).toBe(2.4);
  });
  it.each([
    [0.82, 0], [2.0, 0], [2.8, 0], // uzay gorunumu
    [2.95, 0.15625], // t = 0.25 -> 0.0625 x 2.5
    [3.1, 0.5], // orta nokta
    [3.25, 0.84375], // t = 0.75 -> 0.5625 x 1.5
    [3.4, 1], [4.5, 1], [9, 1],
  ])('zoom %f -> %f', (z, v) => { expect(mapFade(z)).toBeCloseTo(v, 9); });
  it('NaN / negatif -> 0; monoton artar', () => {
    expect(mapFade(NaN)).toBe(0);
    expect(mapFade(-1)).toBe(0);
    let p = -1;
    for (let z = 2; z <= 5; z += 0.02) { const v = mapFade(z); expect(v).toBeGreaterThanOrEqual(p); p = v; }
  });
  it('stil: kara denizden acik (kiyi okunur), ikisi de koyu', () => {
    const L = (h) => new THREE.Color(h).getHSL({}).l;
    expect(L(MAP_STYLE.land)).toBeGreaterThan(L(MAP_STYLE.sea));
    expect(L(MAP_STYLE.land)).toBeLessThan(0.15);
  });
});

// ================================================================ NGB2 cozucu
describe('decodeMap (haritaCizgi() ile gidis-donus)', () => {
  it('kodlayici sayilari: 0 kiyi, 1 ulke, 2 il (A+B zincirlendi, indicator elendi), 8 nokta', () => {
    expect(SENT.n).toEqual([0, 1, 2]);
    expect(SENT.np).toBe(8);
    expect(Array.from(SENT.buf.subarray(0, 4))).toEqual([78, 71, 66, 50]); // 'NGB2'
    expect(SENT.buf[4]).toBe(100); // S = 1/0.01, isaretsiz varint
    expect(SENT.buf[5]).toBe(3); // K tur
  });
  it('cozulen noktalar girdiyle ayni (0.01 derece), cizgi siniri start dizisinde', () => {
    const d = decodeMap(ab(SENT.buf));
    expect(d.step).toBeCloseTo(0.01, 12);
    expect(d.n).toEqual([0, 1, 2]);
    expect(Array.from(d.start)).toEqual([0, 3, 6, 8]);
    expect(r2(d.lon)).toEqual([30, 31, 32, 33, 34, 35, -10.25, -11]);
    expect(r2(d.lat)).toEqual([40, 41, 40, 39, 39.5, 38, -20.75, -21]);
  });
  it('Uint8Array ve ArrayBuffer ayni sonucu verir', () => {
    expect(r2(decodeMap(new Uint8Array(SENT.buf)).lon)).toEqual(r2(decodeMap(ab(SENT.buf)).lon));
  });
  it('cok baytli varint (|delta| > 63) dogru: 179.99 / -179.99', () => {
    const d = decodeMap(haritaCizgi(KAT({ features: [ls([[179.99, 89], [-179.99, -89]])] }, { features: [] }), { step: 0.01 }).buf);
    expect(r2(d.lon)).toEqual([179.99, -179.99]);
    expect(r2(d.lat)).toEqual([89, -89]);
  });
  it('bos girdi: 0 cizgi', () => {
    const d = decodeMap(haritaCizgi(KAT({ features: [] }, { features: [] }), { step: 0.01 }).buf);
    expect([d.n, d.lon.length, d.start.length]).toEqual([[0, 0, 0], 0, 1]);
  });
  it('bozuk: sihirli bayt / kesik / fazla bayt / k < 2 / olcek 0 / K > 8 / eski NGB1 -> RangeError', () => {
    const b = new Uint8Array(SENT.buf);
    expect(() => decodeMap(new Uint8Array([1, 2, 3, 4, 5, 6, 7]))).toThrow(RangeError);
    expect(() => decodeMap(new Uint8Array(0))).toThrow(RangeError);
    expect(() => decodeMap(b.slice(0, -1))).toThrow(RangeError);
    expect(() => decodeMap(new Uint8Array([...b, 0]))).toThrow(RangeError);
    expect(() => decodeMap(new Uint8Array([78, 71, 66, 50, 100, 1, 1, 1, 0, 0]))).toThrow(RangeError); // k = 1
    expect(() => decodeMap(new Uint8Array([78, 71, 66, 50, 0, 1, 0]))).toThrow(RangeError); // S = 0
    expect(() => decodeMap(new Uint8Array([78, 71, 66, 50, 100, 9, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toThrow(RangeError); // K = 9
    expect(() => decodeMap(new Uint8Array([78, 71, 66, 49, 100, 0, 0]))).toThrow(RangeError); // NGB1
  });
});

// ================================================================ geometri
describe('buildLineGeometry', () => {
  const g = buildLineGeometry(decodeMap(SENT.buf));
  it('tek geometri: 8 nokta, (8 - 3 cizgi) x 2 = 10 indeks, Uint16; cizgiler arasi segment yok', () => {
    expect(g.getAttribute('position').count).toBe(8);
    expect(Array.from(g.index.array)).toEqual([0, 1, 1, 2, 3, 4, 4, 5, 6, 7]);
    expect(g.index.array).toBeInstanceOf(Uint16Array);
  });
  it('yaricap LINE_R; aLine.y tur (bos tur 0 atlanir: 1 ulke, 2 il); aLine.x birikimli buyuk daire acisi', () => {
    const p = g.getAttribute('position'), l = g.getAttribute('aLine');
    for (let i = 0; i < 8; i++) expect(Math.hypot(p.getX(i), p.getY(i), p.getZ(i))).toBeCloseTo(LINE_R, 5);
    expect(Array.from({ length: 8 }, (_, i) => l.getY(i))).toEqual([1, 1, 1, 2, 2, 2, 2, 2]);
    expect([l.getX(0), l.getX(3), l.getX(6)]).toEqual([0, 0, 0]);
    // (40N 30E) -> (41N 31E): cos c = sin40 sin41 + cos40 cos41 cos1 -> c = 0.0230 rad (elle)
    const R = Math.PI / 180, c = Math.acos(Math.sin(40 * R) * Math.sin(41 * R) + Math.cos(40 * R) * Math.cos(41 * R) * Math.cos(R));
    expect(l.getX(1)).toBeCloseTo(c, 4);
    expect(l.getX(2)).toBeGreaterThan(l.getX(1));
  });
  it('65535 ustu nokta -> Uint32 indeks', () => {
    const n = 70000, big = { n: [0, 1, 0], lon: new Float64Array(n).map((_, i) => (i % 3600) / 10 - 180), lat: new Float64Array(n), start: new Uint32Array([0, n]) };
    const b = buildLineGeometry(big);
    expect(b.index.array).toBeInstanceOf(Uint32Array);
    expect(b.getAttribute('aLine').getY(5)).toBe(1);
  });
});

// ================================================================ katman (createDataMapLayer)
// Sahte sahne: scene > [globe > inner > earth (dayMap/nightMap uniformlu), atmo (limbNz + uZoomFade)], glints noktalari globe icinde.
function mkScene() {
  const scene = new THREE.Group(), globe = new THREE.Group(), inner = new THREE.Group();
  const U = (v) => ({ value: v });
  const earth = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), new THREE.ShaderMaterial({ uniforms: {
    dayMap: U(null), nightMap: U(null), userMask: U(null), cityOn: U(0), cityColor: U(new THREE.Color()), cityLow: U(new THREE.Color()),
    geoScale: U(1), lensC: U(new THREE.Vector3(0, 0, 1)),
  } }));
  inner.add(earth); globe.add(inner); scene.add(globe);
  const zf = U(0.25);
  const atmo = new THREE.Mesh(new THREE.SphereGeometry(1.05, 8, 6), new THREE.ShaderMaterial({ uniforms: { limbNz: U(0.3), uZoomFade: zf } }));
  scene.add(atmo);
  const glints = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial());
  glints.userData.overlay = 'glints';
  globe.add(glints);
  return { scene, globe, inner, earth, atmo, zf, glints };
}
function mkMap({ zoom = 0.82, body = SENT.buf, status = 200 } = {}) {
  const s = mkScene();
  const st = { zoom };
  const fetch = vi.fn(async () => ({ ok: status === 200, status, arrayBuffer: async () => ab(body) }));
  const errors = [], renders = vi.fn();
  const layer = createDataMapLayer({
    globe: s.globe, el: { clientHeight: 600 }, win: { fetch }, frame: { c: { x: 0, y: 0, z: 1 }, k: 1 }, url: 'geo/harita.bin',
    getZoom: () => st.zoom, render: renders, onError: (e) => errors.push(e),
  });
  const base = () => s.inner.children.find((o) => o.userData.overlay === 'datamap');
  const lines = () => s.globe.children.find((o) => o.isLineSegments);
  return { ...s, st, fetch, errors, renders, layer, base, lines };
}

describe('createDataMapLayer', () => {
  it('kapali (set cagrilmadi / set(false)): hicbir zoomda istek yok, nesne eklenmez, glints/atmosfer dokunulmaz', async () => {
    const t = mkMap({ zoom: 4.5 });
    t.layer.update();
    t.layer.set(false);
    t.layer.update();
    await settle();
    expect(t.fetch).not.toHaveBeenCalled();
    expect(t.base()).toBeUndefined();
    expect(t.lines()).toBeUndefined();
    expect(t.glints.layers.mask).toBe(1);
    expect(t.atmo.material.uniforms.uZoomFade).toBe(t.zf);
    expect(t.layer.stats()).toEqual({ state: '', segments: 0, fade: 0, visible: false });
  });
  it('acik, uzay zoomu (0.82 / 2.0): istek yok, kabuk yok; 2.4 te bir kez istenir ama gecis 0 (cizilmez)', async () => {
    const t = mkMap({ zoom: 0.82 });
    t.layer.set(true);
    t.st.zoom = 2.0; t.layer.update();
    await settle();
    expect(t.fetch).not.toHaveBeenCalled();
    expect(t.base()).toBeUndefined();
    t.st.zoom = 2.4; t.layer.update(); t.layer.update();
    await settle();
    expect(t.fetch).toHaveBeenCalledTimes(1);
    expect(t.fetch.mock.calls[0][0]).toBe('geo/harita.bin');
    expect(t.layer.stats()).toEqual({ state: 'ok', segments: 5, fade: 0, visible: false });
    expect(t.lines().visible).toBe(false);
    expect(t.base()).toBeUndefined(); // kabuk ilk t > 0 da kurulur
  });
  it('harita kabugu: dunya geometrisi paylasilir, uniform nesneleri dunya ile ortak, derinliksiz, renderOrder 4 (noktalarin alti)', async () => {
    const t = mkMap({ zoom: 3.1 });
    t.layer.set(true);
    await settle();
    const b = t.base();
    expect(b.geometry).toBe(t.earth.geometry);
    const u = b.material.uniforms, eu = t.earth.material.uniforms;
    for (const k of ['dayMap', 'nightMap', 'userMask', 'cityOn', 'geoScale', 'lensC']) expect(u[k]).toBe(eu[k]);
    expect(u.uT.value).toBeCloseTo(0.5, 9);
    expect(b.visible).toBe(true);
    expect(b.material.depthTest).toBe(false);
    expect(b.renderOrder).toBe(4);
    expect(t.lines().renderOrder).toBe(4.5);
    expect(t.lines().isLine && t.lines().isLineSegments).toBe(true);
    expect(t.renders).toHaveBeenCalled();
  });
  it('zoom -> uniform: cizgi alfasi = stil alfasi x gecis; kesik periyodu; atmosfer x (1 - 0.85 t); glints t > 0.25 te gizli', async () => {
    const t = mkMap({ zoom: 3.4 });
    t.layer.set(true);
    await settle();
    const u = t.lines().material.uniforms, L = MAP_STYLE.lines;
    expect([u.uA.value.x, u.uA.value.y, u.uA.value.z]).toEqual([L[0][1], L[1][1], L[2][1]]);
    expect(u.uDash.value).toBeCloseTo((3.4 * 600) / 2 / 6, 9); // 170
    expect(u.uOn.value).toBe(0.5);
    expect(t.atmo.material.uniforms.uZoomFade).not.toBe(t.zf);
    expect(t.atmo.material.uniforms.uZoomFade.value).toBeCloseTo(0.25 * 0.15, 9);
    expect(t.glints.layers.mask).toBe(2 ** 31);
    t.st.zoom = 3.1; t.layer.update();
    expect(u.uA.value.y).toBeCloseTo(L[1][1] * 0.5, 9);
    expect(t.atmo.material.uniforms.uZoomFade.value).toBeCloseTo(0.25 * (1 - 0.425), 9);
    t.st.zoom = 2.5; t.layer.update(); // uzaya donus: her sey eski haline
    expect(t.base().visible).toBe(false);
    expect(t.lines().visible).toBe(false);
    expect(t.glints.layers.mask).toBe(1);
    expect(t.atmo.material.uniforms.uZoomFade.value).toBeCloseTo(0.25, 9);
    expect(t.glints.visible).toBe(true); // visible bayragina dokunulmaz (dots.js yonetir)
  });
  it('set(false): gizlenir, yeni istek yok; set(true): yeniden indirmeden gorunur', async () => {
    const t = mkMap({ zoom: 4.5 });
    t.layer.set(true);
    await settle();
    t.layer.set(false);
    expect(t.base().visible).toBe(false);
    expect(t.lines().visible).toBe(false);
    expect(t.layer.stats().fade).toBe(0);
    t.layer.set(true);
    await settle();
    expect(t.lines().visible).toBe(true);
    expect(t.fetch).toHaveBeenCalledTimes(1);
  });
  it('HTTP 404 / bozuk veri: onError bir kez, cizgi yok, cokme yok (kabuk yine cizilir); kapat-ac yeniden dener', async () => {
    for (const o of [{ status: 404 }, { body: new Uint8Array([9, 9, 9]) }]) {
      const t = mkMap({ zoom: 3.4, ...o });
      t.layer.set(true);
      await settle();
      t.layer.update();
      expect(t.errors.length).toBe(1);
      expect(t.layer.stats().state).toBe('fail');
      expect(t.lines()).toBeUndefined();
      expect(t.base().visible).toBe(true);
      t.layer.set(false);
      t.layer.set(true);
      await settle();
      expect(t.fetch).toHaveBeenCalledTimes(2);
    }
  });
  it('dunya mesh i yoksa kabuk atlanir (cokme yok), cizgiler yine eklenir', async () => {
    const globe = new THREE.Group(), fetch = vi.fn(async () => ({ ok: true, status: 200, arrayBuffer: async () => ab(SENT.buf) }));
    const layer = createDataMapLayer({ globe, el: { clientHeight: 600 }, win: { fetch }, frame: { c: { x: 0, y: 0, z: 1 }, k: 1 }, url: 'u', getZoom: () => 4, render() {}, onError() {} });
    layer.set(true);
    await settle();
    expect(globe.children.length).toBe(1);
    expect(layer.stats().visible).toBe(false);
    layer.dispose();
  });
  it('dispose: nesneler kaldirilir, dunya geometrisi dispose edilmez, glints/atmosfer geri; cift dispose guvenli; indirme sirasinda dispose', async () => {
    const t = mkMap({ zoom: 3.4 });
    t.layer.set(true);
    await settle();
    const gd = vi.spyOn(t.earth.geometry, 'dispose');
    t.layer.dispose(); t.layer.dispose();
    expect(t.base()).toBeUndefined();
    expect(t.lines()).toBeUndefined();
    expect(gd).not.toHaveBeenCalled();
    expect(t.glints.layers.mask).toBe(1);
    expect(t.atmo.material.uniforms.uZoomFade).toBe(t.zf);
    const u = mkMap({ zoom: 3.4 });
    u.layer.set(true);
    u.layer.dispose();
    await settle();
    expect(u.lines()).toBeUndefined();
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
const mkFetch = () => vi.fn(async (url) => (String(url).endsWith('harita.bin')
  ? { ok: true, status: 200, arrayBuffer: async () => ab(SENT.buf) }
  : { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0), json: async () => ({}) }));
const urls = (f) => f.mock.calls.map((c) => String(c[0]));
const mapObjs = (e, kind) => { const r = []; e.scene.traverse((o) => { if (o.userData?.overlay === kind) r.push(o); }); return r; };
const zoomTo = (e, zoom) => { e.setView({ zoom }); e.render(); };

describe('createEarth: layers.dataMap', () => {
  afterEach(() => { while (made.length) made.pop().dispose(); });
  it('varsayilan KAPALI: getGeo dataMap false; en yakin zoomda bile harita.bin istenmez, sahnede harita yok', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {}); // zoom 4.5: gece yamasi sahte ortamda createImageBitmap bulamaz (ilgisiz)
    const f = mkFetch(); vi.stubGlobal('fetch', f);
    const e = mkEarth();
    await e.ready;
    expect(e.getGeo()).toEqual({ cityNames: false, dataMap: false });
    zoomTo(e, 4.5);
    await settle();
    expect(f).not.toHaveBeenCalled();
    expect(mapObjs(e, 'datamap').length + mapObjs(e, 'datamap-lines').length).toBe(0);
  });
  it('layers.dataMap true: uzay zoomlarinda istek/kabuk yok; 3.4 te yalniz ../geo/harita.bin, tek kabuk + tek cizgi nesnesi', async () => {
    const f = mkFetch(); vi.stubGlobal('fetch', f);
    const e = mkEarth({ layers: { dataMap: true } });
    const errs = [];
    e.onerror = (x) => errs.push(x);
    await e.ready;
    await settle();
    zoomTo(e, 2.0);
    await settle();
    expect(e.getGeo()).toEqual({ cityNames: false, dataMap: true });
    expect(f).not.toHaveBeenCalled();
    expect(mapObjs(e, 'datamap').length).toBe(0);
    zoomTo(e, 3.4);
    await settle();
    e.render();
    expect(urls(f)).toEqual(['../geo/harita.bin']);
    const [b] = mapObjs(e, 'datamap');
    expect(b.visible).toBe(true);
    expect(b.material.uniforms.uT.value).toBe(1);
    expect(b.material.uniforms.dayMap).toBe(b.parent.children[0].material.uniforms.dayMap); // dunya malzemesiyle ortak
    expect(mapObjs(e, 'datamap-lines').length).toBe(1);
    expect(errs).toEqual([]);
  });
  it('setGeo({dataMap}) ac-kapa: istek bir kez; gecersiz tur TypeError; geo.dataMapUrl onceliklidir', async () => {
    const f = mkFetch(); vi.stubGlobal('fetch', f);
    const e = mkEarth({ geo: { dataMapUrl: 'https://cdn.test/b/harita.bin' } });
    await e.ready;
    zoomTo(e, 3.4);
    e.setGeo({ dataMap: true });
    await settle();
    e.render();
    await settle();
    expect(urls(f)).toEqual(['https://cdn.test/b/harita.bin']);
    e.setGeo({ dataMap: false });
    e.render();
    expect(mapObjs(e, 'datamap-lines')[0].visible).toBe(false);
    expect(mapObjs(e, 'datamap')[0].visible).toBe(false);
    e.setGeo({ dataMap: true });
    e.render();
    await settle();
    expect(mapObjs(e, 'datamap-lines')[0].visible).toBe(true);
    expect(f).toHaveBeenCalledTimes(1);
    expect(() => e.setGeo({ dataMap: 'evet' })).toThrow(TypeError);
    expect(e.getGeo()).toEqual({ cityNames: false, dataMap: true });
  });
  it('gecersiz geo.dataMapUrl (sayi): onerror TypeError, istek yok', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const f = mkFetch(); vi.stubGlobal('fetch', f);
    const e = mkEarth({ layers: { dataMap: true }, geo: { dataMapUrl: 5 } });
    const errs = [];
    e.onerror = (x) => errs.push(x);
    await e.ready;
    zoomTo(e, 3.4);
    await settle();
    expect(errs.length).toBe(1);
    expect(errs[0]).toBeInstanceOf(TypeError);
    expect(f).not.toHaveBeenCalled();
  });
});

// ================================================================ public/geo/harita.bin
describe('public/geo/harita.bin butunlugu', () => {
  const buf = fs.readFileSync(new URL('../public/geo/harita.bin', import.meta.url));
  it('boyut butcesi: ham <= 200 KB, gzip <= 140 KB (yalniz dataMap acik ve zoom >= 2.4 iken indirilir)', () => {
    expect(buf.length).toBeLessThanOrEqual(200 * 1024);
    expect(zlib.gzipSync(buf, { level: 9 }).length).toBeLessThanOrEqual(140 * 1024);
  });
  it('cozulur; 3 tur (kiyi bos: dokudan), ulke > 150, il > 3000 cizgi; koordinatlar gecerli; Turkiye kutusunda il ve ulke noktalari var', () => {
    const d = decodeMap(buf);
    expect(d.n.length).toBe(3);
    expect(d.n[0]).toBe(0);
    expect(d.n[1]).toBeGreaterThan(150);
    expect(d.n[2]).toBeGreaterThan(3000);
    let tr1 = 0, tr2 = 0, bad = 0;
    for (let i = 0; i < d.start.length - 1; i++) {
      for (let j = d.start[i]; j < d.start[i + 1]; j++) {
        if (!(Math.abs(d.lon[j]) <= 180 && Math.abs(d.lat[j]) <= 90)) bad++;
        if (d.lon[j] > 26 && d.lon[j] < 45 && d.lat[j] > 36 && d.lat[j] < 42) i < d.n[1] ? tr1++ : tr2++;
      }
    }
    expect(bad).toBe(0);
    expect(tr1).toBeGreaterThan(20); // komsu kara sinirlari
    expect(tr2).toBeGreaterThan(500); // 81 il
  });
});
