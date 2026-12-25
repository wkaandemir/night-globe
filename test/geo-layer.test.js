// Sehir adi katmani (DILIM S2): src/geo/config.js, src/geo/layer.js ve createEarth baglantisi. (Karanlik veri haritasi: test/geo-datamap.test.js.)
// TEST ONCE yazildi. Beklenen degerler ELLE hesaplandi (yaninda yazili).
// Kaynak: gorev sozlesmesi (sehir adlari; "C: Tamamen sil" ile ulke/il siniri kaldirildi), S2 brifi: kapali katman ag istegi yapmaz,
// hata katmani sessiz kapatir (cokme yok), cift dispose guvenli, etiket <= 40 ve DOM havuzu.
// Sahte: fetch (vi.fn), DOM dugumleri (mkNode), WebGL (createEarth testinde). Gercek: three Group/Camera, lod/labels.

import { describe, it, expect, vi, afterEach } from 'vitest';
import * as THREE from 'three';
import { resolveGeo } from '../src/geo/config.js';
import { createGeoLayer } from '../src/geo/layer.js';
import { cameraDistanceForZoom } from '../src/math.js';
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

// 15 x 17 = 255 sehir; lat -70..70 (10 aralik), lon -80..80 (10 aralik); kademe 0 ilk 100 sehir.
function sehirJson() {
  const n = [], la = [], lo = [];
  let i = 0;
  for (let a = -70; a <= 70; a += 10) for (let b = -80; b <= 80; b += 10) { n.push(`C${String(i++).padStart(3, '0')}`); la.push(a * 100); lo.push(b * 100); }
  return { v: 1, step: 0.01, tc: [100, 100, n.length - 200], n, la, lo };
}
const SEHIR = sehirJson();
// Ulke dosyasi (sahte, 10 derecelik izgara): ulke 1 = Turkiye hucreleri (satir 5 = lat 40..50, x 20..22). Ulke adlari yalniz kullanicili ulkede (userCountryCands).
const ULKE = { v: 1, step: 0.01, grid: 10, w: 36, h: 18, n: ['Türkiye'], la: [4500], lo: [3500], rle: [0, 200, 1, 3, 0, 445] };
// Kullanici verisi (11-27): etiket yalniz kullanici konumunda cikar. Her veri sehrine tam konumunda bir kullanici; count azalan (sira = eski sira).
const usersFrom = (d) => d.n.map((_, i) => ({ lat: d.la[i] * (d.step || 0.01), lon: d.lo[i] * (d.step || 0.01), count: d.n.length - i }));

/** Sahte fetch: {ad: govde|'404'|'ag'|'bozuk'}; govde nesne ise json(). */
function mkFetch(map0) {
  const map = { 'ulke.json': ULKE, ...map0 }; // ulke.json varsayilan olarak saglam: hata testleri yalniz sehir.json'u bozar
  return vi.fn(async (url) => {
    const ad = Object.keys(map).find((k) => String(url).endsWith(k));
    const v = ad === undefined ? '404' : map[ad];
    if (v === 'ag') throw new TypeError('Failed to fetch');
    if (v === '404') return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0), json: async () => ({}) };
    if (v === 'bozuk') return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array([9, 9, 9]).buffer, json: async () => { throw new SyntaxError('bad json'); } };
    return { ok: true, status: 200, arrayBuffer: async () => v, json: async () => v };
  });
}
const OK = () => mkFetch({ 'sehir.json': SEHIR });
const urls = (f) => f.mock.calls.map((c) => String(c[0]));

// ---- sahte DOM (yalniz katmanin kullandigi yuzey)
function mkNode(tag = 'div') {
  const n = {
    tag, style: {}, dataset: {}, children: [], parent: null, textContent: '',
    appendChild(c) { c.parent = n; n.children.push(c); return c; },
    remove() { if (n.parent) n.parent.children = n.parent.children.filter((x) => x !== n); n.parent = null; },
  };
  return n;
}
function mkEl(w = 800, h = 600) {
  const win = { getComputedStyle: () => ({ position: 'relative' }), performance: { now: () => 0 } };
  const el = mkNode('div');
  el.clientWidth = w; el.clientHeight = h;
  el.ownerDocument = { defaultView: win, createElement: (t) => mkNode(t) };
  return { el, win };
}
const allNodes = (n, out = []) => { n.children.forEach((c) => { out.push(c); allNodes(c, out); }); return out; };

// ---- sahne: kure grubu + kamera (createEarth ile ayni kurulum: zoom -> mesafe, FOV 30, merkez lat 0 lon 0)
function mkScene(zoom = 0.8) {
  const globe = new THREE.Group();
  globe.matrixAutoUpdate = false;
  const camera = new THREE.PerspectiveCamera(30, 800 / 600, 0.01, 500);
  const st = { zoom };
  const place = () => { camera.position.set(0, 0, cameraDistanceForZoom(st.zoom, 30)); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(); };
  place();
  return { globe, camera, st, place };
}
const lines = (globe) => globe.children.filter((o) => o.isLineSegments); // dataMap kapaliyken hep bos olmali

