// Bulut dokusu (nasa-clouds-2048.jpg) yuklenemezse: kure BULUTSUZ acilir, onerror bir kez (ulke.json kalibi),
// ready reddedilmez. Gunduz/gece dokusu yuklenemezse eski davranis (ready reddedilir) degismez.
// Sahte WebGL + sahte TextureLoader: URL'ye gore basari/hata, yukleme denemeleri sayilir.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { createEarth } from '../src/createEarth.js';

const loads = []; // her TextureLoader.load cagrisinin URL'si
let failUrl = null; // bu parcayi iceren URL'ler onError ile biter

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
  class FakeLoader {
    load(url, onLoad, _p, onError) {
      loads.push(url);
      queueMicrotask(() => (failUrl && url.includes(failUrl) ? onError(new Error('404')) : onLoad(new T.Texture())));
    }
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
function mkEarth(layers = {}) {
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
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('fetch beklenmiyor'); }));
  const e = createEarth(mkDom(), { layers: { bloom: false, stars: false, ...layers } }, { assetBase: '../textures/' });
  made.push(e);
  return e;
}
const cloudMesh = (e) => { let m = null; e.scene.traverse((o) => { if (o.material?.uniforms?.cloudMap) m = o; }); return m; };
const earthMesh = (e) => { let m = null; e.scene.traverse((o) => { if (o.material?.uniforms?.dayMap) m = o; }); return m; };
const cloudLoads = () => loads.filter((u) => u.includes('nasa-clouds-2048.jpg')).length;
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0)); };

afterEach(() => {
  while (made.length) made.pop().dispose();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete globalThis.__mkCanvas;
  loads.length = 0;
  failUrl = null;
});

describe('bulut dokusu yuklenemezse: bulutsuz acilis', () => {
  it('404: ready cozulur, onerror TAM 1 kez (dosya adi mesajda), bulut katmani yok, kure var, yukleme denemesi 1', async () => {
    failUrl = 'nasa-clouds-2048.jpg';
    const errs = [];
    const e = mkEarth();
    e.onerror = (x) => errs.push(x);
    await expect(e.ready).resolves.toBe(e);
    await settle();
    expect(errs).toHaveLength(1);
    expect(errs[0]).toBeInstanceOf(Error);
    expect(errs[0].message).toContain('nasa-clouds-2048.jpg');
    expect(cloudMesh(e)).toBeNull();
    expect(earthMesh(e)).not.toBeNull();
    expect(cloudLoads()).toBe(1);
    e.render(); // bulutsuz yolda cizim cokmez
  });

  it('onerror atanmamissa console.warn bir kez, ready yine cozulur', async () => {
    failUrl = 'nasa-clouds-2048.jpg';
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const e = mkEarth();
    await expect(e.ready).resolves.toBe(e);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][1])).toContain('nasa-clouds-2048.jpg');
  });

  it('onerror geri cagrisi atarsa ready yine cozulur (kullanici hatasi kureyi cokertmez)', async () => {
    failUrl = 'nasa-clouds-2048.jpg';
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const e = mkEarth();
    e.onerror = () => { throw new Error('kullanici'); };
    await expect(e.ready).resolves.toBe(e);
  });

  it('karsi parca: bulut yuklenirse bulut katmani var, onerror 0', async () => {
    const errs = [];
    const e = mkEarth();
    e.onerror = (x) => errs.push(x);
    await e.ready;
    await settle();
    expect(cloudMesh(e)).not.toBeNull();
    expect(errs).toEqual([]);
  });

  it('layers.clouds:false: bulut dokusu hic istenmez, onerror 0', async () => {
    failUrl = 'nasa-clouds-2048.jpg'; // istense bile 404 olurdu
    const errs = [];
    const e = mkEarth({ clouds: false });
    e.onerror = (x) => errs.push(x);
    await e.ready;
    await settle();
    expect(cloudLoads()).toBe(0);
    expect(cloudMesh(e)).toBeNull();
    expect(errs).toEqual([]);
  });

  it('bulutsuz yolda dispose atmaz; ikinci dispose no-op', async () => {
    failUrl = 'nasa-clouds-2048.jpg';
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const e = mkEarth();
    await e.ready;
    expect(() => e.dispose()).not.toThrow();
    expect(() => e.dispose()).not.toThrow();
  });

  it('dispose, hata gelmeden once cagrilirsa onerror cagrilmaz', async () => {
    failUrl = 'nasa-clouds-2048.jpg';
    const errs = [];
    const e = mkEarth();
    e.onerror = (x) => errs.push(x);
    e.dispose();
    await e.ready;
    await settle();
    expect(errs).toEqual([]);
  });

  it('eski davranis korunur: gunduz dokusu (earth-blue-marble) yuklenemezse ready reddedilir', async () => {
    failUrl = 'earth-blue-marble.jpg';
    const e = mkEarth();
    await expect(e.ready).rejects.toThrow('earth-blue-marble.jpg');
  });
});

describe('layers.daylight: tembel parca', () => {
  it('yuklenince zemin yamalanir, bulut aynen kalir, hata yok', async () => {
    const errs = [];
    const e = mkEarth({ daylight: true });
    e.onerror = (x) => errs.push(x);
    await e.ready;
    const u = earthMesh(e).material.uniforms.uDay;
    expect(u).toBeTruthy();
    expect(cloudMesh(e).material.uniforms.uDay).toBeUndefined();
    expect(earthMesh(e).material.fragmentShader).toContain('uniform float uDay;');
    expect(errs).toEqual([]);
  });
  it('kapaliyken shader yamalanmaz', async () => {
    const e = mkEarth();
    await e.ready;
    expect(earthMesh(e).material.uniforms.uDay).toBeUndefined();
    expect(earthMesh(e).material.fragmentShader).not.toContain('uDay');
  });
  it('yuklenemezse: ready cozulur, gece gorunumu kalir, onerror TAM 1 kez', async () => {
    vi.doMock('../src/daylight.js', () => { throw new Error('chunk 404'); });
    vi.resetModules();
    try {
      const errs = [];
      const e = mkEarth({ daylight: true });
      e.onerror = (x) => errs.push(x);
      await e.ready;
      await settle();
      expect(earthMesh(e)).toBeTruthy();
      expect(earthMesh(e).material.uniforms.uDay).toBeUndefined();
      expect(errs.length).toBe(1);
    } finally { vi.doUnmock('../src/daylight.js'); }
  });
  it('yama hata verirse: ready cozulur, onerror TAM 1 kez', async () => {
    vi.doMock('../src/daylight.js', () => ({ applyDaylight: () => { throw new Error('anchor'); } }));
    vi.resetModules();
    try {
      const errs = [];
      const e = mkEarth({ daylight: true });
      e.onerror = (x) => errs.push(x);
      await e.ready;
      await settle();
      expect(errs.length).toBe(1);
      expect(errs[0].message).toContain('anchor');
    } finally { vi.doUnmock('../src/daylight.js'); }
  });
});
