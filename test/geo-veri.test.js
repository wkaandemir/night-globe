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

describe('AD_DUZELT (Natural Earth ad duzeltmeleri)', async () => {
  const { sehirler } = await import('../scripts/veri-hazirla.mjs');
  const ayar = { step: 0.01, minPop: 100000, tier: [3000000, 800000] };
  const f = (NAME, NAME_TR, ADM0_A3, POP_MAX) => ({ properties: { NAME, NAME_TR, ADM0_A3, POP_MAX, LATITUDE: 0, LONGITUDE: 0 } });
  const geo = { features: [f('Icel', 'Mersin', 'TUR', 616990), f('Sakarya', 'Adapazarı', 'TUR', 286787), f('Adapazarı', 'Adapazarı', 'TUR', 260109), f('Idlib', 'İdlip', 'SYR', 128840)] };
  it('eski adlari duzeltir, cift noktayi atar', () => {
    expect(sehirler(geo, ayar).n).toEqual(['Mersin', 'Adapazarı', 'Idlib']);
    expect(sehirler(geo, ayar, 'tr').n).toEqual(['Mersin', 'Adapazarı', 'İdlib']);
  });
  it('anahtar ulkeye bagli: baska ulkedeki ayni ad degismez', () => {
    expect(sehirler({ features: [f('Icel', '', 'XXX', 200000)] }, ayar).n).toEqual(['Icel']);
  });
});

describe('sehirler ilMerkezi', async () => {
  const { sehirler } = await import('../scripts/veri-hazirla.mjs');
  const f = (NAME, POP_MAX, FEATURECLA) => ({ properties: { NAME, ADM0_A3: 'XXX', POP_MAX, FEATURECLA, LATITUDE: 0, LONGITUDE: 0 } });
  const geo = { features: [f('Buyuk', 500000, 'Populated place'), f('Merkez', 30000, 'Admin-1 capital'), f('Kasaba', 30000, 'Populated place')] };
  const ayar = { step: 0.01, minPop: 100000, tier: [3000000, 800000] };
  it('kapali: yalniz nufus esigi', () => expect(sehirler(geo, ayar).n).toEqual(['Buyuk']));
  it('acik: kucuk il merkezi de alinir, kademe 2', () => {
    const s = sehirler(geo, { ...ayar, ilMerkezi: true });
    expect(s.n).toEqual(['Buyuk', 'Merkez']);
    expect(s.tc).toEqual([0, 0, 2]);
  });
});

describe('adSec ulke adi (TUR bakis acisi)', async () => {
  const { adSec } = await import('../scripts/veri-hazirla.mjs');
  const p = { ADM0_A3: 'CYP', NAME: 'Cyprus', NAME_TR: 'Kıbrıs Cumhuriyeti' };
  it('Turkcede resmi ad, Ingilizcede uluslararasi ad', () => {
    expect(adSec(p, 'tr')).toBe('GKRY');
    expect(adSec(p, 'en')).toBe('Cyprus');
  });
  it('KKTC kisaltmasi, Ingilizcede kaynak ad', () => {
    const k = { ADM0_A3: 'CYN', NAME: 'N. Cyprus', NAME_TR: 'Kuzey Kıbrıs Türk Cumhuriyeti' };
    expect(adSec(k, 'tr')).toBe('KKTC');
    expect(adSec(k, 'en')).toBe('N. Cyprus');
  });
  it('Turkcede Rumen virgullu harfler Turk harfine doner', () => {
    expect(adSec({ ADM0_A3: 'ROU', NAME: 'Bucharest', NAME_TR: 'Bükreș' }, 'tr')).toBe('Bükreş');
    expect(adSec({ ADM0_A3: 'ROU', NAME: 'Bucharest', NAME_TR: 'Bükreș' }, 'en')).toBe('Bucharest');
    expect(adSec({ ADM0_A3: 'ROU', NAME: 'Galati', NAME_TR: 'Galaţi' }, 'tr')).toBe('Galati');
    expect(adSec({ ADM0_A3: 'ROU', NAME: 'Braila', NAME_TR: 'Brăila' }, 'tr')).toBe('Braila');
    expect(adSec({ ADM0_A3: 'ROU', NAME: 'Resita', NAME_TR: 'Reşiţa' }, 'tr')).toBe('Reşita');
  });
  it('Ingilizce ad duzeltmeleri', () => {
    expect(adSec({ ADM0_A3: 'LBN', NAME: 'Nabatiye et Tahta' }, 'en')).toBe('Nabatieh');
    expect(adSec({ ADM0_A3: 'SYR', NAME: 'Al Qunaytirah' }, 'en')).toBe('Quneitra');
    expect(adSec({ ADM0_A3: 'EGY', NAME: 'El Mansura' }, 'en')).toBe('Mansoura');
  });
});

