// Gece yamasi: kendi CDN'inde (urlTemplate) HTTP 404 = siyah karo (hata degil, yeniden deneme yok, onError yok); GIBS'te 404 gercek hata.
// Varsayilan yukleyici (fetch + createImageBitmap) sahte pencere ile calisir. Sessiz hata korumasi: hic karo gelmeden 32 x 404 -> onError 1 kez.
import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { resolvePatch, createNightPatch, PATCH_DEFAULTS, GIBS_URL_TEMPLATE, RETRY_MS, SUSPECT_N } from '../src/nightPatch.js';

const IST = { lat: 41.01, lon: 28.98 };
const CDN = 'https://cdn.test/{z}/{row}/{col}.webp';

function mk(cfg, status) {
  let t = 0;
  const urls = [];
  const bitmaps = [];
  const win = {
    performance: { now: () => t },
    setTimeout: (f) => setTimeout(f, 0),
    clearTimeout: (i) => clearTimeout(i),
    fetch: vi.fn(async (url) => {
      if (/manifest.bin$/.test(url)) return { ok: false, status: 404 }; // manifest yok -> 'none' (karo sayilmaz)
      urls.push(url);
      const s = typeof status === 'function' ? status(url) : status;
      return { ok: s >= 200 && s < 300, status: s, blob: async () => ({ url }) };
    }),
    createImageBitmap: vi.fn(async (b) => { const bm = { url: b.url, close: vi.fn() }; bitmaps.push(bm); return bm; }),
  };
  const ctx = { clearRect: vi.fn(), drawImage: vi.fn(), fillRect: vi.fn(), fillStyle: '' };
  const canvas = { width: 0, height: 0, getContext: () => ctx };
  const uniforms = { uPatch: { value: null }, uPatchBox: { value: new THREE.Vector4(0, 0, 1, 1) }, uPatchOn: { value: 0 } };
  const errs = [];
  const p = createNightPatch({ cfg: resolvePatch(cfg), uniforms, getHeightPx: () => 900, onError: (e) => errs.push(e), win, makeCanvas: () => canvas });
  const flush = async () => { for (let i = 0; i < 8; i++) { t += 1000; await new Promise((r) => setTimeout(r, 2)); } };
  return { p, win, ctx, errs, urls, bitmaps, flush, advance: (ms) => { t += ms; }, view: (lat, lon) => p.update({ lat, lon, zoom: 8, pitch: 0.5 }) };
}

describe('resolvePatch: missingIsBlack', () => {
  it('GIBS varsayilani false; ozel urlTemplate true; acik deger kazanir; boolean disi TypeError', () => {
    expect(PATCH_DEFAULTS.missingIsBlack).toBe(false);
    expect(resolvePatch(undefined).missingIsBlack).toBe(false);
    expect(resolvePatch({ urlTemplate: PATCH_DEFAULTS.urlTemplate }).missingIsBlack).toBe(false);
    expect(resolvePatch({ urlTemplate: GIBS_URL_TEMPLATE }).missingIsBlack).toBe(false);
    expect(resolvePatch({ urlTemplate: GIBS_URL_TEMPLATE, missingIsBlack: true }).missingIsBlack).toBe(true);
    expect(resolvePatch({ urlTemplate: CDN }).missingIsBlack).toBe(true);
    expect(resolvePatch({ urlTemplate: CDN, missingIsBlack: false }).missingIsBlack).toBe(false);
    expect(resolvePatch({ missingIsBlack: true }).missingIsBlack).toBe(true);
    expect(() => resolvePatch({ missingIsBlack: 1 })).toThrow(TypeError);
  });
});

