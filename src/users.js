// Dilim 4b: kullanici sayisiyla artan sehir isiklari. Saf matematik; WebGL ve three.js bagimliligi yok.
// Agirlik: w = clamp(log10(1 + count) / log10(1 + saturation), 0, 1). Global kazanc: 1 + gainMax * w(toplam).
// 11-27: genel parlaklik artisi kalkti (gainMax varsayilan 0); kullanici sayisi artinca YENI isik noktalari
// belirir. maxDots, dotCurve, brightFraction, seed: KALDIRILDI, dogrulanir ama yok sayilir (setUsers bire bir nokta).

export const USERS_DEFAULTS = Object.freeze({
  gainMax: 0, // genel parlaklik artisi KAPALI; > 0 verilirse saturation'da tum sehir isiklarinin carpani 1 + gainMax
  saturation: 1e7, // bu sayi ve ustunde agirlik 1 (kirpilir)
  radiusDeg: 2.5, // nokta etrafindaki yerel parlama yaricapi (derece, gauss)
  boostMax: 1.0, // w = 1 olan bir noktanin merkezindeki ek carpan (1 + boostMax)
  maxPoints: 64, // shader'a giden en fazla nokta (uUsers dizisi uzunlugu)
  maxDots: 2000, // saturation'da gorunen en fazla yeni isik noktasi (0..4000 tamsayi)
  dotCurve: 2, // nokta sayisi = maxDots * w^dotCurve (0.5..4)
  brightFraction: 0.2, // noktalarin parlak (carpan 1.8-3.0) olan orani (0..1)
  seed: 1, // nokta konumlari ve boyutlari icin tohum (sonlu sayi)
});

const D2R = Math.PI / 180;

function numberField(v, name) {
  if (typeof v !== 'number' || Number.isNaN(v)) throw new TypeError(`${name} sayi olmali: ${v}`);
  return v;
}

function finiteField(v, name) {
  numberField(v, name);
  if (!Number.isFinite(v)) throw new RangeError(`${name} sonlu olmali: ${v}`);
  return v;
}

/** Eksik alanlari varsayilandan doldurur; gecersiz degerde TypeError / RangeError. Her cagri yeni nesne. */
export function resolveUsers(cfg) {
  if (cfg != null && (typeof cfg !== 'object' || Array.isArray(cfg))) throw new TypeError(`users nesne olmali: ${cfg}`);
  const c = cfg || {};
  const pick = (k) => numberField(c[k] ?? USERS_DEFAULTS[k], `users.${k}`);
  const out = {
    gainMax: pick('gainMax'),
    saturation: pick('saturation'),
    radiusDeg: pick('radiusDeg'),
    boostMax: pick('boostMax'),
    maxPoints: pick('maxPoints'),
    maxDots: pick('maxDots'),
    dotCurve: pick('dotCurve'),
    brightFraction: pick('brightFraction'),
    seed: pick('seed'),
  };
  if (!(Number.isFinite(out.gainMax) && out.gainMax >= 0)) throw new RangeError(`users.gainMax >= 0 ve sonlu olmali: ${out.gainMax}`);
  if (!(Number.isFinite(out.saturation) && out.saturation > 1)) throw new RangeError(`users.saturation > 1 ve sonlu olmali: ${out.saturation}`);
  if (!(out.radiusDeg > 0 && out.radiusDeg <= 30)) throw new RangeError(`users.radiusDeg (0, 30] olmali: ${out.radiusDeg}`);
  if (!(Number.isFinite(out.boostMax) && out.boostMax >= 0)) throw new RangeError(`users.boostMax >= 0 ve sonlu olmali: ${out.boostMax}`);
  if (!Number.isInteger(out.maxPoints) || out.maxPoints < 1 || out.maxPoints > 64)
    throw new RangeError(`users.maxPoints 1..64 tamsayi olmali: ${out.maxPoints}`);
  if (!Number.isInteger(out.maxDots) || out.maxDots < 0 || out.maxDots > 4000)
    throw new RangeError(`users.maxDots 0..4000 tamsayi olmali: ${out.maxDots}`);
  if (!(out.dotCurve >= 0.5 && out.dotCurve <= 4)) throw new RangeError(`users.dotCurve [0.5, 4] olmali: ${out.dotCurve}`);
  if (!(out.brightFraction >= 0 && out.brightFraction <= 1)) throw new RangeError(`users.brightFraction [0, 1] olmali: ${out.brightFraction}`);
  if (!Number.isFinite(out.seed)) throw new RangeError(`users.seed sonlu olmali: ${out.seed}`);
  return out;
}

