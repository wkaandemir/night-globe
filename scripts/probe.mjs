// Dispose / sizinti probu: demo/probe.html'i headless Chrome (swiftshader) ile acar,
// kontrol tablosunu yazar. Konsolda "Too many active WebGL contexts" gorulurse BASARISIZ.
// Zaman asimli; tarayici ve sunucu finally'de kapatilir. Cikis kodu: 0 = hepsi gecti.

import { createServer } from 'vite';
import { chromium } from 'playwright';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { panelChecks } from './probe-panel.mjs';
import { peopleChecks } from './probe-people.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const HARD_TIMEOUT_MS = 300_000;
const killer = setTimeout(() => {
  console.error('SURE ASIMI: zorla cikis');
  process.exit(3);
}, HARD_TIMEOUT_MS);

let server, browser;
try {
  // PROBE_PORT: gelistirme sunucusu (5199) acikken baska portta kosmak icin.
  const port = Number(process.env.PROBE_PORT) || undefined;
  server = await createServer({ root: ROOT, configFile: resolve(ROOT, 'vite.config.js'), logLevel: 'error', ...(port ? { server: { port, strictPort: true } } : {}) });
  await server.listen();
  const base = `http://localhost:${server.config.server.port}`;
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    timeout: 60_000,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--use-gl=angle'],
  });
  const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
  const ctxWarnings = [];
  page.on('console', (m) => {
    const t = m.text();
    if (/too many active webgl contexts/i.test(t)) ctxWarnings.push(t);
    if (m.type() === 'error') console.error('[page]', t);
  });
  page.on('pageerror', (e) => console.error('[pageerror]', e.message));

  await page.goto(`${base}/demo/probe.html`, { timeout: 60_000 });
  await page.waitForFunction(() => window.__probe, null, { timeout: 240_000, polling: 500 });
  const res = await page.evaluate(() => window.__probe);
  res.push({ ad: 'konsolda "Too many active WebGL contexts" yok', gecti: ctxWarnings.length === 0, ayrinti: ctxWarnings.length });

  // ?perf=1 gostergesi (demo/perfBox.js): ?perf=1 iken #perfbox gorunur, metni dolar, 390 px'de tasmaz, tiklamayi gecirir;
  // ?perf yokken (ve ?perf=0) #perfbox YOK. 390 px telefon genisligi.
  {
    const pp = await browser.newPage({ viewport: { width: 390, height: 700 } });
    try {
      await pp.goto(`${base}/demo/index.html?perf=1`, { timeout: 60_000 });
      await pp.waitForFunction(() => document.getElementById('perfbox')?.textContent.includes('tier'), null, { timeout: 120_000, polling: 500 });
      const on = await pp.evaluate(() => {
        const b = document.getElementById('perfbox');
        const r = b.getBoundingClientRect();
        return { text: b.textContent, left: r.left, right: r.right, w: r.width, h: r.height, pe: getComputedStyle(b).pointerEvents, vw: innerWidth };
      });
      const sigOn = on.w > 0 && on.h > 0 && on.left >= 0 && on.right <= on.vw && on.pe === 'none' && /fps/.test(on.text) && /dpr/.test(on.text);
      const sigOff = [];
      for (const qs of ['', '?perf=0']) {
        await pp.goto(`${base}/demo/index.html${qs}`, { timeout: 60_000 });
        await pp.waitForFunction(() => window.__earthReady === true || window.__earthError, null, { timeout: 120_000, polling: 500 });
        await pp.waitForTimeout(1500); // lazy import + 1 sn guncelleme suresi kadar bekle: yine de kutu olmamali
        sigOff.push(await pp.evaluate(() => document.getElementById('perfbox') === null));
      }
      res.push({ ad: 'demo ?perf=1: #perfbox gorunur, 390 px\'de tasmaz; ?perf yok / ?perf=0: kutu yok', gecti: sigOn && sigOff.every(Boolean), ayrinti: `on=${sigOn} off=${sigOff.join(',')} sol=${on.left} sag=${on.right}/${on.vw}` });
    } catch (e) {
      res.push({ ad: 'demo ?perf=1: #perfbox gorunur, 390 px\'de tasmaz; ?perf yok / ?perf=0: kutu yok', gecti: false, ayrinti: String(e.message).slice(0, 200) });
    } finally {
      await pp.close().catch(() => {});
    }
  }

  // gece yamasi. zoom <= 3.5: 0 ag istegi; zoom 6: karolar gelir (parca tembel yuklenir); dispose temiz.
  // 0 kullanicida yama acik = kapali piksel esitligi vitest + out/yama-ornek olcumunde (max fark 0.0). Karo gelmezse (ag yok) ATLANDI.
  {
    const ad = 'gece yamasi: zoom <= 3.5 -> 0 karo istegi; zoom 6 -> karolar; dispose sonrasi canvas yok, hata yok';
    const pp = await browser.newPage({ viewport: { width: 800, height: 500 } });
    const reqs = [], errs = [];
    pp.on('request', (r) => { if (r.url().includes('gibs.earthdata.nasa.gov') && !/manifest.bin$/.test(r.url())) reqs.push(r.url()); }); // manifest istegi karo sayilmaz
    pp.on('pageerror', (e) => errs.push(e.message));
    try {
      await pp.goto(`${base}/demo/index.html?rotate=0&users=0&names=0`, { timeout: 60_000 });
      await pp.waitForFunction(() => window.__earthReady || window.__earthError, null, { timeout: 120_000, polling: 500 });
      const low = await pp.evaluate(async () => {
        const e = window.__earth;
        for (const z of [1, 3, 3.5]) { e.setView({ lat: 41, lon: 29, zoom: z }); await new Promise((r) => setTimeout(r, 150)); }
        return e.getPatchStats();
      });
      const n0 = reqs.length;
      await pp.evaluate(() => window.__earth.setView({ lat: 41.01, lon: 28.98, zoom: 6 }));
      let got = null;
      try {
        await pp.waitForFunction(() => { const s = window.__earth.getPatchStats?.(); return s && s.inflight === 0 && s.queued === 0 && s.shown; }, null, { timeout: 90_000, polling: 400 });
        got = await pp.evaluate(() => window.__earth.getPatchStats());
      } catch (_) { got = null; }
      if (!got) {
        res.push({ ad, gecti: false, skipped: true, ayrinti: `ATLANDI: karo gelmedi (ag erisimi?) istek=${reqs.length - n0}` });
      } else {
        await pp.evaluate(() => window.__earth.dispose());
        const left = await pp.evaluate(() => document.querySelectorAll('canvas').length);
        const ok = low === null && n0 === 0 && got.tiles >= 12 && got.requests === reqs.length - n0 && left === 0 && errs.length === 0;
        res.push({ ad, gecti: ok, ayrinti: `alt-esik istek=${n0} stats=${JSON.stringify(low)} zoom6 karo=${got.tiles} istek=${reqs.length - n0} seviye=${got.level} dispose sonrasi canvas=${left} hata=${errs.length}` });
      }
    } catch (e) {
      res.push({ ad, gecti: false, ayrinti: String(e.message).slice(0, 200) });
    } finally {
      await pp.close().catch(() => {});
    }
  }

  // layers.daylight gercek WebGL'de: shader derlenir, gunes tarafi karsi taraftan parlak, zoom 3.2'de acik = kapali.
  {
    const ad = 'daylight: shader hatasi yok, gunes tarafi parlak, zoom 3.2 acik = kapali';
    const pp = await browser.newPage({ viewport: { width: 600, height: 600 } });
    const errs = [];
    pp.on('pageerror', (e) => errs.push(e.message));
    pp.on('console', (m) => { if (/shader error|not compiled/i.test(m.text())) errs.push(m.text()); });
    // iki yarinin ortalama parlakligi [sol, sag]
    const halves = async () => pp.evaluate(async (b64) => {
      const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
      const c = new OffscreenCanvas(img.width, img.height).getContext('2d');
      c.drawImage(img, 0, 0);
      const d = c.getImageData(0, 0, img.width, img.height).data, s = [0, 0];
      for (let i = 0; i < d.length; i += 4) s[(i / 4) % img.width < img.width / 2 ? 0 : 1] += d[i] + d[i + 1] + d[i + 2];
      return s.map((v) => v / (d.length / 8) / 3);
    }, (await pp.screenshot()).toString('base64'));
    try {
      const near = [], side = [];
      for (const [day, az] of [[1, 0], [1, 180], [0, 0]]) {
        await pp.goto(`${base}/demo/index.html?daylight=${day}&az=${az}&rotate=0&users=0&names=0&stars=0&clean=1`, { timeout: 60_000 });
        await pp.waitForFunction(() => window.__earthReady || window.__earthError, null, { timeout: 120_000, polling: 300 });
        await pp.evaluate(() => window.__earth.setView({ lat: 39, lon: 35, zoom: 1 }));
        await pp.waitForTimeout(400);
        side.push(await halves());
        if (az === 180) continue;
        await pp.evaluate(() => window.__earth.setView({ lat: 39, lon: 35, zoom: 3.2 }));
        await pp.waitForTimeout(2000);
        near.push(await pp.screenshot());
      }
      const same = near[0].equals(near[1]);
      const ok = errs.length === 0 && side[0][1] > side[0][0] * 1.4 && side[1][0] > side[1][1] * 1.4 && side[2][1] < side[2][0] * 1.3 && same;
      res.push({ ad, gecti: ok, ayrinti: `sol/sag az0=${side[0].map((v) => v.toFixed(1))} az180=${side[1].map((v) => v.toFixed(1))} kapali=${side[2].map((v) => v.toFixed(1))} zoom3.2 ayni=${same} hata=${errs.length}` });
    } catch (e) {
      res.push({ ad, gecti: false, ayrinti: String(e.message).slice(0, 200) });
    } finally {
      await pp.close().catch(() => {});
    }
  }

  // demo ayar paneli: kayit, dokunma alani, disari dokunma, inert, ?perf=1 kutusu
  res.push(...await panelChecks(browser, base));
  // demo "People" modu: balonlar, seviyeler, ayardan yeni kure
  res.push(...await peopleChecks(browser, base));

  // Atlanan kontrol (skipped: true, ayrinti "ATLANDI: ...") fail sayilmaz ve gecti de sayilmaz: "x/y (z atlandi)", y atlananlar haric.
  let fail = 0, skipped = 0;
  for (const r of res) {
    if (r.skipped) skipped++;
    else if (!r.gecti) fail++;
    console.log(`${r.skipped ? 'ATLANDI' : r.gecti ? 'GECTI ' : 'KALDI '} ${r.ad}${r.ayrinti ? '  [' + r.ayrinti + ']' : ''}`);
  }
  const ran = res.length - skipped;
  console.log(`${ran - fail}/${ran} gecti (${skipped} atlandi)`);
  process.exitCode = fail ? 1 : 0;
} catch (e) {
  console.error('HATA', e.message);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) await server.close().catch(() => {});
  clearTimeout(killer);
}
