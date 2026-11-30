// D3: yakinlasinca atmosfer sonumu. zoomFade(zoom) saf smoothstep carpani; kabuk (atmoFrag), limb isimasi (earthFrag) ve flare buna bagli.
// Zoom yonu: zoom = kure yaricapi / kap yarim yuksekligi (cameraDistanceForZoom); BUYUK sayi = YAKIN.
// Sozlesme (elle hesaplandi, koddan/formulden turetilmedi):
//   zoom <= 1.6 -> tam 1; zoom >= 3.2 -> 0.25 (taban); arada smoothstep: 1 - 0.75 * s(t), t = (zoom - 1.6) / 1.6, s = 3t^2 - 2t^3.
//   t = 0.25 -> s = 0.15625 -> 0.8828125; t = 0.5 -> s = 0.5 -> 0.625 (zoom 2.4); t = 0.75 -> s = 0.84375 -> 0.3671875 (zoom 2.8);
//   t = 0.875 (zoom 3.0) -> s = 0.95703125 -> 0.2822265625.
//   Bozuk girdi (NaN, sayi olmayan tip) -> 1 (sonum yok = eski gorunum). +-Infinity ve asiri degerler kisilir (-Inf -> 1, +Inf -> 0.25).
//   Flare opakligi = taban opaklik * carpan (taban: yildiz 1.0, hale 0.14, teget 0.15).

import { describe, it, expect, vi, afterEach } from 'vitest';
import { zoomFade } from '../src/math.js';
import { createEarth } from '../src/createEarth.js';

vi.mock('three', async (importOriginal) => {
  const T = await importOriginal();
  class FakeRenderer {
    constructor() {
      globalThis.__rendererCount = (globalThis.__rendererCount || 0) + 1;
      this.domElement = globalThis.__mkCanvas();
      this.capabilities = { maxTextureSize: 16384 };
    }
    setPixelRatio() {}
    getPixelRatio() { return 1; }
    setSize() {}
    render() {}
    dispose() {}
    forceContextLoss() {}
  }
  class FakeLoader {
    load(url, onLoad) { queueMicrotask(() => onLoad(new T.Texture())); }
  }
  return { ...T, WebGLRenderer: FakeRenderer, TextureLoader: FakeLoader };
});

const close = (a, b, eps = 1e-9) => expect(Math.abs(a - b), `${a} ~ ${b}`).toBeLessThan(eps);

describe('zoomFade: saf carpan', () => {
  it('varsayilan kadraj ve zoom 1 dahil zoom <= 1.6 icin TAM 1 (piksel piksel ayni)', () => {
    for (const z of [0.5, 0.82, 1, 1.2, 1.5, 1.59, 1.6]) expect(zoomFade(z), `zoom ${z}`).toBe(1);
  });

  it('zoom >= 3.2 icin TAM 0.25 (taban altina inmez)', () => {
    for (const z of [3.2, 3.21, 3.5, 4, 10, 1e6, Infinity]) expect(zoomFade(z), `zoom ${z}`).toBe(0.25);
  });

  it('elle hesapli ara degerler: 2.0 -> 0.8828125, 2.4 -> 0.625, 2.8 -> 0.3671875, 3.0 -> 0.2822265625', () => {
    close(zoomFade(2.0), 0.8828125);
    close(zoomFade(2.4), 0.625);
    close(zoomFade(2.8), 0.3671875);
    close(zoomFade(3.0), 0.2822265625);
  });

  it('smoothstep, dogrusal degil: 2.0 dogrusal 0.8125 olurdu', () => {
    expect(Math.abs(zoomFade(2.0) - 0.8125)).toBeGreaterThan(0.05);
  });

  it('monoton azalir: tum aralikta artmaz, 1.6 ile 3.2 arasi kesin azalir; hep [0.25, 1]', () => {
    let prev = zoomFade(0);
    for (let z = 0; z <= 5; z += 0.01) {
      const v = zoomFade(z);
      expect(v, `zoom ${z}`).toBeLessThanOrEqual(prev);
      expect(v).toBeGreaterThanOrEqual(0.25);
      expect(v).toBeLessThanOrEqual(1);
      prev = v;
    }
    let p = zoomFade(1.6);
    for (let z = 1.65; z < 3.2; z += 0.05) {
      const v = zoomFade(z);
      expect(v, `zoom ${z}`).toBeLessThan(p);
      p = v;
    }
  });

  it('bozuk girdi: NaN ve sayi olmayan tipler -> 1; negatif ve -Infinity -> 1; uc degerler kisilir', () => {
    for (const bad of [NaN, undefined, null, '3.5', '', true, {}, [], [4], 4n, () => 4]) {
      expect(zoomFade(bad), `${typeof bad} ${String(bad)}`).toBe(1);
    }
    for (const z of [-1, -0.0001, -1e9, -Infinity, 0, -0]) expect(zoomFade(z), `zoom ${z}`).toBe(1);
    expect(zoomFade(Infinity)).toBe(0.25);
    expect(zoomFade(Number.MAX_VALUE)).toBe(0.25);
  });
});

