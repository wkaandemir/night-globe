// src/geo/labels.js: aday sehirler + gorunum -> en cok N etiket. Saf, DOM yok. Test koddan ONCE yazildi.
// Kutu modeli (elle): nokta (x,y); kutu x0 = x + 6, x1 = x0 + ad.length * 7, y0 = y - 7, y1 = y + 7 (yazi yukseklik 14).
// Ornek: 4 harfli ad, x=100 -> [106, 134]. Kenar teget (x1 == diger x0) carpisma sayilmaz.
import { describe, it, expect } from 'vitest';
import { pickLabels } from '../src/geo/labels.js';

const city = (name, t, p, x, y, f = 1) => ({ name, t, p, x, y, f });
// project: aday nesnesinin x,y,f alanlarini dondurur (test icin; gercekte lat/lon -> ekran).
const view = (extra = {}) => ({ project: (c) => ({ x: c.x, y: c.y, f: c.f }), lod: [1, 1, 1], vw: 1000, vh: 800, ...extra });
const names = (r) => r.map((l) => l.name);

describe('pickLabels', () => {
  it('ekran kenari: ad kutusu tasan etiket elenir (Gaziante... kesilmesin)', () => {
    // 'Gaziantep' 9 harf: x=950 -> [956, 1019] > vw 1000; x=900 -> [906, 969] sigar; y=3 -> ust 3-7 < 0
    const c = [city('Gaziantep', 0, 5, 950, 100), city('Sigan', 0, 4, 900, 300), city('Ust', 0, 3, 100, 3)];
    expect(names(pickLabels(c, view()))).toEqual(['Sigan']);
  });
  it('bos aday listesi: bos sonuc', () => {
    expect(pickLabels([], view())).toEqual([]);
  });
  it('arka yuz: f <= 0 ve ufuk payi altinda elenir; on yuz kalir', () => {
    const c = [city('Arka', 0, 5, 100, 100, -0.5), city('Ufuk', 0, 5, 300, 300, 0.05), city('On', 0, 5, 500, 500, 1)];
    expect(names(pickLabels(c, view()))).toEqual(['On']);
  });
  it('kademe esigi: lod agirligi 0 olan kademe elenir', () => {
    const c = [city('Buyuk', 0, 9, 100, 100), city('Orta', 1, 8, 300, 100), city('Kucuk', 2, 7, 500, 100)];
    expect(names(pickLabels(c, view({ lod: [1, 0, 0] })))).toEqual(['Buyuk']);
    expect(names(pickLabels(c, view({ lod: [1, 1, 0] }))).sort()).toEqual(['Buyuk', 'Orta']);
  });
  it('alfa = kademe agirligi (f = 1 iken)', () => {
    const r = pickLabels([city('Orta', 1, 8, 100, 100)], view({ lod: [1, 0.5, 0] }));
    expect(r[0].a).toBeCloseTo(0.5, 12);
    expect(pickLabels([city('Buyuk', 0, 8, 100, 100)], view())[0].a).toBeCloseTo(1, 12);
  });
  it('cakisma: yuksek oncelik kazanir, dusuk elenir (girdi sirasindan bagimsiz)', () => {
    const a = city('Dusuk', 0, 1, 100, 100), b = city('Yuksek', 0, 9, 100, 100);
    expect(names(pickLabels([a, b], view()))).toEqual(['Yuksek']);
    expect(names(pickLabels([b, a], view()))).toEqual(['Yuksek']);
  });
  it('ulke adi kutusu noktaya ortali (sehir kutusu noktanin 6 px sagi)', () => {
    // 'ABCDEFGH' x=100, ulke: [72,128]; 'AB' x=60 sehir: [66,80] -> ic ice, dusuk oncelikli elenir. Ayni ad sehir olsaydi [106,162]: ikisi de kalir.
    const v = view({ lod: [1, 1, 1, 1] });
    const ulke = { ...city('ABCDEFGH', 3, 9, 100, 100), kind: 'country' };
    expect(names(pickLabels([ulke, city('AB', 0, 8, 60, 100)], v))).toEqual(['ABCDEFGH']);
    expect(names(pickLabels([city('ABCDEFGH', 0, 9, 100, 100), city('AB', 0, 8, 60, 100)], v))).toEqual(['ABCDEFGH', 'AB']);
  });
  it('kutu sinirlari: teget kabul, 1 px ic ice reddedilir', () => {
    // 'ABCD' x=100 -> [106,134]. Ikincisi x=128 -> [134,162] teget.
    const tegt = [city('ABCD', 0, 9, 100, 100), city('EFGH', 0, 8, 128, 100)];
    expect(names(pickLabels(tegt, view()))).toEqual(['ABCD', 'EFGH']);
    const ic = [city('ABCD', 0, 9, 100, 100), city('EFGH', 0, 8, 127, 100)];
    expect(names(pickLabels(ic, view()))).toEqual(['ABCD']);
    // dikey: ayni x, y farki 14 teget, 13 carpisir
    expect(names(pickLabels([city('ABCD', 0, 9, 100, 100), city('EFGH', 0, 8, 100, 114)], view()))).toHaveLength(2);
    expect(names(pickLabels([city('ABCD', 0, 9, 100, 100), city('EFGH', 0, 8, 100, 113)], view()))).toHaveLength(1);
  });
  it('aday basina cw/h kutuyu belirler (sehir 13 px: h 16, cw 8.3)', () => {
    const c = (n, y) => ({ ...city(n, 0, 9, 100, y), cw: 8.3, h: 16 });
    expect(names(pickLabels([c('ABCD', 100), c('EFGH', 116)], view()))).toHaveLength(2); // dikey teget
    expect(names(pickLabels([c('ABCD', 100), c('EFGH', 115)], view()))).toHaveLength(1); // 15 < 16: carpisir (h 14 ile gecerdi)
    const w = [{ ...city('ABCD', 0, 9, 100, 100), cw: 8.3, h: 16 }, { ...city('EFGH', 0, 8, 133, 100), cw: 8.3, h: 16 }];
    expect(names(pickLabels(w, view()))).toHaveLength(1); // x1 = 106 + 33.2 = 139.2 > 133+6 (cw 7 ile 134 gecerdi)
  });
  it('en cok N etiket; oncelik sirasiyla ilk N', () => {
    const c = Array.from({ length: 10 }, (_, i) => city(`S${i}`, 0, i, 50 + 80 * i, 100));
    const r = pickLabels(c, view({ max: 3 }));
    expect(names(r)).toEqual(['S9', 'S8', 'S7']);
    expect(pickLabels(c, view()).length).toBe(10);
    expect(pickLabels(c, view({ max: 0 }))).toEqual([]);
  });
  it('varsayilan en cok 40', () => {
    const c = Array.from({ length: 100 }, (_, i) => city(`S${i}`, 0, i, 20 + 90 * (i % 10), 20 + 30 * Math.floor(i / 10)));
    expect(pickLabels(c, view()).length).toBe(40);
  });
  it('esit oncelik: girdi sirasi (belirleyici); iki cagri ayni sonuc', () => {
    const c = [city('Ilk', 0, 5, 100, 100), city('Ikinci', 0, 5, 100, 100)];
    expect(names(pickLabels(c, view()))).toEqual(['Ilk']);
    expect(pickLabels(c, view())).toEqual(pickLabels(c, view()));
  });
  it('kap disi: x/y viewport disinda elenir', () => {
    const c = [city('Sol', 0, 5, -10, 100), city('Sag', 0, 5, 1001, 100), city('Ust', 0, 5, 100, -1), city('Alt', 0, 5, 100, 801), city('Ic', 0, 5, 500, 400)];
    expect(names(pickLabels(c, view()))).toEqual(['Ic']);
  });
  it('NaN/Infinity konum ve bos ad elenir, cokme yok', () => {
    const c = [city('N', 0, 5, NaN, 100), city('I', 0, 5, 100, Infinity), city('', 0, 5, 300, 100), city('Ok', 0, 5, 500, 100)];
    expect(names(pickLabels(c, view()))).toEqual(['Ok']);
    expect(pickLabels([city('P', NaN, 5, 100, 100)], view())).toEqual([]);
  });
  it('sonuc alanlari: ad, ekran x/y, alfa, aday indeksi', () => {
    const r = pickLabels([city('Gec', 0, 1, 1, 1), city('Ank', 0, 9, 400, 300)], view());
    expect(r[0]).toMatchObject({ name: 'Ank', x: 400, y: 300, i: 1 });
  });
  // Histerezis (11-27): onceki karede gorunen aday (prev: aday indeksleri) `hold` puan bonus alir; yeni aday ancak
  // (oncelik > eski oncelik + hold) olunca onu yerinden eder. Beklenen sonuclar elle (ornek: 5 + 2 = 7 > 6).
  describe('histerezis (prev + hold)', () => {
    const A = city('Eski', 0, 5, 100, 100), B = city('Yeni', 0, 6, 100, 100); // ayni kutu: carpisir
    it('prev yok ya da hold 0: davranis degismez (yuksek oncelik kazanir)', () => {
      expect(names(pickLabels([A, B], view()))).toEqual(['Yeni']);
      expect(names(pickLabels([A, B], view({ prev: new Set([0]), hold: 0 })))).toEqual(['Yeni']);
      expect(names(pickLabels([A, B], view({ hold: 2 })))).toEqual(['Yeni']);
    });
    it('gorunen aday ufak puan farkiyla dusmez: 5 + 2 = 7 > 6', () => {
      expect(names(pickLabels([A, B], view({ prev: new Set([0]), hold: 2 })))).toEqual(['Eski']);
    });
    it('yeni aday esigi asinca girer: 5 + 2 = 7 < 8 (esitlikte eski kalir: 5 + 2 = 7 = 7)', () => {
      expect(names(pickLabels([A, city('Yeni', 0, 8, 100, 100)], view({ prev: new Set([0]), hold: 2 })))).toEqual(['Yeni']);
      expect(names(pickLabels([A, city('Yeni', 0, 7, 100, 100)], view({ prev: new Set([0]), hold: 2 })))).toEqual(['Eski']);
    });
    it('carpismayan adaylar etkilenmez: ikisi de gorunur, sira bonusa gore', () => {
      const c = [city('Eski', 0, 5, 100, 100), city('Yeni', 0, 6, 500, 400)];
      expect(names(pickLabels(c, view({ prev: new Set([0]), hold: 2 })))).toEqual(['Eski', 'Yeni']);
    });
    it('en cok N sinirinda: onceki aday, bir puan ustundeki yeniyi sinirda yerinden eder', () => {
      const c = [city('Eski', 0, 5, 100, 100), city('Yeni', 0, 6, 300, 100)];
      expect(names(pickLabels(c, view({ max: 1 })))).toEqual(['Yeni']);
      expect(names(pickLabels(c, view({ max: 1, prev: new Set([0]), hold: 2 })))).toEqual(['Eski']);
    });
    it('prev icindeki ama artik elenen aday (arka yuz / kap disi) bonus ile geri gelmez', () => {
      const c = [city('Arka', 0, 5, 100, 100, -0.5), city('Disari', 0, 5, 2000, 100), city('Yeni', 0, 1, 100, 100)];
      expect(names(pickLabels(c, view({ prev: new Set([0, 1]), hold: 50 })))).toEqual(['Yeni']);
    });
    it('alfa, konum ve indeks bonustan etkilenmez; bonus ciktidaki alfayi degistirmez', () => {
      const r = pickLabels([city('Eski', 0, 5, 100, 100, 0.15)], view({ prev: new Set([0]), hold: 9 }))[0];
      expect(r).toEqual(pickLabels([city('Eski', 0, 5, 100, 100, 0.15)], view())[0]);
    });
    it('titreme dizisi: B, A uzerinden gecerken A kalir (yanip sonme yok); B ancak A ile ayrilinca girer', () => {
      // A sabit (p 5, x 100). B (p 6) x = 100, 105, ... 200 kayar: 'Eski' kutusu [106,135]; B kutusu x+6.. -> x <= 129 carpisir.
      const a = city('Eski', 0, 5, 100, 100);
      const seq = [];
      let prev = new Set([0]); // Eski, B gelmeden once gorunuyordu
      for (let x = 100; x <= 200; x += 5) {
        const r = pickLabels([a, city('Yeni', 0, 6, x, 100)], view({ prev, hold: 2 }));
        seq.push(names(r).includes('Eski'));
        prev = new Set(r.map((e) => e.i));
      }
      expect(seq.every(Boolean)).toBe(true); // Eski hic dusmedi
      expect(prev.has(1)).toBe(true); // x = 200: ayrildi, Yeni girdi
      // histerezissiz: B ilk karede A'yi eler, ayrilinca A geri gelir (yanip sonme)
      let flip = 0, last = true;
      for (let x = 100; x <= 200; x += 5) { const on = names(pickLabels([a, city('Yeni', 0, 6, x, 100)], view())).includes('Eski'); if (on && !last) flip++; last = on; }
      expect(flip).toBe(1);
    });
  });
  it('limb yakininda alfa duser (f yarim ufuk payinda), f=1 tam', () => {
    const lo = pickLabels([city('Limb', 0, 5, 100, 100, 0.15)], view())[0].a;
    expect(lo).toBeGreaterThan(0); expect(lo).toBeLessThan(1);
    expect(pickLabels([city('On', 0, 5, 100, 100, 1)], view())[0].a).toBe(1);
  });
});