function mkLayer({ zoom = 3.3, geo = {}, fetchFn = OK(), want = null, lightUniform, size = [800, 600], lodZoom } = {}) {
  const sc = mkScene(zoom);
  const { el, win } = mkEl(...size);
  const errors = [];
  const renders = vi.fn();
  vi.stubGlobal('fetch', fetchFn);
  const layer = createGeoLayer({
    globe: sc.globe, camera: sc.camera, el, win, frame: { c: { x: 0, y: 0, z: 1 }, k: 1 },
    cfg: resolveGeo(geo), getZoom: () => lodZoom ?? sc.st.zoom, render: renders, onError: (e) => errors.push(e), lightUniform,
  });
  layer.setUsers(usersFrom(SEHIR));
  if (want) layer.set(want);
  return { ...sc, el, win, layer, errors, renders, fetchFn };
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); delete globalThis.__mkCanvas; });

// ================================================================ config
describe('resolveGeo', () => {
  it('varsayilan: baseUrl "geo/", maxLabels 40, dataMapUrl "geo/harita.bin" (baska alan yok)', () => {
    expect(resolveGeo(undefined)).toEqual({ baseUrl: 'geo/', maxLabels: 40, dataMapUrl: 'geo/harita.bin' });
    expect(resolveGeo({})).toEqual({ baseUrl: 'geo/', maxLabels: 40, dataMapUrl: 'geo/harita.bin' });
  });
  it('eski ilZoom alani yok sayilir (hata yok, ciktida yok)', () => {
    expect(resolveGeo({ ilZoom: 0 })).toEqual({ baseUrl: 'geo/', maxLabels: 40, dataMapUrl: 'geo/harita.bin' });
  });
  it('dataMapUrl: varsayilan defaultBase yanindadir (baseUrl dil klasorunu degistirse de); verilen deger korunur; dize degil -> TypeError', () => {
    expect(resolveGeo({ baseUrl: '../geo/tr/' }, '../geo/').dataMapUrl).toBe('../geo/harita.bin');
    expect(resolveGeo({ dataMapUrl: 'https://cdn.test/s.bin' }).dataMapUrl).toBe('https://cdn.test/s.bin');
    expect(() => resolveGeo({ dataMapUrl: 5 })).toThrow(TypeError);
  });
  it('baseUrl sonuna "/" eklenir; verilen deger korunur', () => {
    expect(resolveGeo({ baseUrl: '../x/geo' }).baseUrl).toBe('../x/geo/');
    expect(resolveGeo({ baseUrl: 'https://cdn.test/g/' }).baseUrl).toBe('https://cdn.test/g/');
  });
  it('gecersiz: baseUrl dize degil -> TypeError; maxLabels tamsayi degil/negatif/200 ustu -> RangeError', () => {
    expect(() => resolveGeo({ baseUrl: 5 })).toThrow(TypeError);
    expect(() => resolveGeo({ maxLabels: 1.5 })).toThrow(RangeError);
    expect(() => resolveGeo({ maxLabels: -1 })).toThrow(RangeError);
    expect(() => resolveGeo({ maxLabels: 201 })).toThrow(RangeError);
    expect(() => resolveGeo(7)).toThrow(TypeError);
  });
  it('maxLabels 0 gecerli (etiket yok)', () => {
    expect(resolveGeo({ maxLabels: 0 }).maxLabels).toBe(0);
  });
});

