// Demo "People" modu ve sehir sokaklari kontrolleri (gercek Chrome). probe.mjs cagirir; tek basina: node scripts/probe-people.mjs (PROBE_PORT ile baska port).
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const FAST = 'rotate=0&users=0&clouds=0&patch=0&quality=low';
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' };
const DESK = { viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' };
const BALLOON = '.ng-people button';

/** @returns {Promise<{ad: string, gecti: boolean, ayrinti: string}[]>} */
export async function peopleChecks(browser, base) {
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
      const level = (want) => page.waitForFunction((l) => window.__people?.level() === l, want);
      const bad = [];
      const ok = (cond, what) => { if (!cond) bad.push(what); };
      await fn({ page, open, level, ok });
      ok(errs.length === 0, `konsol: ${errs.slice(0, 2).join(' / ')}`);
      return { ad: `kisiler: ${ad}`, gecti: bad.length === 0, ayrinti: bad.join('; ') };
    } catch (e) {
      return { ad: `kisiler: ${ad}`, gecti: false, ayrinti: `HATA ${e.message.split('\n')[0]}` };
    } finally {
      await ctx.close().catch(() => {});
    }
  };
  const inside = (page) => page.evaluate((s) => {
    const r = document.querySelector(s).closest('.ng-people > *').getBoundingClientRect();
    return r.width > 100 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
  }, BALLOON);

  const drawn = (page) => page.evaluate(() => {
    const { geometry } = __earth.scene.getObjectByProperty('isGroup', true).children.find((o) => o.userData.overlay === 'city-detail' && o.isLineSegments);
    return Math.min(geometry.index.count, geometry.drawRange.count);
  });
  const choose = (page, value) => page.evaluate((v) => {
    const select = document.querySelector('select[aria-label="City streets"]');
    select.value = v;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);

  return Promise.all([
    run('dugmeyle acilir, balondan sehre ve kisiye gidilir, kapaninca iz kalmaz', DESK, async ({ page, open, level, ok }) => {
      await open();
      const before = await page.evaluate(() => ({ hint: hint.innerText, lit: __earth.getUserStats().lit }));
      ok(await page.evaluate(() => !performance.getEntriesByType('resource').some(({ name }) => name.includes('/people/index') || name.includes('/demo/people'))), 'acilmadan yuklendi');
      await page.click('#pb');
      await level('country');
      await page.waitForSelector(BALLOON);
      ok(await page.evaluate(() => pb.getAttribute('aria-pressed') === 'true' && location.search.includes('people=1')), 'dugme ya da adres');
      ok(await page.evaluate(() => ucount.disabled && __earth.getUserStats().lit > 0), 'isiklar kisilerin degil');
      ok(await inside(page), 'balon ekrandan tasiyor');
      await page.click(BALLOON); // "See people"
      await level('city');
      await page.waitForFunction((s) => document.querySelector(s)?.textContent === 'Next person', BALLOON);
      const first = await page.evaluate(() => document.querySelector('.ng-people').textContent);
      await page.click(BALLOON);
      await page.waitForFunction((t) => document.querySelector('.ng-people').textContent !== t, first);
      await page.click('#reset');
      await level('world');
      ok(await page.evaluate((s) => !document.querySelector(s)?.checkVisibility({ visibilityProperty: true, opacityProperty: true }), BALLOON), 'dunyada balon kaldi');
      await page.click('#pb');
      await page.waitForFunction(() => window.__people === null);
      const after = await page.evaluate(() => ({ hint: hint.innerText, lit: __earth.getUserStats().lit, dom: document.querySelectorAll('.ng-people').length, people: window.__people, qs: location.search }));
      ok(after.hint === before.hint && after.lit === before.lit && after.dom === 0 && after.people === null && !after.qs.includes('people'), `iz kaldi ${JSON.stringify(after)}`);
    }),
    run('telefonda ?people=1 ile acilir, balon dokunusla calisir', PHONE, async ({ page, open, level, ok }) => {
      await open('&people=1');
      await level('country');
      await page.waitForSelector(BALLOON);
      ok(await inside(page), 'balon ekrandan tasiyor');
      const box = await page.locator('#nav').boundingBox();
      ok(box.x >= 0 && box.x + box.width <= 390, 'alt cubuk tasiyor');
      await page.tap(BALLOON);
      await level('city');
      await page.waitForFunction((s) => document.querySelector(s)?.textContent === 'Next person', BALLOON);
      ok(await inside(page), 'kisi balonu ekrandan tasiyor');
    }),
    run('Istanbul sokaklari gelir, haritada yazi cikmaz, sade secilir, kapaninca yakinlik siniri geri doner', DESK, async ({ page, open, level, ok }) => {
      await open('&zmax=10');
      const before = await page.evaluate(() => __earth.config.zoomRange[1]);
      await page.click('#pb');
      await level('country');
      await page.evaluate(() => __people.openCity('İstanbul'));
      await level('city');
      await page.waitForFunction(() => window.__streets?.stats().cities.istanbul === 'ok');
      ok(await page.evaluate(() => !document.querySelector('a[href*="://"]') && !/©|OpenStreetMap/.test(document.body.innerText)), 'haritada kaynak yazisi');
      const dense = await drawn(page);
      await choose(page, 'Simple');
      ok((await drawn(page)) < dense, 'sade secilince ara sokaklar kaldi');
      ok(new URL(page.url()).searchParams.get('streets') === 'simple', 'sade secimi adreste yok');
      ok(await page.evaluate(() => __earth.getView().zoom > 10), 'sehre yeterince yaklasmadi');
      await page.evaluate(() => __people.openCity('Konya'));
      await page.waitForFunction(() => window.__streets?.stats().cities.konya === 'ok');
      await page.click('#pb');
      await page.waitForFunction(() => window.__people === null);
      const after = await page.evaluate(() => ({ max: __earth.config.zoomRange[1], zoom: __earth.getView().zoom, streets: window.__streets !== null }));
      ok(after.max === before && after.zoom <= before && after.streets, `iz kaldi ${JSON.stringify(after)}`);
    }),
    run('sokaklar kisiler kapaliyken de gelir, sade ve yogun secilir, yeni kurede surer', DESK, async ({ page, open, ok }) => {
      await open('&streets=simple');
      const konya = () => page.waitForFunction(() => window.__streets?.stats().cities.konya === 'ok' && __earth.getView().zoom === 16);
      await page.evaluate(() => __earth.setView({ lat: 37.87, lon: 32.49, zoom: 16 }));
      await konya();
      ok(await page.evaluate(() => !window.__people), 'kisiler acik');
      const simple = await drawn(page);
      await choose(page, 'Dense');
      const dense = await drawn(page);
      ok(simple > 0 && simple < dense, `adresten sade ${simple}, yogun ${dense}`);
      await choose(page, 'Simple');
      const old = await page.evaluateHandle(() => ({ earth: __earth, streets: __streets }));
      await page.evaluate(() => { const c = document.querySelector('#ng-set input[aria-label="Max zoom"]'); c.value = '20'; for (const t of ['input', 'change']) c.dispatchEvent(new Event(t, { bubbles: true })); });
      await page.waitForFunction((o) => __earth !== o.earth && window.__streets && __streets !== o.streets, old);
      await konya();
      ok((await drawn(page)) === simple, 'yeni kurede sade secimi kayboldu');
    }),
    run('ayardan yeni kure kurulunca surer, yakinlik yetmeyince kapanir', DESK, async ({ page, open, level, ok }) => {
      await open('&people=1&settings=1');
      await level('country');
      const zoomTo = async (value) => {
        const old = await page.evaluateHandle(() => __earth);
        await page.evaluate((v) => {
          const input = document.querySelector('input[aria-label="Max zoom"]');
          input.value = v;
          for (const type of ['input', 'change']) input.dispatchEvent(new Event(type, { bubbles: true }));
        }, String(value));
        await page.waitForFunction((o) => __earth !== o, old);
      };
      await zoomTo(12);
      ok(await page.evaluate(() => window.__people?.level() === 'country' && document.querySelectorAll('.ng-people').length === 1), 'yeni kurede yok ya da iki tane');
      await zoomTo(6);
      ok(await page.evaluate(() => window.__people === null && pb.disabled && pb.title !== '' && !location.search.includes('people')), 'yakinlik 6 iken acik');
    }),
  ]);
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
    const res = await peopleChecks(browser, `http://localhost:${port}`);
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
