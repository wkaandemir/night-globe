// Natural Earth (kamu malisi) -> public/geo/ kompakt dosyalar. Yeniden uretilebilir.
//   node scripts/veri-hazirla.mjs [--lang en|tr] [--ham <klasor>] [--cikti <klasor>]
// Varsayilan --lang en -> public/geo (NAME, Ingilizce); --lang tr -> public/geo/tr (NAME_TR, yoksa NAME). Ikisi de commit'li.
// Ham GeoJSON repoya girmez: varsayilan <os.tmpdir>/night-globe-ne (yoksa indirilir). Surum sabit (NE_TAG).
// (Ulke/il sinir cizgisi uretimi 11-27'de kaldirildi; yalniz sehir.json uretilir.)
// Sehir dosyasi (.json): sutunlu {v, step, tc:[uzak, orta, yakin sayisi], n:[ad], la:[], lo:[]};
// siralama = once kademe, sonra oncelik (nufus; baskent x3) azalan.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

export const NE_TAG = 'v5.1.2';
const BASE = `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/${NE_TAG}/geojson`;

// Kademe ayarlari (olcumle secildi, bkz. out/duzeltme/sinir-isim/PLAN.md).
export const AYAR = {
  sehir: { kaynak: 'ne_10m_populated_places', step: 0.01, minPop: 100000, tier: [3000000, 800000] },
  ulke: { kaynak: 'ne_50m_admin_0_countries', step: 0.01, grid: 0.5 }, // gece-ornek (11-28): Turkce ulke adi + ulke izgarasi
};

export async function indir(hamDir, adlar) {
  fs.mkdirSync(hamDir, { recursive: true });
  for (const ad of adlar) {
    const f = path.join(hamDir, `${ad}.geojson`);
    if (fs.existsSync(f) && fs.statSync(f).size > 1000) continue;
    const r = await fetch(`${BASE}/${ad}.geojson`, { signal: AbortSignal.timeout(300000) });
    if (!r.ok) throw new Error(`${ad}: HTTP ${r.status}`);
    fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()));
  }
}

/** Ad secimi: en = NAME; tr = NAME_TR (yoksa NAME). */
export const adSec = (p, lang) => (lang === 'tr' ? (p.NAME_TR || '').trim() || p.NAME : p.NAME);

/** Sehirleri kademeye ayirir; sirali sutunlu nesne dondurur. */
export function sehirler(geo, { step, minPop, tier }, lang = 'en') {
  const S = 1 / step;
  const L = geo.features
    .map((f) => {
      const p = f.properties, pop = p.POP_MAX || 0, cap = p.ADM0CAP === 1;
      return { ad: adSec(p, lang), la: Math.round(p.LATITUDE * S), lo: Math.round(p.LONGITUDE * S), pop, cap, skor: pop * (cap ? 3 : 1) };
    })
    .filter((s) => s.ad && (s.pop >= minPop || s.cap));
  const t = (s) => (s.skor >= tier[0] ? 0 : s.skor >= tier[1] ? 1 : 2);
  L.sort((a, b) => t(a) - t(b) || b.skor - a.skor || (a.ad < b.ad ? -1 : 1));
  const tc = [0, 0, 0];
  for (const s of L) tc[t(s)]++;
  return { v: 1, lang, step, tc, n: L.map((s) => s.ad), la: L.map((s) => s.la), lo: L.map((s) => s.lo) };
}

/**
 * Gece-ornek (11-28): ulkeler. Ad = NAME_TR (yoksa NAME), etiket noktasi LABEL_Y/LABEL_X, oncelik MIN_LABEL (kucuk = buyuk ulke).
 * Izgara: grid derecelik esdikdortgen (satir 0 = kuzey 90), hucre merkezi cokgen icindeyse ulke no + 1 (cift-tek kurali, satir taramasi).
 * Hucresi kalmayan kucuk ulke (nufus >= 1 milyon) etiket noktasinin bos hucresine yazilir. RLE: [deger, uzunluk, ...] satir satir birlesik.
 */
