// Saf matematik: WebGL ve three.js bagimliligi yok. Testlenebilir.
//
// Koordinat sozlesmesi:
//   lat/lon -> (x, y, z) = (cos(lat) sin(lon), sin(lat), cos(lat) cos(lon))
//   lat=0, lon=0 -> +Z (kameraya bakan nokta). Dogu +X, kuzey +Y.
//   Kamera +Z ekseninde, orijine bakar.

import { resolveUsers } from './users.js';
import { resolveAutoRotate } from './autorotate.js';

const D2R = Math.PI / 180;

export const DEFAULTS = Object.freeze({
  // Hedef (8) kadraji icin sanatsal varsayilanlar (bkz. demo).
  center: Object.freeze({ lat: -2, lon: 40 }),
  tilt: 5,
  // zoom: kure yarıcapinin, kap (el) yarim-yuksekligine orani. 1 = kure yuksekligi doldurur.
  zoom: 0.82,
  // geoScale: cografyanin gorunur aci olcegi (sanatsal, fiziksel degil). 1 = gercek kure.
  // < 1: kitalar kucuk gorunur (kure daha buyuk gezegen gibi); bakis ekseni etrafinda uygulanir.
  geoScale: 1,
  // offset: kure merkezinin kaydirmasi, kap genislik/yukseklik orani. x>0 saga, y>0 asagi (CSS yonu).
  // camera.setViewOffset ile uygulanir; zoom olcegi degismez.
  offset: Object.freeze({ x: 0, y: 0 }),
  // light: gunesin bakis uzayindaki yonu. azimuth: ekran duzleminde, sagdan saat yonunun
  // tersine derece. elevation: ekran duzlemine gore; negatif = kurenin arkasinda.
  light: Object.freeze({ azimuth: 125, elevation: -70 }),
  theme: 'gold',
  layers: Object.freeze({ stars: true, clouds: true, cities: false, bloom: true, haze: true, glints: true, daylight: false }), // cities (NASA taban sehir isiklari) varsayilan KAPALI (11-27); kullanici isiklari setUsers ile
});

export function latLonToVec3(lat, lon) {
  const la = lat * D2R;
  const lo = lon * D2R;
  const c = Math.cos(la);
  return { x: c * Math.sin(lo), y: Math.sin(la), z: c * Math.cos(lo) };
}

function mul(A, B) {
  const R = new Array(9).fill(0);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      for (let k = 0; k < 3; k++) R[i * 3 + j] += A[i * 3 + k] * B[k * 3 + j];
  return R;
}

const rotX = (a) => {
  const c = Math.cos(a), s = Math.sin(a);
  return [1, 0, 0, 0, c, -s, 0, s, c];
};
const rotY = (a) => {
  const c = Math.cos(a), s = Math.sin(a);
  return [c, 0, s, 0, 1, 0, -s, 0, c];
};
const rotZ = (a) => {
  const c = Math.cos(a), s = Math.sin(a);
  return [c, -s, 0, s, c, 0, 0, 0, 1];
};

/**
 * (lat, lon) noktasini +Z'ye getiren 3x3 donme matrisi (satir oncelikli).
 * R = Rz(tilt) * Rx(lat) * Ry(-lon)
 */
export function centerRotation(lat, lon, tilt = 0) {
  return mul(rotZ(tilt * D2R), mul(rotX(lat * D2R), rotY(-lon * D2R)));
}

export function applyRotation(R, v) {
  return {
    x: R[0] * v.x + R[1] * v.y + R[2] * v.z,
    y: R[3] * v.x + R[4] * v.y + R[5] * v.z,
    z: R[6] * v.x + R[7] * v.y + R[8] * v.z,
  };
}

/** Kamera (0,0,distance), -Z'ye bakar, aspect=1, dikey fov derece. */
export function projectToNdc(v, distance, fovDeg) {
  const f = 1 / Math.tan((fovDeg * D2R) / 2);
  const w = distance - v.z;
  return { x: (f * v.x) / w, y: (f * v.y) / w };
}

/**
 * Kure gorunur yaricapi (NDC, yarim-yukseklik orani) = zoom olacak kamera mesafesi.
 * Limb koni yarim acisi a: tan(a) = zoom * tan(fov/2); d = 1 / sin(a).
 */
export function cameraDistanceForZoom(zoom, fovDeg) {
  const a = Math.atan(zoom * Math.tan((fovDeg * D2R) / 2));
  return 1 / Math.sin(a);
}

/**
 * Yakinlasinca atmosfer sonumu: kabuk, limb isimasi ve flare yogunlugu carpani. zoom buyudukce (kamera yaklasir) azalir.
 * zoom <= 1.6 -> tam 1; 1.6..3.2 smoothstep; zoom >= 3.2 -> taban 0.25. Bozuk girdi (NaN, sayi olmayan) -> 1 (sonum yok).
 */
export function zoomFade(zoom) {
  if (typeof zoom !== 'number' || Number.isNaN(zoom)) return 1;
  const t = Math.min(1, Math.max(0, (zoom - 1.6) / 1.6));
  return 1 - 0.75 * t * t * (3 - 2 * t);
}

