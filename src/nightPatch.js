// Yakin zoom "yerel yama": gorunum merkezi cevresindeki gece karolari (varsayilan kaynak: NASA GIBS Black Marble 500 m, PNG;
// kendi CDN'in icin config.nightPatch.urlTemplate; atif ASSETS.md'de)
// tek bir CanvasTexture'a (2048x2048) birlestirilir; earth shader'i yamayi lat/lon kutusu icinde 8k gece dokusunun YERINE
// karistirir (kenarda smoothstep). Ayri, TEMBEL parca: createEarth yalniz zoom > minZoom olunca dinamik import() ile yukler.
// Kullanici isigi kurali bozulmaz: yama yalniz n / nb (gece isik dokusu) yerine girer; maske ve carpanlar shader'da ayni kalir.
//
// GIBS EPSG:4326 (best, 500m, seviye 0-7, 512 px karo): seviye L'de karo 288/2^L derece; col = floor((lon + 180) / boy),
// row = floor((90 - lat) / boy); satir/sutun sayisi ceil(180 / boy), ceil(360 / boy). Duz enlem-boylam (equirectangular):
// dokuda lat/lon dogrusal, shader'in `uv`'siyle (u = (lon + 180) / 360, v = (lat + 90) / 180) birebir.
import * as THREE from 'three';
import { cameraDistanceForZoom } from './math.js';

// Yedek / kaynak: NASA GIBS (PNG, SLA yok). Verilirse missingIsBlack false olur (GIBS her karoya 200 doner; 404 gercek hata).
export const GIBS_URL_TEMPLATE = 'https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/VIIRS_Black_Marble/default/2016-01-01/500m/{z}/{row}/{col}.png';

export const PATCH_DEFAULTS = Object.freeze({
  // Varsayilan: herkese acik NASA GIBS (PNG). Kendi CDN'in icin config.nightPatch.urlTemplate ({z}, {row}, {col}) ver.
  urlTemplate: GIBS_URL_TEMPLATE,
  minZoom: 3.5, // bunun USTUNDE karo istenir (<= 3.5: 0 istek)
  maxTiles: 64, // bellekte tutulan cozulmus karo (LRU)
  concurrency: 6, // eszamanli istek
  sessionLimit: 2000, // oturum basina sert karo istegi siniri (ucretsiz kaynak kurali)
  // true: urlTemplate'te HTTP 404 = 'bu karoda isik yok' (siyah karo; hata degil, yeniden deneme yok, onError yok). Kendi CDN'inde
  // karanlik karo dosyasi olmayabilir (scripts/gece-karo-ayna.py yazmaz). Varsayilan: false (GIBS her karo icin 200 doner; orada 404
  // gercek hatadir); ozel urlTemplate verilirse true. Acikca true/false verilirse o gecerli.
  missingIsBlack: false,
  // Varlik manifesti (scripts/gece-karo-manifest.py): hangi karolar CDN'de var; olmayana istek atilmaz (konsolda 404 olmaz). Varsayilan:
  // false (GIBS'te yok); ozel urlTemplate verilirse urlTemplate'in {z} oncesi kok + 'manifest.bin'. Yok/bozuksa eski davranis (her karo istenir, 404 = siyah).
  manifestUrl: false,
});
export const MANIFEST_WAIT = 4000; // ms: manifest bu sureden uzun gelmezse 'fail' (eski davranis)

export const TILE_PX = 512;
export const BLOCK = 4; // yama = 4 x 4 karo = 2048 x 2048
export const CANVAS_PX = TILE_PX * BLOCK;
export const LEVEL_MIN = 4; // yamada kullanilan en kaba seviye
export const LEVEL_MAX = 7; // 500 m
export const RAMP = [0.2, 1.0]; // gorsel karisim: smoothstep(minZoom + 0.2, minZoom + 1.0, zoom) (bulut gecisi bittikten sonra netlesir)
export const BLACK = Object.freeze({ black: true, close() {} }); // 404 = siyah karo (loadTile bunu dondurebilir)
export const SUSPECT_N = 32; // missingIsBlack: bu kadar karo HIC basari olmadan 404 ise urlTemplate yanlis olabilir -> onError (bir kez)
export const COMPOSE_GAP = 120; // iki birlestirme arasi en az sure (ms)
export const RETRY_MS = 30000; // basarisiz karo bu sureden once yeniden denenmez
const TILE_DEG0 = 288;
const KM_PER_DEG = (6371.0088 * Math.PI) / 180;
const TEXEL_KM0 = (TILE_DEG0 / TILE_PX) * KM_PER_DEG; // seviye 0 texel'i (km); seviye L: / 2^L
const FOV = 30;

