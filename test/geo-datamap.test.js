// Karanlik veri haritasi (opt-in layers.dataMap): src/geo/datamap.js + layer.js/createEarth baglantisi + public/geo/harita.bin.
// Beklenen degerler ELLE hesaplandi (yaninda yazili). Kurallar: varsayilan KAPALI, kapaliyken hic istek yok, cizgi verisi yalniz acik VE
// zoom >= MAP_FETCH_ZOOM (2.6) iken bir kez istenir; kademeli gecis (smoothstep): zemin 2.4 -> 2.8, kiyi 2.6 -> 3.0, ulke 2.8 -> 3.2,
// il 3.0 -> 3.4 (tur 3 bos, il gecisini paylasir);
// zemin gecisinin altinda uzay gorunumu aynen (hicbir nesne cizilmez);
// NGB2 cozucu (haritaCizgi() ile gidis-donus), bozuk girdi RangeError.
import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import zlib from 'node:zlib';
import * as THREE from 'three';
import {
  MAP_ZOOM, ADMIN1_ZOOM, MAP_FETCH_ZOOM, MAP_STYLE, MAP_DASH, LINE_R, mapFade, decodeMap, buildLineGeometry,
  createDataMapLayer, LINE_FADES, AREA_FADES, COAST_ZOOM, COUNTRY_ZOOM, COUNTRY_FAR, AREA_R, decodeAreas, splitEdges, coastSegments,
  buildAreaGeometry,
} from '../src/geo/datamap.js';
import { haritaCizgi, povSinirlar, haritaAlan } from '../scripts/veri-hazirla.mjs';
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
// ---- sentetik zemin (NGP1): tur 0 kara = 10x10 kare, icinde 2x2 delik (gol) ; tur 1 bos; tur 2 gol = delikle ayni kare
const poly = (...rings) => ({ properties: {}, geometry: { type: 'Polygon', coordinates: rings } });
const SQ = (x, y, w) => [[x, y], [x + w, y], [x + w, y + w], [x, y + w], [x, y]];
const AREA = await haritaAlan([
  { geos: [{ features: [poly(SQ(20, 30, 10), SQ(24, 34, 2).reverse())] }], tol: 0 },
  { geos: [{ features: [] }], tol: 0 },
  { geos: [{ features: [poly(SQ(24, 34, 2))] }], tol: 0 },
], { step: 0.01 });
const ab = (buf) => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
const r2 = (a) => Array.from(a, (v) => Math.round(v * 100) / 100);

// ================================================================ zoom -> gecis
describe('mapFade (zoom -> harita gecisi)', () => {
  it('sabitler: zemin 2.4 -> 2.8, il 3.0 -> 3.4, cizgi istegi 2.6', () => {
    expect(MAP_ZOOM).toEqual([2.4, 2.8]);
    expect(ADMIN1_ZOOM).toEqual([3.0, 3.4]);
    expect(MAP_FETCH_ZOOM).toBe(2.6);
  });
  it.each([
    [0.82, 0], [1.5, 0], [2.4, 0], // uzay gorunumu
    [2.5, 0.15625], // t = 0.25 -> 0.0625 x 2.5
    [2.6, 0.5], // orta nokta
    [2.7, 0.84375], // t = 0.75 -> 0.5625 x 1.5
    [2.8, 1], [4.5, 1], [9, 1],
  ])('zoom %f -> %f', (z, v) => { expect(mapFade(z)).toBeCloseTo(v, 9); });
  it('NaN / negatif -> 0; monoton artar', () => {
    expect(mapFade(NaN)).toBe(0);
    expect(mapFade(-1)).toBe(0);
    let p = -1;
    for (let z = 1; z <= 5; z += 0.02) { const v = mapFade(z); expect(v).toBeGreaterThanOrEqual(p); p = v; }
  });
  it('stil: kara denizden acik, koyu; cografya soguk; ulke > kiyi > il > tur 3 (bos) > kara; nehir karadan koyu, gol deniz rengi', () => {
    const H = (h) => new THREE.Color(h).getHSL({});
    expect(MAP_STYLE.land).toBe('#111215');
    expect(MAP_STYLE.sea).toBe('#030304');
    expect(MAP_STYLE.areas[0]).toBe(MAP_STYLE.land);
    expect(MAP_STYLE.areas[3]).toBe(MAP_STYLE.sea);
    expect(MAP_STYLE.areas[4]).toBe(MAP_STYLE.sea);
    expect(H(MAP_STYLE.land).l).toBeGreaterThan(H(MAP_STYLE.sea).l);
    expect(H(MAP_STYLE.land).l).toBeLessThan(0.2);
    const c = MAP_STYLE.lines.map(([h]) => H(h));
    expect(c.length).toBe(9);
    for (const x of [H(MAP_STYLE.land), H(MAP_STYLE.sea), ...c]) { expect(x.h).toBeGreaterThan(0.55); expect(x.h).toBeLessThan(0.7); }
    expect(c[1].l).toBeGreaterThan(c[0].l); // ulke > kiyi
    expect(c[0].l).toBeGreaterThan(c[2].l); // kiyi > il
    expect(c[2].l).toBeGreaterThan(c[3].l); // il > tur 3 (bos; renk yeri korunur)
    expect(c[3].l).toBeGreaterThan(H(MAP_STYLE.land).l);
    expect(c[5].l).toBeGreaterThan(c[6].l); // otoyol > ana yol
    expect(c[4].l).toBeLessThan(H(MAP_STYLE.land).l); // nehir koyu
    expect(LINE_FADES.length).toBe(9);
    expect(AREA_FADES.length).toBe(MAP_STYLE.areas.length);
    expect(COAST_ZOOM).toEqual([2.6, 3.0]);
    expect(COUNTRY_ZOOM).toEqual([2.8, 3.2]);
  });
  it('il cizgisi duz; tur 3 (bos, eski ilce yeri) il gecisini paylasir', () => {
    expect(MAP_DASH).toEqual([1, 0]);
    expect(LINE_FADES[2]).toBe(ADMIN1_ZOOM);
    expect(LINE_FADES[3]).toBe(ADMIN1_ZOOM);
  });
});

