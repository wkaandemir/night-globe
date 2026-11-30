// Otomatik donus testleri (config.autoRotate, setAutoRotate / getAutoRotate, src/autorotate.js).
// Beklenen degerler ELLE hesaplandi (yaninda); koddan turetilmedi. Kaynak: gorev sozlesmesi.
// "Dunya donsun" + brif: varsayilan { enabled: false, speed: 4 derece/sn, resumeMs: 2000 }; |speed| <= 60;
// dt ust siniri 0.1 sn; yon: Dunya bati -> dogu doner, yuzey ekranda soldan saga akar (merkez boylami AZALIR).
// Sahte WebGL / DOM: dilim4c.test.js emsali (rAF kuyrugu + sahte saat), ek olarak pointer olaylari tetiklenebilir.

import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  AUTO_ROTATE_DEFAULTS, MAX_DT_S, resolveAutoRotate, advanceLon, clampDt, createRotor, pauseRotor, stepRotor, spinFade,
} from '../src/autorotate.js';
import { resolveConfig } from '../src/math.js';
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
    render() { globalThis.__renders = (globalThis.__renders || 0) + 1; }
    dispose() {}
    forceContextLoss() {}
  }
  class FakeLoader {
    load(url, onLoad) { queueMicrotask(() => onLoad(new T.Texture())); }
  }
  return { ...T, WebGLRenderer: FakeRenderer, TextureLoader: FakeLoader };
});

const close = (a, b, eps = 1e-9) => expect(Math.abs(a - b), `${a} ~ ${b}`).toBeLessThan(eps);

// ---------------------------------------------------------------- saf modul
describe('AUTO_ROTATE_DEFAULTS ve MAX_DT_S', () => {
  it('varsayilan tam { enabled: false, speed: 4, resumeMs: 2000 }; dt ust siniri 0.1 sn', () => {
    expect(AUTO_ROTATE_DEFAULTS).toEqual({ enabled: false, speed: 4, resumeMs: 2000 });
    expect(MAX_DT_S).toBe(0.1);
  });
});

describe('resolveAutoRotate(cfg)', () => {
  it('undefined / null / {} -> varsayilan (yeni nesne, dondurulmus degil)', () => {
    for (const v of [undefined, null, {}]) {
      const r = resolveAutoRotate(v);
      expect(r).toEqual({ enabled: false, speed: 4, resumeMs: 2000 });
      expect(r).not.toBe(AUTO_ROTATE_DEFAULTS);
    }
  });
  it('kismi birlestirme: yalniz enabled / yalniz speed / yalniz resumeMs', () => {
    expect(resolveAutoRotate({ enabled: true })).toEqual({ enabled: true, speed: 4, resumeMs: 2000 });
    expect(resolveAutoRotate({ speed: -7.5 })).toEqual({ enabled: false, speed: -7.5, resumeMs: 2000 });
    expect(resolveAutoRotate({ resumeMs: 0 })).toEqual({ enabled: false, speed: 4, resumeMs: 0 });
  });
  it('sinir degerler gecerli: speed 60, -60, 0; resumeMs 0, 1e9', () => {
    expect(resolveAutoRotate({ speed: 60 }).speed).toBe(60);
    expect(resolveAutoRotate({ speed: -60 }).speed).toBe(-60);
    expect(resolveAutoRotate({ speed: 0 }).speed).toBe(0);
    expect(resolveAutoRotate({ resumeMs: 1e9 }).resumeMs).toBe(1e9);
  });
  it('|speed| > 60 RangeError: 60.0001, -60.0001, 1000', () => {
    for (const s of [60.0001, -60.0001, 1000]) expect(() => resolveAutoRotate({ speed: s }), String(s)).toThrow(RangeError);
  });
  it('resumeMs < 0 RangeError: -1, -0.001', () => {
    for (const s of [-1, -0.001]) expect(() => resolveAutoRotate({ resumeMs: s }), String(s)).toThrow(RangeError);
  });
  it('yanlis tip TypeError: nesne olmayan config, enabled sayi/dize, speed dize/NaN/Infinity, resumeMs dize/NaN/Infinity', () => {
    for (const v of [1, 'x', true, [], () => 0]) expect(() => resolveAutoRotate(v), String(typeof v)).toThrow(TypeError);
    for (const v of [1, 0, 'true', {}]) expect(() => resolveAutoRotate({ enabled: v }), `enabled ${String(v)}`).toThrow(TypeError);
    for (const v of ['4', NaN, Infinity, -Infinity, true, {}]) expect(() => resolveAutoRotate({ speed: v }), `speed ${String(v)}`).toThrow(TypeError);
    for (const v of ['2000', NaN, Infinity, true, {}]) expect(() => resolveAutoRotate({ resumeMs: v }), `resumeMs ${String(v)}`).toThrow(TypeError);
  });
});

