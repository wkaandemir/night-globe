// Tek gece gorunumu sozlesmesi: kullanici isik maskesi, rastgele dagitici kararliligi (demo),
// ad kademeleri (NAME_LOD), ulke adlari, ulke.json butunlugu, createEarth baglantisi (maske / parlama / etiket birlikte).
// Beklenenler elle hesaplandi (yaninda yazili). Sahte WebGL: createEarth; DOM sahte.

import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { createEarth } from '../src/createEarth.js';
import { buildUserMask } from '../src/users.js';
import { NAME_LOD, nameLod } from '../src/geo/lod.js';
import { userCountryCands, parseCountries } from '../src/geo/labels.js';
import { ulkeler } from '../scripts/veri-hazirla.mjs';
import { createRandomUsers, mulberry32, landMask } from '../demo/randomUsers.js';
import { degerlendirGece } from './tur4-olcum.js';

// Probe 2g kadraji olcumu (SwiftShader, iki kosuda ayni; ngCloudA 0.40): degerlendirGece bantlarinin ortasi.
const OLCUM = { limbIcUst: 0.9709, glowOrta: 0.0066, kuyrukOrta: 0.2, haleBRGunes: 0.9541, haleBROrta: 1.0076, dog: 2.61, icKapsama: 37.1, p10: 11.0, libya: 4981 };
describe('degerlendirGece: probe bantlari (yeni gorunum)', () => {
  it('olcumun kendisi hepsini gecer; sekiz kontrol', () => {
    const r = degerlendirGece(OLCUM);
    expect(r).toHaveLength(8);
    expect(r.filter((c) => !c.gecti).map((c) => c.id)).toEqual([]);
  });
  it('bozulma yakalanir: her olcut kendi bandinin disina itilince kirmizi (bant gevsek degil)', () => {
    const bozuk = {
      limbIc: { limbIcUst: 1.3 }, glow: { glowOrta: 3 }, kuyruk: { kuyrukOrta: 2 }, haleBR: { haleBRGunes: 0.8 },
      dog: { dog: 3.2 }, icKapsama: { icKapsama: 30 }, p10: { p10: 14 }, libya: { libya: 4000 },
    };
    for (const [id, delta] of Object.entries(bozuk)) {
      const ids = degerlendirGece({ ...OLCUM, ...delta }).filter((c) => !c.gecti).map((c) => c.id);
      expect(ids, id).toEqual([id]);
    }
    expect(degerlendirGece({ ...OLCUM, dog: NaN }).some((c) => !c.gecti)).toBe(true); // NaN sessizce gecmez
  });
});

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

const max = (a) => a.reduce((m, v) => (v > m ? v : m), 0);
const W = 1024, H = 512;
const at = (mk, lat, lon) => mk.data[Math.floor((lat + 90) / (180 / H)) * W + Math.floor((lon + 180) / (360 / W))];

// ---------------------------------------------------------------- kullanici maskesi (saf)
describe('buildUserMask: 0 kullanici = 0 sehir isigi', () => {
  it('bos liste ve count 0 noktalar: maske maksimumu 0, tepe yok', () => {
    expect(max(buildUserMask([], W, H).data)).toBe(0);
    const m = buildUserMask([{ lat: 10, lon: 10, count: 0 }, { lat: -20, lon: 50, count: 0 }], W, H);
    expect(max(m.data)).toBe(0);
    expect(m.peaks).toEqual([]);
  });
  it('tek kullanici: konumunda maske > 0 (D = 1 -> 1 - exp(-1) = 0.632 -> 161), 20 derece uzakta 0', () => {
    const m = buildUserMask([{ lat: 41, lon: 29, count: 1 }], W, H);
    expect(at(m, 41, 29)).toBeGreaterThan(100);
    expect(at(m, 41, 29)).toBeLessThanOrEqual(161);
    expect(at(m, 41, 49)).toBe(0);
    expect(at(m, -41, -29)).toBe(0);
  });
  it('kullanici cikinca maske geri 0 (azalt/artir geri donusu: ayni girdi -> ayni maske)', () => {
    const a = [{ lat: 41, lon: 29, count: 5 }];
    const m1 = buildUserMask(a, W, H), m2 = buildUserMask(a, W, H);
    expect(Buffer.from(m1.data).equals(Buffer.from(m2.data))).toBe(true);
    expect(max(buildUserMask([], W, H).data)).toBe(0);
  });
  it('yildiz parlamasi tepeleri yalniz yogun kumelerde: tek kullanici -> tepe yok; 200 kullanici ayni yerde -> tepe var', () => {
    expect(buildUserMask([{ lat: 41, lon: 29, count: 1 }], W, H).peaks).toEqual([]);
    const m = buildUserMask([{ lat: 41, lon: 29, count: 200 }], W, H);
    expect(m.peaks.length).toBeGreaterThan(0);
    expect(Math.abs(m.peaks[0].lat - 41)).toBeLessThan(1);
    expect(Math.abs(m.peaks[0].lon - 29)).toBeLessThan(1);
  });
});

