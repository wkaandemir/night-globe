// Gece yamasi varlik manifesti: ayristirma, uretec (scripts/gece-karo-manifest.py) <-> istemci satir/sutun sirasi, manifest'te 0 olan karoya
// istek atilmamasi, manifest yok/bozuk -> eski davranis (stats.manifest gorunur). Yeni dosya: mevcut gece-yama testleri gevsetilmedi.
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import * as THREE from 'three';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolvePatch, createNightPatch, parseManifest, manifestHas, tileGrid, blockTiles, planBlock, PATCH_DEFAULTS, GIBS_URL_TEMPLATE, SUSPECT_N } from '../src/nightPatch.js';

const IST = { lat: 41.01, lon: 28.98 };
const CDN = 'https://cdn.test/gece/v1/{z}/{row}/{col}.webp';

// JS tarafi yazici (ayni bicim): levels = {z: Set('row/col')}
function build(levels) {
  const zs = Object.keys(levels).map(Number).sort((a, b) => a - b);
  const head = [], body = [];
  for (const z of zs) {
    const { rows, cols } = tileGrid(z);
    const bits = new Uint8Array(Math.ceil((rows * cols) / 8));
    for (const k of levels[z]) { const [r, c] = k.split('/').map(Number); const i = r * cols + c; bits[i >> 3] |= 1 << (i & 7); }
    const h = new Uint8Array(5); h[0] = z; new DataView(h.buffer).setUint16(1, rows, true); new DataView(h.buffer).setUint16(3, cols, true);
    head.push(h); body.push(bits);
  }
  const all = [Uint8Array.from([0x47, 0x4b, 0x4d, 0x31, 1, zs.length]), ...head, ...body];
  const out = new Uint8Array(all.reduce((n, a) => n + a.length, 0));
  let o = 0; for (const a of all) { out.set(a, o); o += a.length; }
  return out;
}

describe('parseManifest', () => {
  it('dogru baslik: seviye, satir, sutun, bit; manifestHas', () => {
    const m = parseManifest(build({ 5: new Set(['5/23', '0/1']), 7: new Set(['79/159']) }).buffer);
    expect([...m.keys()]).toEqual([5, 7]);
    expect(m.get(5)).toMatchObject({ rows: 20, cols: 40 });
    expect(m.get(7)).toMatchObject({ rows: 80, cols: 160 });
    expect(manifestHas(m, 5, 5, 23)).toBe(true);
    expect(manifestHas(m, 5, 0, 1)).toBe(true);
    expect(manifestHas(m, 5, 1, 0)).toBe(false);
    expect(manifestHas(m, 7, 79, 159)).toBe(true);
    expect(manifestHas(m, 6, 0, 0)).toBeNull(); // seviye manifest'te yok -> bilinmiyor
    expect(manifestHas(m, 5, 20, 0)).toBeNull(); // izgara disi
  });

  it('bozuk: sihirli bayt, surum, kesik, fazla bayt, bos -> Error', () => {
    const ok = build({ 5: new Set(['5/23']) });
    expect(() => parseManifest(new Uint8Array(0))).toThrow();
    const bad = ok.slice(); bad[0] = 0x00;
    expect(() => parseManifest(bad.buffer)).toThrow(/sihirli/);
    const ver = ok.slice(); ver[4] = 9;
    expect(() => parseManifest(ver.buffer)).toThrow(/surum/);
    expect(() => parseManifest(ok.slice(0, ok.length - 1).buffer)).toThrow(/kesik/);
    expect(() => parseManifest(ok.slice(0, 8).buffer)).toThrow();
    const extra = new Uint8Array(ok.length + 1); extra.set(ok);
    expect(() => parseManifest(extra.buffer)).toThrow(/fazla/);
    expect(() => parseManifest(Uint8Array.from([0x47, 0x4b, 0x4d, 0x31, 1, 0]).buffer)).toThrow(); // 0 seviye
  });
});

