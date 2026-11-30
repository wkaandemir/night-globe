// Yakin zoom NASA 500 m gece yamasi: saf karo matematigi + createNightPatch (sahte karo yukleyici, sahte canvas).
// Sozlesme: zoom <= minZoom'da 0 istek; en cok `concurrency` eszamanli istek; oturum siniri; LRU; basarisiz karo 8k'da kalir ve onerror
// tur basina bir kez; antimeridyen/kutup kapali; eski yama yeni blok tamamlanana kadar kalir; dispose bekleyenleri abort eder.

import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import {
  PATCH_DEFAULTS, GIBS_URL_TEMPLATE, resolvePatch, tileDeg, tileGrid, tileUrl, kmPerPx, idealLevel, chooseLevel, planBlock, blockBox, blockTiles, patchWeight,
  createNightPatch, BLOCK, CANVAS_PX, RETRY_MS, LEVEL_MIN, LEVEL_MAX,
} from '../src/nightPatch.js';

const IST = { lat: 41.01, lon: 28.98 };
const pitchOf = (z) => { const s = Math.min(1, Math.max(0, (z - 1.3) / 2.3)); return 0.95 * s * s * (3 - 2 * s); };

describe('resolvePatch', () => {
  it('varsayilanlar: GIBS PNG sablonu, minZoom 3.5, 64 karo, 6 eszamanli, oturum 2000', () => {
    expect(resolvePatch(undefined)).toEqual(PATCH_DEFAULTS);
    expect(resolvePatch(true)).toEqual(PATCH_DEFAULTS);
    expect(PATCH_DEFAULTS).toMatchObject({ minZoom: 3.5, maxTiles: 64, concurrency: 6, sessionLimit: 2000 });
    expect(PATCH_DEFAULTS.urlTemplate).toBe(GIBS_URL_TEMPLATE);
    expect(GIBS_URL_TEMPLATE).toBe('https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/VIIRS_Black_Marble/default/2016-01-01/500m/{z}/{row}/{col}.png');
  });
  it('kismi ayar birlesir; gecersiz TypeError/RangeError', () => {
    expect(resolvePatch({ sessionLimit: 50, urlTemplate: 'https://cdn.x/{z}/{col}/{row}.webp' })).toMatchObject({ sessionLimit: 50, urlTemplate: 'https://cdn.x/{z}/{col}/{row}.webp', concurrency: 6 });
    expect(() => resolvePatch('x')).toThrow(TypeError);
    expect(() => resolvePatch([])).toThrow(TypeError);
    expect(() => resolvePatch({ urlTemplate: 'https://x/{z}/{row}' })).toThrow(TypeError); // {col} yok
    expect(() => resolvePatch({ urlTemplate: 5 })).toThrow(TypeError);
    for (const bad of [{ minZoom: 0 }, { minZoom: NaN }, { maxTiles: 10 }, { maxTiles: 64.5 }, { concurrency: 0 }, { concurrency: 17 }, { sessionLimit: 0 }, { sessionLimit: '9' }]) {
      expect(() => resolvePatch(bad), JSON.stringify(bad)).toThrow(RangeError);
    }
  });
});