// ---------------------------------------------------------------- demo kaydirici: rastgele dagitici kararliligi
describe('demo/randomUsers: tohumlu kararli dagitici', () => {
  // Sentetik agirlik (CDF): yalniz iki hucreli kucuk bir "kita" (W x H = 1024 x 512 izgara, hucre 400000 ve 400001 agirlikli).
  const cdf = new Float64Array(W * H);
  for (let i = 0; i < cdf.length; i++) cdf[i] = i < 400000 ? 0 : Math.min(i - 399999, 5000);
  for (let i = 1; i < cdf.length; i++) cdf[i] += cdf[i - 1] * (i > 400000 ? 1 : 0);
  const pts = (seed, n) => createRandomUsers(cdf, seed).points(n);

  it('mulberry32: ayni tohum ayni dizi; farkli tohum farkli', () => {
    const a = mulberry32(7), b = mulberry32(7), c = mulberry32(8);
    const sa = [a(), a(), a()], sb = [b(), b(), b()];
    expect(sa).toEqual(sb);
    expect(sa).not.toEqual([c(), c(), c()]);
    sa.forEach((v) => { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1); });
  });
  it('ayni tohum ayni noktalar; ilk 100 = ilk 1000in oneki (artinca yeni nokta eklenir, eskiler degismez)', () => {
    expect(pts(1, 200)).toEqual(pts(1, 200));
    expect(pts(1, 1000).slice(0, 100)).toEqual(pts(1, 100));
  });
  it('azalt/artir geri donusu: ayni uretecte n = 100 -> 30 -> 100 ayni liste; azalinca son eklenenler cikar', () => {
    const g = createRandomUsers(cdf, 5);
    const a = g.points(100);
    const kucuk = g.points(30);
    expect(kucuk).toEqual(a.slice(0, 30));
    expect(g.points(100)).toEqual(a);
    expect(g.points(0)).toEqual([]);
  });
  it('farkli tohum (Yeniden dagit) farkli noktalar; konumlar 1e-4 dereceye yuvarlanir; count 1', () => {
    expect(pts(1, 50)).not.toEqual(pts(2, 50));
    for (const p of pts(1, 20)) {
      expect(p.count).toBe(1);
      expect(Math.abs(p.lat * 1e4 - Math.round(p.lat * 1e4))).toBeLessThan(1e-6);
      expect(p.lat).toBeGreaterThanOrEqual(-90);
      expect(p.lat).toBeLessThanOrEqual(90);
    }
  });
  it('kara maskesi: deniz pikselleri (mavi baskin) 0, kara 1; maske varken noktalar yalniz karaya duser', () => {
    // 2x1 piksel: sol mavi (deniz), sag kahverengi (kara)
    expect([...landMask(new Uint8ClampedArray([10, 20, 60, 255, 90, 70, 40, 255]), 2, 1).m]).toEqual([0, 1]);
    // dogu yarim kure deniz, bati yarim kure kara (hucre basina 8 deneme x 8 hucre: kalan sapma ~(1/2)^8)
    const LW = 64, LH = 32, m = new Uint8Array(LW * LH);
    for (let y = 0; y < LH; y++) for (let x = 0; x < LW; x++) m[y * LW + x] = x < 32 ? 1 : 0;
    const genis = new Float64Array(W * H).map((_, i) => i + 1); // her hucre esit agirlik
    genis.land = { m, w: LW, h: LH };
    const p = createRandomUsers(genis, 3).points(300);
    const karada = p.filter((q) => q.lon < 0).length;
    expect(karada / p.length).toBeGreaterThan(0.95); // 64 deneme sonunda kalan nadir sapma payi
  });
});

