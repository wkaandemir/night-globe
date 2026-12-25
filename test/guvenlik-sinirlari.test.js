// Dis veriden gelen sayi ve boyut sinirlari: kucuk/bozuk girdi sekmeyi dondurmamali, buyuk bellek ayirtmamali.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildUserMask } from '../src/users.js';
import { decodeAreas, decodeMap, splitEdges } from '../src/geo/datamap.js';
import { parseCountries } from '../src/geo/labels.js';

const vi = (v) => { const o = []; do { const c = v % 128; v = Math.floor(v / 128); o.push(v ? c | 128 : c); } while (v); return o; };
const zz = (v) => vi(v < 0 ? -2 * v - 1 : 2 * v);
const kara = (S, pts, tris = [0, 1, 1]) => {
  let x = 0, y = 0;
  const p = pts.flatMap(([a, b]) => { const r = [...zz(a - x), ...zz(b - y)]; x = a; y = b; return r; });
  return new Uint8Array([78, 71, 80, 49, ...vi(S), 1, ...vi(pts.length), ...vi(tris.length / 3), ...p, ...tris.flatMap(zz)]);
};

describe('buildUserMask: is siniri', () => {
  it('dev count: 2000 nokta kisa surede biter, sinirdan sonraki noktalar da yanar', () => {
    const pts = Array.from({ length: 2000 }, () => ({ lat: 0, lon: 0, count: 1e300 }));
    pts.push({ lat: 60, lon: 100, count: 1e300 });
    const calls = Math.exp;
    let n = 0;
    Math.exp = (v) => { n++; return calls(v); };
    let m;
    try { m = buildUserMask(pts); } finally { Math.exp = calls; }
    expect(n).toBeLessThan(8e7); // sinirsiz: ~1e9
    expect(m.data.every((v) => v >= 0 && v <= 255)).toBe(true);
  }, 30000);
  it('sinir asilinca kalan nokta yalniz kendi hucresini aydinlatir', () => {
    // sigma kucuk: ilk noktalar (kutup) siniri doldurur, son nokta ekvatorda tek basina
    const pts = Array.from({ length: 3000 }, () => ({ lat: 89, lon: 0, count: 1e9 }));
    const at = (m, lat, lon) => m.data[Math.floor(((lat + 90) / 180) * 512) * 1024 + Math.floor(((lon + 180) / 360) * 1024)];
    const last = { lat: 0.1, lon: 0.1, count: 1000 };
    const solo = buildUserMask([last]), full = buildUserMask([...pts, last]);
    expect(at(solo, 0.1, 0.1)).toBe(255);
    expect(at(full, 0.1, 0.1)).toBe(255);
    expect(at(solo, 1.5, 0.1)).toBeGreaterThan(0);
    expect(at(full, 1.5, 0.1)).toBe(0);
  }, 30000);
});

describe('decodeAreas / decodeMap / splitEdges: aralik ve sayac siniri', () => {
  it('sinirdaki koordinat gecer, disindaki RangeError', () => {
    expect(decodeAreas(kara(1, [[-180, -90], [180, 90], [0, 0]])).kinds[0].lat[1]).toBe(90);
    expect(() => decodeAreas(kara(1, [[181, 0], [0, 0], [1, 1]]))).toThrow(/aralik/);
    expect(() => decodeAreas(kara(1, [[0, -91], [0, 0], [1, 1]]))).toThrow(/aralik/);
    expect(() => decodeAreas(kara(1, [[0, 0], [4096, 0], [0, 4096]]))).toThrow(/aralik/);
  });
  it('sayac dosyadan buyukse bellek ayirmadan RangeError; 5 turden fazlasi reddedilir', () => {
    expect(() => decodeAreas(new Uint8Array([78, 71, 80, 49, 100, 1, ...vi(16e6), 0]))).toThrow(/sayac/);
    expect(() => decodeAreas(new Uint8Array([78, 71, 80, 49, 100, 1, 0, ...vi(16e6)]))).toThrow(/sayac/);
    expect(() => decodeAreas(new Uint8Array([78, 71, 80, 49, 100, 6, ...Array(12).fill(0)]))).toThrow(/baslik/);
    expect(() => decodeMap(new Uint8Array([78, 71, 66, 50, 100, 1, ...vi(16e6)]))).toThrow(/sayac/);
    expect(() => decodeMap(new Uint8Array([78, 71, 66, 50, 100, 1, 1, ...vi(16e6), 0, 0, 0, 0]))).toThrow(/cizgi/);
  });
  it('decodeMap: en kisa cizgi (2 nokta) gecer, aralik disi RangeError', () => {
    expect(decodeMap(new Uint8Array([78, 71, 66, 50, 1, 1, 1, 2, 0, 0, 2, 2])).lon).toHaveLength(2);
    expect(() => decodeMap(new Uint8Array([78, 71, 66, 50, 1, 1, 1, 2, ...zz(500), 0, 0, 0]))).toThrow(/aralik/);
  });
  it('splitEdges: gecerli aralikta ama cok sayida dev ucgen RangeError', () => {
    const idx = Array.from({ length: 3000 }, (_, i) => i % 3);
    expect(() => splitEdges({ lon: [-180, 180, 0], lat: [-90, -90, 90], idx }, 2)).toThrow(/ucgen siniri/);
  });
  it('gercek kara.bin sinirin altinda', () => {
    const d = decodeAreas(readFileSync(new URL('../public/geo/kara.bin', import.meta.url)));
    for (const k of d.kinds) expect(splitEdges(k).idx.length).toBeLessThan(0.5 * 1.5e6);
  });
});

describe('parseCountries: izgara siniri', () => {
  const j = (w, h) => ({ v: 1, n: [], la: [], lo: [], grid: 1, w, h, rle: [0, w * h] });
  it('buyuk ya da tamsayi olmayan w/h RangeError; 2880 x 1440 gecer', () => {
    expect(() => parseCountries(j(1e4, 1e4))).toThrow(/bozuk ulke dosyasi/);
    expect(() => parseCountries(j(2.5, 2))).toThrow(/bozuk ulke dosyasi/);
    expect(parseCountries(j(2880, 1440)).idx).toHaveLength(4147200);
  });
});
