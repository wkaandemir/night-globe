// Gece yamasi createEarth baglantisi: tembel yukleme, kapi, hata, dispose, zoomRange tavani, kullanici isigi kurali (shader yapisi).
// Sahte WebGL + sahte TextureLoader (bulut-yuklenemedi.test.js kalibi); fetch ve createImageBitmap sahte.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createEarth } from '../src/createEarth.js';
import { panSens, PAN_KNEE, ZOOM_RANGE_DEFAULT } from '../src/navigation.js';

vi.mock('three', async (importOriginal) => {
  const T = await importOriginal();
  class FakeRenderer {
    constructor() { this.domElement = globalThis.__mkCanvas(); this.capabilities = { maxTextureSize: 16384 }; }
    setPixelRatio() {}
    getPixelRatio() { return 1; }
    setSize() {}
    getDrawingBufferSize(v) { return v.set(800, 600); }
    render() {}
    dispose() {}
    forceContextLoss() {}
  }
  class FakeLoader {
    load(url, onLoad) { queueMicrotask(() => onLoad(new T.Texture())); }
  }
  return { ...T, WebGLRenderer: FakeRenderer, TextureLoader: FakeLoader };
});

function mkNode(tag = 'div') {
  const n = {
    tag, style: {}, dataset: {}, children: [], parent: null, textContent: '',
    appendChild(c) { c.parent = n; n.children.push(c); return c; },
    remove() { if (n.parent) n.parent.children = n.parent.children.filter((x) => x !== n); n.parent = null; },
  };
  return n;
}
const made = [];
let fetchMock;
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
  fetchMock = vi.fn(async (url, init) => {
    if (String(url).includes('gibs') || String(url).includes('cdn.test')) return { ok: true, status: 200, blob: async () => ({}) };
    throw new Error(`beklenmeyen fetch: ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ close: vi.fn() })));
  const e = createEarth(mkDom(), { layers: { bloom: false, stars: false }, zoomRange: [0.5, 8], ...config }, { assetBase: '../textures/' });
  made.push(e);
  return e;
}
const tileFetches = () => fetchMock.mock.calls.filter((c) => /gibs|cdn.test/.test(String(c[0])) && !/manifest.bin$/.test(String(c[0]))); // manifest istegi karo sayilmaz
const settle = async () => { for (let i = 0; i < 25; i++) await new Promise((r) => setTimeout(r, 4)); };
const earthMesh = (e) => { let m = null; e.scene.traverse((o) => { if (o.material?.uniforms?.dayMap) m = o; }); return m; };

afterEach(() => {
  while (made.length) made.pop().dispose();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete globalThis.__mkCanvas;
});

describe('gece yamasi: tembel yukleme ve zoom kapisi', () => {
  it('zoom <= 3.5: 0 karo istegi, yama parcasi yuklenmez (getPatchStats null), uPatchOn 0', async () => {
    const e = mkEarth();
    await e.ready;
    for (const z of [0.8, 2, 3, 3.5]) e.setView({ lat: 41, lon: 29, zoom: z });
    await settle();
    expect(tileFetches()).toHaveLength(0);
    expect(e.getPatchStats()).toBeNull();
    expect(earthMesh(e).material.uniforms.uPatchOn.value).toBe(0);
  });

  it('zoom 5: parca yuklenir, 16 karo GIBS URL\'sinden, en cok 6 eszamanli degil bekleyen yok; uPatchOn > 0 (zoom 5 >= 4.5 -> 1)', async () => {
    const e = mkEarth();
    await e.ready;
    e.setView({ lat: 41.01, lon: 28.98, zoom: 5 });
    await settle();
    const urls = tileFetches().map((c) => String(c[0]));
    expect(urls).toHaveLength(16);
    const lv = e.getPatchStats().level; // sahte cizim tamponu 800x600 -> seviye yukseklige gore (900 px'te 6)
    expect(lv).toBeGreaterThanOrEqual(4);
    expect(lv).toBeLessThanOrEqual(7);
    expect(urls.every((u) => u.startsWith(`https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/VIIRS_Black_Marble/default/2016-01-01/500m/${lv}/`))).toBe(true);
    expect(e.getPatchStats()).toMatchObject({ requests: 16, limitHit: false });
    expect(earthMesh(e).material.uniforms.uPatchOn.value).toBe(1);
    expect(earthMesh(e).material.uniforms.uPatchBox.value.toArray().every(Number.isFinite)).toBe(true);
  });

  it('config.nightPatch:false: zoom 8 da bile istek yok, parca yok', async () => {
    const e = mkEarth({ nightPatch: false });
    await e.ready;
    e.setView({ lat: 41, lon: 29, zoom: 8 });
    await settle();
    expect(tileFetches()).toHaveLength(0);
    expect(e.getPatchStats()).toBeNull();
  });

  it('urlTemplate ve minZoom config ile: kendi CDN, esik 6', async () => {
    const e = mkEarth({ nightPatch: { urlTemplate: 'https://cdn.test/{z}/{col}/{row}.webp', minZoom: 6 } });
    await e.ready;
    e.setView({ lat: 41, lon: 29, zoom: 5.5 });
    await settle();
    expect(tileFetches()).toHaveLength(0);
    e.setView({ lat: 41, lon: 29, zoom: 7 });
    await settle();
    const urls = tileFetches().map((c) => String(c[0]));
    expect(urls).toHaveLength(16);
    expect(urls.every((u) => /^https:\/\/cdn\.test\/\d\/\d+\/\d+\.webp$/.test(u))).toBe(true);
  });

  it('antimeridyen (lon 179.8) ve kutup (lat 82): zoom 8 de istek yok', async () => {
    const e = mkEarth();
    await e.ready;
    e.setView({ lat: 10, lon: 179.8, zoom: 8 });
    e.setView({ lat: 82, lon: 10, zoom: 8 });
    await settle();
    expect(tileFetches()).toHaveLength(0);
    expect(earthMesh(e).material.uniforms.uPatchOn.value).toBe(0);
  });
});

describe('gece yamasi: hata ve dispose', () => {
  it('gecersiz config.nightPatch: onerror TAM 1 kez, istek yok, kure surer (ready cozulur, render atmaz)', async () => {
    const errs = [];
    const e = mkEarth({ nightPatch: { sessionLimit: 0 } });
    e.onerror = (x) => errs.push(x);
    await e.ready;
    e.setView({ lat: 41, lon: 29, zoom: 6 });
    e.setView({ lat: 41, lon: 30, zoom: 7 });
    await settle();
    expect(errs).toHaveLength(1);
    expect(errs[0]).toBeInstanceOf(RangeError);
    expect(tileFetches()).toHaveLength(0);
    expect(() => e.render()).not.toThrow();
  });

  it('karo 404 (missingIsBlack:false (varsayilan): GIBS 404 gercek hata): onerror TAM 1 kez (16 karo dusse de), kure ve render surer', async () => {
    const errs = [];
    const e = mkEarth({ nightPatch: { missingIsBlack: false } });
    fetchMock.mockImplementation(async () => ({ ok: false, status: 404, blob: async () => ({}) }));
    e.onerror = (x) => errs.push(x);
    await e.ready;
    e.setView({ lat: 41.01, lon: 28.98, zoom: 6 });
    await settle();
    expect(errs).toHaveLength(1);
    expect(errs[0].message).toContain('404');
    expect(e.getPatchStats()).toMatchObject({ failed: 16, shown: null });
    expect(() => e.render()).not.toThrow();
  });

  it('dispose: bekleyen karo istekleri abort edilir; dispose sonrasi yeni istek yok; ikinci dispose no-op', async () => {
    const e = mkEarth();
    const signals = [];
    let release;
    const gate = new Promise((r) => { release = r; });
    fetchMock.mockImplementation(async (url, init) => { if (/manifest.bin$/.test(String(url))) return { ok: false, status: 404 }; signals.push(init.signal); await gate; return { ok: true, status: 200, blob: async () => ({}) }; });
    await e.ready;
    e.setView({ lat: 41.01, lon: 28.98, zoom: 6 });
    await settle();
    expect(signals.length).toBe(6); // eszamanli sinir
    e.dispose();
    expect(signals.every((s) => s.aborted)).toBe(true);
    release();
    await settle();
    expect(tileFetches()).toHaveLength(6);
    expect(() => e.dispose()).not.toThrow();
    expect(e.getPatchStats()).toBeNull();
  });

  it('dispose, parca yuklenirken (import beklerken): hata yok, istek yok', async () => {
    const e = mkEarth();
    await e.ready;
    e.setView({ lat: 41, lon: 29, zoom: 6 });
    e.dispose(); // dinamik import henuz bitmedi
    await settle();
    expect(tileFetches()).toHaveLength(0);
  });
});

describe('zoomRange tavani (varsayilan 4.5; diger testler mkEarth ile [0.5, 8] verir)', () => {
  it('varsayilan [0.5, 4.5]; setView 12 -> 4.5 (hata yok), 0.1 -> 0.5', async () => {
    expect(ZOOM_RANGE_DEFAULT).toEqual([0.5, 4.5]);
    const e = mkEarth({ zoomRange: undefined });
    await e.ready;
    e.setView({ zoom: 12 });
    expect(e.getView().zoom).toBe(4.5);
    e.setView({ zoom: 0.1 });
    expect(e.getView().zoom).toBe(0.5);
    expect(e.config.zoomRange).toEqual([0.5, 4.5]);
  });
  it('eski tavan config ile korunur: zoomRange [0.5, 4]', async () => {
    const e = mkEarth({ zoomRange: [0.5, 4] });
    await e.ready;
    e.setView({ zoom: 12 });
    expect(e.getView().zoom).toBe(4);
  });
  it('yuksek tavan: zoomRange [0.5, 12] kabul', async () => {
    const e = mkEarth({ zoomRange: [0.5, 12] });
    await e.ready;
    e.setView({ zoom: 12 });
    expect(e.getView().zoom).toBe(12);
    expect(e.camera.position.length()).toBeGreaterThan(1.0); // kamera kurenin icinde degil
  });
});

describe('surukleme hizi tavana kadar surer (panSens)', () => {
  it('zoom <= 4: eski formul birebir; 4 ustunde sureklidir ve yuzey olcegiyle (1/z^2) azalir', () => {
    expect(PAN_KNEE).toBe(4);
    expect(panSens(0.25, 0.8, 4)).toBeCloseTo(0.05, 12);
    expect(panSens(0.25, 0.8, 2)).toBeCloseTo(0.1, 12);
    expect(panSens(0.25, 0.8, 4 + 1e-9)).toBeCloseTo(0.05, 6); // sureklilik
    const s8 = panSens(0.25, 0.8, 8);
    expect(s8).toBeLessThan(0.05 / 2); // 1/zoom'un (0.025) altinda: yuzey olcegi daha hizli kuculur
    expect(s8).toBeGreaterThan(0.05 * 0.2);
    expect(panSens(0.25, 0.8, 12)).toBeLessThan(s8);
    // parmagin yuzeyi kovalama orani (sens / yuzey derece-piksel) zoom 4 ve 8'de ayni
    const surf = (z) => { const a = Math.atan(z * Math.tan(Math.PI / 12)); return 1 / Math.sin(a) - 1; };
    expect(panSens(0.25, 0.8, 8) / surf(8)).toBeCloseTo(panSens(0.25, 0.8, 4) / surf(4), 9);
  });
});

// Kullanici isigi kurali: yama yalniz n / nb'yi (gece dokusu) degistirir; maske ve carpanlar degismez.
describe('kullanici isigi kurali: yama maskeden gecer (shader yapisi)', () => {
  const src = readFileSync(fileURLToPath(new URL('../src/createEarth.js', import.meta.url)), 'utf8').replace(/\r\n/g, '\n');
  const frag = src.slice(src.indexOf('const earthFrag'), src.indexOf('const cloudFrag'));
  const yama = frag.slice(frag.indexOf('if (uPatchOn > 0.0) {'), frag.indexOf('float net = max('));

  it('yama blogu YALNIZ n ve nb atar; col / city / um0 / reveal\'a dokunmaz', () => {
    expect(yama.length).toBeGreaterThan(200);
    const atamalar = [...yama.matchAll(/^\s*(?:float |vec[234] )?([a-zA-Z_]\w*)\s*=[^=]/gm)].map((m) => m[1]);
    const disari = atamalar.filter((a) => !/^(pbs|pu|pe|pnz|pgx|pgy|pt|pr|pmg|pp|pi|pf|pf2|pf3|pa0|pa1|pa2|pa3|ps0|ps1|po0|po1|pb|pnb|pw|n|nb)$/.test(a));
    expect(disari).toEqual([]);
    expect(yama).toContain('n = mix(n,');
    expect(yama).toContain('nb = mix(nb,');
    for (const yasak of ['col', 'city', 'um0', 'reveal', 'um ']) expect(yama.includes(`${yasak} =`) || yama.includes(`${yasak}=`), yasak).toBe(false);
  });

  it('isik hala maske ile carpilir: col += ... * um * reveal; reveal = max(cityOn, um0); hale ve kivilcim um0 ile', () => {
    expect(frag).toContain('float reveal = max(cityOn, um0);');
    expect(frag).toMatch(/col \+= cc \* pow\(city, 1\.0\) \* \$\{T\.cityGain\} \* um \* reveal \* \$\{T\.ngCity\};/);
    expect(frag).toMatch(/\* um \* reveal \* 0\.25 \* uHaze;/);
    expect(frag).toMatch(/um0 \* um0 \* \$\{T\.ngSpark\}[^;]*\* uHaze;/);
    expect(frag).toMatch(/\* um0 \* \$\{T\.ngHalo2\} \* uHaze;/);
    // yama sehir isigini maskeden SONRA degil ONCE (n/nb) girer: city hesabi yamadan sonra
    expect(frag.indexOf('if (uPatchOn > 0.0) {')).toBeLessThan(frag.indexOf('float city = smoothstep'));
    expect(frag.indexOf('float city = smoothstep')).toBeLessThan(frag.indexOf('float um0 = texture2D(userMask, uv).r * max(1.0 - 2.0 * uPrecise, 0.0);'));
  });

  it('uzak/orta gorunum ayni: yama dali yalniz uPatchOn > 0 iken; uPatchOn ilk degeri 0; yama sabitleri T tablosunda', () => {
    expect(src).toContain('uPatchOn: { value: 0 },');
    expect(src).toMatch(/pfLo: '[0-9.]+', pfK: '[0-9.]+', pfEdge: '[0-9.]+'/);
    expect(src).toContain("import('./nightPatch.js')"); // tembel; statik import yok
    expect(/^import .*nightPatch/m.test(src)).toBe(false);
  });
});

describe('yama canvas: cekirdek paket ve alan sinirlari', () => {
  it('createEarth.js nightPatch.js\'i statik iceri almaz; yama kodu ayri dosyada', () => {
    const src = readFileSync(fileURLToPath(new URL('../src/createEarth.js', import.meta.url)), 'utf8');
    expect(/from '\.\/nightPatch\.js'/.test(src)).toBe(false);
    const np = readFileSync(fileURLToPath(new URL('../src/nightPatch.js', import.meta.url)), 'utf8');
    expect(np).toContain('export function createNightPatch');
  });
});