// ---------------------------------------------------------------- ad kademeleri
describe('NAME_LOD / nameLod: ad kademeleri', () => {
  it('sabit tablo: [sehir0 2.2-2.8, sehir1 2.6-3.2, sehir2 3.0-3.6, ulke 1.3-1.7]', () => {
    expect(NAME_LOD).toEqual([[2.2, 2.8], [2.6, 3.2], [3.0, 3.6], [1.3, 1.7]]);
  });
  it('tam kurede (zoom 0.82 ve 1.3e kadar) hicbir kademe 0: hic yazi yok', () => {
    for (const z of [0, 0.5, 0.82, 1, 1.29, 1.3]) expect(nameLod(z), `zoom ${z}`).toEqual([0, 0, 0, 0]);
  });
  it('ulke adi ilk acilir (1.7 de tam), sehir adlari sonra: zoom 2.0 -> yalniz ulke 1; 2.5 -> sehir0 smoothstep(0.5)=0.5', () => {
    const a = nameLod(2.0);
    expect(a[3]).toBe(1);
    expect(a.slice(0, 3)).toEqual([0, 0, 0]);
    expect(nameLod(2.5)[0]).toBeCloseTo(0.5, 12); // t = (2.5 - 2.2) / 0.6 = 0.5 -> 0.5
    expect(nameLod(2.5)[1]).toBe(0);
  });
  it('en yakin zoomda hepsi 1; tek yonlu artis', () => {
    expect(nameLod(3.6)).toEqual([1, 1, 1, 1]);
    expect(nameLod(10)).toEqual([1, 1, 1, 1]);
    let prev = nameLod(0);
    for (let z = 0; z <= 4; z += 0.05) {
      const w = nameLod(z);
      w.forEach((v, i) => expect(v + 1e-12, `zoom ${z} kademe ${i}`).toBeGreaterThanOrEqual(prev[i]));
      prev = w;
    }
  });
});

