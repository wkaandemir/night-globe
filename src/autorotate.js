// Otomatik donus: saf matematik + durum makinesi. WebGL ve DOM yok (test/donus.test.js).
// Yon: Dunya bati -> dogu doner; ekranda yuzey soldan saga akar. Merkez boylami (center.lon) AZALIR.
// Isik kamera gorelidir (sahne sabit, kure doner): gunduz/gece siniri yuzeyi suprur; bulutlar yuzeyle doner.

import { wrapDeg } from './interaction.js';

export const AUTO_ROTATE_DEFAULTS = Object.freeze({ enabled: false, speed: 4, resumeMs: 2000 });
export const MAX_SPEED = 60; // derece / sn
export const MAX_DT_S = 0.1; // kare araligi ust siniri (sekme gizliyken buyuk dt sicramasin)

// Yakin zoomda otomatik donus sonsun (yalniz ilk zoom araliklarinda, ilk acilista donsun).
// Esikler config'e acilmaz. zoom <= SPIN_FULL_ZOOM tam hiz; SPIN_FULL_ZOOM -> SPIN_OFF_ZOOM smoothstep ile 0; >= SPIN_OFF_ZOOM donus yok.
export const SPIN_FULL_ZOOM = 1.0;
export const SPIN_OFF_ZOOM = 1.4;

/** zoom -> otomatik donus hiz carpani [0, 1]. Sonlu olmayan zoom 1 (tam hiz) sayilir. */
export function spinFade(zoom) {
  if (!Number.isFinite(zoom) || zoom <= SPIN_FULL_ZOOM) return 1;
  if (zoom >= SPIN_OFF_ZOOM) return 0;
  const t = (SPIN_OFF_ZOOM - zoom) / (SPIN_OFF_ZOOM - SPIN_FULL_ZOOM);
  return t * t * (3 - 2 * t);
}

/** config.autoRotate ({enabled, speed, resumeMs}) -> yeni nesne. Yanlis tip TypeError, aralik disi RangeError. */
export function resolveAutoRotate(cfg) {
  if (cfg != null && (typeof cfg !== 'object' || Array.isArray(cfg))) throw new TypeError(`config.autoRotate nesne olmali: ${String(cfg)}`);
  const c = cfg || {};
  const enabled = c.enabled ?? AUTO_ROTATE_DEFAULTS.enabled;
  const speed = c.speed ?? AUTO_ROTATE_DEFAULTS.speed;
  const resumeMs = c.resumeMs ?? AUTO_ROTATE_DEFAULTS.resumeMs;
  if (typeof enabled !== 'boolean') throw new TypeError(`autoRotate.enabled boolean olmali: ${String(enabled)}`);
  if (typeof speed !== 'number' || !Number.isFinite(speed)) throw new TypeError(`autoRotate.speed sonlu sayi olmali: ${String(speed)}`);
  if (typeof resumeMs !== 'number' || !Number.isFinite(resumeMs)) throw new TypeError(`autoRotate.resumeMs sonlu sayi olmali: ${String(resumeMs)}`);
  if (Math.abs(speed) > MAX_SPEED) throw new RangeError(`autoRotate.speed [-${MAX_SPEED}, ${MAX_SPEED}] derece/sn olmali: ${speed}`);
  if (resumeMs < 0) throw new RangeError(`autoRotate.resumeMs >= 0 olmali: ${resumeMs}`);
  return { enabled, speed, resumeMs };
}

/** Yeni merkez boylami: lon - speed * dt, (-180, 180] araligina sarilir. speed derece/sn, dtSec saniye. */
export function advanceLon(lon, speed, dtSec) {
  return wrapDeg(lon - speed * dtSec) + 0;
}

/** ms -> saniye; [0, MAX_DT_S] araligina kistirilir (negatif ve NaN 0). */
export function clampDt(dtMs) {
  if (!(dtMs > 0)) return 0;
  return Math.min(dtMs / 1000, MAX_DT_S);
}

/** Donus durumu: son kare zamani ve devam zamani (ms). now = ilk karenin referansi. */
export function createRotor(now) {
  return { last: now, resumeAt: -Infinity };
}

/** Tek seferlik duraklatma (setView, tekerlek, ucus basi): now + resumeMs'e dek donmez. */
export function pauseRotor(state, now, resumeMs) {
  state.resumeAt = Math.max(state.resumeAt, now + resumeMs);
}

/**
 * Bir kare. busy (surukleme/ucus/geri donus suruyor) iken devam zamani now + resumeMs'e itilir.
 * Duraklatma bitince boylam kaldigi yerden ilerler. reduced (prefers-reduced-motion) ise hic donmez.
 * scale (varsayilan 1): hiz carpani; createEarth spinFade(zoom) verir (yakin zoomda 0).
 * Donus: { lon } (yeni merkez boylami; donmediyse ayni).
 */
export function stepRotor(state, { now, lon, speed, resumeMs, busy, reduced, scale = 1 }) {
  const dt = clampDt(now - state.last);
  state.last = now;
  if (busy) pauseRotor(state, now, resumeMs);
  if (busy || reduced || now < state.resumeAt || dt === 0) return { lon };
  return { lon: advanceLon(lon, speed * scale, dt) };
}
