// Tam konum gecisi uctan uca (createEarth): gecis yalniz katman VAR iken; yuklenemezse / gecersiz stil -> eski noktalar kalir,
// onerror bir kez; mapStyle.zoom kaymasi; yama gorunmezken karo istegi yok. Sahte WebGL + TextureLoader (gece-yama-entegrasyon kalibi).

import { describe, it, expect, vi, afterEach } from 'vitest';
import { createEarth } from '../src/createEarth.js';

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

// precise.js yukleme hatasi taklidi: bayrak acikken createPreciseLayer atar (import reddi ile ayni yol: catch -> preciseDead).
vi.mock('../src/precise.js', async (importOriginal) => {
  const m = await importOriginal();
  return {
    ...m,
    createPreciseLayer: (o) => {
      if (globalThis.__preciseFail) throw new Error('precise.js yuklenemedi (test)');
      return m.createPreciseLayer(o);
    },
  };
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
  fetchMock = vi.fn(async (url) => {
    if (String(url).includes('gibs')) return { ok: true, status: 200, blob: async () => ({}) };
    throw new Error(`beklenmeyen fetch: ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ close: vi.fn() })));
  const e = createEarth(mkDom(), { layers: { bloom: false, stars: false }, zoomRange: [0.5, 8], ...config }, { assetBase: '../textures/' });
  made.push(e);
  return e;
}
const settle = async () => { for (let i = 0; i < 25; i++) await new Promise((r) => setTimeout(r, 4)); };
const tileFetches = () => fetchMock.mock.calls.filter((c) => /gibs/.test(String(c[0])) && !/manifest.bin$/.test(String(c[0])));
const find = (e, f) => { let m = null; e.scene.traverse((o) => { if (!m && f(o)) m = o; }); return m; };
const uPrecise = (e) => find(e, (o) => o.material?.uniforms?.dayMap).material.uniforms.uPrecise.value;
const dotFade = (e) => find(e, (o) => o.isPoints && o.material?.uniforms?.uDots).material.uniforms.uFade.value;
const USERS = [{ lat: 41, lon: 29, count: 3 }, { lat: 38.4, lon: 27.1, count: 1 }];

// zoom'a git, parca yuklensin, bir kare daha ciz (gecis render'da hesaplanir)
async function at(e, zoom) {
  e.setView({ lat: 41, lon: 29, zoom });
  await settle();
  e.render();
}

afterEach(() => {
  while (made.length) made.pop().dispose();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete globalThis.__mkCanvas;
  delete globalThis.__preciseFail;
});

describe('tam konum gecisi: varsayilan (PRECISE_ZOOM [2.3, 2.8])', () => {
  it('zoom 1: katman yuklenmez, eski noktalar tam (uPrecise 0, uFade 1)', async () => {
    const e = mkEarth();
    await e.ready;
    e.setUsers(USERS);
    await at(e, 1);
    expect(e.getUserStats().precise).toBeNull();
    expect(uPrecise(e)).toBe(0);
    expect(dotFade(e)).toBe(1);
  });
  it('zoom 2.5: katman var, gecis yarida (0 < uPrecise < 1, uFade = 1 - uPrecise)', async () => {
    const e = mkEarth();
    await e.ready;
    e.setUsers(USERS);
    await at(e, 2.5);
    expect(e.getUserStats().precise).toMatchObject({ points: 2 });
    expect(uPrecise(e)).toBeGreaterThan(0);
    expect(uPrecise(e)).toBeLessThan(1);
    expect(dotFade(e)).toBeCloseTo(1 - uPrecise(e), 9);
  });
  it('zoom 3: tek isikler tam (uPrecise 1, eski noktalar 0, katman gorunur)', async () => {
    const e = mkEarth();
    await e.ready;
    e.setUsers(USERS);
    await at(e, 3);
    expect(uPrecise(e)).toBe(1);
    expect(dotFade(e)).toBe(0);
    expect(e.getUserStats().precise).toEqual({ points: 2, fade: 1, visible: true });
  });
});

describe('tam konum gecisi: mapStyle.zoom kaymasi', () => {
  it('zoom 1.2 (gecis [0.7, 1.2]): varsayilan zoom 1 de katman yuklenir ve gecis yarida; zoom 2.5 ve 3 te tam', async () => {
    const e = mkEarth({ geo: { mapStyle: { zoom: 1.2 } } });
    await e.ready;
    e.setUsers(USERS);
    await at(e, 1);
    expect(e.getUserStats().precise).not.toBeNull();
    expect(uPrecise(e)).toBeGreaterThan(0);
    expect(uPrecise(e)).toBeLessThan(1);
    for (const z of [2.5, 3]) {
      await at(e, z);
      expect(uPrecise(e)).toBe(1);
      expect(dotFade(e)).toBe(0);
    }
  });
  it('zoom 4 (gecis [3.5, 4]): zoom 1, 2.5, 3 te eski noktalar tam', async () => {
    const e = mkEarth({ geo: { mapStyle: { zoom: 4 } } });
    await e.ready;
    e.setUsers(USERS);
    for (const z of [1, 2.5, 3]) {
      await at(e, z);
      expect(uPrecise(e)).toBe(0);
      expect(dotFade(e)).toBe(1);
    }
    await at(e, 4);
    expect(uPrecise(e)).toBe(1);
  });
  it('aralik disi (9): onerror TAM 1 kez (RangeError), katman kapanir, eski noktalar kalir', async () => {
    const errs = [];
    const e = mkEarth({ geo: { mapStyle: { zoom: 9 } } });
    e.onerror = (x) => errs.push(x);
    await e.ready;
    e.setUsers(USERS);
    for (const z of [2.5, 3, 4, 3]) await at(e, z);
    expect(errs).toHaveLength(1);
    expect(errs[0]).toBeInstanceOf(RangeError);
    expect(String(errs[0].message)).toMatch(/mapStyle\.zoom/);
    expect(e.getUserStats().precise).toBeNull();
    expect(uPrecise(e)).toBe(0);
    expect(dotFade(e)).toBe(1);
  });
});

describe('tam konum katmani kurulamazsa eski gorunum kalir', () => {
  it('precise.js yuklenemedi: onerror 1 kez, zoom 3 te de uPrecise 0 ve eski noktalar tam', async () => {
    globalThis.__preciseFail = true;
    const errs = [];
    const e = mkEarth();
    e.onerror = (x) => errs.push(x);
    await e.ready;
    e.setUsers(USERS);
    for (const z of [2.5, 3, 4]) {
      await at(e, z);
      expect(uPrecise(e)).toBe(0);
      expect(dotFade(e)).toBe(1);
    }
    expect(errs).toHaveLength(1);
    expect(e.getUserStats().precise).toBeNull();
  });
  it('gecersiz mapStyle.lights: onerror 1 kez (TypeError), eski noktalar tam', async () => {
    const errs = [];
    const e = mkEarth({ geo: { mapStyle: { lights: { edge: 'turuncu' } } } });
    e.onerror = (x) => errs.push(x);
    await e.ready;
    e.setUsers(USERS);
    await at(e, 3);
    await at(e, 3.5);
    expect(errs).toHaveLength(1);
    expect(errs[0]).toBeInstanceOf(TypeError);
    expect(uPrecise(e)).toBe(0);
    expect(dotFade(e)).toBe(1);
  });
});

describe('gece yamasi gorunmezken karo istegi yok', () => {
  it('kullanici var, cities kapali, zoom 5 (uPrecise 1): yama yuklenmez, istek yok', async () => {
    const e = mkEarth();
    await e.ready;
    e.setUsers(USERS);
    await at(e, 3); // tam konum katmani yuklensin
    await at(e, 5);
    expect(uPrecise(e)).toBe(1);
    expect(tileFetches()).toHaveLength(0);
    expect(e.getPatchStats()).toBeNull();
  });
  it('cities acik: yama gorunur, zoom 5 te karolar istenir', async () => {
    const e = mkEarth({ layers: { bloom: false, stars: false, cities: true } });
    await e.ready;
    e.setUsers(USERS);
    await at(e, 3);
    await at(e, 5);
    expect(tileFetches().length).toBeGreaterThan(0);
  });
  it('tam konum katmani olu (yuklenemedi): yama eskisi gibi calisir', async () => {
    globalThis.__preciseFail = true;
    const e = mkEarth();
    e.onerror = () => {};
    await e.ready;
    e.setUsers(USERS);
    await at(e, 3);
    await at(e, 5);
    expect(tileFetches().length).toBeGreaterThan(0);
  });
  it('yama yuklendikten sonra gecis tamamlanirsa bekleyen istekler iptal, uPatchOn 0', async () => {
    const e = mkEarth({ geo: { mapStyle: { zoom: 6 } } }); // gecis [5.5, 6]: zoom 5 te yama gorunur
    await e.ready;
    e.setUsers(USERS);
    await at(e, 5);
    expect(uPrecise(e)).toBe(0);
    expect(tileFetches().length).toBeGreaterThan(0);
    const mesh = find(e, (o) => o.material?.uniforms?.dayMap);
    expect(mesh.material.uniforms.uPatchOn.value).toBeGreaterThan(0);
    const n = tileFetches().length;
    await at(e, 6.5);
    expect(uPrecise(e)).toBe(1);
    expect(mesh.material.uniforms.uPatchOn.value).toBe(0);
    expect(e.getPatchStats()).toMatchObject({ inflight: 0, queued: 0 });
    expect(tileFetches()).toHaveLength(n);
  });
});

describe('setGeo({ mapStyle }) canli stil (dogrula, sonra uygula)', () => {
  const edge = (e) => find(e, (o) => o.material?.uniforms?.uEdge)?.material.uniforms.uEdge.value.clone();
  it('gecerli zoom: kayma canli degisir (zoom 6 -> 2: zoom 5 te uPrecise 0 -> 1)', async () => {
    const e = mkEarth({ geo: { mapStyle: { zoom: 6 } } });
    await e.ready;
    e.setUsers(USERS);
    await at(e, 5);
    expect(uPrecise(e)).toBe(0);
    e.setGeo({ mapStyle: { zoom: 2 } });
    await at(e, 5);
    expect(uPrecise(e)).toBe(1);
  });
  it('gecersiz zoom (7): onerror TAM 1 kez, eski kayma kalir (uPrecise 0)', async () => {
    const errs = [];
    const e = mkEarth({ geo: { mapStyle: { zoom: 6 } } });
    e.onerror = (x) => errs.push(x);
    await e.ready;
    e.setUsers(USERS);
    await at(e, 5);
    e.setGeo({ mapStyle: { zoom: 7 } });
    await at(e, 5);
    expect(errs).toHaveLength(1);
    expect(errs[0]).toBeInstanceOf(RangeError);
    expect(uPrecise(e)).toBe(0);
  });
  it('gecersiz lights (katman yuklu): onerror 1 kez, ne kayma ne renk degisir', async () => {
    const errs = [];
    const e = mkEarth({ geo: { mapStyle: { zoom: 2 } } });
    e.onerror = (x) => errs.push(x);
    await e.ready;
    e.setUsers(USERS);
    await at(e, 3);
    const c0 = edge(e);
    e.setGeo({ mapStyle: { zoom: 6, lights: { edge: 'red' } } });
    await at(e, 3);
    expect(errs).toHaveLength(1);
    expect(uPrecise(e)).toBe(1); // zoom 6 uygulanmadi
    expect(edge(e).equals(c0)).toBe(true);
  });
  it('gecerli lights: katmanin rengi degisir', async () => {
    const e = mkEarth();
    await e.ready;
    e.setUsers(USERS);
    await at(e, 3);
    const c0 = edge(e);
    e.setGeo({ mapStyle: { lights: { edge: '#ff0000' } } });
    await at(e, 3);
    expect(edge(e).equals(c0)).toBe(false);
  });
  it('katmanlar yuklenmeden gecersiz stil de reddedilir (onerror 1, sessiz kabul yok); sonra katman eski stille acilir', async () => {
    const errs = [];
    const e = mkEarth({ geo: { mapStyle: { zoom: 6 } } });
    e.onerror = (x) => errs.push(x);
    await e.ready;
    e.setGeo({ mapStyle: { foo: 1 } });
    await settle();
    expect(errs).toHaveLength(1);
    e.setUsers(USERS);
    await at(e, 6);
    expect(errs).toHaveLength(1);
    expect(uPrecise(e)).toBe(1);
  });
});