// ---------------------------------------------------------------- ulke adlari
describe('userCountryCands / parseCountries / ulke.json', () => {
  // 4 x 2 izgara (grid 90): satir 0 = kuzey (lat 90..0), satir 1 = guney. Hucre degerleri: 0 yok, 1 = Aland, 2 = Belland.
  const ULKE = { v: 1, step: 0.01, grid: 90, w: 4, h: 2, n: ['Aland', 'Belland'], la: [4500, -4500], lo: [-9000, 9000], rle: [1, 1, 0, 3, 0, 3, 2, 1] };
  const C = () => parseCountries(ULKE);
  it('parseCountries: izgara kurulur, etiket noktasi derece; bozuk dosya RangeError', () => {
    const c = C();
    expect([...c.idx]).toEqual([1, 0, 0, 0, 0, 0, 0, 2]);
    expect(c.la).toEqual([45, -45]);
    expect(c.lo).toEqual([-90, 90]);
    expect(() => parseCountries({ v: 1 })).toThrow(RangeError);
    expect(() => parseCountries({ ...ULKE, rle: [1, 1] })).toThrow(RangeError); // izgara dolmuyor
    expect(() => parseCountries(null)).toThrow(RangeError);
  });
  it('ulke adi YALNIZ kullanicisi olan ulkede; count 0 ve bos liste: aday yok', () => {
    expect(userCountryCands([], C())).toEqual([]);
    expect(userCountryCands([{ lat: 45, lon: -135, count: 0 }], C())).toEqual([]);
    const r = userCountryCands([{ lat: 45, lon: -135, count: 3 }], C()); // lat 45 -> satir 0; lon -135 -> sutun 0 = Aland
    expect(r.map((e) => e.name)).toEqual(['Aland']);
    expect(r[0]).toMatchObject({ t: 3, kind: 'country', count: 3 });
    expect(r[0].p).toBeCloseTo(-3, 12); // sira 0: -ln(1) - 3
  });
  it('kullanici sayilari ulke basina toplanir, ulkeler count azalan; Belland sira 1 -> p = -ln 2 - 3', () => {
    const r = userCountryCands([{ lat: -45, lon: 135, count: 10 }, { lat: 45, lon: -135, count: 2 }, { lat: 45, lon: -130, count: 1 }], C());
    expect(r.map((e) => [e.name, e.count])).toEqual([['Belland', 10], ['Aland', 3]]);
    expect(r[1].p).toBeCloseTo(-Math.LN2 - 3, 12);
  });
  it('ulkeden 2 hucreden uzak (okyanus) kullanici ulke adi uretmez', () => {
    // 12 x 6 izgara (grid 30): yalniz hucre (0, 0) ulke 1; kullanici (satir 3, sutun 6): 2 hucre cevresinde bos -> aday yok; (satir 1, sutun 1) 2 hucre icinde -> var
    const c = parseCountries({ v: 1, step: 0.01, grid: 30, w: 12, h: 6, n: ['Aland'], la: [7500], lo: [-16500], rle: [1, 1, 0, 71] });
    expect(userCountryCands([{ lat: -15, lon: 15, count: 9 }], c)).toEqual([]);
    expect(userCountryCands([{ lat: 45, lon: -135, count: 9 }], c).map((e) => e.name)).toEqual(['Aland']);
  });
  it('kendi hucresi bos kullanici: 2 hucre icindeki EN YAKIN ulke (ilk taranan degil)', () => {
    // 12 x 6 izgara (grid 30): (satir 0, sutun 6) = Kuzey, merkez lat 75; (satir 3, sutun 6) = Guney, merkez lat -15.
    // Kullanici lat 20, lon 15 -> satir 2 sutun 6 (bos). Uzaklik: Kuzey 55, Guney 35 derece -> Guney.
    const c = parseCountries({ v: 1, step: 0.01, grid: 30, w: 12, h: 6, n: ['Kuzey', 'Guney'], la: [7500, -1500], lo: [1500, 1500], rle: [0, 6, 1, 1, 0, 35, 2, 1, 0, 29] });
    expect(userCountryCands([{ lat: 20, lon: 15, count: 4 }], c).map((e) => e.name)).toEqual(['Guney']);
  });
  it('public/geo/ulke.json: butunluk (izgara dolu, Ingilizce ad, Turkey/France kullanicisi ulkeyi bulur), gzip <= 40 KB', () => {
    const buf = fs.readFileSync(new URL('../public/geo/ulke.json', import.meta.url));
    expect(zlib.gzipSync(buf, { level: 9 }).length).toBeLessThanOrEqual(40 * 1024);
    const c = parseCountries(JSON.parse(buf.toString('utf8')));
    expect(c.n.length).toBeGreaterThan(150);
    for (const ad of ['Turkey', 'France', 'Germany']) expect(c.n).toContain(ad);
    const r = userCountryCands([{ lat: 39.9, lon: 32.8, count: 5 }, { lat: 48.8, lon: 2.3, count: 3 }, { lat: 0, lon: -20, count: 4 }], c);
    expect(r.map((e) => e.name)).toEqual(['Turkey', 'France']); // (0, -20) Atlantik: ulke yok ((0, -30) Brezilya'nin St Peter-St Paul kayaliklarina 1 derece)
  });
  it('ulkeler (veri hatti): cokgen -> RLE izgara; kucuk ulke hucre almazsa etiket noktasi hucresi; ad NAME (tr: NAME_TR)', () => {
    const kare = (x0, y0, x1, y1) => ({ type: 'Polygon', coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]] });
    const geo = { features: [
      { properties: { NAME: 'Big', NAME_TR: 'Büyük', LABEL_X: -135, LABEL_Y: 45, MIN_LABEL: 1, POP_EST: 5e6 }, geometry: kare(-180, 0, -90, 90) },
      { properties: { NAME: 'Tiny', NAME_TR: '', LABEL_X: 135, LABEL_Y: -45, MIN_LABEL: 5, POP_EST: 2e6 }, geometry: kare(100, -50, 100.1, -49.9) },
    ] };
    expect(ulkeler(geo, { step: 0.01, grid: 90 }).n).toEqual(['Big', 'Tiny']); // varsayilan en: NAME
    const u = ulkeler(geo, { step: 0.01, grid: 90 }, 'tr');
    expect(u.n).toEqual(['Büyük', 'Tiny']); // tr: NAME_TR yoksa NAME
    const c = parseCountries(u);
    expect([...c.idx]).toEqual([1, 0, 0, 0, 0, 0, 0, 2]);
  });
});