// ---------------------------------------------------------------- createEarth (sahte WebGL)
function mkWin() {
  const L = new Map();
  let id = 0;
  const w = {
    performance: { now: () => 5000 },
    addEventListener: (t, f) => { if (!L.has(t)) L.set(t, new Set()); L.get(t).add(f); },
    removeEventListener: (t, f) => L.get(t)?.delete(f),
    requestAnimationFrame: () => ++id,
    cancelAnimationFrame() {},
    getComputedStyle: () => ({ position: 'relative' }),
    devicePixelRatio: 1,
  };
  return w;
}
function mkDom(win) {
  const L = new Map();
  const mkDiv = () => ({ style: {}, dataset: {}, appendChild() {}, remove() {} });
  return {
    style: {},
    ownerDocument: { defaultView: win, createElement: mkDiv },
    addEventListener: (t, f) => { if (!L.has(t)) L.set(t, new Set()); L.get(t).add(f); },
    removeEventListener: (t, f) => L.get(t)?.delete(f),
    appendChild() {},
    remove() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    clientWidth: 800,
    clientHeight: 600,
  };
}
const made = [];
function mkEarth(extra = {}) {
  const win = mkWin();
  const gradient = { addColorStop() {} };
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => gradient), set: (o, k, v) => { o[k] = v; return true; } });
  globalThis.__mkCanvas = () => mkDom(win);
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) });
  const e = createEarth(mkDom(win), { layers: { bloom: false, stars: false, clouds: false }, ...extra });
  made.push(e);
  return e;
}
const mats = (e) => { const out = []; e.scene.traverse((o) => { if (o.material?.fragmentShader) out.push(o.material); }); return out; };
const earthMat = (e) => mats(e).find((m) => m.uniforms.dayMap);
const atmoMat = (e) => mats(e).find((m) => m.uniforms.limbNz);
const flares = (e) => { const out = []; e.scene.traverse((o) => { if (o.userData?.flare) out.push(o.material); }); return out; };
const BASE_OPACITY = [1.0, 0.14, 0.15]; // yildiz, hale, teget (kodda mkFlare cagri sirasi)
// Tek gece gorunumu: varsayilan isik modu gece; flare gece payi yildiz 0, hale 0.35, teget 0 (mkFlare night argumani);
// kamera egimi (pitchK = smoothstep((zoom - 1.3) / 2.3)) flare opakligini (1 - pitchK) ile soldurur. Beklenenler elle formul.
const NIGHT_SHARE = [0, 0.35, 0];
const pitchK = (z) => { const t = Math.min(1, Math.max(0, (z - 1.3) / 2.3)); return t * t * (3 - 2 * t); };
const flareAt = (zoom, fade, share = NIGHT_SHARE) => BASE_OPACITY.map((b, i) => b * share[i] * fade * (1 - pitchK(zoom)));
const zoomFadeOf = (z) => zoomFade(z); // saf carpan (math.js, yukarida ayri test edilir)
const expectFlares =(e, want) => { const got = flares(e).map((m) => m.opacity); expect(got.length).toBe(want.length); want.forEach((w, i) => close(got[i], w, 1e-9)); };

