// Dilim 4b cila testleri: bagimsiz denetimin 13 mutasyon bosluguna karsi (M10, M26/M27, M96, A145, M40, M51, M164, M106, M239, M253, M242).
// Beklenen degerler ELLE hesaplandi (her testin yaninda); koddan turetilmedi.
// Sahte WebGL/DOM: donanim yerine gecer (WebGLRenderer, TextureLoader, canvas); test edilen mantik gercektir.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { USERS_DEFAULTS, resolveUsers, normalizeUsers, globalGain } from '../src/users.js';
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
    render() {}
    dispose() {}
    forceContextLoss() {}
  }
  class FakeLoader {
    load(url, onLoad) { queueMicrotask(() => onLoad(new T.Texture())); }
  }
  return { ...T, WebGLRenderer: FakeRenderer, TextureLoader: FakeLoader };
});

const D = USERS_DEFAULTS;
const P = (lat, lon, count) => ({ lat, lon, count });
const close = (a, b, eps = 1e-9) => expect(Math.abs(a - b), `${a} ~ ${b}`).toBeLessThan(eps);

// ---------------------------------------------------------------- normalizeUsers
describe('normalizeUsers cila: anahtar, yuvarlama yok, sarma, kirma', () => {
  it('M10: (lat 10, lon 20) ile (lat 20, lon 10) AYRI noktalar (lat + lon toplami esit olsa da birlesmez)', () => {
    // 10 + 20 = 20 + 10 = 30; anahtar toplam olsaydi ikisi birlesirdi (count 3). Dogru: iki nokta, count'a gore [2, 1].
    const r = normalizeUsers([P(10, 20, 1), P(20, 10, 2)], D);
    expect(r.points).toEqual([{ lat: 20, lon: 10, count: 2 }, { lat: 10, lon: 20, count: 1 }]);
    expect(r.total).toBe(3);
  });

  it('M26/M27: saklanan lat ve lon yuvarlanmaz (41.123456, 29.987654 aynen doner)', () => {
    const r = normalizeUsers([P(41.123456, 29.987654, 7)], D);
    expect(r.points).toEqual([{ lat: 41.123456, lon: 29.987654, count: 7 }]);
    expect(r.points[0].lat).toBe(41.123456);
    expect(r.points[0].lon).toBe(29.987654);
  });

  it('M26/M27: negatif lat ve lon da yuvarlanmaz', () => {
    const r = normalizeUsers([P(-33.8567891, -70.1234567, 2)], D);
    expect(r.points[0].lat).toBe(-33.8567891);
    expect(r.points[0].lon).toBe(-70.1234567);
  });

  it('M96: sarilmis lon yuvarlanmaz: 190.123456 -> -169.876544 (190.123456 - 360)', () => {
    // ((190.123456 + 180) % 360 + 360) % 360 - 180 = 10.123456 - 180 = -169.876544. 4 ondalige yuvarlama -169.8765 olurdu (fark 4.4e-5).
    const r = normalizeUsers([P(0, 190.123456, 1)], D);
    close(r.points[0].lon, -169.876544, 1e-9);
  });

  it('M96: negatif tarafta sarma da yuvarlanmaz: -200.123456 -> 159.876544', () => {
    // -200.123456 + 360 = 159.876544.
    const r = normalizeUsers([P(0, -200.123456, 1)], D);
    close(r.points[0].lon, 159.876544, 1e-9);
  });

  it('A145: lon 180.5 -> -179.5 (180 ustu sarilir; 181 sinirinda kalmaz)', () => {
    const r = normalizeUsers([P(0, 180.5, 1)], D);
    close(r.points[0].lon, -179.5, 1e-9);
  });

  it('A145: 180.0001 -> -179.9999 ve 181 -> -179; 180 kendisi 180 kalir', () => {
    const lons = [180.0001, 181, 180].map((lon) => normalizeUsers([P(0, lon, 1)], D).points[0].lon);
    close(lons[0], -179.9999, 1e-9);
    close(lons[1], -179, 1e-9);
    expect(lons[2]).toBe(180);
  });

  it('M40: esit sayili noktalarda sira giris sirasidir (lon ile kirilmaz): lon 50, 10, 30 -> 50, 10, 30', () => {
    const r = normalizeUsers([P(0, 50, 5), P(0, 10, 5), P(0, 30, 5)], D);
    expect(r.points.map((p) => p.lon)).toEqual([50, 10, 30]);
  });

  it('M40: esitlik ve karisik sayi: count 3, 5, 3, 5 -> 5(lon 40), 5(lon 20), 3(lon 90), 3(lon 10)', () => {
    // Kararli sira: ayni sayilar giris sirasiyla. Girdi: (lon 90, 3), (lon 40, 5), (lon 10, 3), (lon 20, 5).
    const r = normalizeUsers([P(0, 90, 3), P(0, 40, 5), P(0, 10, 3), P(0, 20, 5)], D);
    expect(r.points.map((p) => [p.count, p.lon])).toEqual([[5, 40], [5, 20], [3, 90], [3, 10]]);
  });

  it('M40: kesme esitlikte giris sirasina gore: maxPoints 2, ilk iki giris kalir', () => {
    const cfg = resolveUsers({ maxPoints: 2 });
    const r = normalizeUsers([P(0, 80, 4), P(0, 70, 4), P(0, 10, 4)], cfg);
    expect(r.points.map((p) => p.lon)).toEqual([80, 70]);
    expect(r.total).toBe(12);
  });

  it('M51: toplam yuvarlanmaz: 0.5 + 0.25 = 0.75 (iki ayri nokta)', () => {
    const r = normalizeUsers([P(0, 0, 0.5), P(1, 1, 0.25)], D);
    expect(r.total).toBe(0.75);
    expect(r.points.map((p) => p.count)).toEqual([0.5, 0.25]);
  });

  it('M51: ayni noktada kesirli sayilar birlesir: 0.5 + 0.25 = 0.75 (count ve total)', () => {
    const r = normalizeUsers([P(5, 5, 0.5), P(5, 5, 0.25)], D);
    expect(r.points).toEqual([{ lat: 5, lon: 5, count: 0.75 }]);
    expect(r.total).toBe(0.75);
  });
});