describe('GIBS EPSG:4326 karo matematigi', () => {
  it('karo boyu 288/2^L derece; izgara seviye 7: 160 x 80, seviye 0: 2 x 1, seviye 4: 20 x 10', () => {
    expect(tileDeg(0)).toBe(288);
    expect(tileDeg(7)).toBe(2.25);
    expect(tileGrid(7)).toEqual({ cols: 160, rows: 80 });
    expect(tileGrid(0)).toEqual({ cols: 2, rows: 1 });
    expect(tileGrid(4)).toEqual({ cols: 20, rows: 10 });
  });
  it('URL sablonu {z}/{row}/{col}', () => {
    expect(tileUrl(GIBS_URL_TEMPLATE, 7, 21, 92)).toBe('https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/VIIRS_Black_Marble/default/2016-01-01/500m/7/21/92.png');
  });
  it('Istanbul seviye 7: blok satir 20..23, sutun 91..94 (merkez karo 21/92 icinde); kutu uv dogru', () => {
    const b = planBlock(IST.lat, IST.lon, 7);
    expect(b).toEqual({ level: 7, row0: 20, col0: 91 });
    const [u0, v0, u1, v1] = blockBox(b);
    const lonW = u0 * 360 - 180, lonE = u1 * 360 - 180, latS = v0 * 180 - 90, latN = v1 * 180 - 90;
    expect(lonE - lonW).toBeCloseTo(9, 9);
    expect(latN - latS).toBeCloseTo(9, 9);
    expect(IST.lon).toBeGreaterThan(lonW + 2.25 - 1e-9); // merkez ortadaki 2x2'de
    expect(IST.lon).toBeLessThan(lonE - 2.25 + 1e-9);
    expect(IST.lat).toBeLessThan(latN - 2.25 + 1e-9);
    expect(IST.lat).toBeGreaterThan(latS + 2.25 - 1e-9);
  });
  it('blok karolari merkeze yakin once; ilki merkez karo', () => {
    const t = blockTiles(planBlock(IST.lat, IST.lon, 7), IST.lat, IST.lon);
    expect(t).toHaveLength(BLOCK * BLOCK);
    expect(t[0]).toMatchObject({ level: 7, row: 21, col: 92 });
    expect(new Set(t.map((x) => x.key)).size).toBe(16);
  });
  it('histerezis: merkez ortadaki 2x2 karoda kaldikca blok ayni; cikinca yeniden ortalanir', () => {
    const b0 = planBlock(IST.lat, IST.lon, 7);
    expect(planBlock(IST.lat, IST.lon + 1.0, 7, b0)).toEqual(b0);
    expect(planBlock(IST.lat - 1.0, IST.lon, 7, b0)).toEqual(b0);
    const b1 = planBlock(IST.lat, IST.lon + 3.2, 7, b0);
    expect(b1.col0).toBeGreaterThan(b0.col0);
    expect(b1.row0).toBe(b0.row0);
    expect(planBlock(IST.lat, IST.lon, 6, b0).level).toBe(6); // seviye degisince yeni blok
  });
  it('antimeridyen ve |enlem| > 80: yama kapali (null)', () => {
    expect(planBlock(10, 179.5, 7)).toBeNull();
    expect(planBlock(10, -179.5, 7)).toBeNull();
    expect(planBlock(10, 180, 7)).toBeNull();
    expect(planBlock(80.5, 10, 7)).toBeNull();
    expect(planBlock(-85, 10, 7)).toBeNull();
    expect(planBlock(NaN, 10, 7)).toBeNull();
    expect(planBlock(0, 0, 7)).not.toBeNull(); // sifir noktasi kapali degil
    expect(planBlock(79, 10, 6)).not.toBeNull();
  });
});

