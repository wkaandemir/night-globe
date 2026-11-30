// demo/perfStats.js: ?perf=1 gostergesinin saf ozet fonksiyonu (telefonda kare suresi olcumu).
// Tum beklenen degerler ELLE hesaplandi; koddan turetilmedi.
// Tanimlar (brif):
//  - Ilk 3 ham ornek (isinma) atilir; sonra 200 ms USTU aralik (duraklama) ornege sayilmaz (200 dahil sayilir).
//  - Ortanca: siralanmis dizide orta deger; cift n'de iki orta degerin ortalamasi.
//  - p95: en yakin sira (nearest-rank): siralanmis dizide ceil(0.95 * n). deger (1 tabanli).
//  - fps = 1000 / ortanca ms. Yavas pay = (>24 ms ornek sayisi) / n, 0..1.
// Mutasyon kontrolu icin: 200 esigi, 3 atma, 24 esigi, p95 indeksi ayri ayri bozulunca en az bir test kirilir.
import { describe, it, expect } from 'vitest';
import { summarize } from '../demo/perfStats.js';

// 3 isinma ornegi: 150 ms (200 altinda, yani yalniz "ilk 3 atilir" kurali onlari eler; sonuca girse sonuc belirgin bozulur).
const ISINMA = [150, 150, 150];
const tekrar = (v, n) => Array.from({ length: n }, () => v);

describe('summarize: temel istatistik', () => {
  it('20 ornek 16.7 ms: ortanca 16.7, p95 16.7, fps ~59.88, yavas pay 0', () => {
    // elle: 1000 / 16.7 = 59.8802
    const r = summarize([...ISINMA, ...tekrar(16.7, 20)]);
    expect(r.n).toBe(20);
    expect(r.medianMs).toBeCloseTo(16.7, 6);
    expect(r.p95Ms).toBeCloseTo(16.7, 6);
    expect(r.fps).toBeCloseTo(59.8802, 3);
    expect(r.slowShare).toBe(0);
  });

  it('cift sayida ortanca iki orta degerin ortalamasi: [10,20,30,40] -> 25, fps 40, p95 40, yavas 0.5', () => {
    // elle: orta degerler 20 ve 30 -> 25; 1000/25 = 40; p95: ceil(0.95*4)=ceil(3.8)=4. deger = 40; >24: 30 ve 40 -> 2/4
    const r = summarize([...ISINMA, 40, 10, 30, 20]); // sirasiz verilir: siralama gerekir
    expect(r.n).toBe(4);
    expect(r.medianMs).toBe(25);
    expect(r.fps).toBe(40);
    expect(r.p95Ms).toBe(40);
    expect(r.slowShare).toBe(0.5);
  });

  it('tek sayida ortanca ortadaki deger: [10,30,20] -> 20', () => {
    // elle: siralanmis 10,20,30 -> ortadaki 20; fps 1000/20 = 50; p95: ceil(2.85)=3. deger = 30
    const r = summarize([...ISINMA, 10, 30, 20]);
    expect(r.n).toBe(3);
    expect(r.medianMs).toBe(20);
    expect(r.fps).toBe(50);
    expect(r.p95Ms).toBe(30);
  });
});

describe('summarize: p95 (en yakin sira)', () => {
  it('n=20, 19 x 16 ms + 1 x 100 ms: p95 = 19. deger = 16 (ceil(0.95*20)=19); yavas pay 1/20 = 0.05', () => {
    // elle: siralanmis 19 tane 16, sonra 100; 19. deger 16
    const r = summarize([...ISINMA, ...tekrar(16, 19), 100]);
    expect(r.n).toBe(20);
    expect(r.p95Ms).toBe(16);
    expect(r.medianMs).toBe(16);
    expect(r.slowShare).toBeCloseTo(0.05, 10);
  });

  it('n=20, 18 x 16 ms + 2 x 50 ms: p95 = 19. deger = 50; yavas pay 2/20 = 0.1', () => {
    // elle: siralanmis 18 tane 16, sonra 50, 50; 19. deger 50
    const r = summarize([...ISINMA, ...tekrar(16, 18), 50, 50]);
    expect(r.n).toBe(20);
    expect(r.p95Ms).toBe(50);
    expect(r.medianMs).toBe(16);
    expect(r.slowShare).toBeCloseTo(0.1, 10);
  });

  it('n=1: p95 = ortanca = tek deger', () => {
    const r = summarize([...ISINMA, 33]);
    expect(r.n).toBe(1);
    expect(r.p95Ms).toBe(33);
    expect(r.medianMs).toBe(33);
  });
});