// ================================================================ ag istegi kurallari
describe('createGeoLayer: ag istegi', () => {
  it('katmanlar kapali: hicbir fetch yok (zoom ne olursa olsun)', async () => {
    const t = mkLayer({ zoom: 3 });
    t.layer.set({ cityNames: false });
    t.layer.update();
    await settle();
    expect(t.fetchFn).not.toHaveBeenCalled();
    expect(lines(t.globe).length).toBe(0);
    t.layer.dispose();
  });
  it('sehir adlari acik: sehir.json + ulke.json istenir (ulke.bin / il.bin hicbir zoomda istenmez)', async () => {
    const t = mkLayer({ zoom: 0.8, want: { cityNames: true } });
    await settle();
    t.st.zoom = 3; t.place();
    t.layer.update();
    await settle();
    expect(urls(t.fetchFn)).toEqual(['geo/sehir.json', 'geo/ulke.json']);
    expect(lines(t.globe).length).toBe(0);
    t.layer.dispose();
  });
  it('etiket katmaninin lang degeri sehir.json "lang" alanindan gelir (tr verisi -> tr, alan yoksa en)', async () => {
    for (const [data, beklenen] of [[{ ...SEHIR, lang: 'tr' }, 'tr'], [SEHIR, 'en'], [{ ...SEHIR, lang: 'x"><b' }, 'en']]) {
      const t = mkLayer({ zoom: 3.3, fetchFn: mkFetch({ 'sehir.json': data }), want: { cityNames: true } });
      await settle();
      t.layer.update();
      const kat = t.el.children.find((c) => c.dataset.earthGeoLabels !== undefined);
      expect(kat.lang).toBe(beklenen);
      t.layer.dispose();
    }
  });
  it('dataMap acik + sehir adlari kapali: sehir.json istenmez; get() iki alani verir', async () => {
    const t = mkLayer({ zoom: 0.8, want: { dataMap: true, cityNames: false } });
    await settle();
    t.layer.update();
    await settle();
    expect(t.fetchFn).not.toHaveBeenCalled(); // zoom 0.8 < 2.4: harita.bin de henuz istenmez
    expect(lines(t.globe).length).toBe(0);
    expect(t.layer.get()).toEqual({ cityNames: false, dataMap: true });
    t.layer.dispose();
  });
  it('baseUrl config: istekler o adrese gider', async () => {
    const t = mkLayer({ geo: { baseUrl: '../g' }, want: { cityNames: true } });
    await settle();
    expect(urls(t.fetchFn)).toEqual(['../g/sehir.json', '../g/ulke.json']);
    t.layer.dispose();
  });
  it('ayni veri iki kez istenmez: set() tekrar, ac-kapa-ac', async () => {
    const t = mkLayer({ want: { cityNames: true } });
    t.layer.set({ cityNames: true });
    await settle();
    t.layer.set({ cityNames: false });
    t.layer.set({ cityNames: true });
    await settle();
    expect(urls(t.fetchFn)).toEqual(['geo/sehir.json', 'geo/ulke.json']);
    t.layer.dispose();
  });
  it('veri yuklenince render istenir (kare yenilenir)', async () => {
    const t = mkLayer({ want: { cityNames: true } });
    await settle();
    expect(t.renders).toHaveBeenCalled();
    t.layer.dispose();
  });
});

// ================================================================ etiket rengi
// 11-29: isik modu (gunduz temasi) kaldirildi; renk tek: krem .8 + siyah golge, katman kokunde CSS degiskenleri.
describe('createGeoLayer: etiket rengi (tek gece gorunumu)', () => {
  const labelCss = (t) => allNodes(t.el).find((n) => n.dataset.earthGeoLabels !== undefined).style.cssText;
  const open = async (v) => {
    const lu = { value: v };
    const t = mkLayer({ lightUniform: lu, want: { cityNames: true } });
    await settle();
    t.layer.update();
    return { t, lu };
  };
  it('notr gri metin + deniz renginde hale; eski lightUniform verilse de degismez (yok sayilir)', async () => {
    for (const v of [0, 0.5, 1]) {
      const { t } = await open(v);
      // tam eslesme: gece icin ucuncu golge katmani (dk >= 0 mutanti) ya da baska degisiklik yakalanir
      expect(labelCss(t)).toBe('position:absolute;inset:0;pointer-events:none;overflow:hidden;'
        + '--eg-c:#cdcfd3;--eg-d:#8b8d92;--eg-s:0 0 2px #030304,0 0 4px rgba(3,3,4,.85);--eg-sc:0 0 2px #030304,0 0 4px #030304,0 0 10px rgba(3,3,4,.95)');
      t.layer.dispose();
    }
  });
  it('lightUniform verilmez: gece stili, hata yok', async () => {
    const t = mkLayer({ want: { cityNames: true } });
    await settle(); t.layer.update();
    expect(labelCss(t)).toContain('--eg-c:#cdcfd3');
    expect(t.errors).toEqual([]);
    t.layer.dispose();
  });
});

// ================================================================ hata
describe('createGeoLayer: hata yonetimi', () => {
  const kinds = [
    ['404', { 'sehir.json': '404' }],
    ['ag hatasi', { 'sehir.json': 'ag' }],
    ['bozuk dosya', { 'sehir.json': 'bozuk' }],
  ];
  for (const [ad, map] of kinds) {
    it(`${ad}: katman sessiz kapanir (etiket yok), onError bir kez, cokme yok, otomatik yeniden deneme yok`, async () => {
      const t = mkLayer({ fetchFn: mkFetch(map), want: { cityNames: true } });
      await settle();
      expect(t.errors.length).toBe(1);
      expect(t.errors[0]).toBeInstanceOf(Error);
      expect(allNodes(t.el).filter((n) => n.dataset.earthGeoLabel !== undefined).length).toBe(0);
      t.layer.update(); t.layer.update();
      await settle();
      expect(t.fetchFn).toHaveBeenCalledTimes(2);
      t.layer.dispose();
    });
  }
  // 11-27 denetim: `if (!r.ok) throw` kalkinca test kalmiyordu (bos govde baska bir hata ile de onError cagirirdi). Mesajda HTTP durumu aranir.
  it('HTTP 404: onError mesaji dosya adini ve "HTTP 404" durumunu tasir', async () => {
    const t = mkLayer({ fetchFn: mkFetch({ 'sehir.json': '404' }), want: { cityNames: true } });
    await settle();
    expect(t.errors.map((e) => e.message)).toEqual(['geo: sehir.json HTTP 404']);
    t.layer.dispose();
  });
  it('kapat-ac: basarisiz kaynak yeniden denenir', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const t = mkLayer({ fetchFn: mkFetch({ 'sehir.json': '404' }), want: { cityNames: true } });
    await settle();
    t.layer.set({ cityNames: false });
    t.layer.set({ cityNames: true });
    await settle();
    expect(t.fetchFn).toHaveBeenCalledTimes(4);
    t.layer.dispose();
  });
  it('sehir.json bozuk (sutun uzunluklari tutmaz): etiket yok, hata bir kez', async () => {
    const t = mkLayer({ fetchFn: mkFetch({ 'sehir.json': { v: 1, tc: [5], n: ['A'], la: [], lo: [] } }), want: { cityNames: true } });
    await settle();
    t.layer.update();
    expect(t.errors.length).toBe(1);
    expect(allNodes(t.el).filter((n) => n.dataset.earthGeoLabel !== undefined).length).toBe(0);
    t.layer.dispose();
  });
  it('gecersiz config (maxLabels) createGeoLayer disinda resolveGeo ile yakalanir', () => {
    expect(() => resolveGeo({ maxLabels: 'x' })).toThrow();
  });
});