describe('404 = siyah karo (kendi CDN)', () => {
  it('tum 404: onError yok, yeniden deneme yok, opak siyah cizilir, WebP URL duzeni {z}/{row}/{col}.webp', async () => {
    const h = mk({ urlTemplate: CDN }, 404);
    h.view(IST.lat, IST.lon);
    await h.flush();
    expect(h.urls).toHaveLength(16);
    expect(h.urls.every((u) => /^https:\/\/cdn\.test\/7\/\d+\/\d+\.webp$/.test(u))).toBe(true);
    expect(h.errs).toHaveLength(0);
    expect(h.p.stats()).toMatchObject({ failed: 0, black: 16, tiles: 16 });
    expect(h.p.stats().shown).not.toBeNull(); // siyah karolar da yama olarak cizilir (8k degil)
    expect(h.ctx.fillRect).toHaveBeenCalledTimes(16);
    expect(h.ctx.drawImage).not.toHaveBeenCalled();
    expect(h.win.createImageBitmap).not.toHaveBeenCalled();
    h.advance(RETRY_MS * 3);
    h.view(IST.lat, IST.lon + 0.01);
    await h.flush();
    expect(h.urls).toHaveLength(16); // yeniden deneme yok
    h.p.dispose();
  });

  it('karisik: 200 karo bitmap cizilir, 404 siyah; onError yok', async () => {
    const h = mk({ urlTemplate: CDN }, (u) => (/\/(92|93)\.webp$/.test(u) ? 200 : 404));
    h.view(IST.lat, IST.lon);
    await h.flush();
    expect(h.errs).toHaveLength(0);
    expect(h.ctx.drawImage).toHaveBeenCalled();
    expect(h.ctx.fillRect).toHaveBeenCalled();
    expect(h.ctx.drawImage.mock.calls.length + h.ctx.fillRect.mock.calls.length).toBe(16);
    h.p.dispose();
  });

  it('404 disi hata (500) siyah sayilmaz: onError 1 kez, failed', async () => {
    const h = mk({ urlTemplate: CDN }, 500);
    h.view(IST.lat, IST.lon);
    await h.flush();
    expect(h.errs).toHaveLength(1);
    expect(h.errs[0].message).toContain('500');
    expect(h.p.stats()).toMatchObject({ failed: 16, black: 0 });
    h.p.dispose();
  });

  it('GIBS sablonunda 404 gercek hata: onError 1, failed 16, siyah degil', async () => {
    const h = mk({ urlTemplate: GIBS_URL_TEMPLATE }, 404);
    h.view(IST.lat, IST.lon);
    await h.flush();
    expect(h.errs).toHaveLength(1);
    expect(h.errs[0].message).toContain('404');
    expect(h.p.stats()).toMatchObject({ failed: 16, black: 0 });
    expect(h.ctx.fillRect).not.toHaveBeenCalled();
    h.p.dispose();
  });

  it('missingIsBlack:false ile ozel CDN: 404 hata sayilir', async () => {
    const h = mk({ urlTemplate: CDN, missingIsBlack: false }, 404);
    h.view(IST.lat, IST.lon);
    await h.flush();
    expect(h.errs).toHaveLength(1);
    expect(h.p.stats().black).toBe(0);
    h.p.dispose();
  });
});

describe('sessiz hata korumasi: yanlis URL tum karolari siyah gostermesin', () => {
  it(`hic basari yokken ${SUSPECT_N} x 404 -> onError TAM 1 kez (urlTemplate uyarisi); yama siyah calismaya devam eder`, async () => {
    const h = mk({ urlTemplate: CDN }, 404);
    h.view(IST.lat, IST.lon);
    await h.flush();
    expect(h.errs).toHaveLength(0); // 16 < 32
    h.view(IST.lat, IST.lon + 20); // ikinci blok: 32 siyah
    await h.flush();
    expect(h.p.stats().black).toBeGreaterThanOrEqual(SUSPECT_N);
    expect(h.errs).toHaveLength(1);
    expect(h.errs[0].message).toMatch(/urlTemplate yanlis/);
    h.view(IST.lat, IST.lon + 40);
    await h.flush();
    expect(h.errs).toHaveLength(1);
    h.p.dispose();
  });

  it('en az bir karo basarili geldiyse (gercek isiksiz bolge) uyari yok', async () => {
    const h = mk({ urlTemplate: CDN }, (u) => (u.endsWith('/7/21/92.webp') ? 200 : 404));
    h.view(IST.lat, IST.lon);
    await h.flush();
    h.view(IST.lat, IST.lon + 20);
    await h.flush();
    h.view(IST.lat, IST.lon + 40);
    await h.flush();
    expect(h.p.stats().black).toBeGreaterThanOrEqual(SUSPECT_N);
    expect(h.errs).toHaveLength(0);
    h.p.dispose();
  });
});