// ---------------------------------------------------------------- globalGain
describe('globalGain cila: kazanc 1 + gainMax * w, 1.8 ile sinirli degil', () => {
  it('M164: gainMax 2, toplam = saturation -> 1 + 2 * 1 = 3 (1.8e kirpilmaz)', () => {
    const cfg = resolveUsers({ gainMax: 2, saturation: 1000 });
    close(globalGain(1000, cfg), 3, 1e-12); // w = log10(1001) / log10(1001) = 1
    close(globalGain(5000, cfg), 3, 1e-12); // saturation ustu: w kirpilir 1 -> 3
  });

  it('M164: gainMax 2, saturation 9999, toplam 99 -> w = log10(100) / log10(10000) = 0.5 -> 1 + 2 * 0.5 = 2', () => {
    const cfg = resolveUsers({ gainMax: 2, saturation: 9999 });
    close(globalGain(99, cfg), 2, 1e-12);
  });

  it('M164: varsayilan gainMax 0 (11-27; once 0.8), toplam saturation -> 1 (once 1.8); gainMax 0 -> her zaman 1', () => {
    close(globalGain(1e7, resolveUsers()), 1, 1e-12);
    expect(globalGain(1e7, resolveUsers({ gainMax: 0 }))).toBe(1);
  });
});

