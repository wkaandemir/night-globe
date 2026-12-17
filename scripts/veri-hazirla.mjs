// Natural Earth (kamu malisi) -> public/geo/ kompakt dosyalar. Yeniden uretilebilir.
//   node scripts/veri-hazirla.mjs [--lang en|tr] [--ham <klasor>] [--cikti <klasor>]
// Varsayilan --lang en -> public/geo (NAME, Ingilizce); --lang tr -> public/geo/tr (NAME_TR, yoksa NAME). Ikisi de commit'li.
// Ham GeoJSON repoya girmez: varsayilan <os.tmpdir>/night-globe-ne (yoksa indirilir). Surum sabit (NE_TAG).
// Sinir cizgileri (opt-in layers.borders): sinir.bin, dil bagimsiz, yalniz --lang en kosusunda public/geo/ altina yazilir.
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
  // Sinir cizgileri: ulke (kara sinirlari) + il/eyalet (admin-1). Ikisi de 10m (il cizgileri ulke sinirinda ayni noktada biter).
  // tol: Douglas-Peucker toleransi (derece; 0.02 ~ 2.2 km, en yakin zoom 4.5'te < 1 px). Su gostergesi (boundary indicator) alinmaz.
  sinir: { kaynak: 'ne_10m_admin_0_boundary_lines_land', kaynak1: 'ne_10m_admin_1_states_provinces_lines', step: 0.01, tol: 0.02, disla: ['Admin-1 boundary indicator'] },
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

/** Douglas-Peucker (duzlem, derece). pts: [[lon, lat]]; uclar korunur. */
export function sadelestir(pts, tol) {
  if (pts.length < 3 || !(tol > 0)) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop();
    const [ax, ay] = pts[a], [bx, by] = pts[b], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    let md = -1, mi = -1;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = pts[i];
      const t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
      const ex = ax + t * dx - px, ey = ay + t * dy - py, d = ex * ex + ey * ey;
      if (d > md) { md = d; mi = i; }
    }
    if (md > tol * tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Uc uca degen parcalari zincirler (yon gerekirse cevrilir): daha az parca, daha iyi sadelestirme. Sirasi belirleyici. */
export function zincirle(parts) {
  const key = (p) => `${p[0]},${p[1]}`;
  const ends = new Map();
  const add = (k, i) => (ends.get(k) || ends.set(k, []).get(k)).push(i);
  parts.forEach((l, i) => { add(key(l[0]), i); add(key(l[l.length - 1]), i); });
  const used = new Uint8Array(parts.length), out = [];
  const next = (k) => (ends.get(k) || []).find((j) => !used[j]);
  for (let i = 0; i < parts.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    let c = parts[i].slice();
    for (let dir = 0; dir < 2; dir++) {
      for (;;) {
        const k = key(c[c.length - 1]), j = next(k);
        if (j === undefined) break;
        used[j] = 1;
        const l = parts[j];
        c = c.concat((key(l[0]) === k ? l : l.slice().reverse()).slice(1));
      }
      c.reverse();
    }
    out.push(c);
  }
  return out;
}

const uint = (out, v) => { while (v >= 128) { out.push((v % 128) | 128); v = Math.floor(v / 128); } out.push(v); }; // LEB128
const vint = (out, v) => uint(out, v < 0 ? -2 * v - 1 : 2 * v); // zigzag

/**
 * Sinir cizgileri -> sinir.bin (NGB1). Bicim: 'NGB1', uvarint S (1/step), uvarint n0 (ulke cizgisi), uvarint n1 (il cizgisi), sonra
 * n0 + n1 cizgi: uvarint k (>= 2), k x (zigzag varint dlon, dlat); varint = LEB128 (7 bit, dusuk once) S biriminde; fark akistaki bir onceki noktaya gore (ilk nokta 0,0'a).
 * Kuantize sonrasi ardisik ayni nokta atilir; 2 noktadan kisa cizgi yazilmaz.
 */
export function sinirlar(geo0, geo1, { step, tol, disla = [] }) {
  const parcala = (g, ok = () => true) => g.features.flatMap((f) => {
    if (!f.geometry || !ok(f.properties)) return [];
    return f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [];
  });
  const S = Math.round(1 / step);
  const hazirla = (parts) => zincirle(parts).map((l) => {
    const q = sadelestir(l, tol).map(([x, y]) => [Math.round(x * S), Math.round(y * S)]);
    return q.filter((p, i) => i === 0 || p[0] !== q[i - 1][0] || p[1] !== q[i - 1][1]);
  }).filter((l) => l.length >= 2);
  const L0 = hazirla(parcala(geo0)), L1 = hazirla(parcala(geo1, (p) => !disla.includes(p.FEATURECLA)));
  const out = [78, 71, 66, 49]; // 'NGB1'
  uint(out, S); uint(out, L0.length); uint(out, L1.length);
  let px = 0, py = 0, np = 0;
  for (const l of [...L0, ...L1]) {
    uint(out, l.length);
    for (const [x, y] of l) { vint(out, x - px); vint(out, y - py); px = x; py = y; }
    np += l.length;
  }
  return { buf: Buffer.from(out), n0: L0.length, n1: L1.length, np };
}

const gz = (b) => zlib.gzipSync(b, { level: 9 }).length;

export async function calistir({ ham, cikti, lang = 'en' }) {
  await indir(ham, [AYAR.sehir.kaynak, AYAR.ulke.kaynak, ...(lang === 'en' ? [AYAR.sinir.kaynak, AYAR.sinir.kaynak1] : [])]);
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
  if (lang === 'en') { // sinir.bin dil bagimsiz: yalniz kok geo/ klasorune
    const b = AYAR.sinir, rd = (n) => JSON.parse(fs.readFileSync(path.join(ham, `${n}.geojson`), 'utf8'));
    const r = sinirlar(rd(b.kaynak), rd(b.kaynak1), b);
    yaz('sinir.bin', r.buf, { ulke: r.n0, il: r.n1, nokta: r.np });
  }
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