describe('resolveConfig: config.autoRotate', () => {
  it('config verilmezse varsayilan (kutuphane varsayilani KAPALI)', () => {
    expect(resolveConfig().autoRotate).toEqual({ enabled: false, speed: 4, resumeMs: 2000 });
    expect(resolveConfig({}).autoRotate.enabled).toBe(false);
  });
  it('kismi deger birlesir; gecersiz deger resolveConfig icinden de atar', () => {
    expect(resolveConfig({ autoRotate: { enabled: true, speed: 12 } }).autoRotate).toEqual({ enabled: true, speed: 12, resumeMs: 2000 });
    expect(() => resolveConfig({ autoRotate: { speed: 61 } })).toThrow(RangeError);
    expect(() => resolveConfig({ autoRotate: { enabled: 'yes' } })).toThrow(TypeError);
    expect(() => resolveConfig({ autoRotate: 5 })).toThrow(TypeError);
  });
});

describe('advanceLon(lon, speed, dtSec)', () => {
  it('merkez boylami azalir: (10, 4, 0.5) -> 10 - 2 = 8', () => close(advanceLon(10, 4, 0.5), 8));
  it('negatif hiz ters yone: (0, -4, 1) -> +4', () => close(advanceLon(0, -4, 1), 4));
  it('-180/180 sarilir: (-179, 4, 0.5) -> -181 -> 179; (179, -4, 0.5) -> 181 -> -179', () => {
    close(advanceLon(-179, 4, 0.5), 179);
    close(advanceLon(179, -4, 0.5), -179);
  });
  it('hiz 0 ya da dt 0 boylami degistirmez', () => {
    expect(advanceLon(33, 0, 1)).toBe(33);
    expect(advanceLon(33, 4, 0)).toBe(33);
  });
});

describe('clampDt(dtMs) -> saniye', () => {
  it('16 ms -> 0.016; 100 ms -> 0.1; 5000 ms -> 0.1 (sekme gizliyken sicrama yok)', () => {
    close(clampDt(16), 0.016);
    close(clampDt(100), 0.1);
    close(clampDt(5000), 0.1);
  });
  it('negatif, NaN, Infinity -> 0 ya da ust sinir (negatif/NaN 0; Infinity 0.1)', () => {
    expect(clampDt(-5)).toBe(0);
    expect(clampDt(NaN)).toBe(0);
    close(clampDt(Infinity), 0.1);
  });
});