describe('uretec <-> istemci: satir/sutun sirasi', () => {
  let dir, m;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'gece-mf-'));
    for (const k of ['5/5/23', '5/0/1', '7/79/159', '4/9/19']) {
      const [z, r, c] = k.split('/');
      mkdirSync(join(dir, z, r), { recursive: true });
      writeFileSync(join(dir, z, r, `${c}.webp`), 'x');
    }
    const [py, pyArgs] = process.platform === 'win32' ? ['py', ['-3', '-I']] : ['python3', ['-I']];
    execFileSync(py, [...pyArgs, 'scripts/gece-karo-manifest.py', '--dir', dir], { stdio: 'pipe' });
    m = parseManifest(readFileSync(join(dir, 'manifest.bin')));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('5/5/23 var, 5/0/0 yok; satir != sutun (23/5 ters ise yanlis)', () => {
    expect(manifestHas(m, 5, 5, 23)).toBe(true);
    expect(manifestHas(m, 5, 0, 0)).toBe(false);
    expect(manifestHas(m, 5, 23, 5)).toBeNull(); // satir 23 izgara disi: ters okuma yakalanir
    expect(manifestHas(m, 5, 0, 1)).toBe(true);
    expect(manifestHas(m, 5, 1, 0)).toBe(false);
    expect(manifestHas(m, 4, 9, 19)).toBe(true);
    expect(manifestHas(m, 7, 79, 159)).toBe(true);
    expect(manifestHas(m, 6, 0, 0)).toBeNull(); // aynada olmayan seviye yazilmaz
  });
  it('izgara boyu tileGrid ile ayni (4: 10x20, 5: 20x40, 7: 80x160)', () => {
    for (const z of [4, 5, 7]) expect(m.get(z)).toMatchObject({ rows: tileGrid(z).rows, cols: tileGrid(z).cols });
  });
});

function mk(cfg, { manifest, tileStatus = 200, withLoadManifest = true } = {}) {
  let t = 0;
  const urls = [];
  const win = {
    performance: { now: () => t },
    setTimeout: (f, ms) => setTimeout(f, Math.min(ms, 5)),
    clearTimeout: (i) => clearTimeout(i),
    fetch: vi.fn(async (url) => {
      if (/manifest\.bin$/.test(url)) {
        if (manifest instanceof Error) throw manifest;
        if (manifest === null) return { ok: false, status: 404 };
        if (typeof manifest === 'number') return { ok: false, status: manifest };
        return { ok: true, status: 200, arrayBuffer: async () => manifest.slice().buffer };
      }
      urls.push(url);
      return { ok: tileStatus === 200, status: tileStatus, blob: async () => ({ url }) };
    }),
    createImageBitmap: vi.fn(async (b) => ({ url: b.url, close: vi.fn() })),
  };
  const ctx = { clearRect: vi.fn(), drawImage: vi.fn(), fillRect: vi.fn(), fillStyle: '' };
  const canvas = { width: 0, height: 0, getContext: () => ctx };
  const uniforms = { uPatch: { value: null }, uPatchBox: { value: new THREE.Vector4(0, 0, 1, 1) }, uPatchOn: { value: 0 } };
  const errs = [];
  const p = createNightPatch({ cfg: resolvePatch(cfg), uniforms, getHeightPx: () => 900, onError: (e) => errs.push(e), win, makeCanvas: () => canvas });
  const flush = async () => { for (let i = 0; i < 10; i++) { t += 1000; await new Promise((r) => setTimeout(r, 3)); } };
  return { p, win, ctx, errs, urls, flush, view: () => p.update({ lat: IST.lat, lon: IST.lon, zoom: 8, pitch: 0.5 }) };
}

// Istanbul blogunun karolari (ayni planlama): yarisi var, yarisi yok manifest'i
function istanbulTiles() {
  const lat = IST.lat, lon = IST.lon;
  const h = mk({ urlTemplate: CDN }, { manifest: null });
  h.view();
  const level = 7; // zoom 8 / pitch 0.5 / 900 px
  const b = planBlock(lat, lon, level, null);
  return blockTiles(b, lat, lon);
}

