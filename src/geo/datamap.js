// Karanlik veri haritasi (opt-in layers.dataMap). Ayri tembel parca: geo/layer.js yalniz dataMap acilinca import() eder.
// Uzak gorunum (zoom < MAP_ZOOM[0]) AYNEN uzay gorunumu: hicbir nesne cizilmez. Bolge/sehir zoomunda (MAP_ZOOM araliginda yumusak gecis)
// kurenin ustune tek opak harita kabugu biner: duz koyu kara, ondan da koyu deniz, ince acik kiyi cizgisi; bulut, gece dokusu
// parlamasi, limb pusu ve yildiz parlamalari (glints) altinda kalir/gizlenir; kullanici isiklari (kullanici maskesi x gece dokusu) sicak
// nokta olarak, kullanici noktalari (dots, renderOrder 5) ve isaretciler en ustte kalir.
// Kara/deniz ve kiyi cizgisi (tasarim tur 4): vektor zemin kara.bin (Natural Earth 10m kara, buzul, sehir alani, gol; kamu mali)
// gecis basinda bir kez istenir; gelene kadar (ve hata olursa) gunduz dokusunun okyanus maskesi zemin olur.
// Ulke ve il sinirlari: harita.bin (Natural Earth 10m, kamu mali) yalniz katman acik VE zoom >= MAP_FETCH_ZOOM iken bir kez istenir;
// tek LineSegments (tek cizim cagrisi), il kesigi shader'da.
import * as THREE from 'three';
import { geoDisplayDir } from '../overlayMath.js';
import { acesInv } from '../aces.js';

// Kademeli gecis (tasarim tur 2): once zemin (kara/deniz dolgusu, bulut ve NASA dokusunu ortup gizler), sonra kiyi + ulke, en son il.
// z2'de gorulen: koyu kara, siyah deniz, turuncu kisi; cizgi yok.
export const MAP_ZOOM = Object.freeze([2.4, 2.8]); // zemin gecisi (harita gec gelsin diye [1.6, 2.0]'dan kaydirildi), kisi noktalariyla birlikte tamamlanir
export const ADMIN1_ZOOM = Object.freeze([3.0, 3.4]); // il cizgisi gecisi
export const MAP_FETCH_ZOOM = 2.6; // cizgi verisi gecisten biraz once istenir; tam kure / ulke gorunumunde ag istegi yok
export const LINE_R = 1.0008; // yuzeyin hemen ustu (nokta katmani 1.004)
export const MAP_DASH = [1, 0]; // il cizgisi DUZ (dolu, bos CSS px); kesik desen yalniz tartismali sinira ayrilir (tasarim tur 1)
// Kendi paletimiz: kural "sicak turuncu yalniz kisi, cografya notr gri". Renk sRGB, alfa tam haritada. Kara denizden ACIK (bilgi
// karada); cografya kara ustunde 1,1-1,8 kontrast bandinda, ulke en parlak cizgi (tek istisna), il ondan koyu. Nehir karadan KOYU
// (su = koyu). Cizgi turleri: 0 kiyi (kara.bin sinir kenarlari), 1 ulke, 2 il, 3 bos (eski ilce yeri; harita.bin biciminde korunur),
// 4 ana nehir, 5 otoyol, 6 ana yol, 7 ikincil nehir (harita.bin), 8 gol kiyisi (kara.bin).
// areas: kara.bin dolgu turleri (0 kara, 1 buzul, 2 sehir alani, 3 buyuk gol, 4 kucuk gol; gol = deniz rengi).
export const MAP_STYLE = Object.freeze({
  land: '#111215', sea: '#030304', coast: ['#2c2f35', 1],
  areas: ['#111215', '#16171b', '#17191d', '#030304', '#030304'],
  lines: [['#2c2f35', 1], ['#3f434a', 0.85], ['#202226', 1], ['#1d1f23', 1], ['#060708', 1], ['#25282d', 1], ['#1c1e22', 1],
    ['#060708', 1], ['#2c2f35', 0.5]],
});
export const COAST_ZOOM = Object.freeze([2.6, 3.0]); // vektor kiyi keskin: ulke cizgisinden once
export const COUNTRY_ZOOM = Object.freeze([2.8, 3.2]);
export const DETAIL_ZOOM = Object.freeze([3.0, 3.6]); // ana nehir, otoyol
export const ROAD_ZOOM = Object.freeze([5.0, 6.5]); // ana yol
export const MINOR_WATER_ZOOM = Object.freeze([4.5, 6.0]); // ikincil nehir, kucuk gol
export const URBAN_ZOOM = Object.freeze([3.0, 4.5]); // z3,4'te ~iz, z10'da tam (tam opak z3,4'te benekli gorunuyordu)
export const COUNTRY_FAR = 0.7 / 0.85; // ulke cizgisi z >= 6'da 0,70 (yakinda sakin)
// Cizgi turlerinin zoom gecisi (tur 0..8; tur 3 bos, il gecisini paylasir).
export const LINE_FADES = Object.freeze([COAST_ZOOM, COUNTRY_ZOOM, ADMIN1_ZOOM, ADMIN1_ZOOM, DETAIL_ZOOM, DETAIL_ZOOM, ROAD_ZOOM,
  MINOR_WATER_ZOOM, ADMIN1_ZOOM]);