/** config.nightPatch ayrintilari (false createEarth'te elenir). Gecersiz -> TypeError/RangeError. */
export function resolvePatch(raw) {
  if (raw != null && raw !== true && (typeof raw !== 'object' || Array.isArray(raw))) throw new TypeError(`config.nightPatch false | nesne olmali: ${raw}`);
  const g = raw && raw !== true ? raw : {};
  const out = { ...PATCH_DEFAULTS };
  if (g.urlTemplate !== undefined) {
    if (typeof g.urlTemplate !== 'string' || !['{z}', '{row}', '{col}'].every((k) => g.urlTemplate.includes(k))) {
      throw new TypeError(`nightPatch.urlTemplate {z}, {row}, {col} iceren dize olmali: ${g.urlTemplate}`);
    }
    out.urlTemplate = g.urlTemplate;
    out.missingIsBlack = g.urlTemplate !== GIBS_URL_TEMPLATE;
    out.manifestUrl = g.urlTemplate === GIBS_URL_TEMPLATE ? false : `${g.urlTemplate.slice(0, g.urlTemplate.indexOf('{z}'))}manifest.bin`;
  }
  if (g.manifestUrl !== undefined) {
    if (g.manifestUrl !== false && (typeof g.manifestUrl !== 'string' || !g.manifestUrl)) throw new TypeError(`nightPatch.manifestUrl false | bos olmayan dize olmali: ${g.manifestUrl}`);
    out.manifestUrl = g.manifestUrl;
  }
  if (g.missingIsBlack !== undefined) {
    if (typeof g.missingIsBlack !== 'boolean') throw new TypeError(`nightPatch.missingIsBlack boolean olmali: ${g.missingIsBlack}`);
    out.missingIsBlack = g.missingIsBlack;
  }
  const num = (k, ok, msg) => {
    if (g[k] === undefined) return;
    if (typeof g[k] !== 'number' || !ok(g[k])) throw new RangeError(`nightPatch.${k} ${msg}: ${g[k]}`);
    out[k] = g[k];
  };
  num('minZoom', (v) => Number.isFinite(v) && v > 0, 'sonlu ve > 0 olmali');
  num('maxTiles', (v) => Number.isInteger(v) && v >= 25 && v <= 512, '25..512 tamsayi olmali');
  num('concurrency', (v) => Number.isInteger(v) && v >= 1 && v <= 16, '1..16 tamsayi olmali');
  num('sessionLimit', (v) => Number.isInteger(v) && v >= 1 && v <= 1e6, '1..1000000 tamsayi olmali');
  return out;
}

export const tileDeg = (level) => TILE_DEG0 / 2 ** level;
export const tileGrid = (level) => ({ cols: Math.ceil(360 / tileDeg(level) - 1e-9), rows: Math.ceil(180 / tileDeg(level) - 1e-9) });
/**
 * manifest.bin ayristir (bicim: scripts/gece-karo-manifest.py). Bozuksa Error firlatir.
 * @returns {Map<number, {rows, cols, bits: Uint8Array}>}
 */
export function parseManifest(buf) {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (u.length < 6 || u[0] !== 0x47 || u[1] !== 0x4b || u[2] !== 0x4d || u[3] !== 0x31) throw new Error('gece manifesti: sihirli bayt (GKM1) yok');
  if (u[4] !== 1) throw new Error(`gece manifesti: desteklenmeyen surum ${u[4]}`);
  const n = u[5], dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
  let head = 6, off = 6 + n * 5;
  if (n < 1 || off > u.length) throw new Error('gece manifesti: baslik kisa');
  const out = new Map();
  for (let k = 0; k < n; k++, head += 5) {
    const z = u[head], rows = dv.getUint16(head + 1, true), cols = dv.getUint16(head + 3, true), len = Math.ceil((rows * cols) / 8);
    if (!rows || !cols || off + len > u.length) throw new Error('gece manifesti: kesik ya da gecersiz seviye');
    out.set(z, { rows, cols, bits: u.subarray(off, off + len) });
    off += len;
  }
  if (off !== u.length) throw new Error('gece manifesti: beklenmeyen fazla bayt');
  return out;
}

