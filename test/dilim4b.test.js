// Dilim 4b testleri: kullanici sayisiyla artan sehir isiklari (src/users.js yazildi; tum testler yesil).
// Beklenen degerler ELLE hesaplandi (her testin yaninda); koddan turetilmedi. Sayisal degerler node Math.log10 ile
// ayrica dogrulandi (aracin kendisi test edilen koddan bagimsizdir).
// Formuller (sozlesme):
//   userWeight(c, S)  = clamp(log10(1 + c) / log10(1 + S), 0, 1)
//   globalGain(T, cfg) = 1 + gainMax * userWeight(T, S)
//   vektor: (cos(lat) sin(lon), sin(lat), cos(lat) cos(lon))  [src/math.js latLonToVec3 ile ayni kural]
// Sabit: log10(1 + 1e7) = 7 + log10(1 + 1e-7) = 7 + 4.3429448e-8 = 7.0000000434294.
// Sahte WebGL/DOM: donanim yerine gecer (WebGLRenderer, TextureLoader, canvas); test edilen mantik gercektir.

import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  USERS_DEFAULTS, resolveUsers, userWeight, globalGain, normalizeUsers, packUsers,
} from '../src/users.js';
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

const close = (a, b, eps = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(eps);
// Sozlesme "TypeError/RangeError" derken ikisinden birini kabul eder; ama genel Error ya da hatasiz gecis KABUL EDILMEZ.
const throwsTypeOrRange = (fn) => {
  let err = null;
  try { fn(); } catch (e) { err = e; }
  expect(err, 'hata firlatmali').not.toBeNull();
  expect(err instanceof TypeError || err instanceof RangeError, `TypeError/RangeError bekleniyordu: ${err}`).toBe(true);
};
const D = USERS_DEFAULTS;
// getUsers().dots (11-27): cizilen isik noktasi sayisi = count > 0 olan nokta; tek nokta (count 9) -> 1.
const DOTS9 = 1;

// ---------------------------------------------------------------- USERS_DEFAULTS / resolveUsers
describe('USERS_DEFAULTS ve resolveUsers', () => {
  it('varsayilanlar sozlesmedeki degerler', () => {
    // Kaynak: gorev sozlesmesi: gainMax 0 (11-27: genel parlaklik kalkti; once 0.8), saturation 1e7, radiusDeg 2.5, boostMax 1.0, maxPoints 64;
    // isik noktalari (11-27): maxDots 2000, dotCurve 2, brightFraction 0.2, seed 1.
    expect(USERS_DEFAULTS).toEqual({ gainMax: 0, saturation: 1e7, radiusDeg: 2.5, boostMax: 1.0, maxPoints: 64, maxDots: 2000, dotCurve: 2, brightFraction: 0.2, seed: 1 });
  });
  it('undefined / null / {} -> varsayilanlarin esi', () => {
    expect(resolveUsers(undefined)).toEqual(USERS_DEFAULTS);
    expect(resolveUsers(null)).toEqual(USERS_DEFAULTS);
    expect(resolveUsers({})).toEqual(USERS_DEFAULTS);
  });
  it('donus yeni nesne: degistirmek varsayilani bozmaz', () => {
    const r = resolveUsers({});
    r.gainMax = 5;
    expect(resolveUsers({}).gainMax).toBe(0);
    expect(USERS_DEFAULTS.gainMax).toBe(0);
  });
  it('kismi birlestirme: yalniz verilen alan degisir', () => {
    // {gainMax: 0.5} -> gainMax 0.5, geri kalan 4 alan varsayilan.
    expect(resolveUsers({ gainMax: 0.5 })).toEqual({ ...D, gainMax: 0.5 });
    expect(resolveUsers({ maxPoints: 8, radiusDeg: 5 })).toEqual({ ...D, maxPoints: 8, radiusDeg: 5 });
  });
  it('sinirlar gecerli: gainMax 0, boostMax 0, radiusDeg 30, maxPoints 1 ve 64, saturation 1.0001', () => {
    expect(resolveUsers({ gainMax: 0 }).gainMax).toBe(0);
    expect(resolveUsers({ boostMax: 0 }).boostMax).toBe(0);
    expect(resolveUsers({ radiusDeg: 30 }).radiusDeg).toBe(30);
    expect(resolveUsers({ maxPoints: 1 }).maxPoints).toBe(1);
    expect(resolveUsers({ maxPoints: 64 }).maxPoints).toBe(64);
    expect(resolveUsers({ saturation: 1.0001 }).saturation).toBe(1.0001);
  });
  it('gecersiz tur: nesne olmayan config ve sayi olmayan alanlar TypeError', () => {
    expect(() => resolveUsers(5)).toThrow(TypeError);
    expect(() => resolveUsers('x')).toThrow(TypeError);
    expect(() => resolveUsers([])).toThrow(TypeError);
    for (const k of ['gainMax', 'saturation', 'radiusDeg', 'boostMax', 'maxPoints']) {
      expect(() => resolveUsers({ [k]: '3' }), `${k} dize`).toThrow(TypeError);
      expect(() => resolveUsers({ [k]: NaN }), `${k} NaN`).toThrow(TypeError);
    }
  });
  it('aralik disi: gainMax < 0, saturation <= 1, radiusDeg 0 ve 30.0001, boostMax < 0', () => {
    throwsTypeOrRange(() => resolveUsers({ gainMax: -0.1 }));
    throwsTypeOrRange(() => resolveUsers({ saturation: 1 }));
    throwsTypeOrRange(() => resolveUsers({ saturation: 0.5 }));
    throwsTypeOrRange(() => resolveUsers({ radiusDeg: 0 }));
    throwsTypeOrRange(() => resolveUsers({ radiusDeg: 30.0001 }));
    throwsTypeOrRange(() => resolveUsers({ boostMax: -1 }));
    throwsTypeOrRange(() => resolveUsers({ gainMax: Infinity }));
  });
  it('maxPoints: 0, 65, 1.5, -3 RangeError (tamsayi 1..64)', () => {
    for (const v of [0, 65, 1.5, -3]) expect(() => resolveUsers({ maxPoints: v }), `maxPoints ${v}`).toThrow(RangeError);
  });
  it('resolveConfig: config.users resolveUsers uzerinden gecer', () => {
    // users verilmezse varsayilan; {radiusDeg: 5} -> yalniz radiusDeg 5; gecersiz deger resolveConfig'te atar.
    expect(resolveConfig().users).toEqual(USERS_DEFAULTS);
    expect(resolveConfig({ users: { radiusDeg: 5 } }).users).toEqual({ ...D, radiusDeg: 5 });
    expect(() => resolveConfig({ users: { maxPoints: 65 } })).toThrow(RangeError);
    expect(() => resolveConfig({ users: 7 })).toThrow(TypeError);
  });
});

// ---------------------------------------------------------------- userWeight
describe('userWeight(count, saturation)', () => {
  it('count 0 -> tam 0', () => {
    // log10(1 + 0) = 0 -> 0 / 7.0000000434 = 0.
    expect(userWeight(0, 1e7)).toBe(0);
  });
  it('userWeight(9, 1e7) = log10(10)/log10(1e7+1) = 1/7.0000000434 = 0.1428571420', () => {
    // 1/7 = 0.142857142857; duzeltme carpani (1 - 6.204e-9) -> 0.142857141971.
    close(userWeight(9, 1e7), 0.142857141971, 1e-9);
  });
  it('userWeight(99, 1e7) = 2/7.0000000434 = 0.2857142839 ve (999) = 3/7.0000000434 = 0.4285714259', () => {
    close(userWeight(99, 1e7), 0.285714283942, 1e-9);
    close(userWeight(999, 1e7), 0.428571425912, 1e-9);
  });
  it('tam sayilar: userWeight(9, 99) = log10(10)/log10(100) = 1/2 = 0.5', () => {
    expect(userWeight(9, 99)).toBe(0.5);
  });
  it('count = saturation -> tam 1 (log10(1+S)/log10(1+S))', () => {
    expect(userWeight(1e7, 1e7)).toBe(1);
    expect(userWeight(99, 99)).toBe(1);
  });
  it('saturation ustu kirpilir: 1e9 ve 1e300 -> 1 (ham oran 9/7 > 1)', () => {
    expect(userWeight(1e9, 1e7)).toBe(1);
    expect(userWeight(1e300, 1e7)).toBe(1);
  });
  it('tek artis: 1 -> 100 -> 9999 artan ve kesin kucuk', () => {
    // 1: log10(2)/7.00000004 = 0.0430; 100: log10(101)/7.00000004 = 0.2863; 9999: log10(1e4)/7.00000004 = 4/7.00000004 = 0.5714.
    const a = userWeight(1, 1e7), b = userWeight(100, 1e7), c = userWeight(9999, 1e7);
    close(a, 0.043004285, 1e-8); // log10(2) = 0.30102999566 -> / 7.0000000434
    close(c, 0.571428568, 1e-8); // 4 / 7.0000000434
    expect(a).toBeLessThan(b);
    expect(b).toBeLessThan(c);
  });
  it('gecersiz count: negatif, NaN, Infinity, dize, undefined', () => {
    throwsTypeOrRange(() => userWeight(-1, 1e7));
    throwsTypeOrRange(() => userWeight(NaN, 1e7));
    throwsTypeOrRange(() => userWeight(Infinity, 1e7));
    expect(() => userWeight('5', 1e7)).toThrow(TypeError);
    expect(() => userWeight(undefined, 1e7)).toThrow(TypeError);
  });
});

// ---------------------------------------------------------------- globalGain
describe('globalGain(total, cfg)', () => {
  it('total 0 -> tam 1', () => {
    expect(globalGain(0, D)).toBe(1);
  });
  it('total = saturation (1e7), varsayilan gainMax 0 -> 1 + 0 * 1 = 1 tam (11-27: once 1.8)', () => {
    expect(globalGain(1e7, D)).toBe(1);
  });
  it('saturation ustu: 1e9 -> yine 1 (varsayilan gainMax 0; once 1.8)', () => {
    expect(globalGain(1e9, D)).toBe(1);
  });
  it('total 9, saturation 99, gainMax 0.5 -> 1 + 0.5 * 0.5 = 1.25', () => {
    close(globalGain(9, { ...D, saturation: 99, gainMax: 0.5 }), 1.25, 1e-12);
  });
  it('total 9 varsayilan -> 1 + 0 * 0.142857141971 = 1 (11-27: once 1.11428571358)', () => {
    close(globalGain(9, D), 1, 1e-9);
  });
  it('total 5e6 varsayilan -> 1 + 0 * 0.956995721 = 1 (11-27: once 1.76559657710)', () => {
    // userWeight(5e6) = log10(5000001) / 7.0000000434 = 6.6989700912 / 7.0000000434 = 0.9569957214.
    close(globalGain(5e6, D), 1, 1e-8);
  });
  it('gainMax 0 -> her total icin tam 1', () => {
    expect(globalGain(5e6, { ...D, gainMax: 0 })).toBe(1);
    expect(globalGain(1e9, { ...D, gainMax: 0 })).toBe(1);
  });
  it('negatif ya da sonlu olmayan total atar', () => {
    throwsTypeOrRange(() => globalGain(-1, D));
    throwsTypeOrRange(() => globalGain(NaN, D));
    throwsTypeOrRange(() => globalGain(Infinity, D));
  });
});

// ---------------------------------------------------------------- normalizeUsers
describe('normalizeUsers(points, cfg)', () => {
  it('bos liste -> {points: [], total: 0}', () => {
    expect(normalizeUsers([], D)).toEqual({ points: [], total: 0 });
  });
  it('tek nokta aynen gecer, total = count', () => {
    expect(normalizeUsers([{ lat: 41, lon: 29, count: 5 }], D)).toEqual({ points: [{ lat: 41, lon: 29, count: 5 }], total: 5 });
  });
  it('lat -90 ve 90, count 0 gecerli; total 0', () => {
    const r = normalizeUsers([{ lat: 90, lon: 0, count: 0 }, { lat: -90, lon: 0, count: 0 }], D);
    expect(r.total).toBe(0);
  });
  it('boylam sarilir: 190 -> -170, -190 -> 170, 350 -> -10, -350 -> 10', () => {
    // 190 - 360 = -170; -190 + 360 = 170; 350 - 360 = -10; -350 + 360 = 10.
    // (|lon| <= 360 sinirinda 370 artik gecersiz: dilim4b-ek sozlesmesi)
    const lons = [190, -190, 350, -350].map((lon, i) => normalizeUsers([{ lat: i, lon, count: 1 }], D).points[0].lon);
    expect(lons).toEqual([-170, 170, -10, 10]);
  });
  it('ayni (lat, lon) tekrari: count toplanir (3 + 4 = 7), tek nokta', () => {
    const r = normalizeUsers([{ lat: 10, lon: 20, count: 3 }, { lat: 10, lon: 20, count: 4 }], D);
    expect(r.points).toHaveLength(1);
    expect(r.points[0].count).toBe(7);
    expect(r.total).toBe(7);
  });
  it('4 ondalik anahtar: (10.00001, 20.00001) ayni nokta (10.0001, 20) FARKLI', () => {
    // round(10.00001 * 1e4) = 100000 = round(10 * 1e4) -> birlesir (1 + 2 = 3). round(10.0001 * 1e4) = 100001 != 100000 -> ayri.
    const a = normalizeUsers([{ lat: 10, lon: 20, count: 1 }, { lat: 10.00001, lon: 20.00001, count: 2 }], D);
    expect(a.points).toHaveLength(1);
    expect(a.points[0].count).toBe(3);
    expect(a.points[0].lat).toBeCloseTo(10, 4);
    expect(a.points[0].lon).toBeCloseTo(20, 4);
    const b = normalizeUsers([{ lat: 10, lon: 20, count: 1 }, { lat: 10.0001, lon: 20, count: 2 }], D);
    expect(b.points).toHaveLength(2);
    expect(b.total).toBe(3);
  });
  it('sarilmis boylam anahtara girer: (10, 190) ve (10, -170) tek nokta, count 5', () => {
    // 190 -> -170 sarilir; ayni anahtar -> 2 + 3 = 5.
    const r = normalizeUsers([{ lat: 10, lon: 190, count: 2 }, { lat: 10, lon: -170, count: 3 }], D);
    expect(r.points).toHaveLength(1);
    expect(r.points[0]).toEqual({ lat: 10, lon: -170, count: 5 });
  });
  it('65 nokta (count 1..65): ilk 64 kalir, en kucuk (count 1) duser, total tum toplam 2145', () => {
    // 1 + 2 + ... + 65 = 65 * 66 / 2 = 2145. Kalan 64: counts 65 ... 2 azalan; kalan toplam 2144.
    const pts = Array.from({ length: 65 }, (_, i) => ({ lat: i + 1, lon: 0, count: i + 1 }));
    const r = normalizeUsers(pts, D);
    expect(r.points).toHaveLength(64);
    expect(r.points.map((p) => p.count)).toEqual(Array.from({ length: 64 }, (_, i) => 65 - i));
    expect(r.total).toBe(2145);
    expect(r.points.reduce((s, p) => s + p.count, 0)).toBe(2144);
  });
  it('tam maxPoints (64) nokta kirpilmaz', () => {
    const pts = Array.from({ length: 64 }, (_, i) => ({ lat: i, lon: 0, count: 1 }));
    const r = normalizeUsers(pts, D);
    expect(r.points).toHaveLength(64);
    expect(r.total).toBe(64);
  });
  it('kirpma azalan siradadir (giris sirasi karisik): [3, 9, 1, 7] maxPoints 2 -> [9, 7], total 20', () => {
    const pts = [3, 9, 1, 7].map((count, i) => ({ lat: i * 10, lon: 0, count }));
    const r = normalizeUsers(pts, { ...D, maxPoints: 2 });
    expect(r.points.map((p) => p.count)).toEqual([9, 7]);
    expect(r.total).toBe(20);
  });
  it('esit count: giris sirasi korunur. [A5, B5, C5] maxPoints 2 -> [A, B]; [A5, B9, C5] -> [B, A]', () => {
    const A = { lat: 1, lon: 0, count: 5 }, B = { lat: 2, lon: 0, count: 5 }, C = { lat: 3, lon: 0, count: 5 };
    const r1 = normalizeUsers([A, B, C], { ...D, maxPoints: 2 });
    expect(r1.points.map((p) => p.lat)).toEqual([1, 2]);
    expect(r1.total).toBe(15);
    const r2 = normalizeUsers([A, { lat: 2, lon: 0, count: 9 }, C], { ...D, maxPoints: 2 });
    expect(r2.points.map((p) => p.lat)).toEqual([2, 1]);
    expect(r2.total).toBe(19);
  });
  it('tekrarlar once toplanir, sonra kirpilir: A 3+3 = 6 tek basina 5 olan B ve C onunde', () => {
    // A (1,0): 3 + 3 = 6; B (2,0): 5; C (3,0): 4. maxPoints 2 -> [A6, B5]; total 3 + 3 + 5 + 4 = 15.
    const r = normalizeUsers([
      { lat: 1, lon: 0, count: 3 }, { lat: 2, lon: 0, count: 5 }, { lat: 3, lon: 0, count: 4 }, { lat: 1, lon: 0, count: 3 },
    ], { ...D, maxPoints: 2 });
    expect(r.points.map((p) => [p.lat, p.count])).toEqual([[1, 6], [2, 5]]);
    expect(r.total).toBe(15);
  });
  it('girdi degismez; donus girdiden bagimsiz', () => {
    const inp = Object.freeze([Object.freeze({ lat: 41, lon: 29, count: 5 })]);
    const r = normalizeUsers(inp, D);
    r.points[0].count = 999;
    r.points.push({ lat: 0, lon: 0, count: 1 });
    expect(inp).toEqual([{ lat: 41, lon: 29, count: 5 }]);
  });
  it('gecersiz liste: dizi degil / eleman nesne degil -> TypeError', () => {
    for (const bad of [null, undefined, {}, 'x', 5]) expect(() => normalizeUsers(bad, D), String(bad)).toThrow(TypeError);
    expect(() => normalizeUsers([null], D)).toThrow(TypeError);
    expect(() => normalizeUsers([5], D)).toThrow(TypeError);
  });
  it('gecersiz alan turu: lat/lon/count dize ya da eksik -> TypeError', () => {
    expect(() => normalizeUsers([{ lat: '41', lon: 29, count: 5 }], D)).toThrow(TypeError);
    expect(() => normalizeUsers([{ lat: 41, lon: '29', count: 5 }], D)).toThrow(TypeError);
    expect(() => normalizeUsers([{ lat: 41, lon: 29, count: '5' }], D)).toThrow(TypeError);
    expect(() => normalizeUsers([{ lat: 41, lon: 29 }], D)).toThrow(TypeError);
    expect(() => normalizeUsers([{ lon: 29, count: 5 }], D)).toThrow(TypeError);
  });
  it('gecersiz sayi: NaN, Infinity, lat 91, lat -90.0001, count -1', () => {
    throwsTypeOrRange(() => normalizeUsers([{ lat: NaN, lon: 0, count: 1 }], D));
    throwsTypeOrRange(() => normalizeUsers([{ lat: 0, lon: Infinity, count: 1 }], D));
    throwsTypeOrRange(() => normalizeUsers([{ lat: 0, lon: NaN, count: 1 }], D));
    throwsTypeOrRange(() => normalizeUsers([{ lat: 0, lon: 0, count: NaN }], D));
    throwsTypeOrRange(() => normalizeUsers([{ lat: 0, lon: 0, count: Infinity }], D));
    throwsTypeOrRange(() => normalizeUsers([{ lat: 91, lon: 0, count: 1 }], D));
    throwsTypeOrRange(() => normalizeUsers([{ lat: -90.0001, lon: 0, count: 1 }], D));
    throwsTypeOrRange(() => normalizeUsers([{ lat: 0, lon: 0, count: -1 }], D));
  });
  it('listenin ortasindaki gecersiz eleman butun cagriyi atar (kismi sonuc donmez)', () => {
    throwsTypeOrRange(() => normalizeUsers([{ lat: 1, lon: 1, count: 1 }, { lat: 91, lon: 0, count: 1 }, { lat: 2, lon: 2, count: 1 }], D));
  });
});

// ---------------------------------------------------------------- packUsers
describe('packUsers(points, cfg)', () => {
  it('bos: Float32Array(64 * 4) hepsi 0, count 0', () => {
    const r = packUsers([], D);
    expect(r.data).toBeInstanceOf(Float32Array);
    expect(r.data.length).toBe(256);
    expect(r.count).toBe(0);
    expect(r.data.every((v) => v === 0)).toBe(true);
  });
  it('uzunluk maxPoints * 4: maxPoints 4 -> 16', () => {
    expect(packUsers([], { ...D, maxPoints: 4 }).data.length).toBe(16);
  });
  it('lat 41 lon 29 count 9 -> (0.365890465, 0.656059029, 0.660083872, 0.142857142), kalan slotlar 0', () => {
    // x = cos41 sin29 = 0.7547095802 * 0.4848096202 = 0.3658904650; y = sin41 = 0.6560590290;
    // z = cos41 cos29 = 0.7547095802 * 0.8746197071 = 0.6600838720; w = userWeight(9, 1e7) = 0.142857141971.
    const r = packUsers([{ lat: 41, lon: 29, count: 9 }], D);
    expect(r.count).toBe(1);
    close(r.data[0], 0.365890465, 1e-6);
    close(r.data[1], 0.656059029, 1e-6);
    close(r.data[2], 0.660083872, 1e-6);
    close(r.data[3], 0.142857142, 1e-6);
    expect(r.data.slice(4).every((v) => v === 0)).toBe(true);
  });
  it('lat 0 lon 0 -> (0, 0, 1); lat 0 lon 90 -> (1, 0, 0); lat 90 -> (0, 1, 0); w = userWeight(count)', () => {
    // markers.js kurali: lat 0 lon 0 = +Z (kameraya bakan), dogu +X, kuzey +Y. count 99 -> w 0.285714284.
    const r = packUsers([{ lat: 0, lon: 0, count: 99 }, { lat: 0, lon: 90, count: 99 }, { lat: 90, lon: 0, count: 99 }], D);
    expect(r.count).toBe(3);
    const s = (i) => Array.from(r.data.slice(4 * i, 4 * i + 4));
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]].forEach((v, i) => {
      v.forEach((c, j) => close(s(i)[j], c, 1e-6));
      close(s(i)[3], 0.285714284, 1e-6);
    });
  });
  it('lat -30 lon -90 -> (-0.8660254, -0.5, 0): isaret ve slot sirasi korunur', () => {
    // cos(-30) = 0.8660254; sin(-90) = -1 -> x = -0.8660254; y = sin(-30) = -0.5; z = 0.8660254 * cos(-90) = 0 (6e-17).
    const r = packUsers([{ lat: 41, lon: 29, count: 1 }, { lat: -30, lon: -90, count: 99 }], D);
    close(r.data[4], -0.8660254, 1e-6);
    close(r.data[5], -0.5, 1e-6);
    close(r.data[6], 0, 1e-6);
    close(r.data[7], 0.285714284, 1e-6);
  });
  it('saturation ustu: w tam 1 (1e9, saturation 1e7)', () => {
    expect(packUsers([{ lat: 0, lon: 0, count: 1e9 }], D).data[3]).toBe(1);
  });
  it('count 0 -> w 0; saturation 99 count 9 -> w 0.5 tam', () => {
    expect(packUsers([{ lat: 0, lon: 0, count: 0 }], D).data[3]).toBe(0);
    expect(packUsers([{ lat: 0, lon: 0, count: 9 }], { ...D, saturation: 99 }).data[3]).toBe(0.5);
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
function mkEarth(users, el0) {
  const el = el0 ?? setupFakeBrowser().el;
  const cfg = { layers: { bloom: false, stars: false, clouds: false } };
  if (users !== undefined) cfg.users = users;
  const earth = createEarth(el, cfg);
  made.push(earth);
  return earth;
}
// Dunya malzemesinin uniform'lari (dayMap yalniz yer kuresinde var).
function uni(earth) {
  let u = null;
  earth.scene.traverse((o) => { if (o.material?.uniforms?.dayMap) u = o.material.uniforms; });
  expect(u, 'yer kuresi malzemesi bulunamadi').not.toBeNull();
  return u;
}
// uUsers: vec4 dizisi (THREE.Vector4[]) ya da duz Float32Array kabul edilir; (x, y, z, w) okunur.
const flat = (u) => typeof u.uUsers.value[0] === 'number';
const slots = (u) => (flat(u) ? u.uUsers.value.length / 4 : u.uUsers.value.length);
const slot = (u, i) => {
  const v = u.uUsers.value;
  if (flat(u)) return [v[4 * i], v[4 * i + 1], v[4 * i + 2], v[4 * i + 3]];
  return [v[i].x, v[i].y, v[i].z, v[i].w];
};
const allZeroFrom = (u, from) => {
  for (let i = from; i < slots(u); i++) if (slot(u, i).some((c) => c !== 0)) return false;
  return true;
};
const sorted = (arr) => [...arr].sort((a, b) => a[0] - b[0]);

describe('createEarth: setUsers / getUsers (sahte WebGL)', () => {
  afterEach(() => {
    while (made.length) made.pop().dispose();
    vi.unstubAllGlobals();
    delete globalThis.__mkCanvas;
  });

  it('API: setUsers ve getUsers fonksiyon; dilim 3/4a API korunur', async () => {
    const e = mkEarth();
    await e.ready;
    for (const k of ['setUsers', 'getUsers', 'addMarker', 'removeMarker', 'markerScreen', 'dragPose',
      'getView', 'setView', 'flyTo', 'resetView', 'dispose', 'render', 'resize']) {
      expect(typeof e[k], k).toBe('function');
    }
    expect(e.setArcs, 'setArcs kaldirildi').toBeUndefined();
  });

  it('baslangic: uCityGain tam 1, uUserCount 0, uUsers 64 slot hepsi 0', async () => {
    const e = mkEarth();
    await e.ready;
    const u = uni(e);
    expect(u.uCityGain.value).toBe(1);
    expect(u.uUserCount.value).toBe(0);
    expect(slots(u)).toBe(64);
    expect(allZeroFrom(u, 0)).toBe(true);
    expect(e.getUsers()).toEqual({ points: [], total: 0, dots: 0 }); // dots: isik noktalari (11-27)
  });

  it('config.users createEarth config uzerinden gecer: e.config.users ve uUsers uzunlugu = maxPoints', async () => {
    // users {maxPoints: 8, radiusDeg: 5} -> config.users = {gainMax 0.8, saturation 1e7, radiusDeg 5, boostMax 1, maxPoints 8}; 8 slot.
    const e = mkEarth({ maxPoints: 8, radiusDeg: 5 });
    await e.ready;
    expect(e.config.users).toEqual({ ...D, maxPoints: 8, radiusDeg: 5 });
    expect(slots(uni(e))).toBe(8);
  });

  it('gecersiz config.users createEarth atar ve kapi bos kalir (ikinci createEarth ayni kapta calisir)', () => {
    const { el } = setupFakeBrowser();
    expect(() => mkEarth({ saturation: 1 }, el)).toThrow();
    expect(() => mkEarth({ maxPoints: 65 }, el)).toThrow(RangeError);
    expect(() => mkEarth({ gainMax: '1' }, el)).toThrow(TypeError);
    const e = mkEarth(undefined, el);
    expect(e.config.users).toEqual(USERS_DEFAULTS);
  });

  it('tek nokta (0, 0, count 9): uUserCount 1, slot0 = (0, 0, 1, 0.142857142), uCityGain = 1 (varsayilan gainMax 0; once 1.11428571358), kalan slotlar 0', async () => {
    // x = cos0 sin0 = 0; y = sin0 = 0; z = cos0 cos0 = 1; w = userWeight(9, 1e7) = 0.142857141971;
    // total 9 -> gain = 1 + 0 * 0.142857141971 = 1 (11-27: gainMax varsayilani 0).
    const e = mkEarth();
    await e.ready;
    e.setUsers([{ lat: 0, lon: 0, count: 9 }]);
    const u = uni(e);
    expect(u.uUserCount.value).toBe(1);
    const s = slot(u, 0);
    close(s[0], 0, 1e-6); close(s[1], 0, 1e-6); close(s[2], 1, 1e-6); close(s[3], 0.142857142, 1e-6);
    close(u.uCityGain.value, 1, 1e-8);
    expect(allZeroFrom(u, 1)).toBe(true);
  });

  it('iki nokta: (0,0,9) ve (0,90,90), saturation 99 gainMax 0.5 -> w 0.5 ve 0.97952070, total 99 -> uCityGain 1.5 tam', async () => {
    // w1 = log10(10)/log10(100) = 0.5; w2 = log10(91)/2 = 1.9590413923/2 = 0.9795206962;
    // total 99 -> userWeight 2/2 = 1 -> gain = 1 + 0.5 * 1 = 1.5. (0,90) -> (1, 0, 0).
    const e = mkEarth({ saturation: 99, gainMax: 0.5 });
    await e.ready;
    e.setUsers([{ lat: 0, lon: 0, count: 9 }, { lat: 0, lon: 90, count: 90 }]);
    const u = uni(e);
    expect(u.uUserCount.value).toBe(2);
    const got = sorted([slot(u, 0), slot(u, 1)]); // x'e gore: (0,0,1,w1) sonra (1,0,0,w2)
    close(got[0][2], 1, 1e-6); close(got[0][3], 0.5, 1e-6);
    close(got[1][0], 1, 1e-6); close(got[1][2], 0, 1e-6); close(got[1][3], 0.9795206962, 1e-6);
    close(u.uCityGain.value, 1.5, 1e-9);
    expect(allZeroFrom(u, 2)).toBe(true);
  });

  it('saturation ustu: count 1e6, saturation 99, gainMax 0.5 -> w 1 ve uCityGain 1.5 (kirpilir)', async () => {
    const e = mkEarth({ saturation: 99, gainMax: 0.5 });
    await e.ready;
    e.setUsers([{ lat: 0, lon: 0, count: 1e6 }]);
    const u = uni(e);
    expect(slot(u, 0)[3]).toBe(1);
    expect(u.uCityGain.value).toBe(1.5);
  });

  it('tekrarli nokta: (0,0,4) + (0,0,5) -> tek slot, w = userWeight(9) = 0.142857142 (agirliklar degil sayilar toplanir)', async () => {
    // userWeight(4) + userWeight(5) = 0.0999 + 0.1111 = 0.2110 olurdu; dogru: userWeight(9) = 0.142857142.
    const e = mkEarth();
    await e.ready;
    e.setUsers([{ lat: 0, lon: 0, count: 4 }, { lat: 0, lon: 0, count: 5 }]);
    const u = uni(e);
    expect(u.uUserCount.value).toBe(1);
    close(slot(u, 0)[3], 0.142857142, 1e-6);
    close(u.uCityGain.value, 1, 1e-8); // varsayilan gainMax 0 (once 1.11428571358)
  });

  it('kirpma: maxPoints 2, 3 nokta (counts 9, 90, 1 saturation 99) -> uUserCount 2; uCityGain tum toplamla (100)', async () => {
    // Kalan: count 90 ve 9. total = 100 (kirpilan 1 dahil): userWeight(100, 99) = log10(101)/log10(100) = 2.0043213738/2 = 1.0021 -> 1 (kirpilir).
    // gainMax 0.5 -> gain 1.5 tam. Kirpilan toplamla (99) da 1.5 olurdu; bu yuzden ayrica total'i getUsers ile dogrula.
    const e = mkEarth({ maxPoints: 2, saturation: 99, gainMax: 0.5 });
    await e.ready;
    e.setUsers([{ lat: 0, lon: 0, count: 9 }, { lat: 10, lon: 0, count: 90 }, { lat: 20, lon: 0, count: 1 }]);
    const u = uni(e);
    expect(u.uUserCount.value).toBe(2);
    expect(slots(u)).toBe(2);
    expect(e.getUsers().total).toBe(100);
    expect(e.getUsers().points.map((p) => p.count)).toEqual([90, 9]);
    close(u.uCityGain.value, 1.5, 1e-9);
  });

  it('kirpilan nokta global kazanci etkiler: total kirpilanlar dahil (maxPoints 1; counts 9 ve 9990, saturation 1e4-1 degil)', async () => {
    // saturation 9999: userWeight(T, 9999) = log10(1 + T) / 4. maxPoints 1; noktalar counts 999 ve 9 (kirpilan).
    // total 1008: log10(1009)/4 = 3.003891/4 = 0.7509728 -> gain = 1 + 1 * 0.7509728 = 1.7509728 (gainMax 1).
    // Kirpilan sayilmasaydi total 999: log10(1000)/4 = 0.75 -> 1.75 olurdu. Fark 9.7e-4 (> tolerans 1e-7).
    const e = mkEarth({ maxPoints: 1, saturation: 9999, gainMax: 1 });
    await e.ready;
    e.setUsers([{ lat: 0, lon: 0, count: 999 }, { lat: 30, lon: 0, count: 9 }]);
    const u = uni(e);
    expect(u.uUserCount.value).toBe(1);
    close(u.uCityGain.value, 1.75097279, 1e-7);
  });

  it('gainMax 0: uCityGain tam 1 kalir, nokta slotu yine yazilir', async () => {
    const e = mkEarth({ gainMax: 0 });
    await e.ready;
    e.setUsers([{ lat: 0, lon: 0, count: 5e6 }]);
    const u = uni(e);
    expect(u.uCityGain.value).toBe(1);
    expect(u.uUserCount.value).toBe(1);
    close(slot(u, 0)[3], 0.956995721, 1e-6);
  });

  it('setUsers([]) once dolu durumu tamamen sifirlar: sayac 0, kazanc 1, slotlar 0, getUsers bos', async () => {
    const e = mkEarth();
    await e.ready;
    e.setUsers([{ lat: 0, lon: 0, count: 9 }, { lat: 10, lon: 10, count: 99 }]);
    expect(uni(e).uUserCount.value).toBe(2);
    e.setUsers([]);
    const u = uni(e);
    expect(u.uUserCount.value).toBe(0);
    expect(u.uCityGain.value).toBe(1);
    expect(allZeroFrom(u, 0)).toBe(true);
    expect(e.getUsers()).toEqual({ points: [], total: 0, dots: 0 });
  });

  it('daha az nokta, once cok nokta: eski slotlar sifirlanir (2 nokta -> 1 nokta)', async () => {
    const e = mkEarth();
    await e.ready;
    e.setUsers([{ lat: 0, lon: 0, count: 9 }, { lat: 10, lon: 10, count: 99 }]);
    e.setUsers([{ lat: 0, lon: 90, count: 9 }]);
    const u = uni(e);
    expect(u.uUserCount.value).toBe(1);
    close(slot(u, 0)[0], 1, 1e-6);
    expect(allZeroFrom(u, 1)).toBe(true);
  });

  it('count 0 tek nokta: uCityGain tam 1 (log10(1) = 0)', async () => {
    const e = mkEarth();
    await e.ready;
    e.setUsers([{ lat: 41, lon: 29, count: 0 }]);
    expect(uni(e).uCityGain.value).toBe(1);
    expect(e.getUsers().total).toBe(0);
  });

  it('atomik: gecersiz giris atar, uniform ve getUsers onceki durumda kalir', async () => {
    const e = mkEarth();
    await e.ready;
    e.setUsers([{ lat: 0, lon: 0, count: 9 }]);
    const u = uni(e);
    const before = { n: u.uUserCount.value, g: u.uCityGain.value, s: slot(u, 0), s1: slot(u, 1), st: e.getUsers() };
    const bads = [
      [{ lat: 0, lon: 90, count: 5 }, { lat: 91, lon: 0, count: 1 }], // ikinci eleman gecersiz: ilk eleman yazilmamali
      [{ lat: 0, lon: 90, count: -5 }],
      [{ lat: 0, lon: 90, count: NaN }],
      [{ lat: '0', lon: 90, count: 1 }],
      'x', null,
    ];
    for (const bad of bads) {
      throwsTypeOrRange(() => e.setUsers(bad));
      expect(u.uUserCount.value).toBe(before.n);
      expect(u.uCityGain.value).toBe(before.g);
      expect(slot(u, 0)).toEqual(before.s);
      expect(slot(u, 1)).toEqual(before.s1);
      expect(e.getUsers()).toEqual(before.st);
    }
  });

  it('getUsers: normalize edilmis kopya; disaridan degistirmek ic durumu bozmaz', async () => {
    const e = mkEarth();
    await e.ready;
    e.setUsers([{ lat: 10, lon: 190, count: 4 }, { lat: 10, lon: -170, count: 5 }]);
    // 190 -> -170 sarilir, tekrar toplanir: tek nokta (10, -170, 9), total 9.
    expect(e.getUsers()).toEqual({ points: [{ lat: 10, lon: -170, count: 9 }], total: 9, dots: DOTS9 });
    const g = e.getUsers();
    g.points[0].count = 12345;
    g.points.push({ lat: 0, lon: 0, count: 1 });
    g.total = 0;
    g.dots = 0;
    expect(e.getUsers()).toEqual({ points: [{ lat: 10, lon: -170, count: 9 }], total: 9, dots: DOTS9 });
    expect(uni(e).uUserCount.value).toBe(1);
    expect(e.getUsers()).not.toBe(e.getUsers());
  });

  it('setUsers girdisi kopyalanir: cagri sonrasi giris nesnesini degistirmek ic durumu bozmaz', async () => {
    const e = mkEarth();
    await e.ready;
    const inp = [{ lat: 0, lon: 0, count: 9 }];
    e.setUsers(inp);
    inp[0].count = 1e7;
    inp.push({ lat: 5, lon: 5, count: 5 });
    expect(e.getUsers()).toEqual({ points: [{ lat: 0, lon: 0, count: 9 }], total: 9, dots: DOTS9 });
    close(uni(e).uCityGain.value, 1, 1e-8); // varsayilan gainMax 0 (once 1.11428571358)
  });

  it('ready ONCESI setUsers: durum saklanir, malzeme kurulunca uniform dogru (kazanc 1 (gainMax 0), slot0 z = 1)', async () => {
    const e = mkEarth();
    e.setUsers([{ lat: 0, lon: 0, count: 9 }]);
    expect(e.getUsers()).toEqual({ points: [{ lat: 0, lon: 0, count: 9 }], total: 9, dots: DOTS9 });
    await e.ready;
    const u = uni(e);
    expect(u.uUserCount.value).toBe(1);
    close(slot(u, 0)[2], 1, 1e-6);
    close(u.uCityGain.value, 1, 1e-8);
  });

  it('dispose sonrasi setUsers no-op: hata yok, uniform ve durum degismez', async () => {
    const e = mkEarth();
    await e.ready;
    e.setUsers([{ lat: 0, lon: 0, count: 9 }]);
    const u = uni(e);
    const g = u.uCityGain.value;
    e.dispose();
    expect(() => e.setUsers([{ lat: 0, lon: 90, count: 5e6 }])).not.toThrow();
    expect(() => e.setUsers([])).not.toThrow();
    expect(u.uUserCount.value).toBe(1);
    expect(u.uCityGain.value).toBe(g);
    close(slot(u, 0)[2], 1, 1e-6);
  });

  it('config users.radiusDeg varsayilani degistirmek createEarth hatasi vermez ve uniform sayilari etkilemez', async () => {
    const e = mkEarth({ radiusDeg: 30, boostMax: 0 });
    await e.ready;
    e.setUsers([{ lat: 0, lon: 0, count: 9 }]);
    expect(uni(e).uUserCount.value).toBe(1);
    expect(e.config.users.radiusDeg).toBe(30);
    expect(e.config.users.boostMax).toBe(0);
  });
});

