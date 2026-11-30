// src/geo/lod.js: zoom -> ad kademesi agirliklari. Saf, WebGL yok. (Eski lodWeights/LOD [uzak, orta, yakin] 11-29'da kalkti: ad kademeleri NAME_LOD.)
// Beklenenler elle: smoothstep(t) = t*t*(3-2t); t=0.5 -> 0.5; t=0.25 -> 0.15625; t=0.75 -> 0.84375.
// Kademeler [sehir0 2.2-2.8, sehir1 2.6-3.2, sehir2 3.0-3.6, ulke 1.3-1.7] (zoom = kure yaricapi / kap yarim-yuksekligi).
import { describe, it, expect } from 'vitest';
import { nameLod, NAME_LOD } from '../src/geo/lod.js';

describe('nameLod', () => {
  it('uc zoom degeri: tam kurede hicbir kademe, en yakinda hepsi', () => {
    expect(nameLod(0.5)).toEqual([0, 0, 0, 0]);
    expect(nameLod(4)).toEqual([1, 1, 1, 1]);
  });
  it('gecis araligi ortasi 0.5, ceyrekleri smoothstep (ulke 1.3-1.7, sehir0 2.2-2.8)', () => {
    expect(nameLod(1.5)[3]).toBeCloseTo(0.5, 12);
    expect(nameLod(2.5)[0]).toBeCloseTo(0.5, 12);
    expect(nameLod(1.4)[3]).toBeCloseTo(0.15625, 12); // t = 0.25
    expect(nameLod(1.6)[3]).toBeCloseTo(0.84375, 12); // t = 0.75
  });
  it('araliklar arasinda: zoom 2.0 yalniz ulke tam; sehir kademeleri 0', () => {
    expect(nameLod(2.0)).toEqual([0, 0, 0, 1]);
  });
  it('aralik sinirlari: a ve altinda 0, b ve ustunde 1', () => {
    expect(nameLod(1.3)[3]).toBe(0);
    expect(nameLod(1.7)[3]).toBe(1);
    expect(nameLod(2.2)[0]).toBe(0);
    expect(nameLod(3.6)).toEqual([1, 1, 1, 1]);
  });
  it('zoom arttikca agirliklar azalmaz', () => {
    let prev = [0, 0, 0, 0];
    for (let z = 0.1; z <= 6; z += 0.05) {
      const w = nameLod(z);
      w.forEach((v, i) => { expect(v + 1e-12).toBeGreaterThanOrEqual(prev[i]); expect(v).toBeLessThanOrEqual(1); });
      prev = w;
    }
  });
  it('yapilandirilabilir araliklar', () => {
    expect(nameLod(2, [[1, 3]])).toEqual([0.5]);
    expect(nameLod(0.9, [[1, 3], [2, 4]])).toEqual([0, 0]);
  });
  it('a === b: ani basamak, bolme hatasi yok', () => {
    expect(nameLod(1.99, [[2, 2]])).toEqual([0]);
    expect(nameLod(2.01, [[2, 2]])).toEqual([1]);
    expect(nameLod(2, [[2, 2]])).toEqual([0]); // tam esikte henuz acik degil
  });
  it('uc ve gecersiz degerler: NaN / undefined -> hepsi 0, +-Infinity', () => {
    expect(nameLod(NaN)).toEqual([0, 0, 0, 0]);
    expect(nameLod(undefined)).toEqual([0, 0, 0, 0]);
    expect(nameLod(-Infinity)).toEqual([0, 0, 0, 0]);
    expect(nameLod(Infinity)).toEqual([1, 1, 1, 1]);
    expect(nameLod(-3)).toEqual([0, 0, 0, 0]);
  });
  it('bos aralik listesi bos dizi; varsayilan dort kademe', () => {
    expect(nameLod(2, [])).toEqual([]);
    expect(NAME_LOD).toHaveLength(4);
  });
});
