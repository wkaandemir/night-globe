// Zoom -> ad kademesi agirliklari (0..1). Saf. zoom = kure yaricapi / kap yarim-yuksekligi.
// Ad kademeleri: [sehir0, sehir1, sehir2, ulke]. Tam kurede (zoom < 1.3) HIC yazi yok.
// Ulke adlari 1.3 -> 1.7 belirir; sehir adlari 2.2 -> 2.8 (buyuk), 2.6 -> 3.2 (orta), 3.0 -> 3.6 (kucuk).
// Her kademe kendi [a, b] araliginda smoothstep ile belirir (zoom <= a: 0, zoom >= b: 1).
export const NAME_LOD = [[2.2, 2.8], [2.6, 3.2], [3.0, 3.6], [1.3, 1.7]];
export const nameLod = (zoom, ramps = NAME_LOD) => ramps.map(([a, b]) => {
  const t = !(zoom > a) ? 0 : zoom >= b ? 1 : (zoom - a) / (b - a);
  return t * t * (3 - 2 * t);
});