describe('zoom olcegi ve seviye secimi (olcum: ekran merkezinde yuzey km/piksel)', () => {
  it('km/piksel (900 px, egim yok): zoom 4 -> ~1.395, zoom 8 -> ~0.392, zoom 12 -> ~0.179 (zoom dogrusal DEGIL, ~1/z^2)', () => {
    expect(kmPerPx(4, 900, 0)).toBeCloseTo(1.395, 2);
    expect(kmPerPx(8, 900, 0)).toBeCloseTo(0.392, 2);
    expect(kmPerPx(12, 900, 0)).toBeCloseTo(0.179, 2);
    expect(kmPerPx(4, 900, 0) / kmPerPx(8, 900, 0)).toBeGreaterThan(3); // zoom 2 kat, olcek 3,5 kat
  });
  it('egim olcegi buyutur (1 / sqrt(cos)); daha yuksek cizim tamponu piksel basina km azaltir', () => {
    expect(kmPerPx(8, 900, 0.95)).toBeCloseTo(kmPerPx(8, 900, 0) / Math.sqrt(Math.cos(0.95)), 6);
    expect(kmPerPx(8, 1800, 0.95)).toBeCloseTo(kmPerPx(8, 900, 0.95) / 2, 6);
  });
  it('seviye 7 (500 m) icin 1 piksel = 1 texel: 900 px yukseklikte zoom ~8.2 (tavan onerisi 8)', () => {
    const texel7 = 62.547 / 128;
    const at = (z) => texel7 / kmPerPx(z, 900, pitchOf(z)); // piksel / texel
    expect(at(8)).toBeGreaterThan(0.85);
    expect(at(8)).toBeLessThan(1.1);
    expect(at(12)).toBeGreaterThan(1.9); // 12'de 2 piksel/texel: bulanik buyutme
  });
  it('seviye: zoom 3.5-4 -> 5, zoom 5 -> 6, zoom 8 -> 7; [4, 7] sinirli; histerezis', () => {
    const lv = (z, prev = null) => chooseLevel(kmPerPx(z, 900, pitchOf(z)), prev);
    expect(lv(3.5)).toBe(5);
    expect(lv(5)).toBe(6);
    expect(lv(8)).toBe(7);
    expect(lv(30)).toBe(LEVEL_MAX);
    expect(chooseLevel(1000)).toBe(LEVEL_MIN);
    const x = idealLevel(kmPerPx(5, 900, pitchOf(5)));
    expect(x).toBeGreaterThan(5.4);
    expect(chooseLevel(kmPerPx(5, 900, pitchOf(5)), 5)).toBe(5); // |x - 5| < 0.75 -> kalir
    expect(chooseLevel(kmPerPx(5, 900, pitchOf(5)), 6)).toBe(6);
  });
  it('gorsel agirlik: <= minZoom + 0.2 -> 0, >= minZoom + 1 -> 1', () => {
    expect(patchWeight(3.5, 3.5)).toBe(0);
    expect(patchWeight(3.7, 3.5)).toBe(0);
    expect(patchWeight(4.5, 3.5)).toBe(1);
    expect(patchWeight(8, 3.5)).toBe(1);
    const mid = patchWeight(4.1, 3.5);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
  });
});

// ---- createNightPatch ----

function harness(over = {}) {
  let t = 0;
  const calls = []; // {url, signal, resolve, reject}
  const bitmaps = [];
  let auto = over.auto ?? true;
  let inflightNow = 0, maxInflight = 0;
  const loadTile = (url, signal) => new Promise((resolve, reject) => {
    const bm = { url, close: vi.fn() };
    bitmaps.push(bm);
    const c = { url, signal, resolve: () => resolve(bm), reject, done: false };
    calls.push(c);
    inflightNow++;
    maxInflight = Math.max(maxInflight, inflightNow);
    const fin = () => { inflightNow--; };
    const wrap = (f) => (v) => { if (!c.done) { c.done = true; fin(); } f(v); };
    c.resolve = () => { bm.delivered = true; wrap(resolve)(bm); };
    c.reject = wrap(reject);
    signal.addEventListener('abort', () => { if (!c.done) { c.done = true; fin(); reject(new DOMException('abort', 'AbortError')); } });
    if (auto) queueMicrotask(() => over.fail ? c.reject(new Error(over.fail)) : c.resolve());
  });
  const ctx = { cur: [], clearRect: vi.fn(() => { ctx.cur = []; }), drawImage: vi.fn((...a) => { ctx.cur.push(a); }) }; // cur = son birlestirmede cizilenler
  const canvas = { width: 0, height: 0, getContext: () => ctx };
  const uniforms = { uPatch: { value: null }, uPatchBox: { value: new THREE.Vector4(0, 0, 1, 1) }, uPatchOn: { value: 0 } };
  const errs = [];
  const win = { performance: { now: () => t }, setTimeout: (f) => setTimeout(f, 0), clearTimeout: (i) => clearTimeout(i) };
  const p = createNightPatch({
    cfg: resolvePatch({ urlTemplate: 'https://cdn.test/gece/v1/{z}/{row}/{col}.webp', ...over.cfg }), uniforms, getHeightPx: () => 900, onChange: over.onChange, onError: (e) => errs.push(e), win, loadTile, makeCanvas: () => canvas,
  });
  const flush = async () => { for (let i = 0; i < 8; i++) { t += 1000; await new Promise((r) => setTimeout(r, 2)); } };
  return {
    p, uniforms, errs, calls, bitmaps, ctx, canvas, flush, setAuto: (v) => { auto = v; },
    advance: (ms) => { t += ms; }, stats: () => ({ maxInflight }),
    view: (lat, lon, zoom) => p.update({ lat, lon, zoom, pitch: pitchOf(zoom) }),
  };
}