export function ulkeler(geo, { step, grid }, lang = 'en') {
  const S = 1 / step, W = Math.round(360 / grid), H = Math.round(180 / grid);
  const L = geo.features
    .map((f) => ({ p: f.properties, g: f.geometry }))
    .filter((u) => u.g && Number.isFinite(u.p.LABEL_X) && Number.isFinite(u.p.LABEL_Y))
    .sort((a, b) => (a.p.MIN_LABEL ?? 9) - (b.p.MIN_LABEL ?? 9) || (b.p.POP_EST || 0) - (a.p.POP_EST || 0));
  const cells = new Uint16Array(W * H);
  L.forEach((u, i) => {
    const polys = u.g.type === 'Polygon' ? [u.g.coordinates] : u.g.type === 'MultiPolygon' ? u.g.coordinates : [];
    let n = 0;
    for (const rings of polys) {
      for (let y = 0; y < H; y++) {
        const lat = 90 - (y + 0.5) * grid, xs = [];
        for (const ring of rings) {
          for (let k = 0, j = ring.length - 1; k < ring.length; j = k++) {
            const [x1, y1] = ring[j], [x2, y2] = ring[k];
            if ((y1 > lat) !== (y2 > lat)) xs.push(x1 + ((lat - y1) / (y2 - y1)) * (x2 - x1));
          }
        }
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          for (let x = Math.ceil((xs[k] + 180) / grid - 0.5); x + 0.5 <= (xs[k + 1] + 180) / grid; x++) {
            if (x >= 0 && x < W) { cells[y * W + x] = i + 1; n++; }
          }
        }
      }
    }
    if (n === 0 && (u.p.POP_EST || 0) >= 1e6) { // cok kucuk ulke (Vatikan, Monako) kiyi hucresini kapmasin
      const x = Math.min(W - 1, Math.floor((u.p.LABEL_X + 180) / grid)), y = Math.min(H - 1, Math.floor((90 - u.p.LABEL_Y) / grid));
      if (!cells[y * W + x]) cells[y * W + x] = i + 1;
    }
  });
  const rle = [];
  for (let i = 0; i < cells.length;) {
    let j = i;
    while (j < cells.length && cells[j] === cells[i]) j++;
    rle.push(cells[i], j - i);
    i = j;
  }
  return {
    v: 1, step, grid, w: W, h: H,
    n: L.map((u) => adSec(u.p, lang)),
    la: L.map((u) => Math.round(u.p.LABEL_Y * S)), lo: L.map((u) => Math.round(u.p.LABEL_X * S)),
    rle,
  };
}

const gz = (b) => zlib.gzipSync(b, { level: 9 }).length;

export async function calistir({ ham, cikti, lang = 'en' }) {
  await indir(ham, Object.values(AYAR).map((a) => a.kaynak));
  fs.mkdirSync(cikti, { recursive: true });
  const rapor = [];
  const yaz = (ad, buf, ek) => {
    fs.writeFileSync(path.join(cikti, ad), buf);
    rapor.push({ dosya: ad, ham: buf.length, gzip: gz(buf), ...ek });
  };
  const a = AYAR.sehir;
  const s = sehirler(JSON.parse(fs.readFileSync(path.join(ham, `${a.kaynak}.geojson`), 'utf8')), a, lang);
  yaz('sehir.json', Buffer.from(JSON.stringify(s)), { sehir: s.n.length, tc: s.tc.join('/') });
  const u = AYAR.ulke;
  const k = ulkeler(JSON.parse(fs.readFileSync(path.join(ham, `${u.kaynak}.geojson`), 'utf8')), u, lang);
  yaz('ulke.json', Buffer.from(JSON.stringify(k)), { ulke: k.n.length, rle: k.rle.length / 2 });
  return rapor;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2);
  const arg = (k, d) => (a.includes(k) ? a[a.indexOf(k) + 1] : d);
  const ham = arg('--ham', path.join(os.tmpdir(), 'night-globe-ne'));
  const lang = arg('--lang', 'en');
  if (lang !== 'en' && lang !== 'tr') throw new Error(`--lang en|tr bekleniyor: ${lang}`);
  const geoDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'geo');
  const cikti = arg('--cikti', lang === 'tr' ? path.join(geoDir, 'tr') : geoDir);
  console.table(await calistir({ ham, cikti, lang }));
}
