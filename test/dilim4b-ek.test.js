// Dilim 4b-ek testleri (DUZELT turu, yalniz test): bagimsiz denetcinin mutasyon bosluklari + yeni davranislar.
// Beklenen degerler ELLE hesaplandi (her testin yaninda); referans koddan turetilmedi.
// Davranis (kod turunda yazildi, yesil): normalizeUsers toplam Infinity -> net hata, lon |lon| <= 360 disi -> hata.
//   Lon araligi: markers.js / overlayMath.js latLon() lon icin aralik denetlemez (yalniz sonlu); brif geregi |lon| <= 360 kullanildi.
// Sabit: log10(1 + 1e7) = 7.0000000434294.
// Sahte WebGL/DOM: donanim yerine gecer (WebGLRenderer, TextureLoader, canvas); test edilen mantik gercektir.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { USERS_DEFAULTS, resolveUsers, userWeight, normalizeUsers, packUsers, globalGain } from '../src/users.js';
import { createEarth } from '../src/createEarth.js';
import { geoDisplayDir } from '../src/overlayMath.js';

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
const close = (a, b, eps = 1e-9) => expect(Math.abs(a - b), `${a} ~ ${b}`).toBeLessThan(eps);
const throwsTypeOrRange = (fn, msg) => {
  let err = null;
  try { fn(); } catch (e) { err = e; }
  expect(err, 'hata firlatmali').not.toBeNull();
  expect(err instanceof TypeError || err instanceof RangeError, `TypeError/RangeError bekleniyordu: ${err}`).toBe(true);
  if (msg) expect(String(err.message)).toMatch(msg);
};
const P = (lat, lon, count) => ({ lat, lon, count });

// ---------------------------------------------------------------- normalizeUsers: anahtar duyarliligi ve boylam
describe('normalizeUsers: lon anahtar duyarligi (4 ondalik) ve sarma', () => {
  it('(10, 20.0001) ile (10, 20) AYRI kalir (round(20.0001 * 1e4) = 200001 != 200000)', () => {
    const r = normalizeUsers([P(10, 20, 1), P(10, 20.0001, 2)], D);
    expect(r.points).toHaveLength(2);
    expect(r.total).toBe(3);
    expect(r.points.map((p) => p.count)).toEqual([2, 1]); // count'a gore azalan
  });
  it('(10, 20.00001) ile (10, 20) birlesir (round(20.00001 * 1e4) = round(200000.1) = 200000); count 1 + 2 = 3, ilk boylam kalir', () => {
    const r = normalizeUsers([P(10, 20, 1), P(10, 20.00001, 2)], D);
    expect(r.points).toHaveLength(1);
    expect(r.points[0].count).toBe(3);
    expect(r.points[0].lon).toBe(20);
    expect(r.total).toBe(3);
  });
  it('negatif boylam ayni kural: (10, -20) + (10, -20.00001) birlesir; (10, -20.0001) ayri', () => {
    expect(normalizeUsers([P(10, -20, 1), P(10, -20.00001, 2)], D).points).toHaveLength(1);
    expect(normalizeUsers([P(10, -20, 1), P(10, -20.0001, 2)], D).points).toHaveLength(2);
  });
  it('lon -180 -> 180 (aralik (-180, 180]); tek nokta', () => {
    const r = normalizeUsers([P(0, -180, 4)], D);
    expect(r.points).toEqual([{ lat: 0, lon: 180, count: 4 }]);
  });
  it('lon 180 ile -180 AYNI nokta: count 2 + 3 = 5, lon 180', () => {
    const r = normalizeUsers([P(0, 180, 2), P(0, -180, 3)], D);
    expect(r.points).toEqual([{ lat: 0, lon: 180, count: 5 }]);
    expect(r.total).toBe(5);
  });
  it('lon 180 kendisi 180 kalir; -179.9999 sarilmaz ve 180\'den ayri', () => {
    const r = normalizeUsers([P(0, 180, 1), P(0, -179.9999, 1)], D);
    expect(r.points).toHaveLength(2);
    expect(r.points.map((p) => p.lon).sort((a, b) => a - b)).toEqual([-179.9999, 180]);
  });
});

