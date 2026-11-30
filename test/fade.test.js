// D1: isaretci noktasi ve etiketi kure arkasina gecerken SERT kesilmez, yumusak soner.
// Beklenen degerler ELLE hesaplandi (her testin yaninda kaynak); koddan turetilmedi.
// Tasarim kaynagi: plan sayfasi DILIM 1 (kart 9504805f): alpha = min(1, max(0, (f - 0.12) * 8)),
// f = yuzey normali . kamera yonu (kosinus). Sehir etiketi (geo/labels.js) ayni kurali kullanir.

import { describe, it, expect, vi, afterEach } from 'vitest';
import * as THREE from 'three';
import { facing, fadeAlpha, FADE_MIN_F } from '../src/overlayMath.js';
import { createMarkerLayer } from '../src/markers.js';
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

const close = (a, b, eps = 1e-9) => expect(Math.abs(a - b), `${a} ~ ${b}`).toBeLessThan(eps);

// ------------------------------------------------------------------ facing(P, C)
// f = N . V; N = P / |P| (birim kurenin P noktasindaki normal), V = (C - P) / |C - P|.
describe('facing(P, C): kameraya bakma kosinusu', () => {
  it('tam karsida: P=(0,0,1), C=(0,0,3) -> N=(0,0,1), V=(0,0,1) -> f = 1', () => {
    close(facing({ x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: 3 }), 1);
  });
  it('tam arkada: P=(0,0,1), C=(0,0,-3) -> N=(0,0,1), V=(0,0,-1) -> f = -1', () => {
    close(facing({ x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: -3 }), -1);
  });
  it('ufuk teget: P=(1,0,0), C=(1,0,5) -> V=(0,0,1), N=(1,0,0) -> f = 0', () => {
    close(facing({ x: 1, y: 0, z: 0 }, { x: 1, y: 0, z: 5 }), 0);
  });
  it('yan: P=(1,0,0), C=(0,0,3) -> C-P=(-1,0,3), |.|=sqrt(10) -> f = -1/sqrt(10) = -0.316228', () => {
    close(facing({ x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 3 }), -0.316228, 1e-6);
  });
  it('P=(0.6,0,0.8), C=(0,0,5): C-P=(-0.6,0,4.2), |.|=sqrt(18); N.(C-P)=-0.36+3.36=3 -> f = 3/sqrt(18) = 0.707107', () => {
    close(facing({ x: 0.6, y: 0, z: 0.8 }, { x: 0, y: 0, z: 5 }), 0.707107, 1e-6);
  });
  it('P kure uzerinde olmasa da normal yonu P/|P|: (0,0,2) ve C=(0,0,5) -> f = 1', () => {
    close(facing({ x: 0, y: 0, z: 2 }, { x: 0, y: 0, z: 5 }), 1);
  });
  it('yukseklik farki: P=(0,0,1.012), C=(0,0,3) -> f = 1 (yaricap f degerini degistirmez)', () => {
    close(facing({ x: 0, y: 0, z: 1.012 }, { x: 0, y: 0, z: 3 }), 1);
  });
  it('bozuk girdi NaN uretmez: P = C ve P = orijin -> 0', () => {
    expect(facing({ x: 0, y: 0, z: 2 }, { x: 0, y: 0, z: 2 })).toBe(0);
    expect(facing({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 2 })).toBe(0);
  });
});

// ------------------------------------------------------------------ fadeAlpha(f)
describe('fadeAlpha(f): min(1, max(0, (f - 0.12) * 8))', () => {
  it('esik sabiti 0.12 (geo/labels.js minF ile ayni)', () => {
    expect(FADE_MIN_F).toBe(0.12);
  });
  it('f <= 0.12 -> alpha 0 (tam esik, esik alti, ufuk, arka yuz)', () => {
    for (const f of [0.12, 0.1199, 0.1, 0, -0.5, -1]) expect(fadeAlpha(f), `f=${f}`).toBe(0);
  });
  it('f >= 0.245 -> alpha 1 (0.12 + 1/8 = 0.245; 0.245 - 0.12 = 0.125; 0.125 * 8 = 1)', () => {
    for (const f of [0.245, 0.2451, 0.3, 0.5, 1]) expect(fadeAlpha(f), `f=${f}`).toBe(1);
  });
  it('arasi dogrusal, elle: (f - 0.12) * 8', () => {
    close(fadeAlpha(0.1325), 0.1, 1e-9); // 0.0125 * 8
    close(fadeAlpha(0.15), 0.24, 1e-9); // 0.03 * 8
    close(fadeAlpha(0.1825), 0.5, 1e-9); // 0.0625 * 8
    close(fadeAlpha(0.2), 0.64, 1e-9); // 0.08 * 8
    close(fadeAlpha(0.2325), 0.9, 1e-9); // 0.1125 * 8
  });
  it('monoton (azalmayan) ve [0,1] icinde: -1..1 arasi 2001 ornek', () => {
    let prev = -1;
    for (let i = 0; i <= 2000; i++) {
      const a = fadeAlpha(-1 + i * 0.001);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(1);
      expect(a).toBeGreaterThanOrEqual(prev);
      prev = a;
    }
    expect(prev).toBe(1);
  });
  it('arada kesintisiz: esigin hemen ustu kucuk (0.12 + 1e-4 -> 8e-4), hemen alti tam 0', () => {
    close(fadeAlpha(0.1201), 0.0008, 1e-9);
    expect(fadeAlpha(0.1199)).toBe(0);
  });
});