/** Kullanici sayisi -> [0, 1] agirlik (log olcek). */
export function userWeight(count, saturation) {
  numberField(count, 'count');
  numberField(saturation, 'saturation');
  if (!Number.isFinite(count) || count < 0) throw new RangeError(`count sonlu ve >= 0 olmali: ${count}`);
  if (!Number.isFinite(saturation) || saturation <= 1) throw new RangeError(`saturation > 1 ve sonlu olmali: ${saturation}`);
  const w = Math.log10(1 + count) / Math.log10(1 + saturation);
  return Math.max(0, Math.min(1, w));
}

/** Tum sehir isiklarinin global carpani: 1 + gainMax * userWeight(total). */
export function globalGain(total, cfg) {
  return 1 + cfg.gainMax * userWeight(total, cfg.saturation);
}

function wrapLon(lon) {
  if (lon > -180 && lon <= 180) return lon; // aralik icindeyse bit bit ayni kalir
  let w = ((lon + 180) % 360 + 360) % 360 - 180;
  if (w === -180) w = 180;
  return w;
}

/**
 * Noktalari dogrular, boylami (-180, 180]'e sarar, ayni (lat, lon) (4 ondalik) sayilarini toplar,
 * count'a gore azalan (esitlikte giris sirasi) siralar ve maxPoints'e keser.
 * total kesilenler dahil tum sayilarin toplamidir. Girdi degismez; ya tamami gecerli ya hata (kismi sonuc yok).
 * name (istege bagli, bos olmayan dize) korunur; ayni konumda ilk dolu ad kalir.
 * @returns {{points: {lat, lon, count, name?}[], total: number}}
 */
export function normalizeUsers(points, cfg = USERS_DEFAULTS) {
  if (!Array.isArray(points)) throw new TypeError(`users noktalari dizi olmali: ${points}`);
  const merged = new Map();
  let total = 0;
  for (const p of points) {
    if (p == null || typeof p !== 'object' || Array.isArray(p)) throw new TypeError(`kullanici noktasi nesne olmali: ${p}`);
    const lat = finiteField(p.lat, 'lat');
    const lon = finiteField(p.lon, 'lon');
    const count = finiteField(p.count, 'count');
    if (lat > 90 || lat < -90) throw new RangeError(`lat [-90, 90] olmali: ${lat}`);
    if (lon > 360 || lon < -360) throw new RangeError(`lon [-360, 360] olmali: ${lon}`);
    if (count < 0) throw new RangeError(`count >= 0 olmali: ${count}`);
    if (p.name !== undefined && typeof p.name !== 'string') throw new TypeError(`name dize olmali: ${p.name}`);
    const name = typeof p.name === 'string' && p.name.trim() !== '' ? p.name.trim() : undefined;
    const wl = wrapLon(lon);
    const key = `${Math.round(lat * 1e4)}:${Math.round(wl * 1e4)}`;
    const old = merged.get(key);
    if (old) {
      old.count += count;
      if (old.name === undefined && name !== undefined) old.name = name;
    } else merged.set(key, name === undefined ? { lat, lon: wl, count } : { lat, lon: wl, count, name });
    total += count;
    if (!Number.isFinite(total)) throw new RangeError(`toplam kullanici sayisi (total) sonlu olmali: ${total}`);
  }
  const sorted = [...merged.values()].sort((a, b) => b.count - a.count); // kararli sira: esitlikte giris sirasi
  return { points: sorted.slice(0, cfg.maxPoints), total };
}