describe('stepRotor: ilerlet / duraklat / devam', () => {
  const base = { lon: 10, speed: 10, resumeMs: 2000, busy: false, reduced: false };
  it('ilk adim: son kare createRotor(now) anindan; 50 ms -> 10 * 0.05 = 0.5 derece', () => {
    const s = createRotor(1000);
    close(stepRotor(s, { ...base, now: 1050 }).lon, 9.5);
  });
  it('dt ust sinirli: 60 sn bosluk -> yalniz 10 * 0.1 = 1 derece', () => {
    const s = createRotor(1000);
    close(stepRotor(s, { ...base, now: 61000 }).lon, 9);
  });
  it('mesgulken (surukleme/ucus) boylam degismez; birakinca resumeMs dolana dek bekler, sonra devam eder', () => {
    const s = createRotor(0);
    expect(stepRotor(s, { ...base, now: 50, busy: true }).lon).toBe(10);
    expect(stepRotor(s, { ...base, now: 100, busy: true }).lon).toBe(10); // resumeAt = 100 + 2000
    expect(stepRotor(s, { ...base, now: 2099 }).lon).toBe(10);
    close(stepRotor(s, { ...base, now: 2100 }).lon, 9.99); // 2100 >= resumeAt; onceki kare 2099 -> dt 1 ms -> 10 * 0.001 = 0.01 derece
  });
  it('pauseRotor(now, resumeMs): tek seferlik duraklatma (setView / flyTo)', () => {
    const s = createRotor(0);
    pauseRotor(s, 500, 2000);
    expect(stepRotor(s, { ...base, now: 1000 }).lon).toBe(10);
    expect(stepRotor(s, { ...base, now: 2499 }).lon).toBe(10);
    expect(stepRotor(s, { ...base, now: 2550 }).lon).toBeLessThan(10);
  });
  it('reduced-motion: hic donmez; son kare yine ilerler (sonradan sicrama yok)', () => {
    const s = createRotor(0);
    expect(stepRotor(s, { ...base, now: 1000, reduced: true }).lon).toBe(10);
    close(stepRotor(s, { ...base, now: 1050, reduced: false }).lon, 9.5);
  });
  it('resumeMs 0: birakir birakmaz devam', () => {
    const s = createRotor(0);
    stepRotor(s, { ...base, resumeMs: 0, now: 50, busy: true });
    close(stepRotor(s, { ...base, resumeMs: 0, now: 100 }).lon, 9.5);
  });
});

describe('spinFade: zoom -> hiz carpani (yalniz ilk acilista donsun)', () => {
  it('<= 1.0 tam hiz, >= 1.4 sifir; acilis 0.76 ve ilk tekerlek tiki 0.76*e^0.2 = 0.928 tam hiz', () => {
    expect(spinFade(0.76)).toBe(1);
    expect(spinFade(0.76 * Math.exp(0.2))).toBe(1);
    expect(spinFade(1.0)).toBe(1);
    expect(spinFade(1.4)).toBe(0);
    expect(spinFade(8)).toBe(0);
  });
  it('arada smoothstep: orta nokta 1.2 -> t = 0.5 -> 0.5; tek yonlu azalir; NaN tam hiz', () => {
    close(spinFade(1.2), 0.5, 1e-12);
    // 1.1: t = 0.75 -> 0.75^2 * (3 - 1.5) = 0.84375
    close(spinFade(1.1), 0.84375, 1e-12);
    expect(spinFade(1.3)).toBeLessThan(spinFade(1.1));
    expect(spinFade(NaN)).toBe(1);
  });
});

// ---------------------------------------------------------------- createEarth (sahte WebGL)
function mkWin({ reduced = false } = {}) {
  const L = new Map();
  const q = new Map();
  let id = 0;
  const w = {
    now: 5000,
    q,
    performance: { now: () => w.now },
    addEventListener: (t, f) => { if (!L.has(t)) L.set(t, new Set()); L.get(t).add(f); },
    removeEventListener: (t, f) => L.get(t)?.delete(f),
    fire: (t, ev) => { for (const f of [...(L.get(t) || [])]) f(ev); },
    requestAnimationFrame: (f) => { q.set(++id, f); return id; },
    cancelAnimationFrame: (i) => { q.delete(i); },
    getComputedStyle: () => ({ position: 'relative' }),
    devicePixelRatio: 1,
    matchMedia: (query) => ({
      media: query,
      matches: reduced && /prefers-reduced-motion/.test(query) && /reduce/.test(query),
      addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
    }),
  };
  return w;
}
function pump(win, ms, step = 50) {
  for (let t = 0; t < ms; t += step) {
    win.now += Math.min(step, ms - t);
    const cbs = [...win.q.entries()];
    win.q.clear();
    for (const [, f] of cbs) f(win.now);
  }
}
function mkDom(win) {
  const L = new Map();
  const mkDiv = () => ({ style: {}, dataset: {}, appendChild() {}, remove() {} });
  return {
    style: {},
    ownerDocument: { defaultView: win, createElement: mkDiv },
    addEventListener: (t, f) => { if (!L.has(t)) L.set(t, new Set()); L.get(t).add(f); },
    removeEventListener: (t, f) => L.get(t)?.delete(f),
    fire: (t, ev) => { for (const f of [...(L.get(t) || [])]) f(ev); },
    appendChild() {},
    remove() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    clientWidth: 800,
    clientHeight: 600,
  };
}
function setupFakeBrowser(winOpts) {
  const win = mkWin(winOpts);
  const gradient = { addColorStop() {} };
  const ctx = new Proxy({}, {
    get: (o, k) => (k in o ? o[k] : () => gradient),
    set: (o, k, v) => { o[k] = v; return true; },
  });
  globalThis.__mkCanvas = () => mkDom(win);
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) });
  return { el: mkDom(win), win };
}

