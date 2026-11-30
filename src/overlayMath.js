// Dilim 3 saf matematik: kure arkasi testi, isaretci yonu, dogrulama.
// WebGL ve three.js bagimliligi yok. Koordinat sozlesmesi math.js ile ayni (kure cercevesi).

import { latLonToVec3, geoRemap } from './math.js';
import { wrapDeg } from './interaction.js';

export const MARKER_DEFAULTS = Object.freeze({ color: '#ffc47a' });

const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;

function finite(v, name) {
  if (!Number.isFinite(v)) throw new TypeError(`${name}: ${v}`);
  return v;
}

function latLon(p, name) {
  if (p == null || typeof p !== 'object') throw new TypeError(`${name}: ${p}`);
  const lat = finite(p.lat, `${name}.lat`);
  const lon = finite(p.lon, `${name}.lon`);
  if (lat > 90 || lat < -90) throw new RangeError(`${name}.lat: ${lat}`);
  return { lat, lon: wrapDeg(lon) };
}

/** Kamera C'den P'ye isin birim kureyi (merkez orijin) P'den once keserse true. Shader'daki vis() ile ayni. */
export function occludedBySphere(P, C) {
  const d = { x: P.x - C.x, y: P.y - C.y, z: P.z - C.z };
  const a = dot(d, d);
  const b = 2 * dot(C, d);
  const c = dot(C, C) - 1;
  const D = b * b - 4 * a * c;
  if (D < 0) return false;
  const s = (-b - Math.sqrt(D)) / (2 * a);
  return s > 0 && s < 1 - 1e-6;
}

/** f <= FADE_MIN_F: alpha 0 (ufuk/arka yuz); geo/labels.js minF ile ayni. Genislik 1/8 (katsayi 8). */
export const FADE_MIN_F = 0.12;

/** Birim kurenin P noktasinda yuzey normali ile kamera yonu (C) kosinusu f. Bozuk girdi -> 0. Shader'daki ile ayni. */
export function facing(P, C) {
  const v = { x: C.x - P.x, y: C.y - P.y, z: C.z - P.z };
  const n = Math.hypot(P.x, P.y, P.z) * Math.hypot(v.x, v.y, v.z);
  return n > 0 ? dot(P, v) / n : 0;
}

/** Yumusak sonum: f <= FADE_MIN_F -> 0, f >= FADE_MIN_F + 1/8 -> 1, arasi dogrusal. */
export const fadeAlpha = (f) => Math.min(1, Math.max(0, (f - FADE_MIN_F) * 8));

/**
 * Cografi (lat, lon) noktasinin kure uzerinde CIZILDIGI yon (kure cercevesi). geoScale k ile shader
 * cografyayi bakis ekseni c etrafinda 1/k olcekler; tersi: geoRemap(g, c, 1/k).
 */
export function geoDisplayDir(lat, lon, c, k) {
  const g = latLonToVec3(lat, lon);
  if (k === 1) return g;
  return geoRemap(g, c, 1 / k);
}

export function validateMarker(m) {
  if (m == null || typeof m !== 'object') throw new TypeError(`marker: ${m}`);
  if (m.id == null || m.id === '') throw new TypeError('marker.id');
  const p = latLon(m, 'marker');
  const color = m.color ?? MARKER_DEFAULTS.color;
  if (typeof color !== 'string') throw new TypeError(`marker.color: ${color}`);
  const label = m.label ?? '';
  if (typeof label !== 'string') throw new TypeError(`marker.label: ${label}`);
  return { id: String(m.id), lat: p.lat, lon: p.lon, color, label };
}

/**
 * Isaretci/nokta yuksekligi zoom'a gore (11-29): zoom <= 4 -> 1 (yukseklik tam, gorunum main ile ayni); 4..8 smoothstep ile
 * yuzeye yaklasir, zoom >= 8'de yukseklik %2'ye (sabit kucuk ofset) iner. Donus: yaricap carpani (R nominal yaricap, 1 + (R - 1) * s) / R.
 * Egik kamerada sabit yukseklik buyuk piksel kaymasi yapar (zoom 8'de 77 km ~ 170 px); bu yuzden zoom ile kuculur.
 */
export function liftScale(zoom, R) {
  const t = Math.min(1, Math.max(0, ((Number.isFinite(zoom) ? zoom : 0) - 4) / 4));
  const s = 1 - 0.98 * t * t * (3 - 2 * t);
  return (1 + (R - 1) * s) / R;
}