// ---------------------------------------------------------------- normalizeUsers: YENI davranislar (a) toplam tasmasi, (b) lon araligi
describe('normalizeUsers: toplam Infinity ve lon araligi (yeni sozlesme)', () => {
  it('(a) iki nokta 1.7e308 + 1.7e308 -> toplam Infinity: net hata, mesaj toplam|total', () => {
    throwsTypeOrRange(() => normalizeUsers([P(0, 0, 1.7e308), P(1, 1, 1.7e308)], D), /toplam|total/i);
  });
  it('(a) ayni nokta iki kez 1.7e308 (birlesince Infinity): net hata', () => {
    throwsTypeOrRange(() => normalizeUsers([P(0, 0, 1.7e308), P(0, 0, 1.7e308)], D), /toplam|total/i);
  });
  it('(a) tek nokta 1.7e308 sonlu toplam: hata yok, total 1.7e308, globalGain sonlu = 1 (saturation ustu; varsayilan gainMax 0, once 1.8)', () => {
    const r = normalizeUsers([P(0, 0, 1.7e308)], D);
    expect(r.total).toBe(1.7e308);
    expect(globalGain(r.total, D)).toBe(1);
  });
  it('(a) toplam sonlu kalirsa her sey eskisi gibi: 1e308 + 1e308 = 2e308 > Number.MAX_VALUE(1.797e308) -> hata; 1e308 + 7e307 = 1.7e308 gecer', () => {
    throwsTypeOrRange(() => normalizeUsers([P(0, 0, 1e308), P(5, 5, 1e308)], D), /toplam|total/i);
    expect(normalizeUsers([P(0, 0, 1e308), P(5, 5, 7e307)], D).total).toBe(1.7e308);
  });
  it('(b) lon 1e308 ve -1e308 sessizce sarilmaz: hata', () => {
    throwsTypeOrRange(() => normalizeUsers([P(0, 1e308, 1)], D));
    throwsTypeOrRange(() => normalizeUsers([P(0, -1e308, 1)], D));
  });
  it('(b) sinir: lon 360 ve -360 gecerli (-> 0); 360.0001, -360.0001, 540 hata', () => {
    // 360: ((360 + 180) % 360 + 360) % 360 - 180 = 180 - 180 = 0. -360: ((-180) % 360 + 360) % 360 - 180 = 180 - 180 = 0.
    expect(normalizeUsers([P(0, 360, 1)], D).points[0].lon).toBe(0);
    expect(normalizeUsers([P(0, -360, 1)], D).points[0].lon).toBe(0);
    throwsTypeOrRange(() => normalizeUsers([P(0, 360.0001, 1)], D));
    throwsTypeOrRange(() => normalizeUsers([P(0, -360.0001, 1)], D));
    throwsTypeOrRange(() => normalizeUsers([P(0, 540, 1)], D));
  });
  it('(b) araligin icinde sarma korunur: 270 -> -90, -270 -> 90, 190 -> -170', () => {
    const lons = [270, -270, 190].map((lon) => normalizeUsers([P(0, lon, 1)], D).points[0].lon);
    expect(lons).toEqual([-90, 90, -170]);
  });
  it('(b) listenin ortasindaki gecersiz lon butun cagriyi atar', () => {
    throwsTypeOrRange(() => normalizeUsers([P(1, 1, 1), P(0, 1e308, 1), P(2, 2, 1)], D));
  });
});

describe('normalizeUsers: giris dizi olmali (yinelenebilir nesne yetmez)', () => {
  it('gecerli noktali Set ve uretec (generator) TypeError; ayni noktalar dizi olarak kabul', () => {
    // Dizi kontrolu yoksa for-of Set ve uretec uzerinde gecerli noktalari sessizce kabul ederdi (toplam 3).
    const pts = [P(10, 20, 1), P(11, 21, 2)];
    throwsTypeOrRange(() => normalizeUsers(new Set(pts), D));
    function* gen() { yield* pts; }
    throwsTypeOrRange(() => normalizeUsers(gen(), D));
    expect(() => normalizeUsers(new Set(pts), D)).toThrow(TypeError);
    expect(normalizeUsers(pts, D).total).toBe(3);
  });
});

// ---------------------------------------------------------------- userWeight dogrudan
describe('userWeight(count, saturation) sinirlari', () => {
  it('saturation 1 gecersiz (sozlesme: saturation > 1; log10(2) paydasi kabul EDILMEZ): RangeError', () => {
    expect(() => userWeight(1, 1)).toThrow(RangeError);
    expect(() => userWeight(0, 1)).toThrow(RangeError);
    throwsTypeOrRange(() => userWeight(5, 1));
  });
  it('saturation 1.0001: gecerli. userWeight(1, 1.0001) = log10(2) / log10(2.0001) = 0.30102999566 / 0.30105170971 = 0.99992788', () => {
    // log10(2.0001) = log10(2) + log10(1.00005) = 0.30102999566 + 0.0000217140 = 0.3010517097 (ln(1.00005) = 4.99988e-5; / ln10).
    // oran = 1 - 2.17140e-5 / 0.3010517097 = 1 - 7.2124e-5.
    close(userWeight(1, 1.0001), 0.99992788, 2e-7);
  });
  it('saturation 0, negatif, NaN, Infinity: hata (TypeError/RangeError)', () => {
    throwsTypeOrRange(() => userWeight(1, 0));
    throwsTypeOrRange(() => userWeight(1, -5));
    throwsTypeOrRange(() => userWeight(1, 0.5));
    throwsTypeOrRange(() => userWeight(1, NaN));
    throwsTypeOrRange(() => userWeight(1, Infinity));
    expect(() => userWeight(1, '10')).toThrow(TypeError);
  });
  it('saturation 2 (en kucuk sade deger): userWeight(1, 2) = log10(2) / log10(3) = 0.30102999566 / 0.47712125472 = 0.63092975', () => {
    close(userWeight(1, 2), 0.63092975, 1e-8);
  });
  it('clamp alt sinir: count 0 tam 0; ustte 1 (saturation 1.5, count 1e6)', () => {
    expect(userWeight(0, 1.5)).toBe(0);
    expect(userWeight(1e6, 1.5)).toBe(1);
  });
});