// Dolgu turlerinin gecisi (null = zeminle birlikte); gecmeyen tur kara renginde kalir.
export const AREA_FADES = Object.freeze([null, null, URBAN_ZOOM, Object.freeze([2.6, 3.0]), MINOR_WATER_ZOOM]);
export const AREA_R = 1.0004; // vektor zemin: kabuk ustu, cizgilerin (LINE_R) alti
const MAX_SPLIT_IDX = 1.5e6; // splitEdges: tur basina en cok 500 bin ucgen (gercek veride en buyuk tur ~149 bin)
export const AREA_EDGE = 2; // derece: daha uzun ucgen kenari bolunur (kure uzerinde kiris sarkmasi < 1.5e-4 R)

// Kullanici stili (config.geo.mapStyle): verilmeyen her alan MAP_STYLE / varsayilan zoom. Adlandirilmis anahtar -> tur dizini.
export const MAP_FULL_ZOOM = MAP_ZOOM[1]; // varsayilan: harita bu zoomda tam (mapStyle.zoom bunu degistirir, tum gecisler kayar)
const LINE_KEYS = Object.freeze({ coast: [0, 8], country: [1], province: [2], river: [4, 7], motorway: [5], road: [6] });
const AREA_KEYS = Object.freeze({ glacier: [1], urban: [2], lake: [3, 4] });
const STYLE_KEYS = ['land', 'sea', 'zoom', 'lights', ...Object.keys(LINE_KEYS), ...Object.keys(AREA_KEYS)];
const hexOk = (v, k) => {
  if (typeof v !== 'string' || !/^#[0-9a-f]{6}$/i.test(v)) throw new TypeError(`geo.mapStyle.${k}: '#rrggbb' olmali: ${v}`);
  return v;
};

/**
 * config.geo.mapStyle -> {style (MAP_STYLE bicimi), shift (zoom kaymasi)}. Saf; gecersiz deger firlatir (katman acilmaz, onerror).
 * Anahtarlar (hepsi istege bagli): land, sea, coast, country, province, river, motorway, road, urban, glacier, lake ('#rrggbb';
 * cizgilerde ['#rrggbb', alfa 0..1] de olur), zoom (haritanin tam gorundugu zoom, 1..6; varsayilan MAP_FULL_ZOOM),
 * lights (precise.js dogrular). lake verilmezse sea rengi.
 */
export function resolveMapStyle(raw) {
  if (raw == null) return { style: MAP_STYLE, shift: 0 };
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new TypeError(`geo.mapStyle nesne olmali: ${raw}`);
  for (const k of Object.keys(raw)) if (!STYLE_KEYS.includes(k)) throw new TypeError(`geo.mapStyle: bilinmeyen anahtar '${k}'`);
  const z = raw.zoom ?? MAP_FULL_ZOOM;
  if (!Number.isFinite(z) || z < 1 || z > 6) throw new RangeError(`geo.mapStyle.zoom 1..6 olmali: ${z}`);
  const land = raw.land == null ? MAP_STYLE.land : hexOk(raw.land, 'land');
  const sea = raw.sea == null ? MAP_STYLE.sea : hexOk(raw.sea, 'sea');
  const lines = MAP_STYLE.lines.map((l) => [...l]);
  for (const [k, ix] of Object.entries(LINE_KEYS)) {
    const v = raw[k];
    if (v == null) continue;
    const [c, a] = Array.isArray(v) ? v : [v, null];
    hexOk(c, k);
    if (a != null && !(a >= 0 && a <= 1)) throw new RangeError(`geo.mapStyle.${k} alfa 0..1 olmali: ${a}`);
    for (const i of ix) lines[i] = [c, a == null ? lines[i][1] : i === 8 ? a * 0.5 : a]; // gol kiyisi (8) kiyinin yarisi
  }
  const areas = [land, ...MAP_STYLE.areas.slice(1)];
  areas[3] = areas[4] = sea;
  for (const [k, ix] of Object.entries(AREA_KEYS)) if (raw[k] != null) ix.forEach((i) => { areas[i] = hexOk(raw[k], k); });
  return { style: Object.freeze({ land, sea, coast: lines[0], areas, lines }), shift: z - MAP_FULL_ZOOM };
}

/** zoom -> gecis (0 uzay, 1 tam harita), smoothstep. Saf. */
export function mapFade(zoom, [a, b] = MAP_ZOOM) {
  if (!(zoom > a)) return 0;
  if (zoom >= b) return 1;
  const t = (zoom - a) / (b - a);
  return t * t * (3 - 2 * t);
}

const inRange = (max) => (v) => {
  if (!(Math.abs(v) <= max)) throw new RangeError(`geo: koordinat aralik disi: ${v}`);
  return v;
};
const lonOk = inRange(180), latOk = inRange(90);

/**
 * harita.bin (NGB2, scripts/veri-hazirla.mjs haritaCizgi()) cozucu. Saf.
 * @returns {{step: number, n: number[], lon: Float64Array, lat: Float64Array, start: Uint32Array}}
 *   n[t] tur t cizgi sayisi (tur sirasiyla ardisik); cizgi i noktalari [start[i], start[i + 1]). Bozuksa RangeError.
 */
export function decodeMap(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (b.length < 7 || b[0] !== 78 || b[1] !== 71 || b[2] !== 66 || b[3] !== 50) throw new RangeError('geo: bozuk harita dosyasi (NGB2 yok)');
  let o = 4;
  const u = () => {
    let v = 0, m = 1, c;
    do {
      if (o >= b.length) throw new RangeError('geo: bozuk harita dosyasi (kisa)');
      c = b[o++];
      v += (c & 127) * m;
      m *= 128;
    } while (c & 128 && m < 2 ** 35);
    return v;
  };
  const z = () => { const v = u(); return v % 2 ? -(v + 1) / 2 : v / 2; };
  const S = u(), K = u();
  if (!(S > 0) || K > 8) throw new RangeError('geo: bozuk harita dosyasi (baslik)');
  const n = [];
  for (let t = 0; t < K; t++) n.push(u());
  const nl = n.reduce((a, c) => a + c, 0);
  if (nl * 5 > b.length - o) throw new RangeError('geo: bozuk harita dosyasi (sayac)'); // cizgi en az 5 bayt; bellek ayirmadan once
  const start = new Uint32Array(nl + 1);
  let lon = new Float64Array(1024), lat = new Float64Array(1024), np = 0, x = 0, y = 0;
  for (let i = 0; i < nl; i++) {
    const k = u();
    if (k < 2 || k * 2 > b.length - o) throw new RangeError('geo: bozuk harita dosyasi (cizgi)');
    if (np + k > lon.length) {
      const L = Math.max(lon.length * 2, np + k), a = new Float64Array(L), c = new Float64Array(L);
      a.set(lon); c.set(lat); lon = a; lat = c;
    }
    for (let j = 0; j < k; j++, np++) { x += z(); y += z(); lon[np] = lonOk(x / S); lat[np] = latOk(y / S); }
    start[i + 1] = np;
  }
  if (o !== b.length) throw new RangeError('geo: bozuk harita dosyasi (fazla bayt)');
  return { step: 1 / S, n, lon: lon.slice(0, np), lat: lat.slice(0, np), start };
}

/**
 * Cozulmus veri -> tek BufferGeometry (LineSegments icin indeksli). position: kure cercevesinde (geoScale dahil) LINE_R yaricapta;
 * aLine = (cizgi boyunca birikimli aci (rad), tur); aUv = gercek (lat, lon) gunduz dokusu uv'si (kara maskesi: denize dusen parca cizilmez).
 */
export function buildLineGeometry(d, frame = { c: { x: 0, y: 0, z: 1 }, k: 1 }) {
  const np = d.lon.length, nl = d.start.length - 1;
  const pos = new Float32Array(np * 3), line = new Float32Array(np * 2), uv = new Float32Array(np * 2);
  const idx = np > 65535 ? new Uint32Array((np - nl) * 2) : new Uint16Array((np - nl) * 2);
  let q = 0, kind = 0, end = d.n[0] || 0;
  for (let i = 0; i < nl; i++) {
    while (i >= end && kind < d.n.length - 1) end += d.n[++kind];
    let s = 0, px = 0, py = 0, pz = 0;
    for (let j = d.start[i]; j < d.start[i + 1]; j++) {
      const v = geoDisplayDir(d.lat[j], d.lon[j], frame.c, frame.k);
      if (j > d.start[i]) {
        s += Math.acos(Math.max(-1, Math.min(1, v.x * px + v.y * py + v.z * pz)));
        idx[q++] = j - 1; idx[q++] = j;
      }
      px = v.x; py = v.y; pz = v.z;
      pos[3 * j] = v.x * LINE_R; pos[3 * j + 1] = v.y * LINE_R; pos[3 * j + 2] = v.z * LINE_R;
      line[2 * j] = s; line[2 * j + 1] = kind;
      uv[2 * j] = (d.lon[j] + 180) / 360; uv[2 * j + 1] = (d.lat[j] + 90) / 180; // dunya kuresi uv'si (esdikdortgen doku)
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aLine', new THREE.BufferAttribute(line, 2));
  g.setAttribute('aUv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

/**
 * kara.bin (NGP1, scripts/veri-hazirla.mjs haritaAlan()) cozucu. Saf.
 * @returns {{step: number, kinds: {lon: Float64Array, lat: Float64Array, idx: Uint32Array}[]}} Bozuksa RangeError.
 */
export function decodeAreas(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (b.length < 6 || b[0] !== 78 || b[1] !== 71 || b[2] !== 80 || b[3] !== 49) throw new RangeError('geo: bozuk zemin dosyasi (NGP1 yok)');
  let o = 4;
  const u = () => {
    let v = 0, m = 1, c;
    do {
      if (o >= b.length) throw new RangeError('geo: bozuk zemin dosyasi (kisa)');
      c = b[o++];
      v += (c & 127) * m;
      m *= 128;
    } while (c & 128 && m < 2 ** 35);
    return v;
  };
  const z = () => { const v = u(); return v % 2 ? -(v + 1) / 2 : v / 2; };
  const S = u(), K = u();
  if (!(S > 0) || K > 5) throw new RangeError('geo: bozuk zemin dosyasi (baslik)'); // areaFrag uArea[5]
  const hdr = [];
  for (let t = 0; t < K; t++) hdr.push([u(), u()]);
  // kose en az 2, ucgen en az 3 bayt: sayaclar bellek ayirmadan once kalan boyutla karsilastirilir
  if (hdr.reduce((a, [nv, nt]) => a + nv * 2 + nt * 3, 0) > b.length - o) throw new RangeError('geo: bozuk zemin dosyasi (sayac)');
  let x = 0, y = 0;
  const kinds = hdr.map(([nv]) => {
    const lon = new Float64Array(nv), lat = new Float64Array(nv);
    for (let i = 0; i < nv; i++) { x += z(); y += z(); lon[i] = lonOk(x / S); lat[i] = latOk(y / S); }
    return { lon, lat, idx: null };
  });
  hdr.forEach(([nv, nt], t) => {
    const idx = new Uint32Array(nt * 3);
    let p = 0;
    for (let i = 0; i < idx.length; i++) {
      p += z();
      if (p < 0 || p >= nv) throw new RangeError('geo: bozuk zemin dosyasi (indis)');
      idx[i] = p;
    }
    kinds[t].idx = idx;
  });
  if (o !== b.length) throw new RangeError('geo: bozuk zemin dosyasi (fazla bayt)');
  return { step: 1 / S, kinds };
}

/**
 * Ucgen kenar bolme (scripts/veri-hazirla.mjs kenarBol ile ayni kural): maxEdge dereceden (boylam cos(enlem) olcekli) uzun her kenar
 * ortasindan bolunur; MAX_SPLIT_IDX asilirsa RangeError; olcut kenara bagli, komsu ucgenler ayni orta noktayi paylasir (T-kavsak yok). Saf; yeni dizi dondurur.
 * @returns {{lon: number[], lat: number[], idx: number[]}}
 */
export function splitEdges(k, maxEdge = AREA_EDGE) {
  const lon = Array.from(k.lon), lat = Array.from(k.lat);
  let T = Array.from(k.idx);
  const long = (a, b) => Math.max(Math.abs(lon[b] - lon[a]) * Math.cos(((lat[a] + lat[b]) / 2) * Math.PI / 180), Math.abs(lat[b] - lat[a])) > maxEdge;
  const mids = new Map();
  const mid = (a, b) => {
    const key = a < b ? a * 4294967296 + b : b * 4294967296 + a;
    let m = mids.get(key);
    if (m === undefined) { m = lon.length; lon.push((lon[a] + lon[b]) / 2); lat.push((lat[a] + lat[b]) / 2); mids.set(key, m); }
    return m;
  };
  for (let pass = 0; pass < 24; pass++) {
    const N = [];
    let any = false;
    for (let i = 0; i < T.length; i += 3) {
      if (N.length > MAX_SPLIT_IDX) throw new RangeError('geo: bozuk zemin dosyasi (ucgen siniri)');
      const a = T[i], b = T[i + 1], c = T[i + 2], ab = long(a, b), bc = long(b, c), ca = long(c, a);
      if (!ab && !bc && !ca) { N.push(a, b, c); continue; }
      any = true;
      if (ab && bc && ca) { const x = mid(a, b), y = mid(b, c), w = mid(c, a); N.push(a, x, w, x, b, y, w, y, c, x, y, w); }
      else if (ab && bc) { const x = mid(a, b), y = mid(b, c); N.push(a, x, c, x, y, c, x, b, y); }
      else if (bc && ca) { const y = mid(b, c), w = mid(c, a); N.push(b, y, a, y, w, a, y, c, w); }
      else if (ca && ab) { const w = mid(c, a), x = mid(a, b); N.push(c, w, b, w, x, b, w, a, x); }
      else if (ab) { const x = mid(a, b); N.push(a, x, c, x, b, c); }
      else if (bc) { const y = mid(b, c); N.push(b, y, a, y, c, a); }
      else { const w = mid(c, a); N.push(c, w, b, w, a, b); }
    }
    T = N;
    if (!any) break;
  }
  return { lon, lat, idx: T };
}

/**
 * Kiyi: ucgen aginin sinir kenarlari (tek ucgende gecen kenar = cokgen halkasi). Veri kesigi olan kenarlar atilir: iki ucu da
 * 180. boylamda (Natural Earth kara cokgenleri orada bolunur) ya da -90 enleminde (Antarktika alt kenari). Saf.
 * tur: her zemin turunun cizgi turu (varsayilan hepsi 0); cikti tur sirasina dizilir.
 * @returns {{n: number[], lon: Float64Array, lat: Float64Array, start: Uint32Array}} decodeMap bicimi (2 noktali cizgiler)
 */
export function coastSegments(kinds, tur = kinds.map(() => 0)) {
  const by = [];
  kinds.forEach((k, ki) => {
    const segs = (by[tur[ki]] ||= []);
    const cnt = new Map(), nv = k.lon.length;
    for (let i = 0; i < k.idx.length; i += 3) {
      for (let e = 0; e < 3; e++) {
        const a = k.idx[i + e], b = k.idx[i + (e + 1) % 3], key = a < b ? a * nv + b : b * nv + a;
        cnt.set(key, (cnt.get(key) || 0) + 1);
      }
    }
    for (const [key, c] of cnt) {
      if (c !== 1) continue;
      const a = Math.floor(key / nv), b = key % nv;
      if (Math.abs(k.lon[a]) >= 179.995 && Math.abs(k.lon[b]) >= 179.995 && k.lon[a] === k.lon[b]) continue;
      if (k.lat[a] <= -89.99 && k.lat[b] <= -89.99) continue;
      segs.push(k.lon[a], k.lat[a], k.lon[b], k.lat[b]);
    }
  });
  const n = Array.from(by, (b) => (b ? b.length / 4 : 0)), segs = by.flatMap((b) => b || []);
  const ns = segs.length / 4, lon = new Float64Array(ns * 2), lat = new Float64Array(ns * 2), start = new Uint32Array(ns + 1);
  for (let i = 0; i < ns; i++) {
    lon[2 * i] = segs[4 * i]; lat[2 * i] = segs[4 * i + 1]; lon[2 * i + 1] = segs[4 * i + 2]; lat[2 * i + 1] = segs[4 * i + 3];
    start[i + 1] = 2 * i + 2;
  }
  return { n, lon, lat, start };
}

/**
 * Zemin turleri -> tek BufferGeometry (cizim sirasi = tur sirasi; depthTest kapali, sonraki ustte). position AREA_R yaricapta
 * (geoScale cercevesi dahil), aKind = tur, aUv = gercek (lat, lon) esdikdortgen doku uv'si (kullanici isiklari).
 */
export function buildAreaGeometry(kinds, frame = { c: { x: 0, y: 0, z: 1 }, k: 1 }, maxEdge = AREA_EDGE) {
  const parts = kinds.map((k) => splitEdges(k, maxEdge));
  const nv = parts.reduce((a, p) => a + p.lon.length, 0), ni = parts.reduce((a, p) => a + p.idx.length, 0);
  const pos = new Float32Array(nv * 3), kind = new Float32Array(nv), uv = new Float32Array(nv * 2);
  const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let v0 = 0, q = 0;
  parts.forEach((p, t) => {
    for (let i = 0; i < p.lon.length; i++) {
      const d = geoDisplayDir(p.lat[i], p.lon[i], frame.c, frame.k), j = v0 + i;
      pos[3 * j] = d.x * AREA_R; pos[3 * j + 1] = d.y * AREA_R; pos[3 * j + 2] = d.z * AREA_R;
      kind[j] = t;
      uv[2 * j] = (p.lon[i] + 180) / 360; uv[2 * j + 1] = (p.lat[i] + 90) / 180;
    }
    for (const i of p.idx) idx[q++] = v0 + i;
    v0 += p.lon.length;
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aKind', new THREE.BufferAttribute(kind, 1));
  g.setAttribute('aUv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

// Okyanus maskesi (0 kara .. 1 deniz), lineer doku renginde. Mavi fazlasi mavinin ORANI olarak olculur: derin Atlantik/Pasifik
// dokuda cok koyu (lineer b ~0.01), mutlak fark esigi (b - max(r,g) > 0.02) orayi kara sanip bulut benzeri leke ciziyordu (tasarim tur 3).
// Kar/buz (Gronland, Antarktika) oranda ~0 kalir: kara.
const OCEAN = /* glsl */ `
  float ocean(vec3 c) {
    float k = c.b - max(c.r, c.g);
    return smoothstep(0.15, 0.3, k / max(c.b, 1e-4)) * smoothstep(0.0, 0.002, k);
  }
`;

// ---- harita kabugu: dunya kuresinin geometrisi + kendi malzemesi (dunya mesh'inin kardesi; ayni uv/cerceve)
const baseVert = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vO;
  void main() {
    vUv = uv;
    vO = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
// geoUv / geoTex: createEarth.js GEO ile ayni (geoScale merceği); uniform nesneleri dunya malzemesinden paylasilir.
const baseFrag = /* glsl */ `
  uniform sampler2D dayMap, nightMap, userMask;
  uniform vec3 lensC, cityColor, cityLow, uLand, uSea, uCoast;
  uniform float geoScale, cityOn, uT, uCoastA, uPrecise, uVec;
  varying vec2 vUv;
  varying vec3 vO;
  vec2 geoUv(vec2 uv0, vec3 o) {
    if (geoScale == 1.0) return uv0;
    vec3 n = normalize(o);
    float d = clamp(dot(n, lensC), -1.0, 1.0);
    vec3 p = n - lensC * d;
    float pl = length(p);
    if (pl < 1e-6) return uv0;
    float a = acos(d) / geoScale;
    vec3 s = lensC * cos(a) + p / pl * sin(a);
    return vec2(fract(atan(s.z, -s.x) / 6.28318530718), 1.0 - acos(clamp(s.y, -1.0, 1.0)) / 3.14159265359);
  }
  vec4 geoTex(sampler2D m, vec2 uv, vec2 uv0, float blur) {
    return textureGrad(m, uv, dFdx(uv0) * blur / geoScale, dFdy(uv0) * blur / geoScale);
  }
  ${OCEAN}
  void main() {
    vec2 uv = geoUv(vUv, vO);
    vec3 day = geoTex(dayMap, uv, vUv, 1.0).rgb;
    // uVec = 1: vektor zemin (kara.bin) yuklu; kabuk yalniz deniz, kara/kiyi/isiklar zemin agindan gelir
    float oc = mix(ocean(day), 1.0, uVec);
    vec3 col = mix(uLand, uSea, oc);
    float w = max(fwidth(oc), 1e-4);
    // ~1 px kiyi cizgisi; doku piksele gore kuculdukce (ufuk, uzak) maske gurultulu: rho > 1.5 texel/px'te soner
    float rho = length(dFdx(vUv) * vec2(textureSize(dayMap, 0))) / geoScale;
    col = mix(col, uCoast, uCoastA * (1.0 - smoothstep(1.5, 3.0, rho)) * (1.0 - smoothstep(0.0, 1.2 * w, abs(oc - 0.5) - 0.25 * w)));
    // kullanici isiklari: earth shader'daki ince ag (yerel ortalama cikarilir) x kullanici maskesi; sicak parlak nokta
    float n = geoTex(nightMap, uv, vUv, 1.0).r, nb = geoTex(nightMap, uv, vUv, 12.0).r;
    float city = smoothstep(0.06, 0.6, max(n - nb, 0.0) + 0.25 * min(n, 0.25));
    float rv = max(cityOn, texture2D(userMask, uv).r * (1.0 - uPrecise)); // tam konum modunda maske soner (src/precise.js)
    col += mix(cityLow, cityColor, city) * city * city * rv * 0.8 * (1.0 - uVec);
    gl_FragColor = vec4(col, uT);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// ---- vektor zemin (kara.bin): kara/buzul/sehir alani/gol dolgusu + kullanici isiklari (kabuktaki ayni formul, gercek uv)
const areaVert = /* glsl */ `
  attribute float aKind;
  attribute vec2 aUv;
  varying float vK;
  varying vec2 vUv;
  void main() {
    vK = aKind;
    vUv = aUv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const areaFrag = /* glsl */ `
  uniform sampler2D nightMap, userMask;
  uniform vec3 uArea[5], cityColor, cityLow;
  uniform float uAA[5], cityOn, uT, uPrecise;
  varying float vK;
  varying vec2 vUv;
  void main() {
    int k = int(vK + 0.5);
    vec3 col = mix(uArea[0], uArea[k], uAA[k]); // gecmeyen tur kara renginde
    if (k < 3) { // gol: deniz, isik yok
      vec2 gx = dFdx(vUv), gy = dFdy(vUv);
      float n = textureGrad(nightMap, vUv, gx, gy).r, nb = textureGrad(nightMap, vUv, gx * 12.0, gy * 12.0).r;
      float city = smoothstep(0.06, 0.6, max(n - nb, 0.0) + 0.25 * min(n, 0.25));
      float rv = max(cityOn, texture2D(userMask, vUv).r * (1.0 - uPrecise));
      col += mix(cityLow, cityColor, city) * city * city * rv * 0.8;
    }
    gl_FragColor = vec4(col, uT);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const lineVert = /* glsl */ `
  attribute vec2 aLine, aUv;
  uniform float uA[9];
  uniform vec3 uC[9];
  uniform float uDash;
  varying float vD, vA, vK;
  varying vec3 vC;
  varying vec2 vUv;
  void main() {
    vUv = aUv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    float f = dot(normalize(wp.xyz), normalize(cameraPosition - wp.xyz)); // arka yuz/ufuk soner (kure dis bukey: f > 0 gorunur)
    vK = aLine.y;
    int k = int(vK + 0.5);
    vA = uA[k] * smoothstep(0.0, 0.08, f);
    vC = uC[k];
    vD = aLine.x * uDash;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;
const lineFrag = /* glsl */ `
  uniform float uOn, uLandMask;
  uniform sampler2D dayMap;
  varying float vD, vA, vK;
  varying vec3 vC;
  varying vec2 vUv;
  ${OCEAN}
  void main() {
    float a = vA * (abs(vK - 2.0) > 0.5 ? 1.0 : step(fract(vD), uOn));
    // kara maskesi (tasarim tur 2): sinir verisi (Natural Earth, ~1 km) dokunun kiyisindan denize tasar; deniz pikselinde cizgi yok.
    // Vektor zemin yuklenince kapanir (kiyi ile sinirlar ayni kaynaktan; doku kiyisina gore kirpmak artik yanlis yerde keser).
    if (uLandMask > 0.5) a *= 1.0 - ocean(texture2D(dayMap, vUv).rgb);
    if (a <= 0.003) discard;
    gl_FragColor = vec4(vC, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * gl.LINES cizilen hafif nesne. THREE.LineSegments yerine: o sinif (Line + raycast) cekirdek pakette yok ve tembel parca three'yi
 * cekirdekten aldigindan kullanilirsa cekirdege ~0,6 KB gzip ekler (size-gate payi < 1 KB). three r170 WebGLRenderer
 * (projectObject / renderBufferDirect) isLine + isLineSegments bayragi olan her nesneyi geometry + material ile gl.LINES cizer;
 * three ~0.170 sabit (peerDependency). Raycast yok (gerekmiyor).
 */
export function lineSegments(geometry, material) {
  const o = new THREE.Object3D();
  o.geometry = geometry;
  o.material = material;
  o.isLine = o.isLineSegments = true;
  return o;
}

const HIDE_LAYER = 31; // gizlenen yildiz parlamalari: kamera katman 0 cizer (visible bayragina dokunulmaz: dots.js onu yonetir)
const lin = acesInv; // sRGB hex -> lineer, ACES ton eslemesi telafili: ekranda tam bu hex (tasarim tur 2 olcumu: telafisiz kara #0c1424)

/**
 * @param {object} o {globe, el, win, frame {c, k}, url, getZoom, render, onError}
 * @returns {{set(on: boolean), setStyle(mapStyle), update(), stats(), dispose()}}
 */
export function createDataMapLayer({ globe, el, win, frame, url, areaUrl = String(url).replace(/[^/]*$/, 'kara.bin'), getZoom, render, onError, style: rawStyle }) {
  // Stil ve zoom kaymasi: setStyle ile canli degisir (renkler uniform; gecisler her update'te bu degerlerden hesaplanir).
  let S, SH, MZ, FZ, CZ, LF, AF, FAR;
  const restyle = (raw) => {
    const r = resolveMapStyle(raw); // gecersiz -> firlatir, eski stil kalir (cagiran onerror'a cevirir)
    S = r.style; SH = r.shift;
    const sz = (z) => (z ? [z[0] + SH, z[1] + SH] : z); // kullanici zoomu: tum gecisler birlikte kayar
    MZ = sz(MAP_ZOOM); FZ = MAP_FETCH_ZOOM + SH; CZ = sz(COAST_ZOOM); LF = LINE_FADES.map(sz); AF = AREA_FADES.map(sz); FAR = sz([5, 6]);
  };
  restyle(rawStyle);
  const ac = new AbortController();
  let st = '', on = false, gone = false, base = null, lines = null, segs = 0, t = 0, glintsHidden = null;
  let ast = '', area = null, coast = null; // vektor zemin (kara.bin): durum, dolgu agi, kiyi cizgileri
  const fail = (e) => {
    st = 'fail';
    try { onError(e instanceof Error ? e : new Error(String(e))); } catch (_) { /* kullanici geri cagrisi */ }
  };
  const find = (f) => { let r = null; globe.traverse((o) => { if (!r && f(o)) r = o; }); return r; };
  const findEarth = () => find((o) => o.isMesh && o.material?.uniforms?.dayMap && o.material.uniforms.nightMap);
  const earthU = () => findEarth()?.material.uniforms;
  function mkBase() {
    const earth = findEarth();
    if (!earth) return;
    const eu = earth.material.uniforms;
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        dayMap: eu.dayMap, nightMap: eu.nightMap, userMask: eu.userMask, cityOn: eu.cityOn, cityColor: eu.cityColor, cityLow: eu.cityLow,
        geoScale: eu.geoScale, lensC: eu.lensC, uT: { value: 0 }, uPrecise: eu.uPrecise ?? { value: 0 },
        uLand: { value: lin(S.land) }, uSea: { value: lin(S.sea) }, uVec: { value: area ? 1 : 0 },
        uCoast: { value: lin(S.coast[0]) }, uCoastA: { value: S.coast[1] },
      },
      vertexShader: baseVert, fragmentShader: baseFrag,
      transparent: true, depthTest: false, depthWrite: false,
    });
    base = new THREE.Mesh(earth.geometry, mat); // geometri dunya kuresinin (paylasilir, dispose edilmez)
    base.position.copy(earth.position); base.quaternion.copy(earth.quaternion); base.scale.copy(earth.scale);
    base.renderOrder = 4; // bulut/atmosfer (0) ustu; kullanici noktalari (5), parlamalar ve isaretciler (6) alti
    base.frustumCulled = false;
    base.visible = false;
    base.userData.overlay = 'datamap';
    earth.parent.add(base);
  }
  const get = (u, name) => {
    let p;
    try {
      const host = typeof win?.fetch === 'function' ? win : globalThis;
      p = host.fetch(u, { signal: ac.signal });
    } catch (e) { p = Promise.reject(e); }
    return p.then((r) => {
      if (!r.ok) throw new Error(`geo: ${name} HTTP ${r.status}`);
      return r.arrayBuffer();
    });
  };
  function mkLines(g, overlay, order) {
    const L = S.lines;
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        dayMap: earthU()?.dayMap ?? { value: null }, uLandMask: { value: earthU() && !area ? 1 : 0 },
        uA: { value: L.map(() => 0) }, uC: { value: L.map(([c]) => lin(c)) },
        uDash: { value: 1 }, uOn: { value: MAP_DASH[0] / (MAP_DASH[0] + MAP_DASH[1]) },
      },
      vertexShader: lineVert, fragmentShader: lineFrag,
      transparent: true, depthTest: false, depthWrite: false,
    });
    const o = lineSegments(g, mat);
    o.frustumCulled = false;
    o.renderOrder = order; // harita kabugu ve zemin ustu, kullanici noktalari alti
    o.visible = false;
    o.userData.overlay = overlay;
    globe.add(o);
    return o;
  }
  function load() {
    st = 'load';
    get(url, 'harita.bin').then((ab) => {
      if (gone) return;
      const g = buildLineGeometry(decodeMap(ab), frame);
      lines = mkLines(g, 'datamap-lines', 4.5);
      segs = g.index.count / 2;
      st = 'ok';
      update();
      render();
    }).catch((e) => { if (!gone) fail(e); });
  }
  // Vektor zemin: kara.bin gelince dolgu agi (renderOrder 4.2) kabugun ustune biner, kabuk yalniz deniz cizer (uVec), kiyi cizgisi
  // zemin ucgenlerinin sinir kenarlarindan (tur 0). Hata: sessizce doku zeminiyle devam (kara maskesi acik kalir).
  function loadArea() {
    ast = 'load';
    get(areaUrl, 'kara.bin').then((ab) => {
      if (gone) return;
      const d = decodeAreas(ab);
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          nightMap: earthU()?.nightMap ?? { value: null }, userMask: earthU()?.userMask ?? { value: null },
          cityOn: earthU()?.cityOn ?? { value: 0 }, cityColor: earthU()?.cityColor ?? { value: new THREE.Color() },
          cityLow: earthU()?.cityLow ?? { value: new THREE.Color() }, uPrecise: earthU()?.uPrecise ?? { value: 0 },
          uArea: { value: S.areas.map(lin) }, uAA: { value: S.areas.map(() => 1) }, uT: { value: 0 },
        },
        vertexShader: areaVert, fragmentShader: areaFrag,
        transparent: true, depthTest: false, depthWrite: false,
      });
      area = new THREE.Mesh(buildAreaGeometry(d.kinds, frame), mat);
      area.frustumCulled = false;
      area.renderOrder = 4.2;
      area.visible = false;
      area.userData.overlay = 'datamap-area';
      globe.add(area);
      const k = d.kinds; // kiyi (tur 0) kara, gol kiyisi (tur 8) buyuk goller; kucuk gol kiyisi yok (sessiz)
      coast = mkLines(buildLineGeometry(coastSegments([k[0], k[3]].filter(Boolean), [0, 8]), frame), 'datamap-coast', 4.4);
      if (base) base.material.uniforms.uVec.value = 1;
      if (lines) lines.material.uniforms.uLandMask.value = 0;
      ast = 'ok';
      update();
      render();
    }).catch((e) => { if (!gone) { ast = 'fail'; try { onError(e instanceof Error ? e : new Error(String(e))); } catch (_) { /* geri cagri */ } } });
  }
  // Atmosfer kabugu (sahnede, kure grubunun kardesi): uZoomFade uniform'u ozel bir nesneyle degistirilir (asli dunya ile ortak),
  // deger = asli x (1 - 0.85 t). Dispose'da asli geri konur.
  let atmo = null, atmoU = null;
  function atmoFade() {
    if (!atmo) {
      atmo = null;
      globe.parent?.children.forEach((o) => { if (!atmo && o.isMesh && o.material?.uniforms?.limbNz) atmo = o; });
      if (!atmo) return;
      atmoU = atmo.material.uniforms.uZoomFade;
      if (!atmoU) { atmo = null; return; }
      atmo.material.uniforms.uZoomFade = { value: atmoU.value };
      atmo.material.needsUpdate = true; // three uniform listesini derlemede onbellekler; yeni nesne icin yeniden bagla
    }
    atmo.material.uniforms.uZoomFade.value = atmoU.value * (1 - 0.85 * t);
  }
  function glints(hide) {
    const g = find((o) => o.userData?.overlay === 'glints');
    if (!g || hide === glintsHidden) return;
    glintsHidden = hide;
    if (hide) g.layers.set(HIDE_LAYER);
    else g.layers.set(0);
  }
  function update() {
    if (gone) return;
    const z = getZoom();
    if (on && !st && z >= FZ) load();
    if (on && !ast && z > MZ[0]) loadArea(); // zemin gecisle birlikte: tam opak olmadan once yuklensin (doku -> vektor atlamasi gizli)
    t = on ? mapFade(z, MZ) : 0;
    if (t > 0 && !base) mkBase();
    if (base) {
      base.material.uniforms.uT.value = t;
      base.material.uniforms.uCoastA.value = S.coast[1] * mapFade(z, CZ);
      base.visible = t > 0;
    }
    if (area) {
      const u = area.material.uniforms;
      u.uT.value = t;
      u.uAA.value = AF.map((f) => (f ? mapFade(z, f) : 1));
      area.visible = t > 0;
    }
    glints(t > 0.25);
    if (t > 0 || atmo) atmoFade();
    const L = S.lines;
    const A = L.map(([, a], k) => (on ? a * mapFade(z, LF[k]) : 0));
    A[1] *= 1 - (1 - COUNTRY_FAR) * mapFade(z, FAR);
    // kesik periyodu CSS px: 1 rad yuzey ~ zoom x yarim yukseklik (px); kesik = rad x uDash periyot
    const dash = (z * (el.clientHeight || 1)) / 2 / (MAP_DASH[0] + MAP_DASH[1]);
    for (const o of [lines, coast]) {
      if (!o) continue;
      o.material.uniforms.uA.value = A;
      o.material.uniforms.uDash.value = dash;
      o.visible = A.some((a) => a > 0);
    }
  }
  return {
    set(w) {
      if (gone) return;
      on = !!w;
      if (!on && st === 'fail') st = ''; // kapat-ac yeniden dener (sehir katmani gibi)
      update();
    },
    /** Canli stil (config.geo.mapStyle bicimi; null = varsayilan). Gecersiz -> firlatir, eski stil kalir. */
    setStyle(raw) {
      if (gone) return;
      restyle(raw);
      if (base) {
        const u = base.material.uniforms;
        u.uLand.value = lin(S.land); u.uSea.value = lin(S.sea); u.uCoast.value = lin(S.coast[0]);
      }
      for (const o of [lines, coast]) if (o) o.material.uniforms.uC.value = S.lines.map(([c]) => lin(c));
      if (area) area.material.uniforms.uArea.value = S.areas.map(lin);
      update();
      render();
    },
    update,
    /** {state: ''|'load'|'ok'|'fail', segments, fade (0..1), visible} */
    stats: () => ({ state: st, segments: segs, fade: t, visible: !!base?.visible, area: ast }),
    dispose() {
      if (gone) return;
      gone = true;
      ac.abort();
      glints(false);
      if (atmo) { atmo.material.uniforms.uZoomFade = atmoU; atmo.material.needsUpdate = true; }
      if (base) { base.parent?.remove(base); base.material.dispose(); base = null; }
      for (const o of [lines, coast, area]) if (o) { globe.remove(o); o.geometry.dispose(); o.material.dispose(); }
      lines = coast = area = null;
    },
  };
}