describe('createNightPatch: istek ve zoom kapisi', () => {
  it('zoom <= 3.5 (ve alti): 0 karo istegi, uPatchOn 0; 3.5\'un hemen ustu istek baslatir', async () => {
    const h = harness();
    for (const z of [0.5, 1, 2, 3, 3.5]) h.view(IST.lat, IST.lon, z);
    await h.flush();
    expect(h.calls).toHaveLength(0);
    expect(h.uniforms.uPatchOn.value).toBe(0);
    h.view(IST.lat, IST.lon, 3.51);
    expect(h.calls.length).toBeGreaterThan(0);
    h.p.dispose();
  });

  it('zoom 8: 16 karo, en cok 6 eszamanli; ilk istek merkez karo (7/21/92); URL sablondan', async () => {
    const h = harness({ auto: false });
    h.view(IST.lat, IST.lon, 8);
    expect(h.calls).toHaveLength(6); // eszamanli sinir
    expect(h.calls[0].url).toMatch(/\/gece\/v1\/7\/21\/92\.webp$/);
    // her biri cozuldukce siradaki gider
    for (let i = 0; i < 40 && h.calls.some((c) => !c.done); i++) { h.calls.filter((c) => !c.done).forEach((c) => c.resolve()); await h.flush(); }
    expect(h.calls).toHaveLength(16);
    expect(h.stats().maxInflight).toBeLessThanOrEqual(6);
    expect(h.p.stats().requests).toBe(16);
    h.p.dispose();
  });

  it('birlestirme: 16 karo 2048 canvas\'a j*512, i*512 konumunda cizilir; kutu ve uPatchOn ayarlanir; uPatch dokusu atanir', async () => {
    const onChange = vi.fn();
    const h = harness({ onChange });
    h.view(IST.lat, IST.lon, 8);
    await h.flush();
    expect(h.canvas.width).toBe(CANVAS_PX);
    expect(h.ctx.cur).toHaveLength(16);
    const pos = h.ctx.cur.map((c) => [c[1], c[2]]);
    expect(new Set(pos.map((q) => q.join(','))).size).toBe(16);
    expect(pos.every(([x, y]) => x % 512 === 0 && y % 512 === 0 && x < 2048 && y < 2048)).toBe(true);
    expect(h.uniforms.uPatchBox.value.toArray()).toEqual(blockBox(planBlock(IST.lat, IST.lon, 7)));
    expect(h.uniforms.uPatchOn.value).toBe(1);
    expect(h.uniforms.uPatch.value).toBeInstanceOf(THREE.CanvasTexture);
    expect(onChange).toHaveBeenCalled();
    expect(h.p.stats().shown).toEqual({ level: 7, row0: 20, col0: 91 });
    h.p.dispose();
  });

  it('zoom 3.5\'e donunce bekleyen istekler abort, uPatchOn 0; yama dokusu kalir (geri donuste ag yok)', async () => {
    const h = harness({ auto: false });
    h.view(IST.lat, IST.lon, 8);
    const sig = h.calls.map((c) => c.signal);
    h.view(IST.lat, IST.lon, 3);
    expect(sig.every((s) => s.aborted)).toBe(true);
    expect(h.uniforms.uPatchOn.value).toBe(0);
    h.p.dispose();
  });
});