// ------------------------------------------------------------------ marker etiketi opacity
function mkLayer() {
  const made = [];
  const mkDiv = () => {
    const d = { style: {}, dataset: {}, appendChild() {}, remove() {} };
    made.push(d);
    return d;
  };
  const win = { getComputedStyle: () => ({ position: 'relative' }) };
  const el = { style: {}, ownerDocument: { defaultView: win, createElement: mkDiv }, appendChild() {} };
  const parent = new THREE.Group();
  const layer = createMarkerLayer(parent, el, { c: { x: 0, y: 0, z: 1 }, k: 1 }, 1);
  return { layer, made };
}

describe('marker etiketi: opacity 0..1 surekli (eski: yalniz "1"/"0")', () => {
  it('alpha 0.5 -> opacity 0.5; 0.3 -> 0.3; 0 -> 0; 1 -> 1', () => {
    const { layer, made } = mkLayer();
    layer.add({ id: 'a', lat: 0, lon: 0, label: 'A' });
    const lab = made.find((d) => d.textContent === 'A');
    for (const [alpha, visible] of [[0.5, true], [0.3, true], [0, false], [1, true], [0.0936, true]]) {
      layer.updateLabels(() => ({ x: 100, y: 50, visible, alpha }));
      expect(Number(lab.style.opacity), `alpha=${alpha}`).toBeCloseTo(alpha, 3);
    }
    layer.dispose();
  });
  it('visible alani opacity belirlemez: alpha esas (visible true, alpha 0.25 -> 0.25)', () => {
    const { layer, made } = mkLayer();
    layer.add({ id: 'a', lat: 0, lon: 0, label: 'A' });
    layer.updateLabels(() => ({ x: 0, y: 0, visible: true, alpha: 0.25 }));
    expect(Number(made.find((d) => d.textContent === 'A').style.opacity)).toBeCloseTo(0.25, 3);
    layer.dispose();
  });
});

// ------------------------------------------------------------------ overlay.project -> markerScreen alpha
// Merkez (0,0), tilt 0, kamera (0,0,d), d = 4.65984581753961 (kamera z, olculdu). Isaretci ekvatorda
// merkezden D derece dogu: P = 1.012 (sin D, 0, cos D); N = (sin D, 0, cos D).
// f = N.(C-P) / |C-P| = (d cos D - 1.012) / sqrt(d^2 - 2 d 1.012 cos D + 1.012^2). Elle (hesap makinesi):
//   D=0  : f = 1        -> alpha 1
//   D=30 : f = 0.79210  -> alpha 1
//   D=65 : f = 0.221073 -> alpha (0.221073 - 0.12) * 8 = 0.80859
//   D=70 : f = 0.131701 -> alpha (0.131701 - 0.12) * 8 = 0.09361
//   D=75 : f = 0.04307  -> alpha 0, visible false
//   D=180: kure arkasi  -> alpha 0, visible false
const D_CAM = 4.65984581753961;
function mkWin() {
  return {
    performance: { now: () => 0 },
    addEventListener() {}, removeEventListener() {},
    requestAnimationFrame: () => 1, cancelAnimationFrame() {},
    getComputedStyle: () => ({ position: 'relative' }),
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
}
function mkDom(win) {
  const mkDiv = () => ({ style: {}, dataset: {}, appendChild() {}, remove() {} });
  return {
    style: {},
    ownerDocument: { defaultView: win, createElement: mkDiv },
    addEventListener() {}, removeEventListener() {}, appendChild() {}, remove() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    clientWidth: 800, clientHeight: 600,
  };
}

describe('overlay.project: markerScreen {alpha, visible}', () => {
  let earth = null;
  afterEach(() => {
    earth?.dispose();
    earth = null;
    vi.unstubAllGlobals();
    delete globalThis.__mkCanvas;
  });
  async function mk() {
    const win = mkWin();
    const gradient = { addColorStop() {} };
    const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => gradient), set: (o, k, v) => { o[k] = v; return true; } });
    globalThis.__mkCanvas = () => mkDom(win);
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) });
    earth = createEarth(mkDom(win), { layers: { bloom: false, stars: false, clouds: false }, center: { lat: 0, lon: 0 }, tilt: 0 });
    await earth.ready;
    expect(Math.abs(earth.camera.position.z - D_CAM)).toBeLessThan(1e-6); // varsayim dogru mu
    return earth;
  }
  const at = (e, D) => { e.addMarker({ id: `m${D}`, lat: 0, lon: D }); return e.markerScreen(`m${D}`); };

  it('on yuz: D=0 ve D=30 -> alpha 1, visible true', async () => {
    const e = await mk();
    for (const D of [0, 30]) {
      const s = at(e, D);
      expect(s.alpha, `D=${D}`).toBe(1);
      expect(s.visible).toBe(true);
    }
  });
  it('gecis bandi: D=65 -> 0.80859; D=70 -> 0.09361; visible = alpha > 0', async () => {
    const e = await mk();
    const a = at(e, 65), b = at(e, 70);
    expect(a.alpha).toBeCloseTo(0.80859, 3);
    expect(b.alpha).toBeCloseTo(0.09361, 3);
    expect(a.visible).toBe(true);
    expect(b.visible).toBe(true);
  });
  it('ufka yakin ve arka yuz: D=75 -> alpha 0; D=180 (kure arkasi) -> alpha 0; ikisi de visible false', async () => {
    const e = await mk();
    for (const D of [75, 180]) {
      const s = at(e, D);
      expect(s.alpha, `D=${D}`).toBe(0);
      expect(s.visible).toBe(false);
    }
  });
  it('x/y korunur: D=0 -> ekran merkezi (400, 300)', async () => {
    const e = await mk();
    const s = at(e, 0);
    close(s.x, 400, 1e-6);
    close(s.y, 300, 1e-6);
  });
});
