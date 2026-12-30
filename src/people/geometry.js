/**
 * The numbers of the city map: screen scale, projection and flight path.
 * Pure functions, no DOM and no three.js. The globe is a unit sphere at the
 * origin seen by a camera on the +Z axis (field of view 30 degrees, no pitch),
 * turned by the library's `centerRotation(lat, lon, tilt)`.
 */
const D2R = Math.PI / 180;
const HALF_FOV = Math.tan(15 * D2R);
export const EARTH_KM = 6371;
export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
export const mix = (a, b, t) => a + (b - a) * t;
/** 0 at `a`, 1 at `b`, smooth between. */
export function smooth(a, b, value) {
  const t = clamp((value - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
/** Distance of the camera from the globe's centre (`cameraDistanceForZoom` of the library). */
export function cameraDistance(zoom) {
  return Math.sqrt(1 + 1 / (HALF_FOV * zoom) ** 2);
}
/** Kilometres per CSS px at the screen centre. */
export function kmPerPx(zoom, height) {
  return ((cameraDistance(zoom) - 1) * 2 * HALF_FOV * EARTH_KM) / Math.max(1, height);
}
/** The zoom that shows `km` kilometres per CSS px; the inverse of `kmPerPx`. */
export function zoomForScale(km, height) {
  const u = 1 + (km * Math.max(1, height)) / (2 * HALF_FOV * EARTH_KM);
  return 1 / (HALF_FOV * Math.sqrt(u * u - 1));
}
/** Distance in kilometres, exact enough inside a country. */
export function distanceKm(a, b) {
  const dLat = (b.lat - a.lat) * D2R;
  const dLon = (((b.lon - a.lon + 540) % 360) - 180) * D2R;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * D2R) * Math.cos(b.lat * D2R) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}
/** Screen positions for one frame (CSS px from the host's top left); `null` behind the horizon. */
export function projector(view, size, tilt) {
  const a = view.lat * D2R;
  const t = tilt * D2R;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const ct = Math.cos(t);
  const st = Math.sin(t);
  const distance = cameraDistance(view.zoom);
  const focal = size.height / 2 / HALF_FOV;
  const halfW = size.width / 2;
  const halfH = size.height / 2;
  return (lat, lon) => {
    const phi = lat * D2R;
    const lambda = (lon - view.lon) * D2R;
    const c = Math.cos(phi);
    const x0 = c * Math.sin(lambda);
    const y0 = Math.sin(phi);
    const z0 = c * Math.cos(lambda);
    const y1 = ca * y0 - sa * z0;
    const z = sa * y0 + ca * z0;
    if (z * distance <= 1) return null;
    const k = focal / (distance - z);
    return {
      x: halfW + (ct * x0 - st * y1) * k,
      y: halfH - (st * x0 + ct * y1) * k,
    };
  };
}
/** The place on the ground under a screen point; `null` beside the globe. The inverse of `projector`. */
export function placeAt(view, size, tilt, x, y) {
  const focal = size.height / 2 / HALF_FOV;
  const px = (x - size.width / 2) / focal;
  const py = (size.height / 2 - y) / focal;
  const distance = cameraDistance(view.zoom);
  const r = 1 + px * px + py * py;
  const root = distance * distance - (distance * distance - 1) * r;
  if (root < 0) return null;
  const s = (distance - Math.sqrt(root)) / r;
  const t = tilt * D2R;
  const a = view.lat * D2R;
  const x0 = (Math.cos(t) * px + Math.sin(t) * py) * s;
  const y1 = (Math.cos(t) * py - Math.sin(t) * px) * s;
  const z = distance - s;
  const y0 = Math.cos(a) * y1 + Math.sin(a) * z;
  const z0 = Math.cos(a) * z - Math.sin(a) * y1;
  const lon = view.lon + Math.atan2(x0, z0) / D2R;
  return { lat: Math.asin(clamp(y0, -1, 1)) / D2R, lon: ((((lon + 180) % 360) + 360) % 360) - 180 };
}
/** The view that shows `place` `dx`, `dy` CSS px away from the screen centre. */
export function viewWithOffset(place, zoom, height, tilt, dx, dy) {
  const degrees = kmPerPx(zoom, height) / EARTH_KM / D2R;
  const t = tilt * D2R;
  const gx = Math.cos(t) * dx - Math.sin(t) * dy;
  const gy = -Math.sin(t) * dx - Math.cos(t) * dy;
  return {
    lat: clamp(place.lat - gy * degrees, -85, 85),
    lon: place.lon - (gx * degrees) / Math.cos(clamp(place.lat, -85, 85) * D2R),
    zoom,
  };
}
/**
 * A flight that zooms and pans together so the ground moves evenly on the
 * screen and a far target is reached by rising first (van Wijk and Nuij, 2003).
 */
export function planFlight(from, to, size) {
  const RHO = 1.3;
  const span = Math.min(size.width, size.height);
  const w0 = (kmPerPx(from.zoom, size.height) * span) / EARTH_KM / D2R;
  const w1 = (kmPerPx(to.zoom, size.height) * span) / EARTH_KM / D2R;
  const dLat = to.lat - from.lat;
  const dLon = ((((to.lon - from.lon) % 360) + 540) % 360) - 180;
  const middle = Math.cos(((from.lat + to.lat) / 2) * D2R);
  const d = Math.hypot(dLat, dLon * middle);
  const viewAt = (u, w) => ({
    lat: from.lat + dLat * u,
    lon: from.lon + dLon * u,
    zoom: zoomForScale((w * D2R * EARTH_KM) / span, size.height),
  });
  let length;
  let at;
  if (d < w1 * 1e-3) {
    length = Math.log(w1 / w0) / RHO;
    at = (t) => viewAt(t, w0 * Math.exp(RHO * t * length));
  } else {
    const r2 = RHO * RHO;
    const root = (w, sign) => {
      const b = (w1 * w1 - w0 * w0 + sign * r2 * r2 * d * d) / (2 * w * r2 * d);
      return Math.log(Math.sqrt(b * b + 1) - b);
    };
    const r0 = root(w0, 1);
    length = (root(w1, -1) - r0) / RHO;
    at = (t) => {
      const s = RHO * t * length + r0;
      const u = (w0 / (r2 * d)) * (Math.cosh(r0) * Math.tanh(s) - Math.sinh(r0));
      return viewAt(u, (w0 * Math.cosh(r0)) / Math.cosh(s));
    };
  }
  return {
    length: Math.abs(length),
    at: (t) => (t <= 0 ? { ...from } : t >= 1 ? { ...to } : at(t)),
  };
}
export function easeInOut(t) {
  const u = clamp(t, 0, 1);
  return u < 0.5 ? 4 * u * u * u : 1 - (2 - 2 * u) ** 3 / 2;
}