// ================================================================ dispose
describe('createGeoLayer: dispose', () => {
  it('etiket katmani kapta kalmaz; cift dispose guvenli; dispose sonrasi no-op', async () => {
    const t = mkLayer({ zoom: 3.6, want: { cityNames: true } });
    await settle();
    t.layer.update();
    expect(t.el.children.length).toBe(1); // etiket katmani
    t.layer.dispose();
    expect(t.el.children.length).toBe(0);
    t.layer.dispose();
    t.layer.update(); t.layer.set({ cityNames: true }); // dispose sonrasi no-op
    expect(t.el.children.length).toBe(0);
  });
  it('yukleme surerken dispose: gelen veri etiket eklemez, hata yok', async () => {
    let bit;
    const gec = vi.fn(() => new Promise((r) => { bit = () => r({ ok: true, status: 200, json: async () => SEHIR }); }));
    const t = mkLayer({ fetchFn: gec, want: { cityNames: true } });
    t.layer.dispose();
    bit();
    await settle();
    t.layer.update();
    expect(t.el.children.length).toBe(0);
    expect(t.errors.length).toBe(0);
  });
  it('dispose bekleyen istegi iptal eder (AbortSignal)', async () => {
    let signal;
    const f = vi.fn((url, init) => { signal = init?.signal; return new Promise(() => {}); });
    const t = mkLayer({ fetchFn: f, want: { cityNames: true } });
    expect(signal.aborted).toBe(false);
    t.layer.dispose();
    expect(signal.aborted).toBe(true);
  });
  it('dispose kapali katmanda (hic yuklenmemis) da guvenli', () => {
    const t = mkLayer();
    t.layer.dispose();
    t.layer.dispose();
  });
});

// ================================================================ etiketler
const shown = (el) => allNodes(el).filter((n) => n.dataset.earthGeoLabel !== undefined && n.style.display !== 'none');
const pool = (el) => allNodes(el).filter((n) => n.dataset.earthGeoLabel !== undefined);
const nameOf = (n) => n.children.find((c) => c.dataset.name !== undefined).textContent;