// ---------------------------------------------------------------- createEarth baglantisi
function mkNode(tag = 'div') {
  const n = {
    tag, style: {}, dataset: {}, children: [], parent: null, textContent: '',
    appendChild(c) { c.parent = n; n.children.push(c); return c; },
    remove() { if (n.parent) n.parent.children = n.parent.children.filter((x) => x !== n); n.parent = null; },
  };
  return n;
}
const made = [];
const settle = async () => { for (let i = 0; i < 25; i++) await new Promise((r) => setTimeout(r, 0)); };
const SEHIR = { v: 1, step: 0.01, tc: [2, 0, 0], n: ['Istanbul', 'Izmir'], la: [4100, 3840], lo: [2900, 2710] };
function mkEarth(config = {}) {
  const win = {
    performance: { now: () => 0 }, addEventListener() {}, removeEventListener() {},
    requestAnimationFrame: () => 1, cancelAnimationFrame() {}, getComputedStyle: () => ({ position: 'relative' }), devicePixelRatio: 1,
  };
  const mkDom = () => {
    const el = mkNode('div');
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
  vi.stubGlobal('fetch', vi.fn(async (url) => ({ ok: !String(url).endsWith('ulke.json') ? true : false, status: String(url).endsWith('ulke.json') ? 404 : 200, json: async () => SEHIR })));
  const el = mkDom();
  const e = createEarth(el, { ...config, layers: { bloom: false, stars: false, clouds: false, ...config.layers } }, { assetBase: '../textures/' });
  made.push(e);
  return { e, el };
}
const worldUni = (e) => { let u = null; e.scene.traverse((o) => { if (o.material?.uniforms?.dayMap) u = o.material.uniforms; }); return u; };
const mask = (e) => worldUni(e).userMask.value;
const layerOf = (e, kind) => { let p = null; e.scene.traverse((o) => { if (o.userData?.overlay === kind) p = o; }); return p; };

describe('createEarth: kullanici maskesi, parlama ve etiket birlikte guncellenir', () => {
  afterEach(() => { while (made.length) made.pop().dispose(); vi.unstubAllGlobals(); delete globalThis.__mkCanvas; });

  it('isik modu APIsi yok (11-29): setLightMode/getLightMode/cloudVariant/config.lightMode kalkti; eski lightMode configi sessizce yok sayilir', async () => {
    const { e } = mkEarth({ lightMode: { value: 'day', transitionMs: 'bozuk' } }); await e.ready;
    for (const k of ['setLightMode', 'getLightMode', 'cloudVariant']) expect(k in e, k).toBe(false);
    expect(e.config.lightMode).toBeUndefined();
  });
  it('0 kullanici = 0 sehir isigi: maske maksimumu 0, parlama 0, lit 0; kullanici gelince maske > 0; setUsers([]) ile geri 0', async () => {
    const { e } = mkEarth(); await e.ready;
    expect(max(mask(e).image.data)).toBe(0);
    expect(e.getUserStats()).toEqual({ lit: 0, glints: 0, precise: null });
    e.setUsers([{ lat: 41, lon: 29, count: 1 }, { lat: 38.4, lon: 27.1, count: 1 }]);
    expect(max(mask(e).image.data)).toBeGreaterThan(0);
    expect(e.getUserStats().lit).toBe(2);
    e.setUsers([]);
    expect(max(mask(e).image.data)).toBe(0);
    expect(e.getUserStats()).toEqual({ lit: 0, glints: 0, precise: null });
  });
  it('ready ONCESI setUsers: maske sonradan da dolu; kayitsiz kullanici = 0 isik (cityOn 0)', async () => {
    const { e } = mkEarth();
    e.setUsers([{ lat: 41, lon: 29, count: 3 }]);
    await e.ready;
    expect(max(mask(e).image.data)).toBeGreaterThan(0);
    expect(worldUni(e).cityOn.value).toBe(0); // NASA taban isiklari kapali: tek isik kaynagi kullanici maskesi
  });
  it('artir/azalt: maske, isikli konum sayisi, parlama ve nokta katmani BIRLIKTE izler (maxPoints kesmesi maskeyi kesmez)', async () => {
    const { e } = mkEarth(); await e.ready;
    const grid = (n) => Array.from({ length: n }, (_, i) => ({ lat: -60 + (i % 40) * 3, lon: -170 + Math.floor(i / 40) * 7 + (i % 3) * 0.1, count: 1 + (i % 5) }));
    e.setUsers(grid(100));
    const a = Buffer.from(mask(e).image.data).toString('base64');
    expect(e.getUserStats().lit).toBe(100); // 64'luk shader sinirindan fazla: maske hepsini tasir
    e.setUsers(grid(300));
    expect(e.getUserStats().lit).toBe(300);
    expect(Buffer.from(mask(e).image.data).toString('base64')).not.toBe(a);
    e.setUsers(grid(100)); // geri donus: ayni girdi -> ayni maske (kalinti yok)
    expect(Buffer.from(mask(e).image.data).toString('base64')).toBe(a);
    expect(e.getUserStats().lit).toBe(100);
    e.setUsers([]);
    expect(max(mask(e).image.data)).toBe(0);
    expect(layerOf(e, 'dots').visible).toBe(false);
    expect(layerOf(e, 'glints').visible).toBe(false);
  });
  it('kullanici listesi maske ve etiket katmaninda AYNI: setUsers etiketleri de gunceller (cityNames, zoom 3.3)', async () => {
    const { e, el } = mkEarth({ layers: { cityNames: true }, center: { lat: 40, lon: 28 }, zoom: 3.3 });
    await e.ready; await settle();
    const names = () => { const out = []; const walk = (n) => n.children.forEach((c) => { if (c.dataset.earthGeoLabel !== undefined && c.style.display !== 'none') out.push(c.children.find((x) => x.dataset.name !== undefined).textContent); walk(c); }); walk(el); return out.sort(); };
    e.setUsers([{ lat: 41, lon: 29, count: 4 }]); e.render();
    expect(names()).toEqual(['Istanbul']);
    expect(max(mask(e).image.data)).toBeGreaterThan(0);
    e.setUsers([]); e.render();
    expect(names()).toEqual([]);
    expect(max(mask(e).image.data)).toBe(0);
  });
  it('dispose: maske dokusu ve nokta/parlama katmanlari serbest birakilir; dispose sonrasi setUsers no-op', async () => {
    const { e } = mkEarth(); await e.ready;
    const tex = mask(e), dots = layerOf(e, 'dots'), glints = layerOf(e, 'glints');
    const spies = [vi.spyOn(tex, 'dispose'), vi.spyOn(dots.geometry, 'dispose'), vi.spyOn(glints.geometry, 'dispose')];
    e.dispose();
    made.pop();
    spies.forEach((s) => expect(s).toHaveBeenCalled());
    expect(() => e.setUsers([{ lat: 1, lon: 1, count: 1 }])).not.toThrow();
  });
  it('ulke.json alinamazsa: kure surer (ready cozulur), onerror TAM bir kez, mesajda ulke.json HTTP 404', async () => {
    const errs = [];
    const { e } = mkEarth({ layers: { cityNames: true }, zoom: 3.3 });
    e.onerror = (x) => errs.push(String(x.message || x));
    await e.ready; await settle();
    e.setUsers([{ lat: 41, lon: 29, count: 4 }]); e.render();
    await settle();
    expect(errs).toEqual(['geo: ulke.json HTTP 404']);
  });
});

describe('layers.haze / layers.glints', () => {
  afterEach(() => { while (made.length) made.pop().dispose(); vi.unstubAllGlobals(); delete globalThis.__mkCanvas; });
  const dense = Array.from({ length: 60 }, (_, i) => ({ lat: 39 + (i % 8) * 0.15, lon: 28 + Math.floor(i / 8) * 0.15, count: 500 }));

  it('varsayilan: uHaze 1 ve parlama katmani var; haze:false uHaze 0 yapar, nokta katmani kalir', async () => {
    const a = mkEarth(); await a.e.ready;
    expect(worldUni(a.e).uHaze.value).toBe(1);
    expect(layerOf(a.e, 'glints')).not.toBeNull();
    const b = mkEarth({ layers: { haze: false } }); await b.e.ready;
    expect(worldUni(b.e).uHaze.value).toBe(0);
    expect(layerOf(b.e, 'dots')).not.toBeNull();
  });
  it('glints:false: parlama katmani yok, getUserStats().glints 0 (setUsers, zoom, resize hata atmaz); varsayilanda yogun kumede > 0', async () => {
    const on = mkEarth(); await on.e.ready;
    on.e.setUsers(dense);
    expect(on.e.getUserStats().glints).toBeGreaterThan(0);
    const off = mkEarth({ layers: { glints: false } }); await off.e.ready;
    expect(layerOf(off.e, 'glints')).toBeNull();
    off.e.setUsers(dense);
    expect(() => { off.e.setZoom?.(3); off.e.resize?.(); off.e.render(); }).not.toThrow();
    expect(off.e.getUserStats().glints).toBe(0);
    expect(off.e.getUserStats().lit).toBeGreaterThan(0);
  });
  it('haze: uHaze uc sicak-pus satirinin carpani (kaynak metni)', () => {
    const src = fs.readFileSync(new URL('../src/createEarth.js', import.meta.url), 'utf8');
    expect((src.match(/\* uHaze;/g) || []).length).toBe(3);
  });
});