// ---------------------------------------------------------------- resolveUsers / resolveConfig
describe('resolveUsers cila: null alan varsayilana duser (M106)', () => {
  it('M106: null alanlar ve undefined varsayilan olur; 0 degeri varsayilana dusmez', () => {
    const r = resolveUsers({ gainMax: null, saturation: undefined, radiusDeg: null, boostMax: null, maxPoints: null });
    expect(r).toEqual({ ...D });
    const z = resolveUsers({ gainMax: 0, boostMax: 0 });
    expect(z.gainMax).toBe(0); // || kullanilsaydi 0.8 olurdu
    expect(z.boostMax).toBe(0); // || kullanilsaydi 1 olurdu
  });

  it('M106: tek null alan, digerleri verilen deger: gainMax null -> 0 (11-27; once 0.8), boostMax 3 -> 3', () => {
    const r = resolveUsers({ gainMax: null, boostMax: 3 });
    expect(r.gainMax).toBe(0);
    expect(r.boostMax).toBe(3);
    expect(r.saturation).toBe(1e7);
  });

  it('M106: cfg null -> hepsi varsayilan, yeni nesne', () => {
    const a = resolveUsers(null);
    expect(a).toEqual({ ...D });
    expect(a).not.toBe(D);
  });
});

describe('resolveConfig cila: users gecersiz tip (M239)', () => {
  it('users: 0 ve users: false -> TypeError (falsy olsa da "yok" sayilmaz)', () => {
    expect(() => resolveConfig({ users: 0 })).toThrow(TypeError);
    expect(() => resolveConfig({ users: false })).toThrow(TypeError);
  });

  it('users: "" , dizi, sayi, true -> TypeError', () => {
    expect(() => resolveConfig({ users: '' })).toThrow(TypeError);
    expect(() => resolveConfig({ users: [] })).toThrow(TypeError);
    expect(() => resolveConfig({ users: 5 })).toThrow(TypeError);
    expect(() => resolveConfig({ users: true })).toThrow(TypeError);
  });

  it('users: null / undefined / verilmedi -> varsayilan', () => {
    expect(resolveConfig({ users: null }).users).toEqual({ ...D });
    expect(resolveConfig({ users: undefined }).users).toEqual({ ...D });
    expect(resolveConfig({}).users).toEqual({ ...D });
  });
});

// ---------------------------------------------------------------- createEarth (sahte WebGL)
function mkWin() {
  const L = new Map();
  const w = {
    now: 0,
    performance: { now: () => w.now },
    addEventListener: (t, f) => { if (!L.has(t)) L.set(t, new Set()); L.get(t).add(f); },
    removeEventListener: (t, f) => L.get(t)?.delete(f),
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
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
function setupFakeBrowser() {
  const win = mkWin();
  const gradient = { addColorStop() {} };
  const ctx = new Proxy({}, {
    get: (o, k) => (k in o ? o[k] : () => gradient),
    set: (o, k, v) => { o[k] = v; return true; },
  });
  globalThis.__mkCanvas = () => mkDom(win);
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) });
  return { el: mkDom(win) };
}

const made = [];
function mkEarth(extra = {}) {
  const { el } = setupFakeBrowser();
  const earth = createEarth(el, { layers: { bloom: false, stars: false, clouds: false }, ...extra });
  made.push(earth);
  return earth;
}
function uni(earth) {
  let u = null;
  earth.scene.traverse((o) => { if (o.material?.uniforms?.dayMap) u = o.material.uniforms; });
  expect(u, 'yer kuresi malzemesi bulunamadi').not.toBeNull();
  return u;
}
const slot = (u, i) => {
  const v = u.uUsers.value;
  if (typeof v[0] === 'number') return [v[4 * i], v[4 * i + 1], v[4 * i + 2], v[4 * i + 3]];
  return [v[i].x, v[i].y, v[i].z, v[i].w];
};

