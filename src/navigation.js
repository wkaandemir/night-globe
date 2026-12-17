// Dilim 4a: serbest gezinme. Saf fonksiyonlar (test/dilim4a.test.js) + DOM baglantisi (attachNav).
// Gorunum = {lat, lon, zoom}: kure cercevesinde ekran merkezine gelen yon (geoScale uygulanmaz; bkz. out/dilim4a.md).
// Koordinat: (x,y,z) = (cos(lat) sin(lon), sin(lat), cos(lat) cos(lon)); centerRotation (lat,lon)'u +Z'ye getirir.

import { wrapDeg } from './interaction.js';
import { cameraDistanceForZoom, DEFAULTS } from './math.js';

const D2R = Math.PI / 180;
export const FREE_PITCH_LIMIT = 85;
// tavan 4 -> 8 denendi (asagidaki olcum gecmis), sonra 4.5'e dusuruldu: zoom 8'de ekran ~300 km, kiyi/sinir yok, yer taninmiyordu;
// 4.5'te Turkiye'nin tamami ve ufuk gorunur. Yama (nightPatch) agirligi 4.5'te 1'e ulasir. 8 isteyen zoomRange: [0.5, 8] verir.
// tavan 4 -> 8. Olcum: zoom ~1/z^2 yuzey olcegi (zoom 4'te 1.4 km/px, 8'de 0.39 km/px, 900 px yukseklik);
// 500 m (seviye 7) karoda ~1 piksel/texel zoom 8.2 (900 px), 7.5 (1080 px), 10.2 (600 px).
export const ZOOM_RANGE_DEFAULT = Object.freeze([0.5, 4.5]);
export const FLY_MS = 1200;
const TAP_MOVE = 6; // px
const TAP_MS = 300;
const DOUBLE_TAP_MS = 350;
const DOUBLE_TAP_PX = 24;
const DOUBLE_TAP_FLY_MS = 900;

const num = (v) => typeof v === 'number' && Number.isFinite(v);

/** config.drag.mode ('free' varsayilan | 'return') ve config.zoomRange ([min, max], varsayilan [0.5, 4.5]). */
export function resolveNav(config) {
  const d = config?.drag;
  let mode = 'free';
  if (d != null && typeof d === 'object' && !Array.isArray(d) && d.mode !== undefined) {
    if (typeof d.mode !== 'string') throw new TypeError(`drag.mode: ${d.mode}`);
    if (d.mode !== 'free' && d.mode !== 'return') throw new RangeError(`drag.mode 'free' | 'return' olmali: ${d.mode}`);
    mode = d.mode;
  }
  let zr = config?.zoomRange;
  if (zr == null) zr = ZOOM_RANGE_DEFAULT;
  if (!Array.isArray(zr) || zr.length !== 2 || !num(zr[0]) || !num(zr[1])) throw new TypeError(`zoomRange [min, max]: ${zr}`);
  if (zr[0] <= 0 || zr[1] < zr[0]) throw new RangeError(`zoomRange 0 < min <= max olmali: ${zr}`);
  return { mode, zoomRange: [zr[0], zr[1]] };
}

export const clampZoom = (z, [min, max]) => Math.min(max, Math.max(min, z));
export const clampLat = (l) => Math.max(-FREE_PITCH_LIMIT, Math.min(FREE_PITCH_LIMIT, l)) + 0;

/** WheelEvent.deltaMode: 0 piksel, 1 satir (x16), 2 sayfa (x400, karar). */
export const wheelDeltaPx = (d, mode) => (mode === 1 ? d * 16 : mode === 2 ? d * 400 : d);

/**
 * Yakinlasinca surukleme yavaslar: sens * refZoom / zoom (zoom <= PAN_KNEE; eski davranis birebir).
 * PAN_KNEE ustunde yuzey olcegi (kamera mesafesi - 1, ~1/zoom^2) ile surer: parmagin yuzeyi kovalama orani zoom 4'tekiyle ayni kalir
 * (1/zoom ile 8'de yuzey ~1.8x fazla kayardi). Sureklidir (PAN_KNEE'de iki kol esit).
 */