/** Manifest'te karo var mi: true | false; seviye ya da konum manifest'te yoksa null (bilinmiyor -> iste). */
export function manifestHas(m, z, row, col) {
  const l = m.get(z);
  if (!l || row < 0 || col < 0 || row >= l.rows || col >= l.cols) return null;
  const i = row * l.cols + col;
  return ((l.bits[i >> 3] >> (i & 7)) & 1) === 1;
}

export const tileUrl = (tpl, level, row, col) => tpl.replace('{z}', String(level)).replace('{row}', String(row)).replace('{col}', String(col));

/**
 * Ekran merkezinde bir piksel kac km (yuzey, kure yaricapi 6371 km; kamera egimi dikey ekseni 1 / cos(pitch) uzatir:
 * yatay ve dikey olcegin geometrik ortalamasi = 1 / sqrt(cos pitch) ile bolunur). heightPx = cizim tamponu yuksekligi (aygit pikseli).
 */
export function kmPerPx(zoom, heightPx, pitch = 0) {
  const d = cameraDistanceForZoom(zoom, FOV);
  const half = (d - 1) * Math.tan((FOV * Math.PI) / 360); // yuzeyde yarim ekran yuksekligi (R biriminde)
  return ((half * 6371.0088) / (heightPx / 2)) / Math.sqrt(Math.max(Math.cos(pitch), 0.2));
}

/** texel = 1 piksel olan seviye (surekli deger); zoom -> kmPerPx. */
export const idealLevel = (kmpx) => Math.log2(TEXEL_KM0 / kmpx);

/** Seviye secimi: en yakin tam seviye, onceki seviyeden 0.75'ten az uzaksa onceki kalir (histerezis); [LEVEL_MIN, LEVEL_MAX]. */
export function chooseLevel(kmpx, prev = null) {
  const x = idealLevel(kmpx);
  const L = prev != null && Math.abs(x - prev) < 0.75 ? prev : Math.round(x);
  return Math.min(LEVEL_MAX, Math.max(LEVEL_MIN, L));
}

/**
 * 4x4 karo blogu: merkez ortadaki 2x2 karoda kalir (blok oyuna gore sabit: yalniz merkez buradan cikinca yeniden ortalanir).
 * Kapali (null): |enlem| > 80 ya da blok [0, cols) x [0, rows) disina tasar (antimeridyen +-180, kutup).
 * @returns {{level, row0, col0}|null}
 */
export function planBlock(lat, lon, level, prev = null) {
  if (!(Math.abs(lat) <= 80) || !Number.isFinite(lon)) return null;
  const sz = tileDeg(level), { cols, rows } = tileGrid(level);
  const cc = (lon + 180) / sz, cr = (90 - lat) / sz;
  const keep = prev && prev.level === level;
  const col0 = keep && cc >= prev.col0 + 1 && cc <= prev.col0 + 3 ? prev.col0 : Math.round(cc) - 2;
  const row0 = keep && cr >= prev.row0 + 1 && cr <= prev.row0 + 3 ? prev.row0 : Math.round(cr) - 2;
  if (col0 < 0 || col0 + BLOCK > cols || row0 < 0 || row0 + BLOCK > rows) return null;
  return { level, row0, col0 };
}

/** Blok -> shader kutusu (uv: u0, v0 (guney), u1, v1 (kuzey)). */
export function blockBox(b) {
  const sz = tileDeg(b.level), w = b.col0 * sz - 180, n = 90 - b.row0 * sz;
  return [(w + 180) / 360, (n - BLOCK * sz + 90) / 180, (w + BLOCK * sz + 180) / 360, (n + 90) / 180];
}

