// Ekran goruntusu: Vite dev sunucusunu programatik baslatir, Chrome (headless, swiftshader)
// ile demo'yu acar, PNG alir; --compose ile out/yan-yana.png (sol hedef 8, sag render) uretir.
// Her kosu zaman asimli; tarayici ve sunucu finally'de kapatilir.
//
// Kullanim: node scripts/shot.mjs [--q "lat=8&lon=40"] [--name render] [--w 1672 --h 941] [--compose] [--wait 1500] [--out <klasor>]
// --wait: hazir olduktan sonra ek bekleme (ms; tembel katmanlar, ornegin sinir cizgileri, kullanici noktalari). --out: PNG klasoru (varsayilan out/).

import { createServer } from 'vite';
import { chromium } from 'playwright';
import { readFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TARGET = resolve(ROOT, '..', '  (8).png'); // dosya adi iki bosluk ile baslar
const OUT0 = resolve(ROOT, 'out');
const HARD_TIMEOUT_MS = 240_000;

const args = process.argv.slice(2);
const arg = (k, d) => {
  const i = args.indexOf('--' + k);
  return i >= 0 ? args[i + 1] : d;
};
const W = Number(arg('w', 1672));
const H = Number(arg('h', 941));
const name = arg('name', 'render');
// Demo varsayilani tam kure; hedef (8) olcumu kirpik kadraj ister. frame verilmediyse hedefe sabitle.
const q0 = arg('q', '');
const q1 = /(^|&)frame=/.test(q0) ? q0 : `frame=hedef${q0 ? '&' + q0 : ''}`;
// Demo varsayilan olarak doner; ekran goruntusu sabit olsun diye rotate verilmediyse rotate=0 basa eklenir.
const query = /(^|&)rotate=/.test(q1) ? q1 : `rotate=0&${q1}`;
const compose = args.includes('--compose');
const scheme = arg('scheme', 'dark');
const OUT = resolve(arg('out', OUT0));
const WAIT = Number(arg('wait', 0));

const killer = setTimeout(() => {
  console.error('SURE ASIMI: zorla cikis');
  process.exit(3);
}, HARD_TIMEOUT_MS);

let server, browser;
try {
  mkdirSync(OUT, { recursive: true });
  server = await createServer({ root: ROOT, configFile: resolve(ROOT, 'vite.config.js'), logLevel: 'error' });
  await server.listen();
  const base = `http://localhost:${server.config.server.port}`;

  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    timeout: 60_000,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--use-gl=angle'],
  });
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, colorScheme: scheme });
  const page = await ctx.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error') console.error('[page]', m.text());
    else if (m.text().startsWith('earthInfo')) console.log('[page]', m.text());
  });
  page.on('pageerror', (e) => console.error('[pageerror]', e.message));

  const t0 = Date.now();
  await page.goto(`${base}/demo/index.html?${query}`, { timeout: 60_000 });
  await page.waitForFunction(() => window.__earthReady || window.__earthError, null, { timeout: 150_000, polling: 250 });
  const err = await page.evaluate(() => window.__earthError);
  if (err) throw new Error(err);
  if (WAIT > 0) await page.waitForTimeout(WAIT);
  const shot = resolve(OUT, `${name}.png`);
  await page.screenshot({ path: shot, timeout: 60_000 });
  console.log(`OK ${shot} (${Date.now() - t0} ms)`);

  if (compose) {
    const left = 'data:image/png;base64,' + readFileSync(TARGET).toString('base64');
    const right = 'data:image/png;base64,' + readFileSync(shot).toString('base64');
    const cp = await browser.newPage({ viewport: { width: 1672 * 2, height: 941 }, deviceScaleFactor: 1 });
    await cp.setContent(
      `<html><body style="margin:0;background:#000;display:flex">
        <img src="${left}" style="width:1672px;height:941px;display:block">
        <img src="${right}" style="width:1672px;height:941px;display:block">
      </body></html>`,
      { timeout: 30_000 },
    );
    await cp.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 30_000 });
    const yy = resolve(OUT, 'yan-yana.png');
    await cp.screenshot({ path: yy, timeout: 30_000 });
    console.log(`OK ${yy}`);
  }
} catch (e) {
  console.error('HATA', e.message);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) await server.close().catch(() => {});
  clearTimeout(killer);
}