const made = [];
// cfg: ek config; winOpts: { reduced }
async function mkEarth(cfg = {}, winOpts) {
  const ctx = setupFakeBrowser(winOpts);
  const earth = createEarth(ctx.el, { layers: { bloom: false, stars: false, clouds: false }, center: { lat: 20, lon: 52 }, ...cfg });
  made.push(earth);
  await earth.ready;
  return { e: earth, win: ctx.win, el: ctx.el, cv: earth.renderer.domElement };
}
const R7 = { pointerId: 7, button: 0 };
const dn = (cv, x, y) => cv.fire('pointerdown', { ...R7, clientX: x, clientY: y });
const mv = (win, x, y) => win.fire('pointermove', { ...R7, clientX: x, clientY: y });
const up = (win, x, y) => win.fire('pointerup', { ...R7, type: 'pointerup', clientX: x, clientY: y });

describe('createEarth: otomatik donus (sahte WebGL, rAF kuyrugu + sahte saat)', () => {
  afterEach(() => {
    while (made.length) made.pop().dispose();
    vi.unstubAllGlobals();
    delete globalThis.__mkCanvas;
    globalThis.__renders = 0;
  });

  it('API: setAutoRotate ve getAutoRotate fonksiyon; onceki API korunur', async () => {
    const { e } = await mkEarth();
    for (const k of ['setAutoRotate', 'getAutoRotate', 'setUsers', 'addMarker', 'getView', 'setView', 'flyTo', 'resetView', 'dispose']) {
      expect(typeof e[k], k).toBe('function');
    }
  });

  it('varsayilan KAPALI: getAutoRotate { false, 4, 2000 }; 5 sn sonra boylam ayni, bekleyen rAF yok, ek render yok', async () => {
    const { e, win } = await mkEarth();
    expect(e.getAutoRotate()).toEqual({ enabled: false, speed: 4, resumeMs: 2000 });
    expect(e.config.autoRotate).toEqual({ enabled: false, speed: 4, resumeMs: 2000 });
    const r0 = globalThis.__renders;
    expect(win.q.size).toBe(0);
    pump(win, 5000);
    expect(e.getView().lon).toBe(52);
    expect(globalThis.__renders).toBe(r0);
  });

  it('enabled:true speed 10: 1 sn (20 kare x 50 ms) -> 52 - 10 * 1 = 42; yon: boylam AZALIR (yuzey sola -> saga)', async () => {
    const { e, win } = await mkEarth({ autoRotate: { enabled: true, speed: 10 } });
    pump(win, 1000);
    close(e.getView().lon, 42, 1e-6);
    expect(e.getView().lat).toBe(20); // enlem sabit
  });

  it('yon (ekran): Istanbul isaretcisi zamanla SAGA kayar (x artar, y ~ sabit)', async () => {
    const { e, win } = await mkEarth({ autoRotate: { enabled: true, speed: 10 }, center: { lat: 20, lon: 40 }, tilt: 0 });
    e.addMarker({ id: 'ist', lat: 41.01, lon: 28.98 });
    const a = e.markerScreen('ist');
    pump(win, 1000); // 10 derece
    const b = e.markerScreen('ist');
    expect(b.x, `${a.x} -> ${b.x}`).toBeGreaterThan(a.x + 5);
  });

  it('negatif speed ters yone: -10 -> 1 sn sonra 62', async () => {
    const { e, win } = await mkEarth({ autoRotate: { enabled: true, speed: -10 } });
    pump(win, 1000);
    close(e.getView().lon, 62, 1e-6);
  });

  it('-180/+180 sarma: baslangic -179, speed 10, 1 sn -> -189 -> 171', async () => {
    const { e, win } = await mkEarth({ autoRotate: { enabled: true, speed: 10 }, center: { lat: 0, lon: -179 } });
    pump(win, 1000);
    close(e.getView().lon, 171, 1e-6);
  });

  it('dt ust siniri: tek 60 sn kare -> yalniz speed * 0.1 = 1 derece', async () => {
    const { e, win } = await mkEarth({ autoRotate: { enabled: true, speed: 10 } });
    pump(win, 60000, 60000);
    close(e.getView().lon, 51, 1e-6);
  });

  it('surukleme sirasinda durur; birakinca resumeMs (2000) sonra KALDIGI YERDEN devam eder', async () => {
    const { e, win, cv } = await mkEarth({ autoRotate: { enabled: true, speed: 10 } });
    pump(win, 500); // 5 derece -> 47
    close(e.getView().lon, 47, 1e-6);
    dn(cv, 100, 100);
    pump(win, 1000);
    const held = e.getView().lon;
    close(held, 47, 1e-6); // basma son karenin hemen ardindan: basili kareler hic ilerletmez
    pump(win, 1000);
    expect(e.getView().lon).toBe(held); // basili: hic kayma yok
    mv(win, 140, 100); // surukle: boylam yalniz surukleme ile degisir
    const dragged = e.getView().lon;
    expect(dragged).not.toBe(held);
    pump(win, 1000);
    expect(e.getView().lon).toBe(dragged);
    up(win, 140, 100);
    pump(win, 1900);
    expect(e.getView().lon).toBe(dragged); // resumeMs dolmadi
    pump(win, 600); // 2000. ms'den sonra 11 kare x 0.5 = 5.5 derece (elle: kareler 2000..2500)
    const after = e.getView().lon;
    expect(dragged - after, `${dragged} -> ${after}`).toBeGreaterThan(5.0 - 1e-6);
    expect(dragged - after).toBeLessThan(6.0 + 1e-6);
  });

  it('tekerlek de duraklatir: wheel -> 2000 ms bekler', async () => {
    const { e, win, cv } = await mkEarth({ autoRotate: { enabled: true, speed: 10 } });
    pump(win, 100);
    cv.fire('wheel', { preventDefault() {}, deltaY: 0, deltaMode: 0, ctrlKey: false });
    const l0 = e.getView().lon;
    pump(win, 1900);
    expect(e.getView().lon).toBe(l0);
    pump(win, 600);
    expect(e.getView().lon).toBeLessThan(l0);
  });

  it('setView duraklatir: lon 10 -> hemen 10, 1900 ms hareket yok, 2500 ms sonra devam (< 10)', async () => {
    const { e, win } = await mkEarth({ autoRotate: { enabled: true, speed: 10 } });
    pump(win, 200);
    e.setView({ lon: 10 });
    expect(e.getView().lon).toBe(10);
    pump(win, 1900);
    expect(e.getView().lon).toBe(10);
    pump(win, 600);
    const l = e.getView().lon;
    expect(10 - l).toBeGreaterThan(0.4);
    expect(10 - l).toBeLessThan(10 * 0.6 + 1e-6);
  });

  it('flyTo sirasinda donus eklenmez: ucus hedefe tam varir (lon 100); 1900 ms sonra hala 100; sonra devam', async () => {
    const { e, win } = await mkEarth({ autoRotate: { enabled: true, speed: 10 } });
    pump(win, 200);
    const done = vi.fn();
    e.flyTo({ lon: 100 }, 1000).then(done);
    pump(win, 1000);
    await Promise.resolve();
    expect(done).toHaveBeenCalledWith(true);
    expect(e.getView().lon).toBe(100);
    pump(win, 1800);
    expect(e.getView().lon).toBe(100);
    pump(win, 800);
    expect(e.getView().lon).toBeLessThan(100);
  });

  it('prefers-reduced-motion: reduce -> 5 sn sonra boylam ayni; enabled yine de true raporlanir', async () => {
    const { e, win } = await mkEarth({ autoRotate: { enabled: true, speed: 10 } }, { reduced: true });
    pump(win, 5000);
    expect(e.getView().lon).toBe(52);
    expect(e.getAutoRotate().enabled).toBe(true);
  });

  it('isik ve bulut: lightDir uniform vektoru donusle degismez; config.light ayni; bulut inner grubunda (yuzeyle doner)', async () => {
    const { e, win } = await mkEarth({ autoRotate: { enabled: true, speed: 10 }, layers: { bloom: false, stars: false, clouds: true } });
    let earthMat = null;
    e.scene.traverse((o) => { if (o.material?.uniforms?.dayMap) earthMat = o.material; });
    const l0 = earthMat.uniforms.lightDir.value.toArray();
    const cfgLight = JSON.stringify(e.config.light);
    pump(win, 3000);
    expect(earthMat.uniforms.lightDir.value.toArray()).toEqual(l0);
    expect(JSON.stringify(e.config.light)).toBe(cfgLight);
    // bulut: kendi donusu yok (rotation.y sabit 0.4) ve globe altinda (globe donunce birlikte doner)
    let clouds = null;
    e.scene.traverse((o) => { if (o.rotation && Math.abs(o.rotation.y - 0.4) < 1e-12) clouds = o; });
    expect(clouds).not.toBeNull();
    close(clouds.parent.rotation.y, -Math.PI / 2, 1e-12); // inner grubu (globe altinda): yuzeyle birlikte doner
    const y0 = clouds.rotation.y;
    pump(win, 1000);
    expect(clouds.rotation.y).toBe(y0);
  });

  it('setAutoRotate: calisirken ac / kapat; kapaninca bekleyen rAF kalmaz ve boylam durur', async () => {
    const { e, win } = await mkEarth();
    pump(win, 500);
    expect(e.getView().lon).toBe(52);
    e.setAutoRotate({ enabled: true, speed: 20 });
    expect(e.getAutoRotate()).toEqual({ enabled: true, speed: 20, resumeMs: 2000 });
    pump(win, 500); // 20 * 0.5 = 10 derece
    close(e.getView().lon, 42, 1e-6);
    e.setAutoRotate({ enabled: false });
    expect(win.q.size).toBe(0);
    const l = e.getView().lon;
    pump(win, 1000);
    expect(e.getView().lon).toBe(l);
    // yeniden acinca kapali sure atlama yapmaz (ilk kare dt = bir adim)
    e.setAutoRotate({ enabled: true });
    pump(win, 5000, 5000);
    close(e.getView().lon, l - 20 * 0.1, 1e-6); // tek buyuk kare: dt 0.1 ile sinirli (speed 20 korundu)
  });

  it('setAutoRotate kismi: yalniz speed enabled\'i degistirmez; gecersiz girdi atar ve durum DEGISMEZ', async () => {
    const { e, win } = await mkEarth({ autoRotate: { enabled: true, speed: 10 } });
    e.setAutoRotate({ speed: 30 });
    expect(e.getAutoRotate()).toEqual({ enabled: true, speed: 30, resumeMs: 2000 });
    const before = e.getAutoRotate();
    expect(() => e.setAutoRotate({ speed: 61 })).toThrow(RangeError);
    expect(() => e.setAutoRotate({ speed: '5' })).toThrow(TypeError);
    expect(() => e.setAutoRotate({ enabled: 1 })).toThrow(TypeError);
    expect(() => e.setAutoRotate(null)).toThrow(TypeError);
    expect(() => e.setAutoRotate()).toThrow(TypeError);
    expect(e.getAutoRotate()).toEqual(before);
    pump(win, 1000);
    close(e.getView().lon, 52 - 30, 1e-6);
  });

  it('getAutoRotate kopya dondurur: disaridan degistirmek durumu bozmaz', async () => {
    const { e } = await mkEarth({ autoRotate: { enabled: true } });
    const g = e.getAutoRotate();
    g.enabled = false; g.speed = 55;
    expect(e.getAutoRotate()).toEqual({ enabled: true, speed: 4, resumeMs: 2000 });
  });

  it('createEarth gecersiz autoRotate ile renderer olusmadan atar (RangeError / TypeError)', () => {
    const ctx = setupFakeBrowser();
    expect(() => createEarth(ctx.el, { autoRotate: { speed: 100 } })).toThrow(RangeError);
    expect(() => createEarth(ctx.el, { autoRotate: { enabled: 'evet' } })).toThrow(TypeError);
    expect(() => createEarth(ctx.el, { autoRotate: { resumeMs: -5 } })).toThrow(RangeError);
  });

  it('dispose sonrasi: rAF kuyrugu bosalir, setAutoRotate no-op (hata yok, durum ayni), getAutoRotate son deger', async () => {
    const { e, win } = await mkEarth({ autoRotate: { enabled: true, speed: 10 } });
    pump(win, 200);
    e.dispose();
    expect(win.q.size).toBe(0);
    const r0 = globalThis.__renders;
    expect(() => e.setAutoRotate({ enabled: true, speed: 50 })).not.toThrow();
    expect(() => e.setAutoRotate({ speed: 999 })).not.toThrow(); // gecersiz bile: no-op
    expect(e.getAutoRotate()).toEqual({ enabled: true, speed: 10, resumeMs: 2000 });
    expect(win.q.size).toBe(0);
    pump(win, 1000);
    expect(globalThis.__renders).toBe(r0);
  });

  it('ready oncesi dispose: donus dongusu hic baslamaz', async () => {
    const ctx = setupFakeBrowser();
    const e = createEarth(ctx.el, { layers: { bloom: false, stars: false, clouds: false }, autoRotate: { enabled: true } });
    made.push(e);
    e.dispose();
    await e.ready;
    expect(ctx.win.q.size).toBe(0);
  });
});