/** Blok karolari, merkeze yakin olan once: [{key, level, row, col, i, j}] (i = blok satiri, j = blok sutunu). */
export function blockTiles(b, lat, lon) {
  const sz = tileDeg(b.level), cc = (lon + 180) / sz - 0.5, cr = (90 - lat) / sz - 0.5;
  const out = [];
  for (let i = 0; i < BLOCK; i++) {
    for (let j = 0; j < BLOCK; j++) {
      const row = b.row0 + i, col = b.col0 + j;
      out.push({ key: `${b.level}/${row}/${col}`, level: b.level, row, col, i, j, d: Math.hypot(col - cc, row - cr) });
    }
  }
  return out.sort((a, c) => a.d - c.d);
}

const smooth = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
/** Gorsel karisim agirligi (uPatchOn): minZoom + RAMP[0] altinda 0, minZoom + RAMP[1] ustunde 1. */
export const patchWeight = (zoom, minZoom) => smooth(minZoom + RAMP[0], minZoom + RAMP[1], zoom);

async function fetchTile(url, signal, win, missingIsBlack = false) {
  const f = win?.fetch ? win.fetch.bind(win) : globalThis.fetch;
  const mk = win?.createImageBitmap ? win.createImageBitmap.bind(win) : globalThis.createImageBitmap;
  if (typeof f !== 'function' || typeof mk !== 'function') throw new Error('gece yamasi: fetch/createImageBitmap yok');
  const r = await f(url, { signal, mode: 'cors', credentials: 'omit' });
  if (r.status === 404 && missingIsBlack) return BLACK;
  if (!r.ok) throw new Error(`gece yamasi karosu HTTP ${r.status}: ${url}`);
  return mk(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
}

// Manifest indir: 404 -> null ('none'); baska hata -> firlatir ('fail').
async function fetchManifest(url, signal, win) {
  const f = win?.fetch ? win.fetch.bind(win) : globalThis.fetch;
  if (typeof f !== 'function') throw new Error('gece yamasi: fetch yok');
  const r = await f(url, { signal, mode: 'cors', credentials: 'omit' });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`gece manifesti HTTP ${r.status}: ${url}`);
  return r.arrayBuffer();
}

/**
 * @param {object} o {cfg (resolvePatch), uniforms ({uPatch, uPatchBox (Vector4), uPatchOn}), getHeightPx, onChange, onError, win,
 *   anisotropy, loadTile (test: (url, signal) => Promise<{close?}>), loadManifest (test: (url, signal) => Promise<ArrayBuffer|null>; loadTile verilip bu yoksa manifest istenmez), makeCanvas (test)}
 * @returns {{update({lat, lon, zoom, pitch}), stats(), dispose()}}
 */