/**
 * Shader dizisi: Float32Array(maxPoints * 4) = (x, y, z, w) slotlari; kalan slotlar 0.
 * xyz = latLonToVec3 (lat 0, lon 0 = +Z); project verilirse (geoScale cercevesi) xyz ondan gecer.
 * @returns {{data: Float32Array, count: number}}
 */
export function packUsers(points, cfg, project) {
  const data = new Float32Array(cfg.maxPoints * 4);
  const n = Math.min(points.length, cfg.maxPoints);
  for (let i = 0; i < n; i++) {
    const p = points[i];
    const la = p.lat * D2R, lo = p.lon * D2R, c = Math.cos(la);
    let v = { x: c * Math.sin(lo), y: Math.sin(la), z: c * Math.cos(lo) };
    if (project) v = project(v);
    data[4 * i] = v.x;
    data[4 * i + 1] = v.y;
    data[4 * i + 2] = v.z;
    data[4 * i + 3] = userWeight(p.count, cfg.saturation);
  }
  return { data, count: n };
}

// kullanici isik maskesi. Saf. Esdikdortgen (lon -180..180, lat -90..90) W x H yogunluk:
// D = toplam count_i * gauss(aci, s_i), s_i = sigmaDeg * (1 + 0.5 * log10(1 + count_i)). Maske = 1 - exp(-D) (0..255).
// 0 kullanici -> maske tamamen 0 (sehir isigi yok). Satir 0 = guney (DataTexture flipY yok, uv.y = 0 guney).
// Is siniri: yaricap count ile buyur; toplam islenen alan MASK_WORK'u asinca kalan (kucuk) noktalar yalniz kendi hucrelerini aydinlatir
// (dev count degerleri sekmeyi dondurmasin; siradan veride sinira ulasilmaz, maske ayni kalir).
// Tepeler: 5x5 yerel en buyuk ve D >= minPeak olan hucreler, D'ye gore azalan, en cok maxPeaks (yildiz parlamasi).
const MASK_WORK = 1.5e7; // rx * ry toplami (~6e7 hucre)
export function buildUserMask(points, W = 1024, H = 512, sigmaDeg = 0.7, minPeak = 6, maxPeaks = 64) {
  const D = new Float32Array(W * H), dx = 360 / W, dy = 180 / H;
  let work = 0;
  for (const p of points) {
    if (!(p.count > 0)) continue;
    const s = sigmaDeg * (1 + 0.5 * Math.log10(1 + p.count)), k = 1 / (2 * s * s);
    const cy = (p.lat + 90) / dy - 0.5, cx = (p.lon + 180) / dx - 0.5;
    const r = work < MASK_WORK ? 3 * s : 0;
    const ry = Math.ceil(r / dy), cl = Math.max(Math.cos(p.lat * D2R), 0.05), rx = Math.min(Math.ceil(r / (dx * cl)), W >> 1);
    work += rx * Math.min(ry, H);
    for (let y = Math.max(0, Math.floor(cy - ry)); y <= Math.min(H - 1, Math.ceil(cy + ry)); y++) {
      const ay = (y - cy) * dy, row = y * W, c2 = Math.cos(((y + 0.5) * dy - 90) * D2R);
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const ax = (x - cx) * dx * c2;
        D[row + ((x % W) + W) % W] += p.count * Math.exp(-(ax * ax + ay * ay) * k);
      }
    }
  }
  const data = new Uint8Array(W * H), peaks = [];
  for (let i = 0; i < D.length; i++) data[i] = Math.round(255 * (1 - Math.exp(-D[i])));
  for (let y = 2; y < H - 2; y++) {
    for (let x = 0; x < W; x++) {
      const d = D[y * W + x];
      if (d < minPeak) continue;
      let top = true;
      for (let j = -2; j <= 2 && top; j++) for (let i = -2; i <= 2; i++) {
        if ((i || j) && D[(y + j) * W + ((x + i + W) % W)] > d) { top = false; break; }
      }
      if (top) peaks.push({ lat: (y + 0.5) * dy - 90, lon: (x + 0.5) * dx - 180, d });
    }
  }
  peaks.sort((a, b) => b.d - a.d);
  return { data, peaks: peaks.slice(0, maxPeaks) };
}