describe('zoomFade baglantisi (createEarth)', () => {
  afterEach(() => {
    while (made.length) made.pop().dispose();
    vi.unstubAllGlobals();
    delete globalThis.__mkCanvas;
  });

  it('varsayilan kadrajda uZoomFade tam 1 (dunya + kabuk), flare opakliklari taban deger', async () => {
    const e = mkEarth();
    await e.ready;
    expect(earthMat(e).uniforms.uZoomFade.value).toBe(1);
    expect(atmoMat(e).uniforms.uZoomFade.value).toBe(1);
    expectFlares(e, flareAt(0.82, 1)); // gece varsayilan: [0, 0.049, 0]
  });

  it('dunya ve kabuk AYNI uniform nesnesini paylasir; setView zoom 2.4 -> 0.625, zoom 4 -> 0.25, geri 1 -> 1', async () => {
    const e = mkEarth();
    await e.ready;
    expect(earthMat(e).uniforms.uZoomFade).toBe(atmoMat(e).uniforms.uZoomFade);
    e.setView({ zoom: 2.4 });
    close(earthMat(e).uniforms.uZoomFade.value, 0.625);
    close(atmoMat(e).uniforms.uZoomFade.value, 0.625);
    e.setView({ zoom: 4 });
    expect(earthMat(e).uniforms.uZoomFade.value).toBe(0.25);
    expect(atmoMat(e).uniforms.uZoomFade.value).toBe(0.25);
    e.setView({ zoom: 1 });
    expect(earthMat(e).uniforms.uZoomFade.value).toBe(1);
    expect(atmoMat(e).uniforms.uZoomFade.value).toBe(1);
  });

  it("flare opakligi = taban * gece payi * carpan * (1 - egim): zoom 2.4 (fade 0.625), zoom 4 (fade 0.25), zoom 1 -> taban x gece payi", async () => {
    const e = mkEarth();
    await e.ready;
    e.setView({ zoom: 2.4 });
    expectFlares(e, flareAt(2.4, 0.625));
    e.setView({ zoom: 4 });
    expectFlares(e, flareAt(4, 0.25));
    e.setView({ zoom: 1 });
    expectFlares(e, flareAt(1, 1));
  });

  it('flare gece payi sabit: yildiz ve teget 0, hale 0.35 x taban; eski config.lightMode yok sayilir', async () => {
    const gece = mkEarth();
    await gece.ready;
    expectFlares(gece, [0, 0.14 * 0.35, 0]);
    const eski = mkEarth({ lightMode: { value: 'day' } });
    await eski.ready;
    expectFlares(eski, [0, 0.14 * 0.35, 0]);
    expect(eski.config.lightMode).toBeUndefined();
    expect(typeof eski.setLightMode).toBe('undefined');
  });

  it('kamera egimi zoom\'a bagli: zoom <= 1.3 egim yok (flare tam), zoom arttikca flare (1 - egim) ile soner, zoom 3.6+ egim tam (hale 0)', async () => {
    const e = mkEarth();
    await e.ready;
    e.setView({ zoom: 1.3 });
    expectFlares(e, flareAt(1.3, zoomFadeOf(1.3)));
    e.setView({ zoom: 2.45 }); // t = 0.5 -> egim 0.5
    close(pitchK(2.45), 0.5, 1e-9);
    expectFlares(e, flareAt(2.45, zoomFadeOf(2.45)));
    e.setView({ zoom: 3.6 });
    expectFlares(e, [0, 0, 0]);
    const y = e.camera.position.y;
    expect(y).toBeLessThan(0); // kamera guneye alcalir (egik bakis)
  });

  it('config zoom 3.5 ile baslayinca carpan ilk kareden 0.25 (kabuk, dunya, flare)', async () => {
    const e = mkEarth({ zoom: 3.5 });
    await e.ready;
    expect(atmoMat(e).uniforms.uZoomFade.value).toBe(0.25);
    expect(earthMat(e).uniforms.uZoomFade.value).toBe(0.25);
    expectFlares(e, flareAt(3.5, 0.25));
  });

  it('kabuk shader: uniform bildirimi var ve cikis rengi carpana bagli', async () => {
    const e = mkEarth();
    await e.ready;
    const src = atmoMat(e).fragmentShader;
    expect(src).toMatch(/uniform float uZoomFade;/);
    expect(src).toMatch(/c \*= [^;]*\buZoomFade\b[^;]*;/);
  });

  it('limb shader (dunya): uniform bildirimi var; limb ic parlamasi, kenar rengi ve ince cizgi UCU de carpana bagli', async () => {
    const e = mkEarth();
    await e.ready;
    const src = earthMat(e).fragmentShader;
    expect(src).toMatch(/uniform float uZoomFade;/);
    expect(src).toMatch(/col \+= rimC \* fr \* uZoomFade;/);
    expect(src).toMatch(/col \+= inC \*[^;]*\* uZoomFade;/);
    expect(src).toMatch(/col \+= rimWarm \* pow\(1\.0 - clamp\(dot\(N, V\), 0\.0, 1\.0\), 40\.0\)[^;]*\* uZoomFade;/);
  });
});