describe('manifest ile karo istegi', () => {
  it('manifest\'te 0 olan karoya fetch atilmaz (siyah karo, skipped); var olana atilir', async () => {
    const tiles = istanbulTiles();
    const have = new Set(tiles.slice(0, 5).map((t) => `${t.row}/${t.col}`)); // 5 var, 11 yok
    const h = mk({ urlTemplate: CDN }, { manifest: build({ 7: have }) });
    h.view();
    await h.flush();
    expect(h.p.stats().manifest).toBe('ok');
    expect(h.urls).toHaveLength(5);
    expect(h.urls.every((u) => have.has(u.split('/').slice(-2).join('/').replace('.webp', '')))).toBe(true);
    expect(h.p.stats()).toMatchObject({ skipped: 11, black: 0, failed: 0, tiles: 16, requests: 5 });
    expect(h.ctx.fillRect).toHaveBeenCalledTimes(11); // yok -> opak siyah (BLACK yolu)
    expect(h.errs).toHaveLength(0);
  });

  it('manifest gelene kadar karo istegi beklenir (manifest yavassa 0 karo)', async () => {
    let release;
    const gate = new Promise((r) => { release = r; });
    const tiles = istanbulTiles();
    const buf = build({ 7: new Set(tiles.map((t) => `${t.row}/${t.col}`)) });
    const h = mk({ urlTemplate: CDN }, { manifest: buf });
    const orig = h.win.fetch.getMockImplementation();
    h.win.fetch.mockImplementation(async (u, i) => { if (/manifest\.bin$/.test(u)) await gate; return orig(u, i); });
    h.view();
    await h.flush();
    expect(h.urls).toHaveLength(0);
    expect(h.p.stats().manifest).toBe('pending');
    release();
    await h.flush();
    expect(h.p.stats().manifest).toBe('ok');
    expect(h.urls).toHaveLength(16);
  });

  it('tum karolar yok: istek 0, SUSPECT_N uyarisi yok (yalniz 404 sayilir)', async () => {
    const h = mk({ urlTemplate: CDN }, { manifest: build({ 7: new Set() }) });
    h.view();
    await h.flush();
    expect(h.urls).toHaveLength(0);
    expect(SUSPECT_N).toBeGreaterThan(16);
    expect(h.errs).toHaveLength(0);
  });

  it('manifest 404 -> none: eski davranis (16 istek, 404 = siyah)', async () => {
    const h = mk({ urlTemplate: CDN }, { manifest: null, tileStatus: 404 });
    h.view();
    await h.flush();
    expect(h.p.stats()).toMatchObject({ manifest: 'none', black: 16, skipped: 0 });
    expect(h.urls).toHaveLength(16);
    expect(h.errs).toHaveLength(0);
  });

  it.each([
    ['bozuk baslik', build({ 7: new Set(['1/1']) }).map((b, i) => (i === 0 ? 0 : b))],
    ['ag hatasi', new Error('ag')],
    ['HTTP 500', 500],
  ])('manifest %s -> fail: sessiz (onError yok), eski davranis: 16 istek', async (_n, manifest) => {
    const h = mk({ urlTemplate: CDN }, { manifest });
    h.view();
    await h.flush();
    expect(h.p.stats().manifest).toBe('fail');
    expect(h.urls).toHaveLength(16);
    expect(h.errs).toHaveLength(0);
  });

  it('manifestUrl: false -> manifest istenmez (none); GIBS sablonunda otomatik kapali; ozel sablonda sablon kokunden; varsayilan kapali', async () => {
    const h = mk({ urlTemplate: CDN, manifestUrl: false }, { manifest: build({ 7: new Set() }) });
    h.view();
    await h.flush();
    expect(h.win.fetch.mock.calls.some((c) => /manifest/.test(c[0]))).toBe(false);
    expect(h.p.stats().manifest).toBe('none');
    expect(h.urls).toHaveLength(16);
    expect(resolvePatch({ urlTemplate: GIBS_URL_TEMPLATE }).manifestUrl).toBe(false);
    expect(resolvePatch(undefined).manifestUrl).toBe(false);
    expect(PATCH_DEFAULTS.manifestUrl).toBe(false);
    expect(resolvePatch({ urlTemplate: CDN }).manifestUrl).toBe('https://cdn.test/gece/v1/manifest.bin');
    expect(resolvePatch({ urlTemplate: CDN, manifestUrl: 'https://x.test/m.bin' }).manifestUrl).toBe('https://x.test/m.bin');
    expect(() => resolvePatch({ manifestUrl: 5 })).toThrow(TypeError);
    expect(() => resolvePatch({ manifestUrl: '' })).toThrow(TypeError);
  });
});