describe('createNightPatch: yeniden ortalama, onbellek, siniri', () => {
  it('pan: eski yama (kutu + ciziler) yeni blok TAMAMLANANA kadar kalir; sonra tek seferde degisir', async () => {
    const h = harness();
    h.view(IST.lat, IST.lon, 8);
    await h.flush();
    const box0 = h.uniforms.uPatchBox.value.toArray();
    const draws0 = h.ctx.drawImage.mock.calls.length;
    h.setAuto(false);
    h.view(IST.lat, IST.lon + 4, 8); // ortadaki 2x2'den cikti: yeni blok
    await h.flush();
    expect(h.calls.filter((c) => !c.done).length).toBeGreaterThan(0);
    expect(h.uniforms.uPatchBox.value.toArray()).toEqual(box0); // eski yama duruyor
    expect(h.ctx.drawImage.mock.calls.length).toBe(draws0);
    expect(h.uniforms.uPatchOn.value).toBe(1);
    for (let i = 0; i < 40 && h.calls.some((c) => !c.done); i++) { h.calls.filter((c) => !c.done).forEach((c) => c.resolve()); await h.flush(); }
    await h.flush();
    expect(h.uniforms.uPatchBox.value.toArray()).not.toEqual(box0);
    expect(h.uniforms.uPatchBox.value.toArray()).toEqual(blockBox(planBlock(IST.lat, IST.lon + 4, 7, { level: 7, row0: 20, col0: 91 })));
    h.p.dispose();
  });

  it('ayni blok icinde kucuk pan: yeni istek yok, yeniden cizim yok', async () => {
    const h = harness();
    h.view(IST.lat, IST.lon, 8);
    await h.flush();
    const n = h.calls.length, d = h.ctx.drawImage.mock.calls.length;
    h.view(IST.lat + 0.3, IST.lon + 0.5, 8);
    await h.flush();
    expect(h.calls.length).toBe(n);
    expect(h.ctx.drawImage.mock.calls.length).toBe(d);
    h.p.dispose();
  });

  it('LRU: bellekteki karo en cok maxTiles; atilan bitmap close() edilir; guncel blok atilmaz', async () => {
    const h = harness({ cfg: { maxTiles: 25 } });
    for (let k = 0; k < 6; k++) { h.view(IST.lat, IST.lon + k * 9, 8); await h.flush(); }
    expect(h.p.stats().tiles).toBeLessThanOrEqual(25);
    expect(h.p.stats().tiles).toBeGreaterThanOrEqual(16);
    expect(h.bitmaps.filter((b) => b.close.mock.calls.length > 0).length).toBeGreaterThan(0);
    expect(h.p.stats().shown).not.toBeNull();
    h.p.dispose();
  });

  it('oturum siniri: sinirda istek durur (tam sinir kadar), onerror BIR kez, kure/yama suruyor', async () => {
    const h = harness({ cfg: { sessionLimit: 20 } });
    h.view(IST.lat, IST.lon, 8);
    await h.flush();
    h.view(IST.lat, IST.lon + 9, 8);
    await h.flush();
    h.view(IST.lat, IST.lon + 18, 8);
    await h.flush();
    expect(h.p.stats().requests).toBe(20);
    expect(h.calls).toHaveLength(20);
    expect(h.p.stats().limitHit).toBe(true);
    expect(h.errs).toHaveLength(1);
    expect(h.errs[0].message).toMatch(/siniri/);
    expect(h.p.stats().shown).not.toBeNull();
  });

  it('karo hatasi (404 / ag): tum karolar duserse bile onerror TAM 1 kez; yama bos kalir (8k), cokme yok', async () => {
    const h = harness({ fail: 'HTTP 404' });
    h.view(IST.lat, IST.lon, 8);
    await h.flush();
    expect(h.errs).toHaveLength(1);
    expect(h.errs[0].message).toContain('404');
    expect(h.p.stats().failed).toBe(16);
    expect(h.p.stats().shown).toBeNull(); // hic karo yok: bos yama cizilmez
    expect(h.ctx.drawImage).not.toHaveBeenCalled();
    h.p.dispose();
  });

  it('basarisiz karo RETRY_MS dolmadan yeniden istenmez; dolunca bir kez daha denenir, onerror yine 1', async () => {
    const h = harness({ fail: 'ag koptu' });
    h.view(IST.lat, IST.lon, 8);
    await h.flush();
    const n = h.calls.length;
    h.advance(RETRY_MS / 3);
    h.view(IST.lat, IST.lon + 0.01, 8);
    await h.flush();
    expect(h.calls.length).toBe(n);
    h.advance(RETRY_MS * 2);
    h.view(IST.lat, IST.lon + 0.02, 8);
    await h.flush();
    expect(h.calls.length).toBe(2 * n);
    expect(h.errs).toHaveLength(1);
    h.p.dispose();
  });

  it('kismi basari: gelen karolar cizilir, gelmeyen 8k kalir (saydam), onerror 1', async () => {
    const h = harness({ auto: false });
    h.view(IST.lat, IST.lon, 8);
    for (let i = 0; i < 40 && h.calls.some((c) => !c.done); i++) {
      h.calls.filter((c) => !c.done).forEach((c, k) => (c.url.endsWith('/22/93.webp') ? c.reject(new Error('HTTP 404')) : c.resolve()));
      await h.flush();
    }
    await h.flush();
    expect(h.ctx.cur).toHaveLength(15); // son birlestirme: 15 karo (22/93 yok)
    expect(h.errs).toHaveLength(1);
    expect(h.p.stats().shown).not.toBeNull();
    h.p.dispose();
  });

  it('antimeridyen ve kutup: istek yok, uPatchOn 0 (8k kalir); sonra normal yere donunce yama gelir', async () => {
    const h = harness();
    h.view(10, 179.6, 8);
    h.view(85, 10, 8);
    await h.flush();
    expect(h.calls).toHaveLength(0);
    expect(h.uniforms.uPatchOn.value).toBe(0);
    h.view(IST.lat, IST.lon, 8);
    await h.flush();
    expect(h.calls.length).toBe(16);
    expect(h.uniforms.uPatchOn.value).toBe(1);
    h.p.dispose();
  });
});

