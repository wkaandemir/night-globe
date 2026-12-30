// Ornek isaretciler (?overlay=1). Lazy parca: cekirdek gzip'e girmez. Koordinatlar sehir merkezleri (yaklasik).
const MARKERS = [
  { id: 'ist', lat: 41.01, lon: 28.98, label: 'Istanbul' },
  { id: 'kah', lat: 30.04, lon: 31.24, label: 'Cairo' },
  { id: 'rom', lat: 41.9, lon: 12.5, label: 'Rome' },
  { id: 'dub', lat: 25.2, lon: 55.27, label: 'Dubai' },
];

/** Cift ad olmasin: geo sehir adlari (Cairo, ISTANBUL...) acikken ayni sehirlerin isaretcileri gizli. */
export function syncMarkers(earth) {
  for (const marker of MARKERS) {
    if (earth.getGeo().cityNames) earth.removeMarker(marker.id);
    else earth.addMarker(marker);
  }
}