/** Gunes yonu (bakis uzayi, birim vektor). */
export function lightDirection(azimuth, elevation) {
  const az = azimuth * D2R, el = elevation * D2R;
  return { x: Math.cos(el) * Math.cos(az), y: Math.cos(el) * Math.sin(az), z: Math.sin(el) };
}

/**
 * offset (kap orani) -> camera.setViewOffset argumanlari. Tam kare = kap; pencere
 * (-offset.x*w, -offset.y*h) kadar kayar, boylece kure merkezi ((0.5+x)w, (0.5+y)h)'ye duser.
 */
export function viewOffset(w, h, offset) {
  return { fullWidth: w, fullHeight: h, x: 0 - offset.x * w, y: 0 - offset.y * h, width: w, height: h };
}

function wrapLon(lon) {
  // Aralik (-180, 180]
  let w = ((lon + 180) % 360 + 360) % 360 - 180;
  if (w === -180) w = 180;
  return w;
}

function num(v, name) {
  // Number.isFinite: NaN ve +-Infinity elenir (sayi tipi kontrolu dahil).
  if (!Number.isFinite(v)) throw new TypeError(`${name} sonlu sayi olmali: ${v}`);
  return v;
}

/**
 * Gece dokusu varyanti: '8k' yalniz GPU 8192 px dokuyu destekliyorsa ve kap >= 768 CSS px ise.
 * Bilinmeyen deger (NaN/undefined) guvenli tarafa, '2k'ye duser.
 */
export function nightTextureVariant(width, maxTextureSize) {
  return width >= 768 && maxTextureSize >= 8192 ? '8k' : '2k';
}

/**
 * geoScale yeniden eslemesi (shader'daki geoDir ile ayni formul). n: yuzey birim yonu, c: bakis
 * ekseni (ayni cercevede, birim), k: geoScale. c'den aci t olan nokta, cografyada t/k acisindaki
 * noktayi gosterir (ayni azimut). Donus: birim vektor.
 */
export function geoRemap(n, c, k) {
  const d = Math.max(-1, Math.min(1, n.x * c.x + n.y * c.y + n.z * c.z));
  const t = Math.acos(d);
  const px = n.x - c.x * d, py = n.y - c.y * d, pz = n.z - c.z * d;
  const pl = Math.hypot(px, py, pz);
  if (pl < 1e-9) return { x: n.x, y: n.y, z: n.z };
  const a = t / k, ca = Math.cos(a), sa = Math.sin(a);
  return { x: c.x * ca + (px / pl) * sa, y: c.y * ca + (py / pl) * sa, z: c.z * ca + (pz / pl) * sa };
}

/** Eksik alanlari varsayilandan doldurur, gecersiz degerde hata firlatir. */
export function resolveConfig(cfg = {}) {
  if (cfg != null && (typeof cfg !== 'object' || Array.isArray(cfg)))
    throw new TypeError(`config nesne olmali: ${cfg}`);
  const c = cfg || {};
  const center = { ...DEFAULTS.center, ...(c.center || {}) };
  const offset = { ...DEFAULTS.offset, ...(c.offset || {}) };
  const light = { ...DEFAULTS.light, ...(c.light || {}) };
  const layers = { ...DEFAULTS.layers, ...(c.layers || {}) };
  const out = {
    center: { lat: num(center.lat, 'center.lat'), lon: num(center.lon, 'center.lon') },
    tilt: num(c.tilt ?? DEFAULTS.tilt, 'tilt'),
    zoom: num(c.zoom ?? DEFAULTS.zoom, 'zoom'),
    geoScale: num(c.geoScale ?? DEFAULTS.geoScale, 'geoScale'),
    offset: { x: num(offset.x, 'offset.x'), y: num(offset.y, 'offset.y') },
    light: { azimuth: num(light.azimuth, 'light.azimuth'), elevation: num(light.elevation, 'light.elevation') },
    theme: c.theme ?? DEFAULTS.theme,
    layers: {
      stars: !!layers.stars,
      clouds: !!layers.clouds,
      cities: !!layers.cities,
      bloom: !!layers.bloom,
      haze: !!layers.haze,
      glints: !!layers.glints,
      daylight: !!layers.daylight,
    },
    users: resolveUsers(c.users), // dilim 4b: kullanici isiklari ayarlari
    autoRotate: resolveAutoRotate(c.autoRotate), // otomatik donus: { enabled (varsayilan false), speed (derece/sn), resumeMs }
    zoomFade: c.zoomFade ?? true, // D3: false -> yakinlasma atmosfer sonumu kapali (uZoomFade hep 1)
  };
  if (typeof out.zoomFade !== 'boolean') throw new TypeError(`zoomFade boolean olmali: ${String(c.zoomFade)}`);
  if (out.center.lat > 90 || out.center.lat < -90)
    throw new RangeError(`center.lat [-90, 90] araliginda olmali: ${out.center.lat}`);
  out.center.lon = wrapLon(out.center.lon);
  if (out.zoom <= 0) throw new RangeError(`zoom > 0 olmali: ${out.zoom}`);
  if (out.geoScale < 0.4 || out.geoScale > 1.5)
    throw new RangeError(`geoScale [0.4, 1.5] araliginda olmali: ${out.geoScale}`);
  if (out.theme !== 'gold') throw new RangeError(`bilinmeyen tema: ${out.theme} (simdilik yalniz 'gold')`);
  return out;
}