// ---------------------------------------------------------------- packUsers: maxPoints'ten fazla nokta
describe('packUsers: maxPoints siniri', () => {
  it('5 nokta, maxPoints 3: count 3, Float32Array uzunlugu 12, ilk 3 slot dogru, 4. nokta yazilmaz', () => {
    // (0,0) -> (0,0,1); (0,90) -> (1,0,0); (0,-90) -> (-1,0,0); 4. (90,0) -> (0,1,0) YAZILMAMALI; w = userWeight(99, 99) = 1 (saturation 99).
    const cfg = { ...D, maxPoints: 3, saturation: 99 };
    const pts = [P(0, 0, 99), P(0, 90, 99), P(0, -90, 99), P(90, 0, 99), P(45, 45, 99)];
    const r = packUsers(pts, cfg);
    expect(r.count).toBe(3);
    expect(r.data).toBeInstanceOf(Float32Array);
    expect(r.data.length).toBe(12);
    const exp = [[0, 0, 1, 1], [1, 0, 0, 1], [-1, 0, 0, 1]];
    exp.forEach((v, i) => v.forEach((c, j) => close(r.data[4 * i + j], c, 1e-6)));
    expect(Array.from(r.data).some((v, i) => i % 4 === 1 && Math.abs(v - 1) < 1e-6)).toBe(false); // (0,1,0) slotu yok
  });
  it('varsayilan maxPoints 64: 70 nokta -> count 64, uzunluk 256', () => {
    const pts = Array.from({ length: 70 }, (_, i) => P(0, i, 1));
    const r = packUsers(pts, D);
    expect(r.count).toBe(64);
    expect(r.data.length).toBe(256);
  });
  it('tam maxPoints nokta: count = maxPoints; maxPoints - 1 nokta: count maxPoints - 1 ve son slot 0', () => {
    const cfg = { ...D, maxPoints: 4 };
    expect(packUsers([P(0, 0, 1), P(0, 1, 1), P(0, 2, 1), P(0, 3, 1)], cfg).count).toBe(4);
    const r = packUsers([P(0, 0, 1), P(0, 1, 1), P(0, 2, 1)], cfg);
    expect(r.count).toBe(3);
    expect(Array.from(r.data.slice(12, 16)).every((v) => v === 0)).toBe(true);
  });
  it('project verilirse xyz ondan gecer (agirlik degismez)', () => {
    // project: (x, y, z) -> (2x, 3y, 5z) sabit; (0,0) -> (0,0,1) -> (0,0,5); w = userWeight(99, 99) = 1.
    const r = packUsers([P(0, 0, 99)], { ...D, saturation: 99 }, (v) => ({ x: 2 * v.x, y: 3 * v.y, z: 5 * v.z }));
    close(r.data[0], 0, 1e-6); close(r.data[1], 0, 1e-6); close(r.data[2], 5, 1e-6); close(r.data[3], 1, 1e-6);
  });
});