// config.zoomFade: boolean, varsayilan true. false -> uZoomFade hep 1 (referans kadrajlar sonumsuz taban cizgisini olcer).
describe('config.zoomFade (kapatma ve dogrulama)', () => {
  afterEach(() => {
    while (made.length) made.pop().dispose();
    vi.unstubAllGlobals();
    delete globalThis.__mkCanvas;
    delete globalThis.__rendererCount;
  });

  it('zoomFade:false -> uniform 1: config zoom 3.5, setView zoom 4 ve geri; flare opakliklari taban', async () => {
    const e = mkEarth({ zoom: 3.5, zoomFade: false });
    await e.ready;
    expect(earthMat(e).uniforms.uZoomFade.value).toBe(1);
    expect(atmoMat(e).uniforms.uZoomFade.value).toBe(1);
    expectFlares(e, flareAt(3.5, 1));
    e.setView({ zoom: 4 });
    expect(earthMat(e).uniforms.uZoomFade.value).toBe(1);
    expect(atmoMat(e).uniforms.uZoomFade.value).toBe(1);
    expectFlares(e, flareAt(4, 1));
    e.setView({ zoom: 2.4 });
    expect(earthMat(e).uniforms.uZoomFade.value).toBe(1);
    expectFlares(e, flareAt(2.4, 1));
  });

  it('varsayilan (verilmez, undefined, null, true) -> sonum acik: zoom 3.5 -> 0.25', async () => {
    for (const extra of [{}, { zoomFade: undefined }, { zoomFade: null }, { zoomFade: true }]) {
      const e = mkEarth({ zoom: 3.5, ...extra });
      await e.ready;
      expect(earthMat(e).uniforms.uZoomFade.value, JSON.stringify(extra)).toBe(0.25);
      expect(atmoMat(e).uniforms.uZoomFade.value).toBe(0.25);
      expectFlares(e, flareAt(3.5, 0.25));
      e.dispose();
      made.pop();
    }
  });

  it('boolean olmayan zoomFade renderer olusmadan TypeError', async () => {
    const gradient = { addColorStop() {} };
    const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => gradient), set: (o, k, v) => { o[k] = v; return true; } });
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) });
    for (const bad of [0, 1, 'false', 'true', '', {}, [], NaN, () => true, 0n]) {
      globalThis.__rendererCount = 0;
      const win = mkWin();
      globalThis.__mkCanvas = () => mkDom(win);
      vi.stubGlobal('window', win);
      let err, e;
      try { e = createEarth(mkDom(win), { zoomFade: bad }); } catch (x) { err = x; }
      if (e) made.push(e); // dogrulama yoksa sizan ornek afterEach'te temizlenir
      expect(err, `tur ${typeof bad} ${String(bad)}`).toBeInstanceOf(TypeError);
      expect(globalThis.__rendererCount, `renderer ${typeof bad}`).toBe(0);
    }
  });
});