describe('createGeoLayer: sehir etiketleri', () => {
  it('255 aday, kure on yuzu: gorunen etiket <= 40 (varsayilan) ve > 0', async () => {
    const t = mkLayer({ zoom: 3.3, want: { cityNames: true } });
    await settle();
    t.layer.update();
    const n = shown(t.el).length;
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThanOrEqual(40);
  });
  it('maxLabels config: 5 -> en cok 5; 0 -> hic', async () => {
    const t = mkLayer({ zoom: 3.3, geo: { maxLabels: 5 }, want: { cityNames: true } });
    await settle();
    t.layer.update();
    expect(shown(t.el).length).toBeLessThanOrEqual(5);
    expect(shown(t.el).length).toBeGreaterThan(0);
    const z = mkLayer({ zoom: 3.3, geo: { maxLabels: 0 }, want: { cityNames: true } });
    await settle();
    z.layer.update();
    expect(shown(z.el).length).toBe(0);
  });
  it('DOM havuzu: gorunum degisip yeniden hesaplansa da olusturulan dugum sayisi maxLabels asmaz; dugumler yeniden kullanilir', async () => {
    const t = mkLayer({ zoom: 3.3, want: { cityNames: true } });
    await settle();
    t.layer.update();
    const ilk = pool(t.el).slice();
    for (let i = 0; i < 12; i++) {
      t.globe.matrix.makeRotationY(0.05 * (i + 1)); t.globe.matrixWorldNeedsUpdate = true;
      t.layer.update();
    }
    const son = pool(t.el);
    expect(son.length).toBeLessThanOrEqual(40);
    ilk.forEach((n) => expect(son).toContain(n)); // ayni nesneler
  });
  // Ad kademeleri (NAME_LOD, ): tam kurede (zoom < 1.3) HIC yazi yok; kademe 0 (veri kademesi 0) 2.2 -> 2.8,
  // kademe 1 2.6 -> 3.2, kademe 2 3.0 -> 3.6. Kademe sehrin VERI kademesidir (sehir.json tc); adsiz kullanici noktasi en yakin sehrin kademesini alir.
  // Veri: ekvatorda 30 sehir (10 + 15 + 5 kademe), kamera lat 0 lon 0.
  it('ad kademeleri: zoom 0.8 yazi YOK; 2.5 yalniz sira < 10; 3.0 sira < 25 (kademe 2 henuz 0); 3.7 sira >= 25 de gorunur', async () => {
    const n = 30;
    const data = { v: 1, step: 0.01, tc: [10, 15, 5], n: Array.from({ length: n }, (_, i) => `K${String(i).padStart(2, '0')}`), la: Array(n).fill(0), lo: Array.from({ length: n }, (_, i) => (i >= 25 ? (i - 27) * 150 : (i % 2 ? 1 : -1) * (5 + Math.floor(i / 2)) * 100)) }; // kademe 2 sehirleri merkezde (-3..3), kademe 0/1 +-5..+-17
    const t = mkLayer({ zoom: 0.8, geo: { maxLabels: 200 }, fetchFn: mkFetch({ 'sehir.json': data }), want: { cityNames: true }, size: [1600, 1200] });
    t.layer.setUsers(usersFrom(data));
    await settle();
    const sira = (a) => Number(a.slice(1));
    const gor = (zoom) => { t.st.zoom = zoom; t.place(); t.layer.update(); return shown(t.el).map(nameOf).map(sira); };
    expect(gor(0.8)).toEqual([]); // tam kure
    expect(gor(1.25)).toEqual([]);
    const a = gor(2.5);
    expect(a.length).toBeGreaterThan(0);
    a.forEach((s) => expect(s).toBeLessThan(10));
    const b = gor(3.0);
    expect(b.some((s) => s >= 10)).toBe(true);
    b.forEach((s) => expect(s).toBeLessThan(25));
    const c = gor(3.7);
    expect(c.some((s) => s >= 25)).toBe(true);
  });
  it('kure arkasindaki sehir gosterilmez: lon 180 (kameraya ters) kutu elenir', async () => {
    const t = mkLayer({ zoom: 0.8, lodZoom: 3.7, geo: { maxLabels: 200 }, want: { cityNames: true } });
    await settle();
    t.globe.matrix.makeRotationY(Math.PI); t.globe.matrixWorldNeedsUpdate = true; // kure 180 derece: lon 0 arkaya
    t.layer.update();
    // kare onunde artik lon +-180: veri lon -80..80 -> hepsi arkada ya da ufukta (|lon| <= 80 icin cos(lon-180) < 0)
    expect(shown(t.el).length).toBe(0);
  });
  it('kirli bayrak: gorunum ayni ise ikinci update secimi yeniden hesaplamaz; kure donunce hesaplar', async () => {
    const t = mkLayer({ zoom: 3.3, want: { cityNames: true } });
    await settle();
    t.layer.update();
    const p0 = t.layer.stats().picks;
    t.layer.update(); t.layer.update();
    expect(t.layer.stats().picks).toBe(p0);
    t.globe.matrix.makeRotationY(0.1); t.globe.matrixWorldNeedsUpdate = true;
    t.layer.update();
    expect(t.layer.stats().picks).toBe(p0 + 1);
  });
  it('sehir adlari kapaliyken (veri yuklu): tum etiketler gizli; kapali iken update secim yapmaz', async () => {
    const t = mkLayer({ zoom: 3.3, want: { cityNames: true } });
    await settle();
    t.layer.update();
    expect(shown(t.el).length).toBeGreaterThan(0);
    t.layer.set({ cityNames: false });
    t.layer.update();
    expect(shown(t.el).length).toBe(0);
    const p = t.layer.stats().picks;
    t.layer.update();
    expect(t.layer.stats().picks).toBe(p);
  });
  // Histerezis (11-27): gorunen etiket, ayni yere sonradan giren daha onemli (ama < 2x sira) adayla yerinden edilmez.
  // Veri (kaynak: elle): 'Uzak' sira 0; 'Yeni' sira 1, lon 84; 'Eski' sira 2, lon 80. Eski limbden once girer, Yeni 4 derece sonra; kutular cakisir.
  // Elle: p = -ln(1 + sira): Eski -1.099, Yeni -0.693; hold ln 2 = 0.693 -> Eski -0.405 > -0.693: Eski kalir. Histerezissiz Yeni girdigi karede Eski'yi eler.
  it('histerezis: gorunen Eski, limbden giren Yeni (sira 1 < 2) tarafindan dusurulmez; Yeni girmez', async () => {
    const data = { v: 1, step: 0.01, tc: [3, 0, 0], n: ['Uzak', 'Yeni', 'Eski'], la: [0, 0, 0], lo: [-4000, 8400, 8000] };
    const t = mkLayer({ zoom: 0.8, lodZoom: 3.7, fetchFn: mkFetch({ 'sehir.json': data }), want: { cityNames: true } });
    await settle();
    const seq = [];
    for (let k = 0; k <= 120; k++) {
      t.globe.matrix.makeRotationY(-(k * 0.25 * Math.PI) / 180); t.globe.matrixWorldNeedsUpdate = true;
      t.layer.update();
      seq.push(shown(t.el).map(nameOf).join(','));
    }
    const ilk = seq.findIndex((x) => x.split(',').includes('Eski'));
    expect(ilk).toBeGreaterThan(0); // Eski bir ara gorunur oldu
    for (let k = ilk; k < seq.length; k++) {
      expect(seq[k].split(',')).toContain('Eski'); // bir kez gorununce dusmedi
      expect(seq[k].split(',')).not.toContain('Yeni'); // ust uste oldugu icin Yeni girmedi (beklenen: 4 derece, ~px yakin)
    }
  });
  // geoScale k = 0.5 (frame.k): etiket konumu geoDisplayDir cercevesinde. lat 0 lon 90 sehri: k = 1 -> ufukta (kameraya dik, gizli);
  // k = 0.5 -> bakis ekseninden 45 derece (aci t -> t*k), v = (sin45, 0, cos45). Elle: kamera (0,0,d), FOV 30, en/boy 4/3:
  // ndcX = vx / (d - vz) / (tan15 * 4/3); px = (ndcX + 1) / 2 * 800; py = 300 (lat 0) -> transform y = py - 8 (sehir: 16 px satir).
  it('geoScale k: lat 0 lon 90 sehri k=1 de gizli (ufuk), k=0.5 te 45 derece yerinde gorunur', async () => {
    const data = { v: 1, step: 0.01, tc: [1, 0, 0], n: ['Yan'], la: [0], lo: [9000] };
    const hesap = async (k) => {
      const sc = mkScene(0.8); const { el, win } = mkEl();
      vi.stubGlobal('fetch', mkFetch({ 'sehir.json': data }));
      const a = createGeoLayer({ globe: sc.globe, camera: sc.camera, el, win, frame: { c: { x: 0, y: 0, z: 1 }, k }, cfg: resolveGeo({}), getZoom: () => 3.7, render() {}, onError() {} });
      a.setUsers(usersFrom(data));
      a.set({ cityNames: true });
      await settle();
      a.update();
      const r = shown(el).map((n) => n.style.transform);
      a.dispose();
      return r;
    };
    expect(await hesap(1)).toEqual([]);
    const tr = await hesap(0.5);
    expect(tr.length).toBe(1);
    const m = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(tr[0]);
    const d = cameraDistanceForZoom(0.8, 30), vx = Math.SQRT1_2, vz = Math.SQRT1_2;
    const px = ((vx / (d - vz) / (Math.tan(Math.PI / 12) * (4 / 3)) + 1) / 2) * 800;
    expect(Number(m[1])).toBeCloseTo(px, 0);
    expect(Number(m[2])).toBeCloseTo(292, 0);
  });
  it('etiket metni textContent ile yazilir (HTML enjeksiyonu yok); pointer-events none katmanda', async () => {
    const data = { v: 1, step: 0.01, tc: [1, 0, 0], n: ['<img src=x onerror=alert(1)>'], la: [0], lo: [0] };
    const t = mkLayer({ zoom: 0.8, lodZoom: 3.7, fetchFn: mkFetch({ 'sehir.json': data }), want: { cityNames: true } });
    t.layer.setUsers(usersFrom(data)); // yalniz bu sehrin kullanicisi (ulke adi cikmasin)
    await settle();
    t.layer.update();
    expect(shown(t.el).length).toBe(1);
    expect(nameOf(shown(t.el)[0])).toBe('<img src=x onerror=alert(1)>');
    expect(t.el.children[0].style.cssText).toContain('pointer-events:none');
  });
});