// ---------------------------------------------------------------- DUZELT-2: mutasyon bosluklari (anahtar, varsayilan cfg, hata sinifi, donmus varsayilan)
describe('normalizeUsers: birlesme anahtari (D102-D105)', () => {
  it('D105: anahtarda ayirici var: (0.0012, 0.3456) ile (0.0123, 0.0456) AYRI (ayiricisiz ikisi de "123456" olurdu)', () => {
    // lat: round(0.0012 * 1e4) = 12, lon: round(0.3456 * 1e4) = 3456 -> "12:3456". Ikincisi: 123 ve 456 -> "123:456".
    // Ayirici yoksa iki anahtar da "123456" -> tek nokta.
    const r = normalizeUsers([P(0.0012, 0.3456, 1), P(0.0123, 0.0456, 2)], D);
    expect(r.points).toHaveLength(2);
    expect(r.total).toBe(3);
  });
  it('D102/D104: lat round ile yuvarlanir: 1.00004 ve 1.00006 AYRI (10000.4 -> 10000, 10000.6 -> 10001)', () => {
    // floor / trunc: ikisi de 10000 -> birlesirdi. ceil: ikisi de 10001 -> birlesirdi.
    expect(normalizeUsers([P(1.00004, 5, 1), P(1.00006, 5, 1)], D).points).toHaveLength(2);
  });
  it('D102/D104: lat round ile yuvarlanir: 0.99996 (9999.6 -> 10000) ile 1 (10000) BIRLESIR (floor/trunc 9999 != 10000 ayirirdi)', () => {
    const r = normalizeUsers([P(1, 5, 2), P(0.99996, 5, 3)], D);
    expect(r.points).toHaveLength(1);
    expect(r.points[0].count).toBe(5);
    expect(r.points[0].lat).toBe(1); // ilk gorulen lat kalir
  });
  it('D102/D104: negatif lat: -1.00004 ve -1.00006 AYRI (-10000.4 -> -10000, -10000.6 -> -10001); trunc ikisini de -10000 yapardi', () => {
    expect(normalizeUsers([P(-1.00004, 5, 1), P(-1.00006, 5, 1)], D).points).toHaveLength(2);
  });
  it('D102/D104: negatif lat: -0.99996 (-9999.6 -> -10000) ile -1 BIRLESIR (trunc -9999 ayirirdi)', () => {
    const r = normalizeUsers([P(-1, 5, 2), P(-0.99996, 5, 3)], D);
    expect(r.points).toHaveLength(1);
    expect(r.points[0].count).toBe(5);
  });
  it('lat 4 ondalik duyarli (lon testine paralel): (20, 10) ile (20.0001, 10) AYRI; (20.00001, 10) BIRLESIR', () => {
    expect(normalizeUsers([P(20, 10, 1), P(20.0001, 10, 1)], D).points).toHaveLength(2);
    const r = normalizeUsers([P(20, 10, 1), P(20.00001, 10, 2)], D);
    expect(r.points).toHaveLength(1);
    expect(r.points[0].count).toBe(3);
  });
  it('lon round: (5, 1.00004) ile (5, 1.00006) AYRI; (5, 1) ile (5, 0.99996) BIRLESIR', () => {
    expect(normalizeUsers([P(5, 1.00004, 1), P(5, 1.00006, 1)], D).points).toHaveLength(2);
    expect(normalizeUsers([P(5, 1, 1), P(5, 0.99996, 1)], D).points).toHaveLength(1);
  });
});

describe('normalizeUsers: cfg verilmezse varsayilan maxPoints = 64 (D129)', () => {
  it('65 ayri nokta, cfg yok: 64 nokta (en kucuk count kesilir); total kesilen dahil 1 + 2 + ... + 65 = 2145', () => {
    const pts = Array.from({ length: 65 }, (_, i) => P(i - 32, 10, i + 1)); // lat -32..32, count 1..65
    const r = normalizeUsers(pts);
    expect(r.points).toHaveLength(64);
    expect(r.points[0].count).toBe(65);
    expect(r.points[63].count).toBe(2); // count 1 kesildi
    expect(r.total).toBe(2145);
  });
  it('64 nokta cfg yok: hepsi kalir; 65. varsayilanla kesilir (cfg {maxPoints: 70} ise kesilmez)', () => {
    const pts = Array.from({ length: 65 }, (_, i) => P(i - 32, 10, i + 1));
    expect(normalizeUsers(pts.slice(0, 64)).points).toHaveLength(64);
    expect(normalizeUsers(pts, { ...D, maxPoints: 70 }).points).toHaveLength(65);
  });
});

describe('resolveUsers / USERS_DEFAULTS: yeni nesne, donmus varsayilan (D06, D23)', () => {
  it('D23: her cagri yeni nesne; USERS_DEFAULTS ile ayni referans degil; degistirmek sizdirmaz', () => {
    const a = resolveUsers();
    const b = resolveUsers();
    expect(a).not.toBe(b);
    expect(a).not.toBe(D);
    expect(resolveUsers(null)).not.toBe(D);
    expect(resolveUsers({})).not.toBe(D);
    a.gainMax = 99;
    a.maxPoints = 3;
    expect(b.gainMax).toBe(0);
    expect(resolveUsers().gainMax).toBe(0);
    expect(resolveUsers().maxPoints).toBe(64);
    expect(D.gainMax).toBe(0);
    expect(D.maxPoints).toBe(64);
  });
  it('D23: verilen cfg nesnesi donmez, degismez ve ayni referans donmez', () => {
    const cfg = { gainMax: 0.5 };
    const r = resolveUsers(cfg);
    expect(r).not.toBe(cfg);
    expect(Object.keys(cfg)).toEqual(['gainMax']);
    expect(cfg.gainMax).toBe(0.5);
    r.gainMax = 7;
    expect(cfg.gainMax).toBe(0.5);
    expect(Object.keys(r).sort()).toEqual(['boostMax', 'brightFraction', 'dotCurve', 'gainMax', 'maxDots', 'maxPoints', 'radiusDeg', 'saturation', 'seed']);
  });
  it('D06: USERS_DEFAULTS donmus; yazma, ekleme, silme TypeError (ESM strict) ve deger degismez', () => {
    expect(Object.isFrozen(D)).toBe(true);
    expect(() => { D.gainMax = 5; }).toThrow(TypeError);
    expect(() => { D.extra = 1; }).toThrow(TypeError);
    expect(() => { delete D.saturation; }).toThrow(TypeError);
    expect(D).toEqual({ gainMax: 0, saturation: 1e7, radiusDeg: 2.5, boostMax: 1.0, maxPoints: 64, maxDots: 2000, dotCurve: 2, brightFraction: 0.2, seed: 1 });
    expect(Object.keys(D)).toHaveLength(9);
  });
});

