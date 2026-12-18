// Geo (sehir adi) ayarlari. Saf. resolveConfig'e GIRMEZ (cekirdek ciktisi degismez, eski testler birebir);
// ham config.geo katman parcasinda dogrulanir. Gecersiz deger firlatir; createEarth bunu onerror'a cevirir.
export const GEO_DEFAULTS = Object.freeze({ baseUrl: 'geo/', maxLabels: 40 });

/**
 * @param {object} [raw] config.geo: {baseUrl, maxLabels (0..200 tamsayi), dataMapUrl}
 * dataMapUrl (veri haritasi cizgileri, dil bagimsiz): varsayilan defaultBase + 'harita.bin' (baseUrl'den bagimsiz; tr/ klasorunde kopya yok).
 */
export function resolveGeo(raw, defaultBase = GEO_DEFAULTS.baseUrl) {
  if (raw != null && (typeof raw !== 'object' || Array.isArray(raw))) throw new TypeError(`config.geo nesne olmali: ${raw}`);
  const g = raw || {};
  const b = g.baseUrl ?? defaultBase;
  if (typeof b !== 'string') throw new TypeError(`geo.baseUrl dize olmali: ${b}`);
  const m = g.maxLabels ?? GEO_DEFAULTS.maxLabels;
  if (!Number.isInteger(m) || m < 0 || m > 200) throw new RangeError(`geo.maxLabels 0..200 tamsayi olmali: ${m}`);
  const u = g.dataMapUrl ?? `${defaultBase}harita.bin`;
  if (typeof u !== 'string') throw new TypeError(`geo.dataMapUrl dize olmali: ${u}`);
  // mapStyle: oldugu gibi gecer, veri haritasi parcasinda dogrulanir (resolveMapStyle; cekirdek kucuk kalir)
  return { baseUrl: b === '' || b.endsWith('/') ? b : `${b}/`, maxLabels: m, dataMapUrl: u, mapStyle: g.mapStyle };
}

/** Doku klasoru (assetBase) yanindaki geo/ klasoru: '../textures/' -> '../geo/', 'textures/' -> 'geo/'. */
export function siblingGeoBase(assetBase) {
  const t = String(assetBase).replace(/\/+$/, '');
  const i = t.lastIndexOf('/');
  const last = t.slice(i + 1);
  if (last === '..' || last === '.') return `${t}/geo/`;
  return `${i < 0 ? '' : t.slice(0, i + 1)}geo/`;
}