// ================================================================ createEarth baglantisi (sahte WebGL)
function mkDom(win) {
  const el = mkNode('div');
  el.style = {};
  el.ownerDocument = { defaultView: win, createElement: (t) => (t === 'canvas' ? { width: 0, height: 0, getContext: () => null } : mkNode(t)) };
  el.addEventListener = () => {}; el.removeEventListener = () => {};
  el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600 });
  el.clientWidth = 800; el.clientHeight = 600;
  return el;
}
const made = [];
function mkEarth(config = {}, opts = {}) {
  const win = {
    performance: { now: () => 0 }, addEventListener() {}, removeEventListener() {},
    requestAnimationFrame: () => 1, cancelAnimationFrame() {}, getComputedStyle: () => ({ position: 'relative' }), devicePixelRatio: 1,
  };
  globalThis.__mkCanvas = () => mkDom(win);
  vi.stubGlobal('window', win);
  const ctx2d = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => ({ addColorStop() {} })), set: (t, k, v) => ((t[k] = v), true) });
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) });
  const el = mkDom(win);
  const e = createEarth(el, { ...config, layers: { bloom: false, stars: false, clouds: false, cities: false, ...config.layers } }, { assetBase: '../textures/', ...opts });
  made.push(e);
  return { e, el };
}
// dataMap kapali: sahnede hicbir LineSegments olmamali
const geoLines = (e) => { const r = []; e.scene.traverse((o) => { if (o.isLineSegments) r.push(o); }); return r; };