export const PAN_KNEE = 4;
/**
 * Surukleme hizinin referans zoom'u: kutuphanenin varsayilan kadraji (DEFAULTS.zoom, 0.82).
 * Acilis kadrajinin zoom'u (home.zoom) kullanilmaz: sayfa yakin bir gorunumle (or. zoom 3.4) acilinca
 * refZoom 3.4 olur ve dunya gorunumunde parmak ~4x hizli kayardi (telefonda hafif kaydirma kitayi atlar).
 * Boylece surukleme hizi yalniz o anki zoom'a baglidir.
 */
export const PAN_REF_ZOOM = DEFAULTS.zoom;
const surf = (z) => cameraDistanceForZoom(z, 30) - 1; // dikey fov 30 (createEarth FOV)
export const panSens = (sens, refZoom, zoom) => (zoom <= PAN_KNEE ? (sens * refZoom) / zoom : ((sens * refZoom) / PAN_KNEE) * (surf(zoom) / surf(PAN_KNEE)));

/**
 * Piksel hareketi -> yeni gorunum. g = Rz(-tilt)(dx, -dy); lat -= g.y * sens; lon -= g.x * sens / cos(lat).
 * Enlem +-85'e kisilir, boylam sarilir (sinirsiz yaw).
 */
export function panView(v, dx, dy, sens, tilt) {
  const t = tilt * D2R, c = Math.cos(t), s = Math.sin(t);
  const gx = c * dx + s * -dy, gy = -s * dx + c * -dy;
  const lat = clampLat(v.lat - gy * sens);
  // Boylam adimi kisilmis enlemde olculur: acilis lat +-90 iken cos ~ 0 ile bolme sicramaz.
  const lon = wrapDeg(v.lon - (gx * sens) / Math.cos(clampLat(v.lat) * D2R)) + 0;
  return { lat, lon, zoom: v.zoom };
}

export function wheelZoom(zoom, deltaPx, range, ctrl = false) {
  return clampZoom(zoom * Math.exp(-deltaPx * (ctrl ? 0.01 : 0.002)), range);
}

export function pinchZoom(zoom, d0, d1, range) {
  if (!(d0 > 0) || !(d1 > 0)) return zoom;
  return clampZoom((zoom * d1) / d0, range);
}

export function easeInOut(t) {
  const u = Math.min(1, Math.max(0, t));
  return u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
}

/** a -> b en kisa boylam farki, (-180, 180]. */
export const lonDelta = (a, b) => wrapDeg(b - a);

/** Ucus ara degeri: lat dogrusal, lon en kisa yol, zoom geometrik; uclar tam. */
export function flyView(a, b, t) {
  if (t <= 0) return { lat: a.lat, lon: wrapDeg(a.lon), zoom: a.zoom };
  if (t >= 1) return { lat: b.lat, lon: wrapDeg(b.lon), zoom: b.zoom };
  const e = easeInOut(t);
  return {
    lat: a.lat + (b.lat - a.lat) * e,
    lon: wrapDeg(a.lon + lonDelta(a.lon, b.lon) * e),
    zoom: a.zoom * (b.zoom / a.zoom) ** e,
  };
}

/** Kismi gorunum + mevcut -> gecerli gorunum (lat +-85, lon sarilir, zoom kisilir). Gecersiz -> TypeError. */
export function resolveView(p, cur, range) {
  if (p == null || typeof p !== 'object' || Array.isArray(p)) throw new TypeError(`gorunum nesne olmali: ${p}`);
  const pick = (k) => {
    if (p[k] === undefined) return cur[k];
    if (!num(p[k])) throw new TypeError(`${k}: ${p[k]}`);
    return p[k];
  };
  return { lat: clampLat(pick('lat')), lon: wrapDeg(pick('lon')) + 0, zoom: clampZoom(pick('zoom'), range) };
}

/** Birim kure (merkez 0) ile isin: en yakin t >= 0 ya da null. dir birim vektor. */
export function raySphere(o, d) {
  const b = o.x * d.x + o.y * d.y + o.z * d.z;
  const c = o.x * o.x + o.y * o.y + o.z * o.z - 1;
  const disc = b * b - c;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  let t = -b - sq;
  if (t < 0) t = -b + sq;
  return t < 0 ? null : t;
}