describe('EK_SEHIR (NE disi il merkezleri, Wikidata)', async () => {
  const { sehirler, EK_SEHIR } = await import('../scripts/veri-hazirla.mjs');
  const ayar = { step: 0.01, minPop: 100000, tier: [3000000, 800000], ilMerkezi: true };
  it('9 il, Turkiye kutusu icinde, kaynak ogesi var', () => {
    expect(EK_SEHIR.map((f) => f.properties.NAME).sort()).toEqual(
      ['Aksaray', 'Ardahan', 'Bartın', 'Bayburt', 'Düzce', 'Iğdır', 'Osmaniye', 'Yalova', 'Şırnak']);
    for (const { properties: p } of EK_SEHIR) {
      expect(p.LATITUDE).toBeGreaterThan(35.8); expect(p.LATITUDE).toBeLessThan(42.1);
      expect(p.LONGITUDE).toBeGreaterThan(26); expect(p.LONGITUDE).toBeLessThan(44.9);
      expect(p.wikidata).toMatch(/^Q\d+$/);
    }
  });
  it('ek kapali: eklenmez; acik: hepsi kademe 2', () => {
    expect(sehirler({ features: [] }, ayar).n).toEqual([]);
    const s = sehirler({ features: [] }, { ...ayar, ek: true });
    expect(s.n.length).toBe(9);
    expect(s.tc).toEqual([0, 0, 9]);
  });
  it('public/geo/sehir.json icinde (en ve tr)', () => {
    for (const d of ['../public/geo/sehir.json', '../public/geo/tr/sehir.json']) {
      const n = JSON.parse(fs.readFileSync(new URL(d, import.meta.url), 'utf8')).n;
      for (const ad of ['Ardahan', 'Iğdır', 'Şırnak', 'Düzce']) expect(n).toContain(ad);
    }
  });
});

describe('ulkeler birlestir', () => {
  const kare = (x0, y0, x1, y1) => ({ type: 'Polygon', coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]] });
  const geo = { features: [
    { properties: { ADM0_A3: 'CYP', NAME: 'Cyprus', LABEL_X: -135, LABEL_Y: 45, MIN_LABEL: 1, POP_EST: 1e6 }, geometry: kare(-180, 0, -90, 90) },
    { properties: { ADM0_A3: 'ESB', NAME: 'Dhekelia', LABEL_X: 135, LABEL_Y: -45, MIN_LABEL: 5, POP_EST: 1e4 }, geometry: kare(90, -90, 180, 0) },
  ] };
  it('birim listeye girmez, hucresi hedefin adini alir', () => {
    expect(ulkeler(geo, { step: 0.01, grid: 90 }).n).toEqual(['Cyprus', 'Dhekelia']);
    const u = ulkeler(geo, { step: 0.01, grid: 90, birlestir: { ESB: 'CYP' } });
    expect(u.n).toEqual(['Cyprus']);
    expect(u.rle).toEqual([1, 1, 0, 6, 1, 1]);
  });
  it('kiyi hucresi: merkezi bos hucre ceyrek noktalarinin cogunlugunu alir; dolu merkez korunur', () => {
    // grid 90, hucre (0,0) merkezi (-135, 45). Ceyrek noktalar (grid 45): lon -157.5/-112.5, lat 67.5/22.5.
    // Bati: iki ceyrek noktasini (-157.5, 67.5) ve (-157.5, 22.5) kapsar; Dogu: yalniz (-112.5, 22.5). Merkezi ikisi de kapsamaz -> Bati (2 > 1).
    const g2 = { features: [
      { properties: { ADM0_A3: 'WWW', NAME: 'Bati', LABEL_X: -155, LABEL_Y: 45, MIN_LABEL: 1, POP_EST: 1e3 }, geometry: kare(-170, 10, -140, 80) },
      { properties: { ADM0_A3: 'EEE', NAME: 'Dogu', LABEL_X: -110, LABEL_Y: 20, MIN_LABEL: 2, POP_EST: 1e3 }, geometry: kare(-125, 10, -100, 30) },
    ] };
    const u = ulkeler(g2, { step: 0.01, grid: 90 });
    expect(u.n).toEqual(['Bati', 'Dogu']);
    expect(u.rle).toEqual([1, 1, 0, 7]);
  });
  it('public/geo/ulke.json: us adi yok', () => {
    const n = JSON.parse(fs.readFileSync(new URL('../public/geo/ulke.json', import.meta.url), 'utf8')).n;
    expect(n).toContain('Cyprus');
    expect(n.some((a) => /Dhekelia|Akrotiri/.test(a))).toBe(false);
  });
});