describe('createEarth: geo baglantisi', () => {
  afterEach(() => { while (made.length) made.pop().dispose(); });
  it('katmanlar varsayilan (kapali): ready sonrasi hic fetch yok', async () => {
    const f = OK(); vi.stubGlobal('fetch', f);
    const { e } = mkEarth();
    await e.ready;
    await settle();
    expect(f).not.toHaveBeenCalled();
    expect(geoLines(e).length).toBe(0);
  });
  it('layers.cityNames true: ready sonrasi ../geo/sehir.json istenir (assetBase yanindaki geo/)', async () => {
    const f = OK(); vi.stubGlobal('fetch', f);
    const { e } = mkEarth({ layers: { cityNames: true } });
    await e.ready;
    await settle();
    expect(urls(f)).toEqual(['../geo/sehir.json', '../geo/ulke.json']);
    expect(e.config.layers).toEqual({ stars: false, clouds: false, cities: false, bloom: false, haze: true, glints: true, daylight: false }); // resolveConfig ciktisi degismedi
  });
  it('geo.baseUrl config adresi onceliklidir', async () => {
    const f = OK(); vi.stubGlobal('fetch', f);
    const { e } = mkEarth({ layers: { cityNames: true }, geo: { baseUrl: 'https://cdn.test/geo/' } });
    await e.ready;
    await settle();
    expect(urls(f)).toEqual(['https://cdn.test/geo/sehir.json', 'https://cdn.test/geo/ulke.json']);
  });
  it('setGeo: kapaliyken acinca yukler; getGeo durumu verir; kapat-ac yeniden yuklemez', async () => {
    const f = OK(); vi.stubGlobal('fetch', f);
    const { e } = mkEarth();
    await e.ready;
    expect(e.getGeo()).toEqual({ cityNames: false, dataMap: false });
    e.setGeo({ cityNames: true });
    expect(e.getGeo()).toEqual({ cityNames: true, dataMap: false });
    await settle();
    expect(urls(f)).toEqual(['../geo/sehir.json', '../geo/ulke.json']);
    e.setGeo({ cityNames: false });
    e.setGeo({ cityNames: true });
    await settle();
    expect(f).toHaveBeenCalledTimes(2);
  });
  // dataMap (opt-in) acik ama tam kure zoomunda: chunk yuklenir, veri istenmez (yaklasinca: test/geo-datamap.test.js).
  it('layers.dataMap true, varsayilan zoom: istek yok, cizgi yok, hata yok; getGeo dataMap true', async () => {
    const f = OK(); vi.stubGlobal('fetch', f);
    const { e } = mkEarth({ layers: { dataMap: true } });
    const errs = [];
    e.onerror = (x) => errs.push(x);
    await e.ready;
    e.setGeo({ dataMap: true });
    await settle();
    expect(f).not.toHaveBeenCalled();
    expect(geoLines(e).length).toBe(0);
    expect(errs).toEqual([]);
    expect(e.getGeo()).toEqual({ cityNames: false, dataMap: true });
  });
  it('setGeo ready oncesi: istek ready sonrasi baslar', async () => {
    const f = OK(); vi.stubGlobal('fetch', f);
    const { e } = mkEarth();
    e.setGeo({ cityNames: true });
    expect(f).not.toHaveBeenCalled();
    await e.ready;
    await settle();
    expect(urls(f)).toEqual(['../geo/sehir.json', '../geo/ulke.json']);
  });
  it('setGeo gecersiz tur -> TypeError, durum degismez', async () => {
    const { e } = mkEarth();
    await e.ready;
    expect(() => e.setGeo({ cityNames: 'evet' })).toThrow(TypeError);
    expect(() => e.setGeo(null)).toThrow(TypeError);
    expect(e.getGeo()).toEqual({ cityNames: false, dataMap: false });
  });
  it('yukleme hatasi: onerror cagrilir, ready cozulur, cokme yok', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', mkFetch({ 'sehir.json': '404' }));
    const { e } = mkEarth({ layers: { cityNames: true } });
    const errs = [];
    e.onerror = (x) => errs.push(x);
    await e.ready;
    await settle();
    expect(errs.length).toBe(1);
    expect(geoLines(e).length).toBe(0);
    expect(() => e.render()).not.toThrow();
  });
  it('onerror yoksa konsol uyarisi; onerror kendisi atarsa yutulur', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', mkFetch({ 'sehir.json': '404' }));
    const { e } = mkEarth({ layers: { cityNames: true } });
    e.onerror = () => { throw new Error('kullanici hatasi'); };
    await e.ready;
    await settle();
    expect(warn).toHaveBeenCalled();
  });
  it('gecersiz geo config (maxLabels -1): cokmez, onerror ile bildirilir, katman acilmaz', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const f = OK(); vi.stubGlobal('fetch', f);
    const { e } = mkEarth({ layers: { cityNames: true }, geo: { maxLabels: -1 } });
    const errs = [];
    e.onerror = (x) => errs.push(x);
    await e.ready;
    await settle();
    expect(errs.length).toBe(1);
    expect(f).not.toHaveBeenCalled();
  });
  // Hata yolu (11-27): kutuphane varsayilani KAPALI; katman acilmasa da gecersiz config.geo onerror'a gider (chunk yuklenmeden).
  // Beklenen: bildirim sayisi elle (ready basina 1), fetch 0 (katman acilmadi).
  it.each([
    ['maxLabels -1 (RangeError)', { maxLabels: -1 }, RangeError],
    ['baseUrl sayi (TypeError)', { baseUrl: 5 }, TypeError],
    ['geo dizi (TypeError)', [], TypeError],
    ['geo dize (TypeError)', 'geo/', TypeError],
  ])('katmanlar KAPALI iken de gecersiz config.geo (%s): onerror bir kez, fetch yok, ready cozulur', async (_ad, geo, Tur) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const f = OK(); vi.stubGlobal('fetch', f);
    const { e } = mkEarth({ geo });
    const errs = [];
    e.onerror = (x) => errs.push(x);
    await e.ready;
    await settle();
    expect(errs.length).toBe(1);
    expect(errs[0]).toBeInstanceOf(Tur);
    expect(f).not.toHaveBeenCalled();
    expect(geoLines(e).length).toBe(0);
  });
  it('gecersiz config.geo + setGeo ile acma: yukleme denenmez, ikinci hata bildirimi yok', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const f = OK(); vi.stubGlobal('fetch', f);
    const { e } = mkEarth({ geo: { maxLabels: 999 } });
    const errs = [];
    e.onerror = (x) => errs.push(x);
    await e.ready;
    e.setGeo({ cityNames: true });
    await settle();
    expect(errs.length).toBe(1);
    expect(f).not.toHaveBeenCalled();
    expect(e.getGeo()).toEqual({ cityNames: true, dataMap: false });
  });
  it('gecerli config.geo (eski ilZoom dahil, yok sayilir) + katmanlar kapali: hata yok, fetch yok', async () => {
    const f = OK(); vi.stubGlobal('fetch', f);
    const { e } = mkEarth({ geo: { maxLabels: 10, ilZoom: 2, baseUrl: 'x/' } });
    const errs = [];
    e.onerror = (x) => errs.push(x);
    await e.ready;
    await settle();
    expect(errs.length).toBe(0);
    expect(f).not.toHaveBeenCalled();
  });
  it('dispose: cift dispose guvenli; dispose sonrasi setGeo no-op; sahnede cizgi yok', async () => {
    const f = OK(); vi.stubGlobal('fetch', f);
    const { e } = mkEarth({ layers: { cityNames: true } });
    await e.ready;
    await settle();
    expect(geoLines(e).length).toBe(0);
    e.dispose(); e.dispose();
    expect(geoLines(e).length).toBe(0);
    expect(() => e.setGeo({ cityNames: false })).not.toThrow();
    expect(() => e.getGeo()).not.toThrow();
  });
  it('ready beklenmeden dispose (chunk yuklenirken): sahneye bir sey eklenmez, hata yok', async () => {
    const f = OK(); vi.stubGlobal('fetch', f);
    const { e } = mkEarth({ layers: { cityNames: true } });
    e.dispose();
    await e.ready.catch(() => {});
    await settle();
    expect(geoLines(e).length).toBe(0);
  });
});

describe('createGeoLayer: setStyle (canli harita stili)', () => {
  it('veri haritasi parcasi yokken saklanir (atmaz); parca kurulunca stil ona gecer, gecersiz stil firlatir', async () => {
    const t = mkLayer({ zoom: 0.8 });
    expect(() => t.layer.setStyle({ zoom: 9 })).not.toThrow(); // parca yok: dogrulama createEarth'te (setGeo)
    t.layer.setStyle({ zoom: 3 });
    t.layer.set({ dataMap: true });
    await settle();
    expect(t.layer.stats().dataMap).not.toBeNull();
    expect(t.errors).toEqual([]);
    expect(() => t.layer.setStyle({ zoom: 9 })).toThrow(RangeError); // parcaya iletildi
    expect(() => t.layer.setStyle({ land: '#102030' })).not.toThrow();
    t.layer.dispose();
  });
});
