// scripts/veri-hazirla.mjs: veri hatti birim testleri (sentetik girdi, elle beklenen) + public/geo cikti butunlugu.
// Test koddan ONCE yazildi. Bilinen konumlar: Ankara 39.93N 32.86E, Istanbul 41.01N 28.96E (genel cografya bilgisi),
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { sehirler, ulkeler } from '../scripts/veri-hazirla.mjs';

describe('sehirler', () => {
  const f = (NAME, POP_MAX, LATITUDE, LONGITUDE, ADM0CAP = 0) => ({ properties: { NAME, POP_MAX, LATITUDE, LONGITUDE, ADM0CAP } });
  const ayar = { step: 0.01, minPop: 100000, tier: [3000000, 800000] };
  it('kademe esikleri, oncelik sirasi, kuantize konum; baskent x3 ve esik alti baskent korunur', () => {
    const geo = { features: [
      f('Kucuk', 150000, 10.123, 20.456), f('Dev', 9000000, 1, 2), f('Orta', 1000000, 3, 4),
      f('Kasaba', 5000, 5, 6), f('Baskent', 60000, 7, 8, 1), f('', 9000000, 0, 0),
    ] };
    const s = sehirler(geo, ayar);
    // skorlar: Dev 9e6 (t0), Orta 1e6 (t1), Baskent 6e4*3=1.8e5 (t2, esik alti ama baskent), Kucuk 1.5e5 (t2); Kasaba, adsiz elenir
    expect(s.n).toEqual(['Dev', 'Orta', 'Baskent', 'Kucuk']);
    expect(s.tc).toEqual([1, 1, 2]);
    expect(s.la).toEqual([100, 300, 700, 1012]);
    expect(s.lo).toEqual([200, 400, 800, 2046]);
  });
  it('kademe esigi tam deger ust kademeye girer; esit skorda ad sirasi girdiden bagimsiz', () => {
    const a = sehirler({ features: [f('B', 3000000, 0, 0), f('A', 3000000, 0, 0), f('C', 799999, 0, 0)] }, ayar);
    const b = sehirler({ features: [f('A', 3000000, 0, 0), f('C', 799999, 0, 0), f('B', 3000000, 0, 0)] }, ayar);
    expect(a.n).toEqual(['A', 'B', 'C']); expect(b.n).toEqual(a.n);
    expect(a.tc).toEqual([2, 0, 1]);
  });
  it('bos girdi', () => {
    const s = sehirler({ features: [] }, ayar);
    expect(s.n).toEqual([]); expect(s.tc).toEqual([0, 0, 0]);
  });
});

describe('public/geo cikti butunlugu', () => {
  const rd = (n) => fs.readFileSync(new URL(`../public/geo/${n}`, import.meta.url));
  const gz = (b) => zlib.gzipSync(b, { level: 9 }).length;
  it('boyut butcesi (gzip): sehir <= 150 KB', () => {
    expect(gz(rd('sehir.json'))).toBeLessThanOrEqual(150 * 1024);
  });
  it('sehir dosyasi: sutun uzunlugu esit, kademe toplami, Ankara/Istanbul konumu ve uzak kademe', () => {
    const s = JSON.parse(rd('sehir.json').toString('utf8'));
    expect(s.n.length).toBe(s.la.length); expect(s.n.length).toBe(s.lo.length);
    expect(s.tc.reduce((a, b) => a + b, 0)).toBe(s.n.length);
    for (const [ad, la, lo] of [['Ankara', 39.93, 32.86], ['Istanbul', 41.01, 28.96], ['Cairo', 30.05, 31.25]]) {
      const i = s.n.indexOf(ad);
      expect(i).toBeGreaterThanOrEqual(0);
      expect(i).toBeLessThan(s.tc[0]);
      expect(Math.abs(s.la[i] * s.step - la)).toBeLessThan(0.15); // varsayilan adlar Ingilizce (NAME)
      expect(Math.abs(s.lo[i] * s.step - lo)).toBeLessThan(0.15);
    }
  });
  it('Ingilizce varsayilan: sehir/ulke adlari NAME, lang=en; Turkce klasor (tr/) NAME_TR, lang=tr; ikisi ayni konum ve sayida', () => {
    const e = JSON.parse(rd('sehir.json').toString('utf8')), t = JSON.parse(rd('tr/sehir.json').toString('utf8'));
    expect(e.lang).toBe('en'); expect(t.lang).toBe('tr');
    expect(e.n.length).toBe(t.n.length); expect(e.tc).toEqual(t.tc); // sira ad esitliginde farkli olabilir
    expect(t.n).toContain('İstanbul'); expect(t.n).toContain('Kahire'); expect(e.n).not.toContain('Kahire');
    const eu = JSON.parse(rd('ulke.json').toString('utf8')), tu = JSON.parse(rd('tr/ulke.json').toString('utf8'));
    expect(eu.n).toEqual(expect.arrayContaining(['Germany', 'Turkey', 'France']));
    expect(tu.n).toEqual(expect.arrayContaining(['Türkiye', 'Almanya']));
    expect(eu.rle).toEqual(tu.rle); expect(eu.n.length).toBe(tu.n.length);
  });
  it('ad dili: lang tr -> NAME_TR (yoksa NAME), en -> NAME', () => {
    const geo = { features: [{ properties: { NAME: 'Cairo', NAME_TR: 'Kahire', POP_MAX: 9e6, LATITUDE: 30, LONGITUDE: 31, ADM0CAP: 1 } }] };
    const ayar = { step: 0.01, minPop: 1, tier: [3000000, 800000] };
    expect(sehirler(geo, ayar).n).toEqual(['Cairo']);
    expect(sehirler(geo, ayar, 'tr').n).toEqual(['Kahire']);
    expect(sehirler(geo, ayar, 'tr').lang).toBe('tr');
  });
});