// gokyuzu (Samanyolu + yildizlar) gorunum boylamiyla yavas kayar (SKY_DRIFT = 0.1).
describe('createEarth: gokyuzu kaymasi', () => {
  afterEach(() => {
    while (made.length) made.pop().dispose();
    vi.unstubAllGlobals();
    delete globalThis.__mkCanvas;
    globalThis.__renders = 0;
  });
  const skyOf = (e) => {
    let g = null;
    e.scene.traverse((o) => { if (o.isGroup && o.children.length === 2 && o.children.some((c) => c.isPoints)) g = o; });
    return g;
  };
  const withStars = { layers: { bloom: false, stars: true, clouds: false } };
  const RAD = Math.PI / 180;

  it('lon 0: donus 0; lon 50 -> 5 derece (elle: 50 x 0.1); grup Mesh + Points icerir', async () => {
    const { e } = await mkEarth({ ...withStars, center: { lat: 0, lon: 0 } });
    const g = skyOf(e);
    expect(g).not.toBeNull();
    expect(g.rotation.y).toBe(0);
    e.setView({ lon: 50 });
    e.render();
    close(g.rotation.y, 5 * RAD, 1e-12);
  });

  it('+-180 gecisi: 179 -> -179 (2 derece ileri) gok +0.2 derece kayar, 36 derece ziplamaz', async () => {
    const { e } = await mkEarth({ ...withStars, center: { lat: 0, lon: 179 } });
    const g = skyOf(e);
    expect(g.rotation.y).toBe(0); // acilis kadraji: donus 0 (center.lon ne olursa olsun)
    const a0 = g.rotation.y;
    e.setView({ lon: -179 });
    e.render();
    close(g.rotation.y - a0, 0.2 * RAD, 1e-9);
  });

  it('otomatik donus (lon azalir): gok = lon x 0.1, ayni yone, yuzeyden 10 kat yavas', async () => {
    const { e, win } = await mkEarth({ ...withStars, center: { lat: 0, lon: 0 }, autoRotate: { enabled: true, speed: 10 } });
    const g = skyOf(e);
    pump(win, 2000);
    const lon = e.getView().lon;
    expect(lon).toBeLessThan(0);
    close(g.rotation.y, lon * 0.1 * RAD, 1e-9);
  });

  it('yakin zoom: zoom 2 (>= 1.4) lon DEGISMEZ; zoom 0.76 (<= 1.0) geri donunce yeniden doner', async () => {
    const { e, win } = await mkEarth({ autoRotate: { enabled: true, speed: 10, resumeMs: 0 } });
    e.setView({ zoom: 2 });
    const l0 = e.getView().lon;
    pump(win, 1000);
    expect(e.getView().lon).toBe(l0);
    e.setView({ zoom: 0.76 });
    const l1 = e.getView().lon;
    pump(win, 1000);
    close(e.getView().lon, l1 - 10, 1e-6);
  });
});