describe('createNightPatch: dispose (karsi parca)', () => {
  it('bekleyen istekleri abort eder, bitmap\'leri kapatir, canvas 0, uPatchOn 0; ikinci dispose no-op; sonraki update istek acmaz', async () => {
    const h = harness();
    h.view(IST.lat, IST.lon, 8);
    await h.flush(); // 16 karo geldi, birlestirildi
    h.setAuto(false);
    h.view(IST.lat, IST.lon + 5, 8); // yeni blok: bekleyen istekler
    const pending = h.calls.filter((c) => !c.done);
    expect(pending.length).toBeGreaterThan(0);
    h.p.dispose();
    expect(pending.every((c) => c.signal.aborted)).toBe(true);
    const delivered = h.bitmaps.filter((b) => b.delivered);
    expect(delivered.length).toBeGreaterThanOrEqual(16);
    expect(delivered.every((b) => b.close.mock.calls.length === 1)).toBe(true); // onbellekteki her bitmap tam 1 kez kapandi
    expect(h.p.stats().tiles).toBe(0);
    expect(h.canvas.width).toBe(0);
    expect(h.uniforms.uPatchOn.value).toBe(0);
    const n = h.calls.length;
    expect(() => h.p.dispose()).not.toThrow();
    h.view(IST.lat, IST.lon, 8);
    expect(h.calls.length).toBe(n);
  });

  it('abort\'u dinlemeyen yukleyici dispose\'tan sonra cozulurse bitmap yine kapatilir, onbellege girmez (sizinti yok)', async () => {
    const late = [];
    const uniforms = { uPatch: { value: null }, uPatchBox: { value: new THREE.Vector4() }, uPatchOn: { value: 0 } };
    const ctx = { clearRect() {}, drawImage() {} };
    const p = createNightPatch({
      cfg: resolvePatch(), uniforms, getHeightPx: () => 900, win: { performance: { now: () => 0 } },
      loadTile: () => new Promise((res) => late.push(res)), makeCanvas: () => ({ width: 0, height: 0, getContext: () => ctx }),
    });
    p.update({ lat: IST.lat, lon: IST.lon, zoom: 8, pitch: 0.95 });
    expect(late).toHaveLength(6);
    p.dispose();
    const bm = { close: vi.fn() };
    late.forEach((r) => r(bm));
    await new Promise((r) => setTimeout(r, 5));
    expect(bm.close).toHaveBeenCalledTimes(6);
    expect(p.stats().tiles).toBe(0);
  });
});