describe('createEarth cila (sahte WebGL)', () => {
  afterEach(() => {
    while (made.length) made.pop().dispose();
    vi.unstubAllGlobals();
    delete globalThis.__mkCanvas;
  });

  it('M239: createEarth users: 0 ve users: false -> TypeError (esnek ya da sessiz yok sayma yok)', () => {
    expect(() => mkEarth({ users: 0 })).toThrow(TypeError);
    expect(() => mkEarth({ users: false })).toThrow(TypeError);
  });

  it('M253: merkez lat 30, geoScale 0.6: cerceve c = (0, sin30, cos30); merkez noktasi yerinde, kuzey 10 derece -> 6 derece', async () => {
    // R = Rx(30) Ry(0) -> satir 3 = (0, sin30, cos30) = (0, 0.5, 0.8660254) = latLonToVec3(30, 0).
    // (30, 0) = c -> pl < 1e-9 -> (0, 0.5, 0.8660254) (cerceve y isareti ters olsaydi c = (0, -0.5, 0.866) ve nokta kayardi).
    // (40, 0): c'den t = 10 derece kuzeye; geoScale 0.6 -> 6 derece: enlem 36: (0, sin36, cos36) = (0, 0.58778525, 0.80901699).
    // (20, 0): c'den 10 derece guneye -> 6 derece: enlem 24: (0, sin24, cos24) = (0, 0.40673664, 0.91354546).
    const e = mkEarth({ geoScale: 0.6, center: { lat: 30, lon: 0 }, tilt: 0 });
    await e.ready;
    e.setUsers([P(30, 0, 300), P(40, 0, 200), P(20, 0, 100)]);
    const u = uni(e);
    expect(u.uUserCount.value).toBe(3);
    const want = [[0, 0.5, 0.8660254], [0, 0.58778525, 0.80901699], [0, 0.40673664, 0.91354546]];
    want.forEach((v, i) => v.forEach((c, j) => close(slot(u, i)[j], c, 1e-6)));
  });

  it('M253: merkez lat -45, geoScale 0.5: (-45, 0) yerinde (0, -0.70710678, 0.70710678); (-25, 0) 20 -> 10 derece: enlem -35', async () => {
    // c = (0, sin(-45), cos(-45)) = (0, -0.70710678, 0.70710678). (-25, 0): c'den 20 derece kuzeye -> 10 derece: enlem -35:
    // (0, sin(-35), cos(-35)) = (0, -0.57357644, 0.81915204).
    const e = mkEarth({ geoScale: 0.5, center: { lat: -45, lon: 0 }, tilt: 0 });
    await e.ready;
    e.setUsers([P(-45, 0, 20), P(-25, 0, 10)]);
    const u = uni(e);
    [0, -0.70710678, 0.70710678].forEach((c, j) => close(slot(u, 0)[j], c, 1e-6));
    [0, -0.57357644, 0.81915204].forEach((c, j) => close(slot(u, 1)[j], c, 1e-6));
  });

  it('M242: geoScale 1.2 (> 1) da yeniden esleme uygulanir: (0, 30) t 30 -> 36 derece: (sin36, 0, cos36)', async () => {
    // Slot = geoRemap(n, c, 1 / 1.2): a = t / (1 / 1.2) = 1.2 t = 36 derece. Ham yon (geoScale 1): (sin30, 0, cos30) = (0.5, 0, 0.866).
    const e = mkEarth({ geoScale: 1.2, center: { lat: 0, lon: 0 }, tilt: 0 });
    await e.ready;
    e.setUsers([P(0, 30, 10)]);
    const u = uni(e);
    [0.58778525, 0, 0.80901699].forEach((c, j) => close(slot(u, 0)[j], c, 1e-6));
  });

  it('M242: geoScale 1 tam ham yon (yeniden esleme yok): (0, 30) -> (0.5, 0, 0.8660254)', async () => {
    const e = mkEarth({ geoScale: 1, center: { lat: 0, lon: 0 }, tilt: 0 });
    await e.ready;
    e.setUsers([P(0, 30, 10)]);
    [0.5, 0, 0.8660254].forEach((c, j) => close(slot(uni(e), 0)[j], c, 1e-6));
  });
});
