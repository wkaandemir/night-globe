// Dilim 4a EK testleri (bagimsiz denetim mutasyon skoru %74 -> hedef >= %95).
// Eski test/dilim4a.test.js ve src/ DEGISMEDI. Beklenen degerler ELLE hesaplandi (yorumda); koddan turetilmedi.
// Kapsam: attachNav (DOM baglantisi, sahte olay), attachOverlay (sahte renderer/kap), createEarth (sahte WebGL).
// Sahte WebGL/DOM: donanim yerine gecer (WebGLRenderer, TextureLoader, canvas); test edilen mantik gercektir.

import { describe, it, expect, vi, afterEach } from 'vitest';
import * as THREE from 'three';
import { attachNav, panView } from '../src/navigation.js';
import { attachOverlay } from '../src/overlay.js';
import { centerRotation } from '../src/math.js';
import { createEarth } from '../src/createEarth.js';

vi.mock('three', async (importOriginal) => {
  const T = await importOriginal();
  class FakeRenderer {
    constructor() {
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

const close = (a, b, eps = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(eps);

// ---- sahte tarayici ----
function mkWin() {
  const L = new Map();
  const w = {
    now: 0,
    performance: { now: () => w.now },
    addEventListener: (t, f) => { if (!L.has(t)) L.set(t, new Set()); L.get(t).add(f); },
    removeEventListener: (t, f) => L.get(t)?.delete(f),
    fire: (t, p = {}) => { for (const f of [...(L.get(t) ?? [])]) f({ type: t, ...p }); },
    count: (t) => L.get(t)?.size ?? 0,
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    getComputedStyle: () => ({ position: 'relative' }),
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
    fire: (t, p = {}) => { for (const f of [...(L.get(t) ?? [])]) f({ type: t, preventDefault() {}, ...p }); },
    appendChild() {},
    remove() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    clientWidth: 800,
    clientHeight: 600,
  };
}

// ---- attachNav (saf denetleyici, sahte c) ----
function mkNav(over = {}) {
  const win = mkWin(), dom = mkDom(win);
  const calls = { set: [], stop: 0, fly: [], pick: [] };
  let view = { lat: 5, lon: 10, zoom: 1 };
  const c = {
    view: () => view,
    set: (v) => { calls.set.push(v); view = v; },
    stop: () => { calls.stop++; },
    fly: (to, ms) => { calls.fly.push([to, ms]); },
    // Sahte yuzey: ekran (x, y) -> {lat: y/10, lon: x/10}. Tik merkezde DEGIL; hedef noktadan okunur.
    pick: (x, y) => { calls.pick.push([x, y]); return { lat: y / 10, lon: x / 10 }; },
    sens: 0.25, refZoom: 1, range: [0.5, 4], tilt: 0, ...over,
  };
  const nav = attachNav(dom, c);
  const down = (x, y, t, id = 1, extra = {}) => { win.now = t; dom.fire('pointerdown', { pointerId: id, clientX: x, clientY: y, button: 0, ...extra }); };
  const move = (x, y, id = 1) => win.fire('pointermove', { pointerId: id, clientX: x, clientY: y });
  const up = (x, y, t, id = 1) => { win.now = t; win.fire('pointerup', { pointerId: id, clientX: x, clientY: y }); };
  const cancel = (x, y, t, id = 1) => { win.now = t; win.fire('pointercancel', { pointerId: id, clientX: x, clientY: y }); };
  const tap = (x, y, t0, t1) => { down(x, y, t0); up(x, y, t1); };
  return { win, dom, calls, nav, down, move, up, cancel, tap };
}

describe('attachNav: cift tik (merkez DISI nokta; sahte yuzey (x,y) -> lat y/10, lon x/10)', () => {
  it('M19 TAP_MOVE: ilk tik + (6 px asan surukleme sonra birakma) cift tik SAYILMAZ', () => {
    // tik1 (300,40) t 0-50. ikinci basis (300,40) t=100; 40 px surukle (>6), geri getir, t=150 birak.
    // tap 6 px ustunde iptal olur -> birakma tik degil -> uçus yok. TAP_MOVE=600 olsa tik sayilir, dt=100 <= 350, mesafe 0 -> ucus olurdu.
    const t = mkNav();
    t.tap(300, 40, 0, 50);
    t.down(300, 40, 100);
    t.move(340, 40);
    t.move(300, 40);
    t.up(300, 40, 150);
    expect(t.calls.fly).toEqual([]);
    expect(t.calls.pick).toEqual([]);
  });
  it('M19 sinir: tam 6 px hareket hala tik (ucus VAR, hedef merkez-disi (306,40) -> lat 4, lon 30.6); 7 px tik degil', () => {
    // Kosul: hypot > 6 ise iptal. 6 > 6 yanlis -> tik kalir. 7 > 6 dogru -> iptal.
    // Cift tik: tik1 (300,40) t=50; tik2 birakma (306,40) t=150: dt 100 <= 350; mesafe 6 <= 24 -> ucus. pick(306,40) = {lat 4, lon 30.6}.
    const a = mkNav();
    a.tap(300, 40, 0, 50);
    a.down(300, 40, 100);
    a.move(306, 40);
    a.up(306, 40, 150);
    expect(a.calls.pick).toEqual([[306, 40]]);
    expect(a.calls.fly).toEqual([[{ lat: 4, lon: 30.6 }, 900]]);

    const b = mkNav();
    b.tap(300, 40, 0, 50);
    b.down(300, 40, 100);
    b.move(307, 40);
    b.up(307, 40, 150);
    expect(b.calls.fly).toEqual([]);
  });
  it('referans: iki temiz tik (merkez disi) -> pick(300,40) ve ucus {lat 4, lon 30} 900 ms', () => {
    const t = mkNav();
    t.tap(300, 40, 0, 50);
    t.tap(300, 40, 100, 150);
    expect(t.calls.pick).toEqual([[300, 40]]);
    expect(t.calls.fly).toEqual([[{ lat: 4, lon: 30 }, 900]]);
  });
  it('M34 TAP_MS: tam 300 ms basili tutma tik DEGIL (cift tik yok); 299 ms tik (cift tik var)', () => {
    // tik1 birakma t=50. basis t=100.
    // a) birakma t=400: sure 300 >= 300 -> tik degil. (TAP_MS=30000 olsa tik; dt = 400 - 50 = 350 <= 350 -> ucus olurdu.)
    // b) birakma t=399: sure 299 < 300 -> tik; dt = 349 <= 350 -> ucus.
    const a = mkNav();
    a.tap(300, 40, 0, 50);
    a.down(300, 40, 100);
    a.up(300, 40, 400);
    expect(a.calls.fly).toEqual([]);

    const b = mkNav();
    b.tap(300, 40, 0, 50);
    b.down(300, 40, 100);
    b.up(300, 40, 399);
    expect(b.calls.fly).toEqual([[{ lat: 4, lon: 30 }, 900]]);
  });
  it('M33 pointercancel tik sayilmaz: tik + iptal edilen basis -> ucus yok', () => {
    // tik1 t=50; basis t=100, pointercancel t=150 (ayni nokta, sure/mesafe uygun). Iptal tik degil.
    const t = mkNav();
    t.tap(300, 40, 0, 50);
    t.down(300, 40, 100);
    t.cancel(300, 40, 150);
    expect(t.calls.fly).toEqual([]);
  });
  it('M33 iptal edilen ilk basis, sonraki tiki cift tige tamamlamaz (iptal + tik -> ucus yok)', () => {
    const t = mkNav();
    t.down(300, 40, 0);
    t.cancel(300, 40, 50);
    t.tap(300, 40, 100, 150);
    expect(t.calls.fly).toEqual([]);
  });
});

describe('attachNav: sag/orta tus ve tekerlek modu', () => {
  it('M29 sag tus (button 2) ve orta tus (1) yok sayilir: stop yok, surukleme yok, imlec grab', () => {
    const t = mkNav();
    t.down(100, 100, 0, 1, { button: 2 });
    t.move(150, 120);
    t.up(150, 120, 10);
    t.down(100, 100, 20, 2, { button: 1 });
    t.move(150, 120, 2);
    expect(t.calls.stop).toBe(0);
    expect(t.calls.set).toEqual([]);
    expect(t.dom.style.cursor).toBe('grab');
  });
  it('sol tus (button 0) ve button yok (undefined) islenir: 100 px sag -> lon 10 - 25/cos(5) = -15.09549', () => {
    // sens 0.25, zoom 1, refZoom 1 -> 0.25; 100 * 0.25 = 25 derece / cos(5 derece = 0.9961947) = 25.09549; lat 5 ayni.
    const t = mkNav();
    t.down(100, 100, 0, 1, { button: undefined });
    t.move(200, 100);
    expect(t.calls.stop).toBe(1);
    expect(t.calls.set).toHaveLength(1);
    close(t.calls.set[0].lon, -15.09549, 1e-4);
    close(t.calls.set[0].lat, 5, 1e-9);
  });
  it('M30 wheel deltaMode: satir (1) x16, sayfa (2) x400, piksel (0) x1', () => {
    // zoom 1, katsayi 0.002/px, aralik [0.5, 4].
    // satir: deltaY 3 -> 48 px -> zoom = e^(-0.096) = 0.9084640161.
    // sayfa: deltaY -1 -> -400 px -> zoom = e^(0.8) = 2.2255409285.
    // piksel: deltaY 100 -> e^(-0.2) = 0.8187307531.
    const t = mkNav();
    t.dom.fire('wheel', { deltaY: 3, deltaMode: 1, ctrlKey: false });
    close(t.calls.set[0].zoom, 0.9084640161, 1e-8);
    const u = mkNav();
    u.dom.fire('wheel', { deltaY: -1, deltaMode: 2, ctrlKey: false });
    close(u.calls.set[0].zoom, 2.2255409285, 1e-8);
    const p = mkNav();
    p.dom.fire('wheel', { deltaY: 100, deltaMode: 0, ctrlKey: false });
    close(p.calls.set[0].zoom, 0.8187307531, 1e-8);
  });
  it('wheel: preventDefault cagrilir ve ucus durdurulur (stop)', () => {
    const t = mkNav();
    let prevented = 0;
    t.dom.fire('wheel', { deltaY: 1, deltaMode: 0, ctrlKey: false, preventDefault() { prevented++; } });
    expect(prevented).toBe(1);
    expect(t.calls.stop).toBe(1);
  });
  it('pinch: iki parmak 100 -> 150 px = zoom x1.5 ve yalniz zoom degisir (enlem/boylam ayni)', () => {
    // z0 = 1. d0 = 100 (x 100 -> 200), d1 = 150. pinchZoom = 1 * 150 / 100 = 1.5.
    const t = mkNav();
    t.down(100, 100, 0, 1);
    t.down(200, 100, 5, 2);
    t.move(250, 100, 2);
    expect(t.calls.set).toHaveLength(1);
    expect(t.calls.set[0]).toEqual({ lat: 5, lon: 10, zoom: 1.5 });
  });
});

// ---- attachOverlay (sahte renderer/kap) ----
function mkOverlay({ home, tilt = 0, range = [0.5, 4], mode = 'free' }) {
  const win = mkWin();
  const canvas = mkDom(win);
  const el = mkDom(win);
  const camera = new THREE.PerspectiveCamera(30, 800 / 600, 0.01, 500);
  camera.position.set(0, 0, 4);
  const globe = new THREE.Group();
  globe.matrixAutoUpdate = false;
  const zooms = [];
  const ov = attachOverlay({
    el, globe, camera, renderer: { getPixelRatio: () => 1, domElement: canvas },
    R: centerRotation(home.lat, home.lon, tilt), geoScale: 1,
    drag: { enabled: true, sensitivity: 0.25, returnMs: 900 }, render: () => {},
    nav: { mode, zoomRange: range }, tilt, home, onZoom: (z) => zooms.push(z),
  });
  const drag = (dx, dy) => {
    win.now = 0;
    canvas.fire('pointerdown', { pointerId: 1, clientX: 400, clientY: 300, button: 0 });
    win.fire('pointermove', { pointerId: 1, clientX: 400 + dx, clientY: 300 + dy });
    win.fire('pointerup', { pointerId: 1, clientX: 400 + dx, clientY: 300 + dy });
  };
  const wheel = (deltaY) => canvas.fire('wheel', { deltaY, deltaMode: 0, ctrlKey: false });
  return { ov, win, canvas, globe, zooms, drag, wheel };
}

describe('attachOverlay: gezinme baglari (tilt, aralik, dragPose, reset)', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('M25 nav tilt baglantisi: tilt 90 iken 100 px sag surukleme enlemi +25 degistirir, boylam ayni', () => {
    // panView: g = Rz(-90)(dx, -dy) = (cos90*100 + sin90*(-0), -sin90*100 + cos90*0) = (~0, -100).
    // lat = 0 - (-100) * 0.25 = +25; lon = 40 - 0 = 40. (tilt 0 baglansaydi lon 15, lat 0 olurdu.) sens 0.25; zoom 0.82 = PAN_REF_ZOOM -> carpan 1.
    const t = mkOverlay({ home: { lat: 0, lon: 40, zoom: 0.82 }, tilt: 90 });
    t.drag(100, 0);
    const v = t.ov.api.getView();
    close(v.lat, 25, 1e-9);
    close(v.lon, 40, 1e-9);
    expect(v.zoom).toBe(0.82);
  });
  it("surukleme hizi acilis zoom'una bagli degil: zoom 3.4 ile acilip 0.82'ye donunce 100 px = 25 derece", () => {
    // refZoom = PAN_REF_ZOOM 0.82 (DEFAULTS.zoom). zoom 0.82: panSens = 0.25 * 0.82 / 0.82 = 0.25.
    // tilt 0, lat 0: lon = 40 - 100 * 0.25 / cos(0) = 15; lat ayni 0.
    // (refZoom home.zoom 3.4 olsaydi: 0.25 * 3.4 / 0.82 = 1.0366 -> 100 px ~104 derece.)
    const t = mkOverlay({ home: { lat: 0, lon: 40, zoom: 3.4 } });
    t.ov.api.setView({ zoom: 0.82 });
    t.drag(100, 0);
    const v = t.ov.api.getView();
    close(v.lat, 0, 1e-9);
    close(v.lon, 15, 1e-9);
  });
  it('M26 applyView centerRotation tilt: tilt 90, lat 0 lon 0 -> kuzey kutbu (0,1,0) kure matrisiyle (-1,0,0)', () => {
    // R = Rz(90) * Rx(0) * Ry(0) = Rz(90); Rz = [c -s 0; s c 0; 0 0 1], c=0, s=1. R * (0,1,0) = (-s, c, 0) = (-1, 0, 0).
    // Matris sutun oncelikli: elements[4..6] = R'nin 2. sutunu = (-1, 0, 0). (tilt 0 olsaydi (0,1,0).)
    // Kadraj (lat 0, lon 0) yine +Z'de kalir: elements[8..10] = (0, 0, 1).
    const t = mkOverlay({ home: { lat: 0, lon: 40, zoom: 1 }, tilt: 90 });
    t.ov.api.setView({ lat: 0, lon: 0 });
    const e = t.globe.matrix.elements;
    close(e[4], -1, 1e-9);
    close(e[5], 0, 1e-9);
    close(e[6], 0, 1e-9);
    close(e[8], 0, 1e-9);
    close(e[9], 0, 1e-9);
    close(e[10], 1, 1e-9);
  });
  it('M27 dragPose serbest mod: pitch = view.lat - home.lat (+20), yaw = wrap(home.lon - view.lon) (+15; sarma -150)', () => {
    // home (10, 40). setView lat 30, lon 25: pitch = 30 - 10 = 20; yaw = 40 - 25 = 15.
    // sonra lon -170: yaw = 40 - (-170) = 210 -> -150; pitch ayni 20.
    const t = mkOverlay({ home: { lat: 10, lon: 40, zoom: 1 } });
    expect(t.ov.api.dragPose()).toEqual({ yaw: 0, pitch: 0 });
    t.ov.api.setView({ lat: 30, lon: 25 });
    expect(t.ov.api.dragPose()).toEqual({ yaw: 15, pitch: 20 });
    t.ov.api.setView({ lon: -170 });
    expect(t.ov.api.dragPose()).toEqual({ yaw: -150, pitch: 20 });
  });
  it('M31 ozel zoomRange [1, 2]: tekerlek ust 2, alt 1 (0.5/4 degil); setView da kisilir', () => {
    // home zoom 1.5. deltaY -1000: 1.5 * e^2 = 11.08 -> 2. Sonra deltaY +1000: 2 * e^-2 = 0.27 -> 1.
    const t = mkOverlay({ home: { lat: 0, lon: 0, zoom: 1.5 }, range: [1, 2] });
    t.wheel(-1000);
    expect(t.ov.api.getView().zoom).toBe(2);
    t.wheel(1000);
    expect(t.ov.api.getView().zoom).toBe(1);
    expect(t.zooms).toEqual([2, 1]);
    t.ov.api.setView({ zoom: 9 });
    expect(t.ov.api.getView().zoom).toBe(2);
  });
  it('M31 pinch da ozel aralikla kisilir: [1, 2], zoom 1.5, 100 -> 300 px = x3 -> 2', () => {
    const t = mkOverlay({ home: { lat: 0, lon: 0, zoom: 1.5 }, range: [1, 2] });
    t.canvas.fire('pointerdown', { pointerId: 1, clientX: 100, clientY: 100, button: 0 });
    t.canvas.fire('pointerdown', { pointerId: 2, clientX: 200, clientY: 100, button: 0 });
    t.win.fire('pointermove', { pointerId: 2, clientX: 400, clientY: 100 });
    expect(t.ov.api.getView().zoom).toBe(2);
  });
  it('dispose: dinleyiciler kalkar (pointerdown/wheel dom, pointermove/up/cancel pencere)', () => {
    const t = mkOverlay({ home: { lat: 0, lon: 0, zoom: 1 } });
    expect(t.win.count('pointermove')).toBe(1);
    t.ov.dispose();
    expect(t.win.count('pointermove')).toBe(0);
    expect(t.win.count('pointerup')).toBe(0);
    expect(t.win.count('pointercancel')).toBe(0);
  });
});

describe('center.lat = 90 hatasi (BILINEN KIRMIZI: src/navigation.js, out/dilim4a.md satir 32)', () => {
  it('panView lat 90, 40 px sag: lat 85 olur, boylam makul degisir (cos(85) ile), atlama/NaN yok', () => {
    // v = (lat 90, lon 30), dx 40, dy 0, sens 0.25, tilt 0. gx = 40, gy = ~0 (-0).
    // Enlem once +-85'e kisilir (kabul olcutu 1: pitch +-85) -> 85. Boylam adimi KISILMIS enlemde olculur:
    // dlon = 40 * 0.25 / cos(85 derece) = 10 / 0.0871557427 = 114.7371325 -> lon = 30 - 114.7371325 = -84.7371325.
    // Mevcut kod cos(90) = 6.1e-17 ile boler: dlon ~1.6e17, sarma sonucu rastgele (30 - 1.6e17 mod 360).
    const r = panView({ lat: 90, lon: 30, zoom: 1 }, 40, 0, 0.25, 0);
    expect(Number.isFinite(r.lon)).toBe(true);
    expect(r.lat).toBe(85);
    close(r.lon, -84.7371325, 1e-4);
  });
  it('panView lat -90, 3 px sag: lat -85, lon = 30 - 0.75 / cos(85) = 30 - 8.6053 = 21.3947', () => {
    // 3 * 0.25 = 0.75; 0.75 / 0.0871557427 = 8.60528; yon: yuzey saga -> lon azalir.
    const r = panView({ lat: -90, lon: 30, zoom: 1 }, 3, 0, 0.25, 0);
    expect(r.lat).toBe(-85);
    close(r.lon, 21.3947, 1e-3);
  });
  it('resetView: acilis lat 90 iken config kadrajina ucar (lat 90), 85 degil; dragPose kadrajda {0,0}', () => {
    // home (90, 20, zoom 1). setView lat 10 -> resetView(0) anlik. Config kadraji lat 90 (resolveView lat'i 85'e
    // kisarsa bu test kirmizi: kadraj disinda kalir, dragPose pitch -5 verir).
    const t = mkOverlay({ home: { lat: 90, lon: 20, zoom: 1 } });
    expect(t.ov.api.getView().lat).toBe(90);
    t.ov.api.setView({ lat: 10 });
    expect(t.ov.api.getView().lat).toBe(10);
    return t.ov.api.resetView(0).then((ok) => {
      expect(ok).toBe(true);
      expect(t.ov.api.getView()).toEqual({ lat: 90, lon: 20, zoom: 1 });
      expect(t.ov.api.dragPose()).toEqual({ yaw: 0, pitch: 0 });
    });
  });
});

// ---- createEarth (sahte WebGL) ----
function fakeCanvasEl(win) {
  const c = mkDom(win);
  return c;
}
function setupFakeBrowser() {
  const win = mkWin();
  win.devicePixelRatio = 1;
  const gradient = { addColorStop() {} };
  const ctx = new Proxy({}, {
    get: (o, k) => (k in o ? o[k] : () => gradient),
    set: (o, k, v) => { o[k] = v; return true; },
  });
  globalThis.__mkCanvas = () => fakeCanvasEl(win);
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) });
  const el = mkDom(win);
  return { win, el };
}

describe('createEarth: zoom ve ready oncesi gezinme (sahte WebGL)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete globalThis.__mkCanvas;
  });
  const cfg = { layers: { bloom: false, stars: false } };

  it('M21 flare: limb teget noktasi zoomla birlikte izlenir (varsayilan ve setView zoom 2)', async () => {
    // Limb koni yari acisi a: tan(a) = zoom * tan(15 derece) (fov 30); sinA = x / sqrt(1 + x^2), x = zoom * 0.2679492.
    // Flare konumu = 1.004 * (cos(az) cos(a), sin(az) cos(a), sin(a)); az = 125 derece (varsayilan isik azimutu).
    // zoom 0.82: x = 0.2197183 -> sinA 0.2146 ; konum (-0.562454, 0.803268, 0.215458).
    // zoom 2: x = 0.5358984 -> sinA 0.472346 ; konum (-0.507580, 0.724899, 0.474237).
    // Sabit 1/4 (mutant) z = 1.004 / 4 = 0.251 verirdi.
    const { el } = setupFakeBrowser();
    const earth = createEarth(el, cfg);
    await earth.ready;
    const flares = earth.scene.children.filter((o) => o.userData.flare);
    expect(flares).toHaveLength(3);
    for (const f of flares) {
      close(f.position.x, -0.562454, 1e-5);
      close(f.position.y, 0.803268, 1e-5);
      close(f.position.z, 0.215458, 1e-5);
    }
    earth.setView({ zoom: 2 });
    for (const f of flares) {
      close(f.position.x, -0.50758, 1e-5);
      close(f.position.y, 0.724899, 1e-5);
      close(f.position.z, 0.474237, 1e-5);
    }
    // Tek gece gorunumu: kamera zoom 2'de egik. Mesafe d = 1 / sinA = 2.11709; egim p = 0.95 * s(0.7 / 2.3) = 0.95 * 0.221501 = 0.210426 rad;
    // kamera (0, -(d - 1) sin p, 1 + (d - 1) cos p) = (0, -0.233333, 2.092445); flare konumu egimden bagimsiz (limb teget noktasi mesafeye bagli).
    close(earth.camera.position.z, 2.092445, 1e-4);
    close(earth.camera.position.y, -0.233333, 1e-4);
    earth.dispose();
  });

  it('M36 lensFor: ready oncesi gezinilse de bakis ekseni config kadrajindan hesaplanir', async () => {
    // config center (lat 0, lon 30), tilt 0: R = Ry(-30). Dunya +Z'si kure cercevesinde R^T (0,0,1) = (sin30, 0, cos30) = (0.5, 0, 0.8660254).
    // Mesh, inner grubunun Ry(-90) donmesinin icinde: yerel = Ry(90) * (0.5, 0, 0.866) = (z, y, -x) = (0.8660254, 0, -0.5).
    // ready'den ONCE setView(lat 0, lon 0) yapilir (matris birim olur). lensFor ilk matrisi kullanmazsa (1, 0, 0) cikar.
    // Hesap sonrasi gezinme matrisi geri konur: lon 0 -> globe.matrix birim.
    const { el } = setupFakeBrowser();
    const earth = createEarth(el, { ...cfg, center: { lat: 0, lon: 30 }, tilt: 0, layers: { bloom: false, stars: false, clouds: false } });
    earth.setView({ lat: 0, lon: 0 });
    await earth.ready;
    let lens = null;
    earth.scene.traverse((o) => { if (o.material?.uniforms?.dayMap) lens = o.material.uniforms.lensC.value; });
    expect(lens).not.toBeNull();
    close(lens.x, 0.8660254, 1e-6);
    close(lens.y, 0, 1e-9);
    close(lens.z, -0.5, 1e-6);
    const g = earth.scene.children[0].matrix.elements;
    const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    I.forEach((v, i) => close(g[i], v, 1e-9));
    earth.dispose();
  });
});
