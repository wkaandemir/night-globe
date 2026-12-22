// Demo ayar paneli kontrolleri (gercek Chrome). probe.mjs cagirir; tek basina: node scripts/probe-panel.mjs (PROBE_PORT ile baska port).
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const FAST = 'rotate=0&users=0&map=0&clouds=0&patch=0&quality=low';
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const DESK = { viewport: { width: 1440, height: 900 } };
const KEY = 'ng-settings-open-2';

/** @returns {Promise<{ad: string, gecti: boolean, ayrinti: string}[]>} */
export async function panelChecks(browser, base) {
  const run = async (ad, dev, fn) => {
    const ctx = await browser.newContext(dev);
    const errs = [];
    try {
      const page = await ctx.newPage();
      page.setDefaultTimeout(60_000);
      page.on('pageerror', (e) => errs.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
      const open = async (qs = '') => {
        await page.goto(`${base}/demo/index.html?${FAST}${qs}`);
        await page.waitForFunction(() => window.__earthError || (window.__earthReady && document.getElementById('ng-set-btn')));
        await page.evaluate(() => window.__usersReady);
      };
      const bad = [];
      const ok = (cond, what) => { if (!cond) bad.push(what); };
      await fn({ page, ctx, open, ok });
      ok(errs.length === 0, `konsol: ${errs.slice(0, 2).join(' / ')}`);
      return { ad: `panel: ${ad}`, gecti: bad.length === 0, ayrinti: bad.join('; ') };
    } catch (e) {
      return { ad: `panel: ${ad}`, gecti: false, ayrinti: String(e.message).slice(0, 200) };
    } finally {
      await ctx.close().catch(() => {});
    }
  };
  const isOpen = (p) => p.evaluate(() => document.getElementById('ng-set').classList.contains('open'));
  const saved = (p) => p.evaluate((k) => localStorage.getItem(k), KEY);
  const view = (p) => p.evaluate(() => JSON.stringify(window.__earth.getView()));

  return [
    ...await Promise.all([
      run('eski kayit paneli acmaz; kaydi yalniz dugme yazar', DESK, async ({ page, open, ok }) => {
        await page.addInitScript(() => localStorage.setItem('ng-settings-open', '1'));
        await open();
        ok(!(await isOpen(page)), 'eski kayitla acik geldi');
        ok((await saved(page)) === null, 'acilista kayit yazildi');
        await open('&settings=1');
        ok(await isOpen(page), '?settings=1 acmadi');
        ok((await saved(page)) === null, '?settings=1 kayit yazdi');
        await page.click('#ng-set-btn');
        ok((await saved(page)) === '0', 'kapatma yazilmadi');
        await page.click('#ng-set-btn');
        ok((await saved(page)) === '1', 'acma yazilmadi');
        await open();
        ok(await isOpen(page), 'secim hatirlanmadi');
      }),
      run('Settings ve Reset zemini en az 0,85 opak (hover dahil); farede siki', DESK, async ({ page, open, ok }) => {
        await open();
        for (const id of ['#ng-set-btn', '#reset']) {
          for (const state of ['normal', 'hover']) {
            if (state === 'hover') await page.hover(id); else await page.mouse.move(700, 450);
            const s = await page.$eval(id, (e) => ({ bg: getComputedStyle(e).backgroundColor, h: e.getBoundingClientRect().height }));
            const n = s.bg.match(/[\d.]+/g).map(Number);
            ok((n[3] ?? 1) >= 0.85, `${id} ${state} ${s.bg}`);
            ok(s.h < 36, `${id} farede ${s.h} px`);
          }
        }
      }),
      run('dokunmatikte her denetim en az 44x44 px', PHONE, async ({ page, open, ok }) => {
        await open();
        const small = (sel) => page.evaluate(async (sel) => {
          const out = [];
          let n = 0;
          for (const e of document.querySelectorAll(sel)) {
            const t = e.type === 'checkbox' ? e.closest('label') : e; // etiket kutuyu degistirir
            t.scrollIntoView({ block: 'center' });
            const r = t.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
            // olcum yetmez: alanin kenarlari gercekten bu ogeye mi dokunuyor (ustunu baska oge ortmesin)
            const hit = [[-21, 0], [21, 0], [0, -21], [0, 21]].every(([dx, dy]) => t.contains(document.elementFromPoint(x + dx, y + dy)));
            n++;
            if (r.width < 44 || r.height < 44 || !hit) out.push(`${e.getAttribute('aria-label') || t.textContent || e.id} ${r.width.toFixed(0)}x${r.height.toFixed(0)}${hit ? '' : ' ortulu'}`);
          }
          return { n, out };
        }, sel);
        const closed = await small('#ng-set-btn, #reset');
        ok(closed.n === 2 && !closed.out.length, `kapali ${closed.n}: ${closed.out}`);
        await page.tap('#ng-set-btn');
        await page.evaluate(() => document.querySelectorAll('#ng-set details').forEach((d) => { d.open = true; }));
        await page.waitForTimeout(400); // acilma gecisi
        const all = await small('#ng-set-btn, #ng-set summary, #ng-set input, #ng-set select, #ng-set button');
        ok(all.n >= 45 && !all.out.length, `acik ${all.n}: ${all.out}`);
        ok(await page.$eval('#ng-set', (b) => b.scrollWidth <= b.clientWidth), 'panel yana tasiyor');
      }),
    ]),
    ...await Promise.all([
      run('telefonda disari dokunma kapatir, kure oynamaz, kayit degismez', PHONE, async ({ page, ctx, open, ok }) => {
        await open();
        const cdp = await ctx.newCDPSession(page);
        const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
        const drag = async (x, y, dx, dy) => {
          await touch('touchStart', x, y);
          for (let i = 1; i <= 6; i++) await touch('touchMove', x + (dx * i) / 6, y + (dy * i) / 6);
          await touch('touchEnd');
        };
        await page.tap('#ng-set-btn');
        await page.waitForTimeout(300);
        const v0 = await view(page);
        // icerisi: dokunma ve kaydirma kapatmaz
        await page.tap('#ng-set [data-sec=style] summary');
        await page.waitForTimeout(100);
        await drag(150, 700, 0, -400);
        await page.waitForTimeout(300);
        ok(await isOpen(page), 'panel ici dokunma/kaydirma kapatti');
        ok(await page.$eval('#ng-set', (b) => b.scrollTop > 50), 'panel kaymadi (deneme gecersiz)');
        // disarisi: cift dokunma ucurmaz
        await page.focus('#ng-set select');
        await page.touchscreen.tap(345, 422);
        ok(!(await isOpen(page)), 'disari dokunma kapatmadi');
        ok(await page.evaluate(() => document.activeElement.id === 'ng-set-btn'), 'odak dugmeye donmedi');
        await page.touchscreen.tap(345, 422);
        await page.waitForTimeout(1200);
        ok((await view(page)) === v0, 'dokunma kureyi oynatti');
        ok((await saved(page)) === '1', 'disari dokunma kaydi degistirdi');
        // disarida surukleme: kapatir, dondurmez
        await page.tap('#ng-set-btn');
        await drag(345, 422, -60, 40);
        ok(!(await isOpen(page)), 'disarida surukleme kapatmadi');
        ok((await view(page)) === v0, 'surukleme kureyi dondurdu');
        await page.waitForTimeout(2500); // Chrome kaydirmadan hemen sonraki dokunusu "kaymayi durdur" sayar, click uretmez
        // kapaninca geri gelen Reset ayni dokunusla basilmaz
        const r = await page.$eval('#reset', (b) => { const q = b.getBoundingClientRect(); b.addEventListener('click', () => { window.__resetHit = true; }); return { r: q.right, y: q.y + q.height / 2 }; });
        await page.tap('#ng-set-btn');
        ok(await isOpen(page), 'panel yeniden acilmadi (deneme gecersiz)');
        await page.touchscreen.tap(Math.max(r.r - 3, 303), r.y);
        await page.waitForTimeout(300);
        ok(!(await isOpen(page)) && !(await page.evaluate(() => window.__resetHit)), 'kapatan dokunma Reset\'e basti');
        // karsi deneme: panel kapaliyken ayni surukleme dondurur
        await drag(345, 422, -60, 40);
        ok((await view(page)) !== v0, 'kapaliyken surukleme calismiyor');
      }),
      run('kapaliyken inert: Tab panele girmez, odak dugmeye doner', DESK, async ({ page, open, ok }) => {
        await open();
        const tabs = async (n) => {
          let inside = 0;
          for (let i = 0; i < n; i++) { await page.keyboard.press('Tab'); inside += await page.evaluate(() => (document.getElementById('ng-set').contains(document.activeElement) ? 1 : 0)); }
          return inside;
        };
        ok((await tabs(12)) === 0, 'Tab kapali panele girdi');
        await page.click('#ng-set-btn');
        ok((await page.$eval('#ng-set', (b) => b.inert)) === false, 'acikken inert');
        ok((await tabs(12)) > 0, 'acikken Tab panele girmiyor');
        await page.focus('#ng-set select');
        await page.evaluate(() => document.getElementById('ng-set-btn').click()); // odagi tasimadan kapat
        ok(await page.evaluate(() => document.activeElement.id === 'ng-set-btn'), 'odak dugmeye donmedi');
        ok((await tabs(12)) === 0, 'kapandiktan sonra Tab panele girdi');
      }),
      run('telefonda ?perf=1 kutusu panel acikken de tam gorunur', PHONE, async ({ page, open, ok }) => {
        await open('&perf=1');
        await page.waitForFunction(() => document.getElementById('perfbox')?.textContent.includes('tier'));
        for (const state of ['kapali', 'acik']) {
          if (state === 'acik') { await page.tap('#ng-set-btn'); await page.waitForTimeout(400); }
          const s = await page.evaluate(() => {
            const b = document.getElementById('perfbox'), r = b.getBoundingClientRect();
            b.style.pointerEvents = 'auto'; // yalniz olcum: elementFromPoint kutuyu gorsun
            const top = [[3, 3], [r.width - 3, 3], [3, r.height - 3], [r.width - 3, r.height - 3]].every(([x, y]) => document.elementFromPoint(r.x + x, r.y + y) === b);
            b.style.pointerEvents = 'none';
            return { top, left: r.left, right: r.right, bottom: r.bottom, btn: document.getElementById('ng-set-btn').getBoundingClientRect().right, head: document.querySelector('#ng-set .head').getBoundingClientRect().bottom };
          });
          ok(s.top && s.right <= 390, `${state}: kutu ortulu ya da tasiyor`);
          ok(s.btn < s.left, `${state}: dugme kutuya degiyor`);
          if (state === 'acik') ok(s.head >= s.bottom, 'kutu panel iceriginin ustunde');
        }
      }),
    ]),
  ];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { createServer } = await import('vite');
  const { chromium } = await import('playwright');
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const port = Number(process.env.PROBE_PORT) || 5199;
  const killer = setTimeout(() => { console.error('SURE ASIMI: zorla cikis'); process.exit(3); }, 180_000);
  let server, browser;
  try {
    server = await createServer({ root, configFile: resolve(root, 'vite.config.js'), logLevel: 'error', server: { port, strictPort: true } });
    await server.listen();
    browser = await chromium.launch({ channel: 'chrome', headless: true, timeout: 60_000, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--use-gl=angle'] });
    const res = await panelChecks(browser, `http://localhost:${port}`);
    for (const r of res) console.log(`${r.gecti ? 'GECTI ' : 'KALDI '} ${r.ad}${r.ayrinti ? `  [${r.ayrinti}]` : ''}`);
    const fail = res.filter((r) => !r.gecti).length;
    console.log(`${res.length - fail}/${res.length} gecti`);
    process.exitCode = fail ? 1 : 0;
  } catch (e) {
    console.error('HATA', e.message);
    process.exitCode = 1;
  } finally {
    await browser?.close().catch(() => {});
    await server?.close().catch(() => {});
    clearTimeout(killer);
  }
}
