// Kapi 0: gzip boyut kapisi. `npm run build` sonunda calisir; cekirdek sinirini asarsa cikis kodu 1.
//
// KARARLAR (olculdu, 2026-11-27, vite 6.4.6):
// - KB = 1000 bayt. `vite build` raporu gzip sutununu bayt/1000 yazar (demo js 144559 bayt -> "144.56 kB").
// - Cekirdek = html'in <script type="module"> ile yukledigi ana giris js (demo-*.js). Lazy parcalar
//   (layer-*.js, geo) ayri satirda listelenir, cekirdege SAYILMAZ.
// - index.html toplama DAHIL DEGIL. Iki yol olculdu: yalniz js = 144559 bayt (144,56 KB), js + html =
//   144559 + 1633 = 146192 bayt (146,19 KB; fark 1,63 KB, 0,5 degil).
//   "vite build js sutunu" der, kart 9504805f "~144,6 KB" der: yalniz js eslesir. html bilgi satiri olarak basilir.
// - Pay < 2 KB (2000 bayt) ise uyari basar, kirmaz.
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join, resolve, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const KB = 1000;
const UYARI_PAY_BAYT = 2 * KB;

/**
 * Saf fonksiyon. dosyalar = [{ad, gzipBayt, cekirdek}]. Cekirdek toplami sinirKB * 1000 bayti asarsa gecti=false.
 * @returns {{gecti:boolean, cekirdekBayt:number, sinirBayt:number, payBayt:number, uyari:boolean, lazy:{ad:string,gzipBayt:number}[]}}
 */
export function checkBudget(dosyalar, sinirKB) {
  const cekirdekler = dosyalar.filter((d) => d.cekirdek);
  if (cekirdekler.length === 0) throw new Error('cekirdek dosya yok (ana giris js bulunamadi)');
  const cekirdekBayt = cekirdekler.reduce((t, d) => t + d.gzipBayt, 0);
  const sinirBayt = sinirKB * KB;
  const payBayt = sinirBayt - cekirdekBayt;
  return {
    gecti: cekirdekBayt <= sinirBayt,
    cekirdekBayt,
    sinirBayt,
    payBayt,
    uyari: payBayt < UYARI_PAY_BAYT,
    lazy: dosyalar.filter((d) => !d.cekirdek).map(({ ad, gzipBayt }) => ({ ad, gzipBayt })),
  };
}

function dosyaGez(dizin, uzanti, cikti = []) {
  for (const ad of readdirSync(dizin)) {
    const yol = join(dizin, ad);
    if (statSync(yol).isDirectory()) dosyaGez(yol, uzanti, cikti);
    else if (ad.endsWith(uzanti)) cikti.push(yol);
  }
  return cikti;
}

const gz = (yol) => gzipSync(readFileSync(yol)).length;
const kb = (bayt) => (bayt / KB).toFixed(2).padStart(8) + ' KB';

function main() {
  const arg = (ad, varsayilan) => {
    const i = process.argv.indexOf(ad);
    return i > 0 ? process.argv[i + 1] : varsayilan;
  };
  const dist = resolve(arg('--dist', 'dist'));
  const sinirKB = Number(arg('--limit', '150'));
  if (!existsSync(dist)) {
    console.error(`size-gate: dist yok: ${dist}`);
    return 1;
  }
  const htmller = dosyaGez(dist, '.html');
  const girisler = new Set();
  for (const html of htmller) {
    const kaynak = readFileSync(html, 'utf8');
    for (const etiket of kaynak.match(/<script\b[^>]*>/g) ?? []) {
      if (!/type=["']module["']/.test(etiket)) continue;
      const src = etiket.match(/\bsrc=["']([^"']+)["']/);
      if (src) girisler.add(resolve(dirname(html), src[1]));
    }
  }
  if (girisler.size === 0) {
    console.error('size-gate: html icinde <script type="module"> giris bulunamadi');
    return 1;
  }
  const dosyalar = dosyaGez(dist, '.js').map((yol) => ({
    ad: relative(dist, yol).split(sep).join('/'),
    gzipBayt: gz(yol),
    cekirdek: girisler.has(resolve(yol)),
  }));
  let r;
  try {
    r = checkBudget(dosyalar, sinirKB);
  } catch (e) {
    console.error(`size-gate: ${e.message}`);
    return 1;
  }
  console.log(`size-gate: gzip, 1 KB = ${KB} bayt, sinir ${sinirKB} KB`);
  for (const d of dosyalar.filter((x) => x.cekirdek)) console.log(`  cekirdek  ${kb(d.gzipBayt)}  ${d.ad}`);
  for (const d of r.lazy) console.log(`  lazy      ${kb(d.gzipBayt)}  ${d.ad}  (cekirdege sayilmaz)`);
  for (const h of htmller) console.log(`  html      ${kb(gz(h))}  ${relative(dist, h).split(sep).join('/')}  (bilgi, toplama dahil degil)`);
  console.log(`  pay       ${kb(r.payBayt)}  (sinir ${kb(r.sinirBayt).trim()}, cekirdek ${kb(r.cekirdekBayt).trim()})`);
  if (!r.gecti) {
    const adlar = dosyalar.filter((d) => d.cekirdek).map((d) => d.ad).join(', ');
    console.error(`size-gate: HATA cekirdek ${sinirKB} KB sinirini ${-r.payBayt} bayt asti (${adlar})`);
    return 1;
  }
  if (r.uyari) console.warn(`size-gate: UYARI pay ${r.payBayt} bayt (< 2 KB)`);
  console.log('size-gate: tamam');
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main());
}