describe('summarize: duraklama (200 ms ustu) ve isinma (ilk 3)', () => {
  it('250 ms bosluk ornege sayilmaz: [16,16,250,16,16] -> n=4, ortanca 16, p95 16', () => {
    // elle: 250 > 200 elenir; kalan 4 x 16
    const r = summarize([...ISINMA, 16, 16, 250, 16, 16]);
    expect(r.n).toBe(4);
    expect(r.medianMs).toBe(16);
    expect(r.p95Ms).toBe(16);
    expect(r.slowShare).toBe(0);
  });

  it('tam 200 ms sayilir (esik "ustu" elenir): n=1, ortanca 200, fps 5, yavas pay 1', () => {
    // elle: 1000/200 = 5; 200 > 24 -> 1/1
    const r = summarize([...ISINMA, 200]);
    expect(r.n).toBe(1);
    expect(r.medianMs).toBe(200);
    expect(r.fps).toBe(5);
    expect(r.slowShare).toBe(1);
  });

  it('200.5 ms elenir: baska ornek yoksa n=0, ortanca/p95/fps null', () => {
    const r = summarize([...ISINMA, 200.5]);
    expect(r.n).toBe(0);
    expect(r.medianMs).toBeNull();
    expect(r.p95Ms).toBeNull();
    expect(r.fps).toBeNull();
  });

  it('ilk 3 ornek atilir: ISINMA 150 ms x3 + 10 ms x4 -> yalniz 10 ms sayilir (ortanca 10, yavas 0)', () => {
    // elle: 3 x 150 girse ortanca 10 kalirdi ama yavas pay 3/7 olurdu; atilinca 0
    const r = summarize([...ISINMA, ...tekrar(10, 4)]);
    expect(r.n).toBe(4);
    expect(r.medianMs).toBe(10);
    expect(r.slowShare).toBe(0);
  });

  it('atma HAM girdinin ilk 3 ogesi: [250,16,16, 20,20] -> 250 elenmeden once sayilir, kalan 20,20 -> n=2, ortanca 20', () => {
    // elle: ham ilk 3 (250,16,16) atilir; kalan 20,20 -> n=2
    const r = summarize([250, 16, 16, 20, 20]);
    expect(r.n).toBe(2);
    expect(r.medianMs).toBe(20);
  });
});

describe('summarize: yavas pay esigi (24 ms, ustu yavas)', () => {
  it('tam 24 ms yavas degil, 24.1 ms yavas: [24,24,24.1,24.1] -> 0.5; ortanca (24+24.1)/2 = 24.05', () => {
    const r = summarize([...ISINMA, 24, 24, 24.1, 24.1]);
    expect(r.n).toBe(4);
    expect(r.slowShare).toBe(0.5);
    expect(r.medianMs).toBeCloseTo(24.05, 10);
  });
});

describe('summarize: bos / kisa girdi ve degismezlik', () => {
  it('bos dizi -> n 0, ortanca/p95/fps null', () => {
    const r = summarize([]);
    expect(r.n).toBe(0);
    expect(r.medianMs).toBeNull();
    expect(r.p95Ms).toBeNull();
    expect(r.fps).toBeNull();
  });

  it('3 ya da daha az ornek (hepsi isinma) -> n 0', () => {
    expect(summarize([16, 16, 16]).n).toBe(0);
    expect(summarize([16]).n).toBe(0);
  });

  it('girdi dizisi degismez (dondurulmus dizi hata vermez, icerik ayni)', () => {
    const girdi = Object.freeze([...ISINMA, 40, 10, 30, 20, 250]);
    const kopya = [...girdi];
    expect(() => summarize(girdi)).not.toThrow();
    expect([...girdi]).toEqual(kopya);
  });
});