/** Isin kureyi vurdugu nokta -> kure cercevesi lat/lon (M = globe 3x3, satir oncelikli; yerel = M^T p). */
export function pickLatLon(o, d, M) {
  const t = raySphere(o, d);
  if (t === null) return null;
  const px = o.x + t * d.x, py = o.y + t * d.y, pz = o.z + t * d.z;
  const lx = M[0] * px + M[3] * py + M[6] * pz;
  const ly = M[1] * px + M[4] * py + M[7] * pz;
  const lz = M[2] * px + M[5] * py + M[8] * pz;
  const l = Math.hypot(lx, ly, lz);
  return { lat: Math.asin(Math.max(-1, Math.min(1, ly / l))) / D2R + 0, lon: Math.atan2(lx, lz) / D2R + 0 };
}

export function isDoubleTap(a, b) {
  if (!a) return false;
  const dt = b.t - a.t;
  return dt >= 0 && dt <= DOUBLE_TAP_MS && Math.hypot(b.x - a.x, b.y - a.y) <= DOUBLE_TAP_PX;
}

/**
 * Serbest mod hareketleri: tek parmak/fare surukleme (pan), iki parmak pinch (yalniz zoom), tekerlek
 * (ctrl = trackpad pinch), cift tik/dokunus = ucus. Donus: { detach() }.
 * c = { view(), set(v), stop(), fly(to, ms), pick(cx, cy), sens, refZoom, range, tilt }
 */
export function attachNav(dom, c) {
  const win = dom.ownerDocument.defaultView;
  const prevTouch = dom.style.touchAction, prevCursor = dom.style.cursor;
  dom.style.touchAction = 'none'; // dikey sayfa kaydirma kapanir (README)
  dom.style.cursor = 'grab';
  const ptrs = new Map();
  let tap = null, pinch = null, lastTap = null;
  const now = () => win.performance.now();
  const pairDist = () => { const [a, b] = [...ptrs.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };

  const down = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    c.stop();
    if (ptrs.size >= 2) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    tap = ptrs.size === 1 ? { id: e.pointerId, t: now(), x: e.clientX, y: e.clientY } : null;
    if (ptrs.size === 2) pinch = { d0: pairDist(), z0: c.view().zoom };
    dom.style.cursor = 'grabbing';
  };
  const move = (e) => {
    const p = ptrs.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > TAP_MOVE) tap = null;
    const v = c.view();
    if (ptrs.size === 1) c.set(panView(v, dx, dy, panSens(c.sens, c.refZoom, v.zoom), c.tilt));
    else if (pinch) c.set({ ...v, zoom: pinchZoom(pinch.z0, pinch.d0, pairDist(), c.range) });
  };
  const up = (e) => {
    if (!ptrs.delete(e.pointerId)) return;
    if (ptrs.size < 2) pinch = null;
    if (ptrs.size === 0) dom.style.cursor = 'grab';
    if (!tap || tap.id !== e.pointerId) return;
    const t0 = tap.t;
    tap = null;
    if (e.type !== 'pointerup' || now() - t0 >= TAP_MS) { lastTap = null; return; }
    const cur = { t: now(), x: e.clientX, y: e.clientY };
    if (isDoubleTap(lastTap, cur)) {
      lastTap = null;
      const hit = c.pick(cur.x, cur.y);
      if (hit) c.fly({ lat: hit.lat, lon: hit.lon }, DOUBLE_TAP_FLY_MS);
    } else lastTap = cur;
  };
  const wheel = (e) => {
    e.preventDefault();
    c.stop();
    const v = c.view();
    c.set({ ...v, zoom: wheelZoom(v.zoom, wheelDeltaPx(e.deltaY, e.deltaMode), c.range, e.ctrlKey) });
  };

  dom.addEventListener('pointerdown', down);
  dom.addEventListener('wheel', wheel, { passive: false });
  win.addEventListener('pointermove', move);
  win.addEventListener('pointerup', up);
  win.addEventListener('pointercancel', up);
  return {
    /** Parmak/fare basili mi (otomatik donus bu surece durur). */
    holding: () => ptrs.size > 0,
    detach() {
      dom.removeEventListener('pointerdown', down);
      dom.removeEventListener('wheel', wheel);
      win.removeEventListener('pointermove', move);
      win.removeEventListener('pointerup', up);
      win.removeEventListener('pointercancel', up);
      ptrs.clear();
      dom.style.touchAction = prevTouch;
      dom.style.cursor = prevCursor;
    },
  };
}