describe('resolveUsers: sonlu olmayan sayi RangeError, alan adi mesajda (D28, D35)', () => {
  it('D28: saturation Infinity RangeError (Infinity > 1 gecerdi); mesaj users.saturation', () => {
    expect(() => resolveUsers({ saturation: Infinity })).toThrow(RangeError);
    expect(() => resolveUsers({ saturation: Infinity })).toThrow(/users\.saturation/);
  });
  it('D35: boostMax Infinity RangeError (Infinity >= 0 gecerdi); mesaj users.boostMax', () => {
    expect(() => resolveUsers({ boostMax: Infinity })).toThrow(RangeError);
    expect(() => resolveUsers({ boostMax: Infinity })).toThrow(/users\.boostMax/);
  });
  it('gainMax Infinity RangeError; -Infinity de her alanda RangeError; radiusDeg ve maxPoints Infinity RangeError', () => {
    expect(() => resolveUsers({ gainMax: Infinity })).toThrow(/users\.gainMax/);
    for (const k of ['gainMax', 'saturation', 'radiusDeg', 'boostMax', 'maxPoints']) {
      expect(() => resolveUsers({ [k]: Infinity }), `${k} +Inf`).toThrow(RangeError);
      expect(() => resolveUsers({ [k]: -Infinity }), `${k} -Inf`).toThrow(RangeError);
    }
  });
});