export function createNightPatch({ cfg, uniforms, getHeightPx, onChange = () => {}, onError = () => {}, win = null, anisotropy = 1, loadTile = null, loadManifest = null, makeCanvas = null }) {
  const canvas = makeCanvas ? makeCanvas() : (win?.document || document).createElement('canvas');
  canvas.width = canvas.height = CANVAS_PX;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('gece yamasi: 2D canvas yok');
  const tex = new THREE.CanvasTexture(canvas); // renk uzayi yok: ham deger (8k gece dokusu gibi)
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = anisotropy;
  uniforms.uPatch.value = tex;
  uniforms.uPatchOn.value = 0;
  const load = loadTile || ((url, signal) => fetchTile(url, signal, win, cfg.missingIsBlack));
  const loadM = loadManifest || (loadTile ? null : (url, signal) => fetchManifest(url, signal, win));
  const now = () => (win?.performance || performance).now();
  const host = () => (typeof win?.setTimeout === 'function' ? win : globalThis); // zamanlayici: kap penceresi (yoksa global)

  let disposed = false, level = null, want = null, wantTiles = [], shown = null, started = 0, composeQ = false, timer = 0, lastCompose = -1e9;
  const cache = new Map(); // key -> bitmap (LRU: ekleme sirasi = kullanim sirasi)
  const inflight = new Map(); // key -> AbortController
  const failed = new Map(); // key -> zaman
  const queued = new Set();
  let queue = [];
  const reported = { tile: false, limit: false, suspect: false };
  let okCount = 0, blackCount = 0, skipped = 0; // blackCount: 404 ile gelen; skipped: manifest'te yok -> istek atilmadi (SUSPECT_N yalniz 404'e bakar)
  let manifest = null, mState = cfg.manifestUrl && loadM ? 'pending' : 'none'; // 'pending' | 'ok' | 'none' (yok/kapali) | 'fail' (ag/bozuk; sessiz, eski davranis)
  let limitHit = false;

  const report = (kind, err) => {
    if (reported[kind]) return;
    reported[kind] = true;
    try { onError(err); } catch (_) { /* kullanici geri cagrisi */ }
  };
  const isPending = (k) => inflight.has(k) || queued.has(k);
  const canAsk = (k) => !cache.has(k) && !isPending(k) && !(failed.has(k) && now() - failed.get(k) < RETRY_MS);

  function cancelAll(keep = null) {
    queue = queue.filter((t) => { const ok = keep && keep.has(t.key); if (!ok) queued.delete(t.key); return ok; });
    for (const [k, c] of inflight) if (!keep || !keep.has(k)) { inflight.delete(k); c.abort(); }
  }

  function evict() {
    if (cache.size <= cfg.maxTiles) return;
    const hold = new Set(wantTiles.map((t) => t.key));
    for (const [k, b] of cache) {
      if (cache.size <= cfg.maxTiles) break;
      if (hold.has(k)) continue;
      cache.delete(k);
      b?.close?.();
    }
  }

  // Birlestirme gerekir mi: yeni blok ya da yeni gelen karo var VE (eski yama yok, ayni blok, ya da yeni blok tamamlandi).
  // Eski yama yeni blok tamamlanana kadar kalir (bos/titreme yok); ilk yama ve ayni blok gelen karoyla ilerleyerek cizilir.
  const drawn = new Set(); // son birlestirmede cizilen karo anahtarlari
  const same = (a, b) => a && b && a.level === b.level && a.row0 === b.row0 && a.col0 === b.col0;
  function shouldCompose() {
    if (!want) return false;
    if (!wantTiles.some((t) => cache.has(t.key))) return false; // hic karo yok: eski yama kalir
    const fresh = !same(shown, want) || wantTiles.some((t) => cache.has(t.key) && !drawn.has(t.key));
    return fresh && (!shown || same(shown, want) || !wantTiles.some((t) => isPending(t.key)));
  }

  function compose() {
    composeQ = false;
    timer = 0;
    if (disposed || !shouldCompose()) return;
    lastCompose = now();
    ctx.clearRect(0, 0, CANVAS_PX, CANVAS_PX);
    drawn.clear();
    for (const t of wantTiles) {
      const b = cache.get(t.key);
      if (!b) continue;
      cache.delete(t.key); cache.set(t.key, b); // LRU: kullanildi
      if (b === BLACK) { ctx.fillStyle = '#000'; ctx.fillRect(t.j * TILE_PX, t.i * TILE_PX, TILE_PX, TILE_PX); } // opak siyah: n = 0 (8k degil)
      else ctx.drawImage(b, t.j * TILE_PX, t.i * TILE_PX);
      drawn.add(t.key);
    }
    tex.needsUpdate = true;
    uniforms.uPatchBox.value.set(...blockBox(want));
    shown = { ...want };
    onChange();
  }
  // Gelen karolar tek birlestirmede toplanir; iki birlestirme arasi en az COMPOSE_GAP ms (her biri 16 MB yukleme).
  const scheduleCompose = () => {
    if (composeQ || disposed) return;
    composeQ = true;
    timer = host().setTimeout(compose, Math.max(0, COMPOSE_GAP - (now() - lastCompose)));
  };
  const maybeCompose = () => { if (shouldCompose()) scheduleCompose(); };

  function start(t) {
    if (started >= cfg.sessionLimit) {
      limitHit = true;
      cancelAll();
      report('limit', new Error(`gece yamasi: oturum karo siniri doldu (${cfg.sessionLimit}); yeni karo istenmez, 8k doku kalir`));
      return;
    }
    started++;
    const ctl = new AbortController();
    inflight.set(t.key, ctl);
    load(tileUrl(cfg.urlTemplate, t.level, t.row, t.col), ctl.signal)
      .then((b) => {
        if (disposed || ctl.signal.aborted) { b?.close?.(); return; }
        cache.set(t.key, b);
        if (b === BLACK) {
          blackCount++;
          if (okCount === 0 && blackCount >= SUSPECT_N) report('suspect', new Error(`gece yamasi: ilk ${blackCount} karonun hepsi 404 (siyah sayildi, hic karo gelmedi); urlTemplate yanlis olabilir: ${cfg.urlTemplate}`));
        } else okCount++;
        failed.delete(t.key);
        evict();
      })
      .catch((e) => {
        if (disposed || ctl.signal.aborted) return;
        failed.set(t.key, now());
        report('tile', e instanceof Error ? e : new Error(String(e)));
      })
      .finally(() => {
        if (inflight.get(t.key) === ctl) inflight.delete(t.key);
        pump();
        maybeCompose();
      });
  }
  function pump() {
    if (mState === 'pending') return; // manifest gelene kadar karo istegi bekler (kisa; MANIFEST_WAIT)
    let added = false;
    while (!disposed && !limitHit && inflight.size < cfg.concurrency && queue.length) {
      const t = queue.shift();
      queued.delete(t.key);
      if (manifest && manifestHas(manifest, t.level, t.row, t.col) === false) { cache.set(t.key, BLACK); skipped++; added = true; continue; }
      start(t);
    }
    if (added) evict();
  }
  if (mState === 'pending') {
    const mctl = new AbortController();
    const mt = host().setTimeout(() => mctl.abort(), MANIFEST_WAIT);
    const settle = (st, m = null) => {
      host().clearTimeout(mt);
      if (disposed) return;
      mState = st; manifest = m;
      pump();
      maybeCompose();
    };
    Promise.resolve().then(() => loadM(cfg.manifestUrl, mctl.signal)).then(
      (buf) => { if (buf == null) return settle('none'); let m; try { m = parseManifest(buf); } catch (_) { return settle('fail'); } settle('ok', m); },
      () => settle('fail'),
    );
  }

  let lastKey = '';
  return {
    /** Gorunum degisti: zoom <= minZoom ise bekleyen istekler iptal, yama sonuk; aksi halde blok ve karolar planlanir. */
    update({ lat, lon, zoom, pitch = 0 }) {
      if (disposed) return;
      const key = `${lat.toFixed(4)},${lon.toFixed(4)},${zoom.toFixed(4)},${getHeightPx()}`;
      if (key === lastKey) return;
      lastKey = key;
      if (!(zoom > cfg.minZoom)) {
        cancelAll();
        want = null; wantTiles = [];
        uniforms.uPatchOn.value = 0;
        return;
      }
      level = chooseLevel(kmPerPx(zoom, getHeightPx(), pitch), level);
      const blk = planBlock(lat, lon, level, want);
      if (!blk) { // antimeridyen / kutup: yama kapali, 8k kalir
        cancelAll();
        want = null; wantTiles = [];
        uniforms.uPatchOn.value = 0;
        return;
      }
      uniforms.uPatchOn.value = patchWeight(zoom, cfg.minZoom);
      if (!same(blk, want)) {
        want = blk;
        wantTiles = blockTiles(blk, lat, lon);
        const keep = new Set(wantTiles.map((t) => t.key));
        cancelAll(keep);
        for (const t of wantTiles) if (canAsk(t.key)) { queue.push(t); queued.add(t.key); }
        pump();
      } else {
        // ayni blok: sure dolan basarisiz karolar yeniden denenebilir
        for (const t of wantTiles) if (canAsk(t.key) && failed.has(t.key)) { queue.push(t); queued.add(t.key); }
        pump();
      }
      maybeCompose();
    },
    stats: () => ({
      level, tiles: cache.size, black: blackCount, skipped, manifest: mState, requests: started, inflight: inflight.size, queued: queued.size, failed: failed.size,
      shown: shown ? { ...shown } : null, limitHit,
    }),
    dispose() {
      if (disposed) return;
      disposed = true;
      if (timer) host().clearTimeout(timer);
      cancelAll();
      for (const b of cache.values()) b?.close?.();
      cache.clear();
      failed.clear();
      uniforms.uPatchOn.value = 0;
      tex.dispose();
      canvas.width = canvas.height = 0;
    },
  };
}