// ================================================================ povSinirlar (bakis acisi ulke siniri)
describe('povSinirlar (veri-hazirla: POV cokgenlerinin kiyi olmayan kenarlari)', () => {
  // ref: yan yana 3 birim kare A (x 0..1), B (1..2), C (2..3); kara tumuyle bolunmus. Kiyi = ref'te tek sayilan kenar.
  const sq = (x0, x1) => ({ geometry: { type: 'Polygon', coordinates: [[[x0, 0], [x1, 0], [x1, 1], [x0, 1], [x0, 0]]] } });
  const ref = { features: [sq(0, 1), sq(1, 2), sq(2, 3)] };
  const cizgi = (g) => g.features.map((f) => f.geometry.coordinates);
  it('B ve C birlesik (pov): eski B-C siniri yok, A-(BC) siniri bir kez; kiyi alinmaz', () => {
    const bc = { geometry: { type: 'Polygon', coordinates: [[[1, 0], [2, 0], [3, 0], [3, 1], [2, 1], [1, 1], [1, 0]]] } }; // ortak koseler
    expect(cizgi(povSinirlar({ features: [sq(0, 1), bc] }, ref))).toEqual([[[1, 0], [1, 1]]]);
  });
  it('B sahipsiz (pov cebi): cebin iki yani da sinir (A ve C kenari); ref ayni ise varsayilan sinirlar', () => {
    expect(cizgi(povSinirlar({ features: [sq(0, 1), sq(2, 3)] }, ref))).toEqual([[[1, 0], [1, 1]], [[2, 1], [2, 0]]]);
    expect(cizgi(povSinirlar(ref, ref))).toEqual([[[1, 0], [1, 1]], [[2, 0], [2, 1]]]);
  });
  it('birlestir: ayni gruptaki birimlerin ortak kenari cizilmez; pov disi ref birimi (cep) gruba girer', () => {
    const k = (f, a) => ({ ...f, properties: { ADM0_A3: a } });
    const pv = { features: [k(sq(0, 1), 'A'), k(sq(1, 2), 'U'), k(sq(2, 3), 'C')] };
    expect(cizgi(povSinirlar(pv, pv, { U: 'A' }))).toEqual([[[2, 0], [2, 1]]]); // A-U ic, U-C kalir
    const rf = { features: [k(sq(0, 1), 'A'), k(sq(1, 2), 'Z'), k(sq(2, 3), 'C')] }; // Z pov'da yok (ara bolge)
    const pv2 = { features: [k(sq(0, 1), 'A'), k(sq(2, 3), 'C')] };
    expect(cizgi(povSinirlar(pv2, rf))).toHaveLength(2); // birlestir yok: cebin iki yani
    expect(cizgi(povSinirlar(pv2, rf, { Z: 'A' }))).toEqual([[[2, 1], [2, 0]]]); // Z A'ya katildi: yalniz Z-C yani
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
  it('aUv: esdikdortgen dunya dokusu uv (kara maskesi icin): u = (lon+180)/360, v = (lat+90)/180', () => {
    const d = decodeMap(SENT.buf), uv = g.getAttribute('aUv');
    expect(uv.count).toBe(8);
    for (let i = 0; i < 8; i++) {
      expect(uv.getX(i)).toBeCloseTo((d.lon[i] + 180) / 360, 6);
      expect(uv.getY(i)).toBeCloseTo((d.lat[i] + 90) / 180, 6);
    }
  });
  it('65535 ustu nokta -> Uint32 indeks', () => {
    const n = 70000, big = { n: [0, 1, 0], lon: new Float64Array(n).map((_, i) => (i % 3600) / 10 - 180), lat: new Float64Array(n), start: new Uint32Array([0, n]) };
    const b = buildLineGeometry(big);
    expect(b.index.array).toBeInstanceOf(Uint32Array);
    expect(b.getAttribute('aLine').getY(5)).toBe(1);
  });
});

// ================================================================ NGP1 zemin
describe('decodeAreas / splitEdges / coastSegments / buildAreaGeometry (haritaAlan() ile gidis-donus)', () => {
  it('kodlayici: NGP1, 3 tur; kara 8 kose (dis + delik), gol 4 kose / 2 ucgen; bos tur 0', () => {
    expect(Array.from(AREA.buf.subarray(0, 4))).toEqual([78, 71, 80, 49]);
    expect(AREA.nv).toEqual([8, 0, 4]);
    expect(AREA.nt).toEqual([8, 0, 2]); // delikli kare: 8 kose + 1 delik -> n + 2h - 2 = 8 ucgen
  });
  it('cozulur: koordinatlar ve ucgen alani (kara 100 - 4 = 96, gol 4 derece^2)', () => {
    const d = decodeAreas(ab(AREA.buf));
    expect(d.step).toBeCloseTo(0.01, 12);
    expect(d.kinds.length).toBe(3);
    const area = (k) => {
      let A = 0;
      for (let i = 0; i < k.idx.length; i += 3) {
        const [a, b, c] = [k.idx[i], k.idx[i + 1], k.idx[i + 2]];
        A += Math.abs((k.lon[b] - k.lon[a]) * (k.lat[c] - k.lat[a]) - (k.lon[c] - k.lon[a]) * (k.lat[b] - k.lat[a])) / 2;
      }
      return A;
    };
    expect(area(d.kinds[0])).toBeCloseTo(96, 6);
    expect(area(d.kinds[2])).toBeCloseTo(4, 6);
    expect(d.kinds[1].idx.length).toBe(0);
    expect(Math.min(...d.kinds[0].lon)).toBeCloseTo(20, 9);
    expect(Math.max(...d.kinds[0].lat)).toBeCloseTo(40, 9);
  });
  it('bozuk: sihirli bayt / kesik / fazla bayt / indis tasmasi / K > 8 -> RangeError', () => {
    const b = new Uint8Array(AREA.buf);
    expect(() => decodeAreas(new Uint8Array([78, 71, 66, 50, 100, 0]))).toThrow(RangeError);
    expect(() => decodeAreas(b.slice(0, -1))).toThrow(RangeError);
    expect(() => decodeAreas(new Uint8Array([...b, 0]))).toThrow(RangeError);
    expect(() => decodeAreas(new Uint8Array([78, 71, 80, 49, 100, 1, 1, 1, 0, 0, 2, 0, 0]))).toThrow(RangeError); // indis 1 >= nv 1
    expect(() => decodeAreas(new Uint8Array([78, 71, 80, 49, 100, 9]))).toThrow(RangeError);
  });
  it('splitEdges: uzun kenarlar bolunur, alan korunur, komsu ucgenler orta noktayi paylasir (kose tekrari yok)', () => {
    const k = decodeAreas(AREA.buf).kinds[0];
    const s2 = splitEdges(k, 2);
    expect(s2.idx.length).toBeGreaterThan(k.idx.length);
    const key = new Set(s2.lon.map((x, i) => `${x},${s2.lat[i]}`));
    expect(key.size).toBe(s2.lon.length);
    for (let i = 0; i < s2.idx.length; i += 3) {
      for (let e = 0; e < 3; e++) {
        const a = s2.idx[i + e], b = s2.idx[i + (e + 1) % 3];
        expect(Math.max(Math.abs(s2.lon[b] - s2.lon[a]) * Math.cos(((s2.lat[a] + s2.lat[b]) / 2) * Math.PI / 180), Math.abs(s2.lat[b] - s2.lat[a]))).toBeLessThanOrEqual(2 + 1e-9);
      }
    }
    expect(splitEdges(k, 100).idx).toEqual(Array.from(k.idx)); // bolme yok
  });
  it('coastSegments: sinir kenarlari (dis kare 4 + delik 4 = 8 parca); tur eslemesi n dizisini tur sirasina dizer; 180. boylam kesigi atlanir', () => {
    const d = decodeAreas(AREA.buf);
    const c = coastSegments([d.kinds[0]]);
    expect(c.n).toEqual([8]);
    expect(Array.from(c.start)).toEqual(Array.from({ length: 9 }, (_, i) => 2 * i));
    const m = coastSegments([d.kinds[0], d.kinds[2]], [0, 8]);
    expect(m.n).toEqual([8, 0, 0, 0, 0, 0, 0, 0, 4]);
    expect(m.lon.length).toBe(24);
    const g = buildLineGeometry(m);
    const y = g.getAttribute('aLine');
    expect(y.getY(0)).toBe(0);
    expect(y.getY(23)).toBe(8);
    // 180. boylamda bolunmus kare: x = 180 kenari kesik (atlanir), kalan 3 kenar
    const cut = { lon: new Float64Array([170, 180, 180, 170]), lat: new Float64Array([0, 0, 10, 10]), idx: new Uint32Array([0, 1, 2, 0, 2, 3]) };
    expect(coastSegments([cut]).n).toEqual([3]);
  });
  it('buildAreaGeometry: yaricap AREA_R, aKind tur sirasi, aUv esdikdortgen', () => {
    const d = decodeAreas(AREA.buf);
    const g = buildAreaGeometry(d.kinds, undefined, 100);
    const p = g.getAttribute('position'), k = g.getAttribute('aKind'), uv = g.getAttribute('aUv');
    expect(p.count).toBe(12);
    for (let i = 0; i < p.count; i++) expect(Math.hypot(p.getX(i), p.getY(i), p.getZ(i))).toBeCloseTo(AREA_R, 5);
    expect(Array.from(k.array)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 2, 2, 2, 2]);
    expect(uv.getX(0)).toBeCloseTo((d.kinds[0].lon[0] + 180) / 360, 6);
    expect(g.index.count).toBe(30);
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
function mkMap({ zoom = 0.82, body = SENT.buf, status = 200, areaBody = AREA.buf, areaStatus = 200 } = {}) {
  const s = mkScene();
  const st = { zoom };
  const fetch = vi.fn(async (u) => {
    const [b, c] = String(u).endsWith('kara.bin') ? [areaBody, areaStatus] : [body, status];
    return { ok: c === 200, status: c, arrayBuffer: async () => ab(b) };
  });
  const errors = [], renders = vi.fn();
  const layer = createDataMapLayer({
    globe: s.globe, el: { clientHeight: 600 }, win: { fetch }, frame: { c: { x: 0, y: 0, z: 1 }, k: 1 }, url: 'geo/harita.bin',
    getZoom: () => st.zoom, render: renders, onError: (e) => errors.push(e),
  });
  const base = () => s.inner.children.find((o) => o.userData.overlay === 'datamap');
  const lines = () => s.globe.children.find((o) => o.userData.overlay === 'datamap-lines');
  const coast = () => s.globe.children.find((o) => o.userData.overlay === 'datamap-coast');
  const area = () => s.globe.children.find((o) => o.userData.overlay === 'datamap-area');
  const calls = (n) => fetch.mock.calls.filter((c) => String(c[0]).endsWith(n)).length;
  return { ...s, st, fetch, errors, renders, layer, base, lines, coast, area, calls };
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
    expect(t.layer.stats()).toEqual({ state: '', segments: 0, fade: 0, visible: false, area: '' });
  });
  it('acik, uzay zoomu (0.82 / 2.3): istek yok, kabuk yok; 2.8 de bir kez istenir; zemin tam, cizgi gecisi 0 (cizilmez)', async () => {
    const t = mkMap({ zoom: 0.82 });
    t.layer.set(true);
    t.st.zoom = 2.3; t.layer.update();
    await settle();
    expect(t.fetch).not.toHaveBeenCalled();
    expect(t.base()).toBeUndefined();
    t.st.zoom = 2.5; t.layer.update(); t.layer.update(); // zemin gecisi: yalniz kara.bin (cizgi verisi 2.6 da)
    await settle();
    expect(t.fetch.mock.calls.map((c) => c[0])).toEqual(['geo/kara.bin']);
    expect(t.base().material.uniforms.uVec.value).toBe(1); // vektor zemin geldi: kabuk yalniz deniz
    expect(t.coast().visible).toBe(false); // kiyi 2.6 dan sonra
    t.st.zoom = 2.8; t.layer.update(); t.layer.update();
    await settle();
    expect(t.calls('harita.bin')).toBe(1);
    expect(t.calls('kara.bin')).toBe(1);
    expect(t.layer.stats()).toEqual({ state: 'ok', segments: 5, fade: 1, visible: true, area: 'ok' }); // zemin tam
    expect(t.lines().material.uniforms.uA.value[1]).toBe(0); // ulke 2.8 den sonra
    expect(t.lines().material.uniforms.uA.value[2]).toBe(0);
    expect(t.coast().visible).toBe(true); // kiyi 2.6 -> 3.0 gecisinde
    expect(t.base().material.uniforms.uCoastA.value).toBeCloseTo(mapFade(2.8, COAST_ZOOM), 9);
  });
  it('harita kabugu: dunya geometrisi paylasilir, uniform nesneleri dunya ile ortak, derinliksiz, renderOrder 4 (noktalarin alti)', async () => {
    const t = mkMap({ zoom: 3.0 });
    t.layer.set(true);
    await settle();
    const b = t.base();
    expect(b.geometry).toBe(t.earth.geometry);
    const u = b.material.uniforms, eu = t.earth.material.uniforms;
    for (const k of ['dayMap', 'nightMap', 'userMask', 'cityOn', 'geoScale', 'lensC']) expect(u[k]).toBe(eu[k]);
    expect(u.uT.value).toBe(1);
    expect(u.uCoastA.value).toBe(MAP_STYLE.coast[1]); // kiyi 3.0 da tam
    expect(b.visible).toBe(true);
    expect(b.material.depthTest).toBe(false);
    expect(b.renderOrder).toBe(4);
    expect(t.lines().renderOrder).toBe(4.5);
    expect(t.coast().renderOrder).toBe(4.4);
    expect(t.area().renderOrder).toBe(4.2);
    expect(t.area().material.depthTest).toBe(false);
    expect(t.lines().isLine && t.lines().isLineSegments).toBe(true);
    t.st.zoom = 2.8; t.layer.update();
    expect(u.uCoastA.value).toBeCloseTo(MAP_STYLE.coast[1] * 0.5, 9); // kiyi gecisi ortada
    expect(t.renders).toHaveBeenCalled();
  });
  it('zoom -> uniform: cizgi alfasi = stil alfasi x tur gecisi; zemin turu gecisi; kesik periyodu; atmosfer x (1 - 0.85 t); glints t > 0.25 te gizli', async () => {
    const t = mkMap({ zoom: 3.4 });
    t.layer.set(true);
    await settle();
    const u = t.lines().material.uniforms, L = MAP_STYLE.lines;
    const want = (z) => L.map(([, a], k) => a * mapFade(z, LINE_FADES[k]) * (k === 1 ? 1 - (1 - COUNTRY_FAR) * mapFade(z, [5, 6]) : 1));
    expect(u.uA.value.length).toBe(9);
    expect(u.uC.value.length).toBe(9);
    expect(u.uA.value).toEqual(want(3.4));
    expect(u.uA.value.slice(0, 3)).toEqual([L[0][1], L[1][1], L[2][1]]); // kiyi, ulke, il tam
    expect(u.uA.value[3]).toBe(L[3][1]); // tur 3 bos: il gecisini paylasir (cizgisi yok)
    expect(u.uA.value[6]).toBe(0); // ana yol 5 ten sonra
    expect(t.coast().material.uniforms.uA.value).toBe(u.uA.value); // kiyi nesnesi ayni dizi
    expect(u.uDash.value).toBeCloseTo((3.4 * 600) / 2 / 1, 9);
    expect(u.uOn.value).toBe(1); // duz cizgi
    const au = t.area().material.uniforms;
    expect(au.uAA.value[0]).toBe(1);
    expect(au.uAA.value[2]).toBeCloseTo(mapFade(3.4, [3.0, 4.5]), 9); // sehir alani iz
    expect(au.uAA.value[3]).toBe(1); // buyuk gol
    expect(au.uAA.value[4]).toBe(0); // kucuk gol 4.5 ten sonra
    t.st.zoom = 4.0; t.layer.update();
    expect(u.uA.value[3]).toBe(L[3][1]); // tur 3 il gecisiyle tam
    t.st.zoom = 8; t.layer.update();
    expect(u.uA.value).toEqual(want(8));
    expect(u.uA.value[1]).toBeCloseTo(0.7, 9); // ulke yakinda 0,70
    expect(u.uA.value[6]).toBe(L[6][1]);
    expect(au.uAA.value).toEqual([1, 1, 1, 1, 1]);
    t.st.zoom = 3.4; t.layer.update();
    expect(t.atmo.material.uniforms.uZoomFade).not.toBe(t.zf);
    expect(t.atmo.material.uniforms.uZoomFade.value).toBeCloseTo(0.25 * 0.15, 9);
    expect(t.glints.layers.mask).toBe(2 ** 31);
    t.st.zoom = 3.2; t.layer.update();
    expect(u.uA.value[2]).toBeCloseTo(L[2][1] * 0.5, 9); // il gecisi ortada, ulke tam
    expect(u.uA.value[1]).toBe(L[1][1]);
    t.st.zoom = 3.0; t.layer.update();
    expect(u.uA.value[1]).toBeCloseTo(L[1][1] * 0.5, 9);
    expect(u.uA.value[2]).toBe(0);
    t.st.zoom = 2.6; t.layer.update(); // zemin ortada
    expect(t.lines().visible).toBe(false);
    expect(t.area().material.uniforms.uT.value).toBeCloseTo(0.5, 9);
    expect(t.atmo.material.uniforms.uZoomFade.value).toBeCloseTo(0.25 * (1 - 0.425), 9);
    t.st.zoom = 1.5; t.layer.update(); // uzaya donus: her sey eski haline
    expect(t.base().visible).toBe(false);
    expect(t.lines().visible).toBe(false);
    expect(t.coast().visible).toBe(false);
    expect(t.area().visible).toBe(false);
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
    expect(t.area().visible).toBe(true);
    expect(t.fetch).toHaveBeenCalledTimes(2); // harita.bin + kara.bin, birer kez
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
      expect(t.area().visible).toBe(true); // zemin dosyasi ayri: cizgi hatasi zemini bozmaz
      t.layer.set(false);
      t.layer.set(true);
      await settle();
      expect(t.calls('harita.bin')).toBe(2);
      expect(t.calls('kara.bin')).toBe(1);
    }
  });
  it('kara.bin 404 / bozuk: onError bir kez, doku zeminiyle devam (uVec 0, kara maskesi acik), cizgiler yine var', async () => {
    for (const o of [{ areaStatus: 404 }, { areaBody: new Uint8Array([9, 9, 9]) }]) {
      const t = mkMap({ zoom: 3.4, ...o });
      t.layer.set(true);
      await settle();
      t.layer.update();
      expect(t.errors.length).toBe(1);
      expect(t.layer.stats().area).toBe('fail');
      expect(t.area()).toBeUndefined();
      expect(t.coast()).toBeUndefined();
      expect(t.base().material.uniforms.uVec.value).toBe(0);
      expect(t.lines().material.uniforms.uLandMask.value).toBe(1);
      expect(t.lines().visible).toBe(true);
    }
  });
  it('dunya mesh i yoksa kabuk atlanir (cokme yok), cizgiler yine eklenir', async () => {
    const globe = new THREE.Group(), fetch = vi.fn(async () => ({ ok: true, status: 200, arrayBuffer: async () => ab(SENT.buf) }));
    const layer = createDataMapLayer({ globe, el: { clientHeight: 600 }, win: { fetch }, frame: { c: { x: 0, y: 0, z: 1 }, k: 1 }, url: 'u', getZoom: () => 4, render() {}, onError() {} });
    layer.set(true);
    await settle();
    expect(globe.children.length).toBe(1); // cizgiler; kara.bin istegi de harita.bin cevabi aldi -> bozuk, zemin yok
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
    expect(t.coast()).toBeUndefined();
    expect(t.area()).toBeUndefined();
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
const mkFetch = () => vi.fn(async (url) => (/(harita|kara)\.bin$/.test(String(url))
  ? { ok: true, status: 200, arrayBuffer: async () => ab(String(url).endsWith('kara.bin') ? AREA.buf : SENT.buf) }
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
  it('layers.dataMap true: uzay zoomlarinda istek/kabuk yok; 3.4 te yalniz ../geo/harita.bin + kara.bin, tek kabuk + tek cizgi nesnesi + zemin', async () => {
    const f = mkFetch(); vi.stubGlobal('fetch', f);
    const e = mkEarth({ layers: { dataMap: true } });
    const errs = [];
    e.onerror = (x) => errs.push(x);
    await e.ready;
    await settle();
    zoomTo(e, 1.5);
    await settle();
    expect(e.getGeo()).toEqual({ cityNames: false, dataMap: true });
    expect(f).not.toHaveBeenCalled();
    expect(mapObjs(e, 'datamap').length).toBe(0);
    zoomTo(e, 3.4);
    await settle();
    e.render();
    expect(urls(f)).toEqual(['../geo/harita.bin', '../geo/kara.bin']);
    const [b] = mapObjs(e, 'datamap');
    expect(b.visible).toBe(true);
    expect(b.material.uniforms.uT.value).toBe(1);
    expect(b.material.uniforms.dayMap).toBe(b.parent.children[0].material.uniforms.dayMap); // dunya malzemesiyle ortak
    expect(mapObjs(e, 'datamap-lines').length).toBe(1);
    expect(mapObjs(e, 'datamap-coast').length).toBe(1);
    expect(mapObjs(e, 'datamap-area').length).toBe(1);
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
    expect(urls(f)).toEqual(['https://cdn.test/b/harita.bin', 'https://cdn.test/b/kara.bin']);
    e.setGeo({ dataMap: false });
    e.render();
    expect(mapObjs(e, 'datamap-lines')[0].visible).toBe(false);
    expect(mapObjs(e, 'datamap')[0].visible).toBe(false);
    e.setGeo({ dataMap: true });
    e.render();
    await settle();
    expect(mapObjs(e, 'datamap-lines')[0].visible).toBe(true);
    expect(f).toHaveBeenCalledTimes(2);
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

// ================================================================ public/geo/harita.bin + kara.bin
// Bunlar tembel indirmedir (cekirdek pakette degil; yalniz dataMap acik ve zemin/cizgi zoomunda bir kez). Tur 4 (nehir, yol, vektor
// zemin) butceyi buyuttu: harita.bin ~300 KB, kara.bin ~540 KB gzip (olcum).
describe('public/geo/harita.bin butunlugu', () => {
  const buf = fs.readFileSync(new URL('../public/geo/harita.bin', import.meta.url));
  it('boyut butcesi: ham <= 420 KB, gzip <= 320 KB', () => {
    expect(buf.length).toBeLessThanOrEqual(420 * 1024);
    expect(zlib.gzipSync(buf, { level: 9 }).length).toBeLessThanOrEqual(320 * 1024);
  });
  it('cozulur; 8 tur (kiyi bos: kara.bin den), ulke > 150, il > 2500 (sik ulkeler elenmis), tur 3 bos, nehir, otoyol, ana yol; koordinatlar gecerli; Turkiye kutusunda il ve ulke noktalari var', () => {
    const d = decodeMap(buf);
    expect(d.n.length).toBe(8);
    expect(d.n[0]).toBe(0);
    expect(d.n[1]).toBeGreaterThan(150);
    expect(d.n[2]).toBeGreaterThan(2500); // seyrek 23 km: K. Makedonya, Slovenya, BK vb. ic sinirlari yok
    expect(d.n[3]).toBe(0); // tur 3 (ilce) bos: tum veri Natural Earth
    for (const k of [4, 5, 6, 7]) expect(d.n[k]).toBeGreaterThan(300);
    const e2 = d.n[1] + d.n[2];
    let tr1 = 0, tr2 = 0, bad = 0;
    for (let i = 0; i < d.start.length - 1; i++) {
      for (let j = d.start[i]; j < d.start[i + 1]; j++) {
        if (!(Math.abs(d.lon[j]) <= 180 && Math.abs(d.lat[j]) <= 90)) bad++;
        const inTr = d.lon[j] > 26 && d.lon[j] < 45 && d.lat[j] > 36 && d.lat[j] < 42;
        if (inTr && i < e2) i < d.n[1] ? tr1++ : tr2++;
      }
    }
    expect(bad).toBe(0);
    expect(tr1).toBeGreaterThan(20); // komsu kara sinirlari
    expect(tr2).toBeGreaterThan(500); // 81 il
  });
  it('ulke siniri Turkiye bakis acisiyla (NE countries_tur): Bati Sahra Fas icinde, Kirim Ukrayna icinde; K. Kibris ve Kosova siniri var', () => {
    const d = decodeMap(buf);
    const say = ([x0, y0, x1, y1]) => {
      let n = 0;
      for (let i = 0; i < d.n[1]; i++) for (let j = d.start[i]; j < d.start[i + 1]; j++) if (d.lon[j] > x0 && d.lon[j] < x1 && d.lat[j] > y0 && d.lat[j] < y1) n++;
      return n;
    };
    expect(say([-12.5, 27.4, -9.2, 27.9])).toBe(0); // varsayilanda Fas - B. Sahra cizgisi (27.67 K)
    expect(say([33.2, 45.7, 35.5, 46.3])).toBe(0); // varsayilanda Rusya - Ukrayna cizgisi (Or Kapi kistagi)
    expect(say([32.8, 35.0, 34.0, 35.3])).toBeGreaterThan(5); // K. Kibris - Kibris
    expect(say([20.0, 41.8, 21.9, 43.3])).toBeGreaterThan(20); // Kosova
  });
});
describe('public/geo/kara.bin butunlugu', () => {
  const buf = fs.readFileSync(new URL('../public/geo/kara.bin', import.meta.url));
  it('boyut butcesi: gzip <= 560 KB', () => {
    expect(zlib.gzipSync(buf, { level: 9 }).length).toBeLessThanOrEqual(560 * 1024);
  });
  it('cozulur; 5 tur (kara, buzul, sehir, buyuk gol, kucuk gol); koordinatlar gecerli; Van Golu buyuk gol turunde', () => {
    const d = decodeAreas(buf);
    expect(d.kinds.length).toBe(5);
    for (const k of d.kinds) {
      expect(k.idx.length).toBeGreaterThan(1000);
      for (let i = 0; i < k.lon.length; i++) if (!(Math.abs(k.lon[i]) <= 180 && Math.abs(k.lat[i]) <= 90)) throw new Error('koordinat');
    }
    const g = d.kinds[3];
    let van = 0;
    for (let i = 0; i < g.lon.length; i++) if (g.lon[i] > 42.3 && g.lon[i] < 43.8 && g.lat[i] > 38.2 && g.lat[i] < 39.1) van++;
    expect(van).toBeGreaterThan(20);
  });
});

describe('createDataMapLayer: setStyle (canli)', () => {
  it('renkler ve zoom kaymasi canli degisir; gecersiz stil firlatir, uniformlar degismez', async () => {
    const t = mkMap({ zoom: 3.4 });
    t.layer.set(true);
    await settle();
    const bu = t.base().material.uniforms, lu = t.lines().material.uniforms;
    const land0 = bu.uLand.value.clone(), c0 = lu.uC.value.map((c) => c.clone()), a0 = [...lu.uA.value];
    t.layer.setStyle({ land: '#ff0000', country: '#00ff00', zoom: 6 });
    expect(bu.uLand.value.equals(land0)).toBe(false);
    expect(lu.uC.value[1].equals(c0[1])).toBe(false);
    expect(lu.uA.value).not.toEqual(a0); // zoom 6: gecisler kayar, 3.4 te cizgiler sonuk
    const land1 = bu.uLand.value.clone(), a1 = [...lu.uA.value];
    expect(() => t.layer.setStyle({ zoom: 9 })).toThrow(RangeError);
    expect(() => t.layer.setStyle({ land: 'red' })).toThrow(TypeError);
    expect(bu.uLand.value.equals(land1)).toBe(true);
    expect(lu.uA.value).toEqual(a1);
    t.layer.setStyle(null); // varsayilan
    expect(bu.uLand.value.equals(land0)).toBe(true);
    expect(lu.uA.value).toEqual(a0);
    t.layer.dispose();
  });
});