describe('hata sinifi eslemesi (README: TypeError = tur, RangeError = deger/aralik) (D12, D42, D43, D58, D119)', () => {
  const cls = (fn) => { try { fn(); } catch (e) { return e.constructor; } return null; };
  it('resolveUsers: nesne degil / sayi degil / NaN -> TypeError; aralik disi ve Infinity -> RangeError', () => {
    expect(cls(() => resolveUsers(5))).toBe(TypeError);
    expect(cls(() => resolveUsers([]))).toBe(TypeError);
    expect(cls(() => resolveUsers({ gainMax: '1' }))).toBe(TypeError);
    expect(cls(() => resolveUsers({ radiusDeg: NaN }))).toBe(TypeError);
    expect(cls(() => resolveUsers({ gainMax: -1 }))).toBe(RangeError);
    expect(cls(() => resolveUsers({ saturation: 1 }))).toBe(RangeError);
    expect(cls(() => resolveUsers({ radiusDeg: 31 }))).toBe(RangeError);
    expect(cls(() => resolveUsers({ boostMax: -0.5 }))).toBe(RangeError);
    expect(cls(() => resolveUsers({ maxPoints: 2.5 }))).toBe(RangeError);
    expect(cls(() => resolveUsers({ maxPoints: 65 }))).toBe(RangeError);
  });
  it('normalizeUsers: dizi degil, nokta nesne degil, alan sayi degil/NaN -> TypeError', () => {
    expect(cls(() => normalizeUsers(null, D))).toBe(TypeError);
    expect(cls(() => normalizeUsers({ length: 1 }, D))).toBe(TypeError);
    expect(cls(() => normalizeUsers([null], D))).toBe(TypeError);
    expect(cls(() => normalizeUsers([5], D))).toBe(TypeError);
    expect(cls(() => normalizeUsers([[1, 2, 3]], D))).toBe(TypeError);
    expect(cls(() => normalizeUsers([P('1', 2, 3)], D))).toBe(TypeError);
    expect(cls(() => normalizeUsers([P(1, '2', 3)], D))).toBe(TypeError);
    expect(cls(() => normalizeUsers([P(1, 2, '3')], D))).toBe(TypeError);
    expect(cls(() => normalizeUsers([P(1, 2, NaN)], D))).toBe(TypeError);
    expect(cls(() => normalizeUsers([{ lat: 1, lon: 2 }], D))).toBe(TypeError); // count yok
  });
  it('normalizeUsers: Infinity, aralik disi lat/lon, negatif count -> RangeError', () => {
    expect(cls(() => normalizeUsers([P(Infinity, 0, 1)], D))).toBe(RangeError);
    expect(cls(() => normalizeUsers([P(0, -Infinity, 1)], D))).toBe(RangeError);
    expect(cls(() => normalizeUsers([P(0, 0, Infinity)], D))).toBe(RangeError);
    expect(cls(() => normalizeUsers([P(90.0001, 0, 1)], D))).toBe(RangeError);
    expect(cls(() => normalizeUsers([P(-90.0001, 0, 1)], D))).toBe(RangeError);
    expect(cls(() => normalizeUsers([P(0, 360.0001, 1)], D))).toBe(RangeError);
    expect(cls(() => normalizeUsers([P(0, 0, -1)], D))).toBe(RangeError);
  });
  it('D119: toplam tasmasi RangeError (TypeError DEGIL), mesajda total', () => {
    const f = () => normalizeUsers([P(0, 0, 1.7e308), P(1, 1, 1.7e308)], D);
    expect(f).toThrow(RangeError);
    expect(cls(f)).toBe(RangeError);
    expect(f).toThrow(/total/);
  });
  it('userWeight: sayi degil/NaN -> TypeError; negatif / Infinity count, saturation <= 1 / Infinity -> RangeError', () => {
    expect(cls(() => userWeight('1', 10))).toBe(TypeError);
    expect(cls(() => userWeight(1, '10'))).toBe(TypeError);
    expect(cls(() => userWeight(NaN, 10))).toBe(TypeError);
    expect(cls(() => userWeight(1, NaN))).toBe(TypeError);
    expect(cls(() => userWeight(-1, 10))).toBe(RangeError);
    expect(cls(() => userWeight(Infinity, 10))).toBe(RangeError);
    expect(cls(() => userWeight(1, 1))).toBe(RangeError);
    expect(cls(() => userWeight(1, Infinity))).toBe(RangeError);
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
const flat = (u) => typeof u.uUsers.value[0] === 'number';
const slot = (u, i) => {
  const v = u.uUsers.value;
  if (flat(u)) return [v[4 * i], v[4 * i + 1], v[4 * i + 2], v[4 * i + 3]];
  return [v[i].x, v[i].y, v[i].z, v[i].w];
};

describe('createEarth 4b-ek (sahte WebGL)', () => {
  afterEach(() => {
    while (made.length) made.pop().dispose();
    vi.unstubAllGlobals();
    delete globalThis.__mkCanvas;
  });

  // ---- 1) geoScale != 1: slot = goruntu yonu
  it('geoScale 0.6, merkez (0,0) tilt 0: slotlar goruntu yonu. Merkezden t aci -> 0.6 t aci (ayni azimut)', async () => {
    // Cerceve c = +Z (R = I). Slot = geoRemap(n, c, 1 / 0.6): aci t -> t / (1 / 0.6) = 0.6 t.
    // (0, 30): t 30 -> 18 derece dogu: (sin18, 0, cos18) = (0.30901699, 0, 0.95105652).
    // (40, 0): t 40 -> 24 derece kuzey: (0, sin24, cos24) = (0, 0.40673664, 0.91354546).
    // (0, -60): t 60 -> 36 derece bati: (-sin36, 0, cos36) = (-0.58778525, 0, 0.80901699).
    // Sira count'a gore azalan: 300, 200, 100.
    const e = mkEarth({ geoScale: 0.6, center: { lat: 0, lon: 0 }, tilt: 0 });
    await e.ready;
    e.setUsers([P(0, 30, 300), P(40, 0, 200), P(0, -60, 100)]);
    const u = uni(e);
    expect(u.uUserCount.value).toBe(3);
    const want = [[0.30901699, 0, 0.95105652], [0, 0.40673664, 0.91354546], [-0.58778525, 0, 0.80901699]];
    want.forEach((v, i) => v.forEach((c, j) => close(slot(u, i)[j], c, 1e-6)));
  });

  it('geoScale 0.6, merkez (0, 90): cerceve c = +X. (0, 120) 30 derece -> 18 derece; merkezin kendisi yerinde kalir', async () => {
    // R = Ry(-90 derece) = [0,0,-1, 0,1,0, 1,0,0] -> c = satir 3 = (1, 0, 0). n(0,120) = (sin120, 0, cos120) = (0.8660, 0, -0.5);
    // d = 0.8660 -> t = 30; p = n - c d = (0, 0, -0.5) -> birim (0, 0, -1); a = 18: (cos18, 0, -sin18) = (0.95105652, 0, -0.30901699).
    // (0, 90) = c -> pl < 1e-9 -> (1, 0, 0).
    const e = mkEarth({ geoScale: 0.6, center: { lat: 0, lon: 90 }, tilt: 0 });
    await e.ready;
    e.setUsers([P(0, 120, 20), P(0, 90, 10)]);
    const u = uni(e);
    [0.95105652, 0, -0.30901699].forEach((c, j) => close(slot(u, 0)[j], c, 1e-6));
    [1, 0, 0].forEach((c, j) => close(slot(u, 1)[j], c, 1e-6));
  });

  it('geoScale 0.6: slot = geoDisplayDir(lat, lon, c, 0.6) ile ayni (isaretci cercevesi); geoScale 1 -> ham yon', async () => {
    const c = { x: 0, y: 0, z: 1 };
    const e = mkEarth({ geoScale: 0.6, center: { lat: 0, lon: 0 }, tilt: 0 });
    await e.ready;
    e.setUsers([P(25, 35, 5)]);
    const g = geoDisplayDir(25, 35, c, 0.6);
    [g.x, g.y, g.z].forEach((v, j) => close(slot(uni(e), 0)[j], v, 1e-6));
    // ham yon (geoScale 1): (cos25 sin35, sin25, cos25 cos35) = (0.5198, 0.4226, 0.7424) ile FARKLI olmali.
    expect(Math.abs(slot(uni(e), 0)[1] - Math.sin(25 * Math.PI / 180))).toBeGreaterThan(0.05);
    // geoScale 1: ham yon
    const e1 = mkEarth({ geoScale: 1, center: { lat: 0, lon: 0 }, tilt: 0 });
    await e1.ready;
    e1.setUsers([P(25, 35, 5)]);
    close(slot(uni(e1), 0)[1], 0.42261826, 1e-6); // sin25
  });

  // ---- 6) setUsers sonrasi render
  it('setUsers (ready sonrasi) tam bir kare cizer; gecersiz giris, dispose sonrasi ve ready oncesi cizmez', async () => {
    const e = mkEarth();
    const spy = vi.spyOn(e.renderer, 'render');
    e.setUsers([P(0, 0, 9)]); // ready ONCESI: kare yok
    expect(spy.mock.calls.length).toBe(0);
    await e.ready;
    const n0 = spy.mock.calls.length;
    e.setUsers([P(0, 90, 9)]);
    expect(spy.mock.calls.length).toBe(n0 + 1);
    e.setUsers([]);
    expect(spy.mock.calls.length).toBe(n0 + 2);
    expect(() => e.setUsers([P(91, 0, 1)])).toThrow();
    expect(spy.mock.calls.length).toBe(n0 + 2); // atomik: hata kare cizmez
    e.dispose();
    e.setUsers([P(0, 0, 9)]);
    expect(spy.mock.calls.length).toBe(n0 + 2);
  });

  // ---- 7) uniform baslangic degerleri
  it('varsayilan: uBoostMax 1, uUserInvR2 = 1 / (2.5 * pi / 180)^2 = 525.249, uUserCos = cos(7.5 derece) = 0.99144486', async () => {
    // rad = 2.5 * pi / 180 = 0.0436332313; rad^2 = 0.00190385; 1 / rad^2 = 32400 / (6.25 pi^2) = 32400 / 61.6850275 = 525.2490.
    // 3 yaricap = 7.5 derece: cos = 0.9914448614.
    const e = mkEarth();
    await e.ready;
    const u = uni(e);
    expect(u.uBoostMax.value).toBe(1);
    close(u.uUserInvR2.value, 525.249, 0.01);
    close(u.uUserCos.value, 0.9914448614, 1e-7);
  });
  it('users {radiusDeg: 5, boostMax: 0.4}: InvR2 = 525.249 / 4 = 131.3123; cos(15 derece) = 0.96592583; uBoostMax 0.4', async () => {
    const e = mkEarth({ users: { radiusDeg: 5, boostMax: 0.4 } });
    await e.ready;
    const u = uni(e);
    expect(u.uBoostMax.value).toBe(0.4);
    close(u.uUserInvR2.value, 131.3123, 0.005);
    close(u.uUserCos.value, 0.9659258263, 1e-7);
  });
  it('users {radiusDeg: 1}: InvR2 = 525.249 * 6.25 = 3282.806; cos(3 derece) = 0.99862953', async () => {
    const e = mkEarth({ users: { radiusDeg: 1 } });
    await e.ready;
    const u = uni(e);
    close(u.uUserInvR2.value, 3282.806, 0.05);
    close(u.uUserCos.value, 0.9986295348, 1e-7);
  });
  it('users {radiusDeg: 30, boostMax: 0}: InvR2 = 525.249 / 144 = 3.64757; cos(90 derece) = 0 (1e-12); uBoostMax tam 0', async () => {
    const e = mkEarth({ users: { radiusDeg: 30, boostMax: 0 } });
    await e.ready;
    const u = uni(e);
    expect(u.uBoostMax.value).toBe(0);
    close(u.uUserInvR2.value, 3.64757, 1e-4);
    close(u.uUserCos.value, 0, 1e-12);
  });
  it('setUsers uBoostMax, uUserInvR2, uUserCos degerlerini DEGISTIRMEZ (yalniz slot, sayac, kazanc)', async () => {
    const e = mkEarth({ users: { radiusDeg: 5, boostMax: 0.4 } });
    await e.ready;
    const u = uni(e);
    const before = [u.uBoostMax.value, u.uUserInvR2.value, u.uUserCos.value];
    e.setUsers([P(0, 0, 9)]);
    expect([u.uBoostMax.value, u.uUserInvR2.value, u.uUserCos.value]).toEqual(before);
  });

  it('config: users.saturation / boostMax Infinity renderer olusmadan RangeError (mesajda alan adi)', () => {
    expect(() => mkEarth({ users: { saturation: Infinity } })).toThrow(/users\.saturation/);
    expect(() => mkEarth({ users: { boostMax: Infinity } })).toThrow(RangeError);
    expect(made).toHaveLength(0);
  });

  // ---- E09: 64. slot (indeks 63)
  it('E09: 64 nokta -> uUserCount 64 ve SON slot (63) dolu: lon 155, lat 0, count 101 -> (sin155, 0, cos155), w = log10(102) / log10(1e7 + 1)', async () => {
    // Noktalar (0, 5 i - 160), count 164 - i (i = 0..63): count azalan -> girdi sirasi korunur; slot 63 = i 63.
    // lon 155: sin155 = 0.42261826, cos155 = -0.90630779. count 101: log10(102) = 2.00860017; / 7.0000000434 = 0.28694288.
    const e = mkEarth();
    await e.ready;
    const pts = Array.from({ length: 64 }, (_, i) => P(0, 5 * i - 160, 164 - i));
    e.setUsers(pts);
    const u = uni(e);
    expect(u.uUsers.value.length).toBe(64);
    expect(u.uUserCount.value).toBe(64);
    const s = slot(u, 63);
    close(s[0], 0.42261826, 1e-6);
    close(s[1], 0, 1e-9);
    close(s[2], -0.90630779, 1e-6);
    close(s[3], 0.28694288, 1e-6);
    // ilk slot: lon -160, count 164: w = log10(165) / 7.0000000434 = 2.21748394 / 7.0000000434 = 0.31678342
    close(slot(u, 0)[3], 0.31678342, 1e-6);
  });
  it('E09: 65 nokta -> 64. slot en kucuk 2. count (count 1 kesilir); sonra 1 nokta -> slot 1..63 sifirlanir', async () => {
    const e = mkEarth();
    await e.ready;
    // count 1..65, lon = 5 (k - 1) - 160 icin count k: k = 65 -> lon 160; sirali azalan: slot j = count 65 - j; slot 63 = count 2.
    const pts = Array.from({ length: 65 }, (_, i) => P(0, (i % 64) * 5 - 160, 65 - i)).slice(0, 65);
    pts[64] = P(30, 0, 1); // 65. nokta ayri konum, count 1 -> kesilir
    e.setUsers(pts);
    const u = uni(e);
    expect(u.uUserCount.value).toBe(64);
    // slot 63: count 2 (i = 63): lon 155; w = log10(3) / 7.0000000434 = 0.47712125 / 7.0000000434 = 0.06816018
    close(slot(u, 63)[3], 0.06816018, 1e-6);
    close(slot(u, 63)[0], 0.42261826, 1e-6);
    e.setUsers([P(0, 0, 9)]);
    expect(u.uUserCount.value).toBe(1);
    for (let i = 1; i < 64; i++) expect(slot(u, i), `slot ${i}`).toEqual([0, 0, 0, 0]);
    expect(slot(u, 0)[2]).toBeCloseTo(1, 6);
  });

  // ---- yeni davranislar: createEarth uzerinden atomiklik
  it('setUsers toplam tasmasi ve lon 1e308: hata atar, uniform ve getUsers onceki durumda kalir; uCityGain sonlu', async () => {
    const e = mkEarth();
    await e.ready;
    e.setUsers([P(0, 0, 9)]);
    const u = uni(e);
    const before = { n: u.uUserCount.value, g: u.uCityGain.value, s: slot(u, 0), st: e.getUsers() };
    for (const bad of [[P(0, 0, 1.7e308), P(1, 1, 1.7e308)], [P(0, 1e308, 1)]]) {
      throwsTypeOrRange(() => e.setUsers(bad));
      expect(u.uUserCount.value).toBe(before.n);
      expect(u.uCityGain.value).toBe(before.g);
      expect(Number.isFinite(u.uCityGain.value)).toBe(true);
      expect(slot(u, 0)).toEqual(before.s);
      expect(e.getUsers()).toEqual(before.st);
    }
  });
});
