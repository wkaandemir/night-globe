// Sehir ayrintisi (sokak, kiyi, su). Veri haritasi (datamap.js, Natural Earth, 1-3 km hata) sehir olceginde kaba
// kalir; ekran bir sehre yaklasinca o sehrin kucuk dosyasi (kiyi, su, yol, sehir alani) istenir ve haritanin ustune biner.
// Cekirdek bunu bilmez: src/streets/index.js acik API uzerinden baglar. Dosyalar zoom CITY_FETCH_ZOOM'dan sonra istenir.
// Dosya: `NGS1` + uvarint L + L bayt NGB2 (cizgiler) + uvarint A + A bayt NGP2 (alanlar; bkz. decodeCityAreas) + SPOTS (kisi
// yerleri; bkz. decodeSpots). Ureten: scripts/city-streets.
// NGB2 turleri: 0 kiyi (dosyada bos, su alaninin cevresinden cikar), 1 otoyol, 2 ana cadde, 3 cadde, 4 ara sokak, 5 temsili ara
// sokak (yeri gercek degil, mahallenin yonunu izler), 6 demiryolu, 7 kucuk su yolu (bugunku dosyalarda 6 ve 7 bos). Sade gorunum: 0-3. NGP2 turleri: 0 kara (dosyanin dikdortgeni), 1 su, 2 sehir alani, 3 golet (kiyisi cizilmez).
// Iki dikdortgen: ic kutuda (`box`) butun ayrinti; dis kutuya (`outer`) kadar yalniz su ve buyuk yol. Listede yoksa ikisi ayni.
// Dosya ic kutuya gore istenir, dis kutuya kadar cizilir; kaydirinca ekran bunun disina cikarsa bir komsu da istenir. Komsu
// sehirlerin dis kutulari ust uste biner: ekran merkezine yakin olan ustte cizilir, ama kendi ic kutusu disinda, komsunun ic
// kutusuna yer acar (kaba veri ayrintiyi ortmez, kaydirirken sicrama olmaz).
import * as THREE from 'three';
import { acesInv } from '../aces.js';
import { AREA_R, buildAreaGeometry, buildLineGeometry, decodeMap, LINE_R, lineSegments, mapFade } from '../geo/datamap.js';

export const CITY_FETCH_ZOOM = 6; // dosya istenir (gorunmeden once insin)
export const CITY_FADE = Object.freeze([7.5, 10.5]); // Natural Earth -> sehir dosyasi
// Dosyanin kenarinda yumusama payi, genisligin orani: [alanlar, cizgiler]. Uzaktan bakinca sehir haritaya yapistirilmis bir kare
// gibi durmasin diye genis; yakinda ekran sehrin icinde, pay dar.
const EDGE_FAR = [0.1, 0.26], EDGE_NEAR = [0.028, 0.05], EDGE_ZOOM = [13, 20];
const INNER_EDGE = 0.022; // derece: ic kutunun kenarinda yumusama payi (yaklasik 2 km)
const FAR = 12; // derece: ekran merkezine bundan uzak sehir cizilmez (kurenin arkasindaki yollar one vurmasin)
const YIELD = 2; // yer acilan komsu sayisi
const KEEP = 3; // GPU'da tutulan sehir sayisi
const LOADS = 2; // ayni anda inen dosya sayisi
const FAST = 1; // derece/saniye: merkez bundan hizliyken (sehirler arasi ucus) yol ustundeki sehirler istenmez
const PACE_MS = 80; // hiz bu araliklarla olculur
const SCREEN = 106; // ekranin yari yuksekligi: SCREEN / zoom^2 derece (olculdu: masaustu ve telefon ayni)
const SCREEN_MAX = 0.6; // derece: ekran bundan genisken (ulke olcegi) kenardaki komsu istenmez
const SCALE = 20000;
const APPEAR_MS = 320; // inen sehir bir anda degil yumusak belirir
const RETRY_MS = 20000; // inmeyen dosya bu kadar sonra yeniden denenir

export const CITY_STYLE = Object.freeze({
  areas: ['#111215', '#030304', '#16181c', '#030304'],
  lines: [['#3c4048', 1], ['#5a616d', 1], ['#4a505a', 1], ['#454b56', 1], ['#3a3e47', 1], ['#343841', 1], ['#343841', 1], ['#050607', 1]],
});
/** Sade gorunumde cizilen son tur. */
const LAST_SIMPLE = 3;
/** Cizgi turlerinin zoom gecisi: buyuk yol once, ara sokak en son. */
export const CITY_LINE_FADES = Object.freeze([CITY_FADE, CITY_FADE, [8, 11], [9, 12.5], [11, 15], [11, 15], [13, 17], [10, 14]]);

function reader(b, o) {
  const u = () => {
    let v = 0, m = 1, c;
    do {
      if (o >= b.length) throw new RangeError('geo: bozuk sehir dosyasi (kisa)');
      c = b[o++];
      v += (c & 127) * m;
      m *= 128;
    } while (c & 128 && m < 2 ** 35);
    return v;
  };
  return { u, z: () => { const v = u(); return v % 2 ? -(v + 1) / 2 : v / 2; }, take: (n) => { const s = b.subarray(o, o + n); o += n; return s; }, left: () => b.length - o };
}

/** Kisi yerleri: uvarint n, sonra n kez (zigzag dLon, zigzag dLat), 20000/derece. Merkezden disa sirali: ilk n kisi ilk n yeri alir. */
export function decodeSpots(r) {
  const n = r.u(), out = [];
  let lon = 0, lat = 0;
  for (let i = 0; i < n; i++) { lon += r.z(); lat += r.z(); out.push([lat / SCALE, lon / SCALE]); }
  return out;
}

const bad = (why) => new RangeError(`geo: bozuk sehir dosyasi (${why})`);
const side = (a, b) => a * 0x4000000 + b;
const inside = (v, max) => { if (!(Math.abs(v) <= max)) throw bad('koordinat'); return v; };

/**
 * NGP2 cozucu. Saf. Alan, cevresini dolasan kapali yuruyuslerdir (delige giden kesik iki kez gecilir). `NGP2`, uvarint S, uvarint tur
 * sayisi, tur basina uvarint yuruyus sayisi; sonra butun yuruyusler icin uc blok:
 *   baslik: uvarint kose, uvarint tekrar, tekrar basina uvarint adim (onceki tekrardan) ve uvarint kac yeni kose once gecildigi
 *   nokta:  yeni kose basina (zigzag dLon, zigzag dLat), yuruyuste bir onceki koseye gore
 *   bit:    yiginda 3+ kose varken 1 = ustteki ucu ucgen, ortadaki cikar; 0 = siradaki kose. Son koseden sonra kalanlar bitsiz ucgen.
 * @returns {{step: number, kinds: {lon: Float64Array, lat: Float64Array, idx: Uint32Array}[], shores: [lon: number, lat: number][][]}}
 * `shores`: suyun (tur 1) kiyi cizgileri; kesikler ve dosyanin cercevesi haric. Bozuksa RangeError.
 */
export function decodeCityAreas(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (b.length < 6 || b[0] !== 78 || b[1] !== 71 || b[2] !== 80 || b[3] !== 50) throw bad('NGP2 yok');
  const r = reader(b, 4), S = r.u(), K = r.u();
  if (!(S > 0) || K !== CITY_STYLE.areas.length) throw bad('baslik');
  const counts = Array.from({ length: K }, () => r.u());
  if (counts.reduce((a, n) => a + n, 0) * 2 > r.left()) throw bad('sayac');
  const heads = counts.map((n) => Array.from({ length: n }, () => {
    const corners = r.u(), repeats = r.u();
    if (corners < 3 || repeats * 2 > r.left() || (corners - repeats) * 2 > b.length) throw bad('yuruyus');
    return { corners, back: Array.from({ length: repeats }, () => [r.u(), r.u()]) };
  }));
  if (heads.flat().reduce((a, w) => a + (w.corners - w.back.length) * 2, 0) > r.left()) throw bad('sayac');
  let x = 0, y = 0;
  const walks = heads.map((list) => {
    const X = [], Y = [];
    const rounds = list.map(({ corners, back }) => {
      const round = new Uint32Array(corners), base = X.length;
      let next = 0, at = back.length ? back[0][0] : -1;
      for (let i = 0; i < corners; i++) {
        if (i === at) {
          const j = X.length - 1 - back[next][1];
          if (j < base) throw bad('tekrar');
          round[i] = j; x = X[j]; y = Y[j];
          at = ++next < back.length ? at + back[next][0] : -1;
        } else { round[i] = X.length; X.push((x += r.z())); Y.push((y += r.z())); }
      }
      if (next !== back.length) throw bad('tekrar');
      return { round, back };
    });
    return { X, Y, rounds };
  });
  const bits = r.take(r.left());
  let bit = 0;
  const turn = () => {
    if (bit >> 3 >= bits.length) throw bad('kisa');
    const v = (bits[bit >> 3] >> (bit & 7)) & 1;
    bit++;
    return v;
  };
  const kinds = walks.map(({ X, Y, rounds }) => {
    const idx = new Uint32Array(rounds.reduce((a, { round }) => a + (round.length - 2) * 3, 0));
    let q = 0;
    for (const { round } of rounds) {
      const stack = [], last = round.length - 1;
      for (let i = 0; i <= last; i++) {
        stack.push(round[i]);
        while (stack.length > 2 && (i === last || turn())) {
          const c = stack.pop(), m = stack.pop();
          idx[q++] = stack[stack.length - 1]; idx[q++] = m; idx[q++] = c;
          stack.push(c);
        }
      }
    }
    return { lon: Float64Array.from(X, (v) => inside(v / S, 180)), lat: Float64Array.from(Y, (v) => inside(v / S, 90)), idx };
  });
  if (Math.ceil(bit / 8) !== bits.length) throw bad('fazla bayt');

  const { X: fx, Y: fy } = walks[0], [w, e, s, n] = [Math.min(...fx), Math.max(...fx), Math.min(...fy), Math.max(...fy)];
  const shores = [];
  for (const { round, back } of walks[1]?.rounds ?? []) {
    const { X, Y } = walks[1], m = round.length, twice = new Set();
    let at = 0;
    for (const [steps] of back) twice.add(round[(at += steps)]);
    const sides = new Set();
    if (twice.size) for (let i = 0; i < m; i++) {
      const a = round[i], c = round[(i + 1) % m];
      if (twice.has(a) && twice.has(c)) sides.add(side(a, c));
    }
    let line = null;
    for (let i = 0; i < m; i++) {
      const a = round[i], c = round[(i + 1) % m];
      if ((X[a] === X[c] && (X[a] === w || X[a] === e)) || (Y[a] === Y[c] && (Y[a] === s || Y[a] === n)) || sides.has(side(c, a))) { line = null; continue; }
      if (!line) shores.push((line = [[X[a] / S, Y[a] / S]]));
      line.push([X[c] / S, Y[c] / S]);
    }
  }
  return { step: 1 / S, kinds, shores };
}

/** Kiyilar cizgi verisinin basina, tur 0 olarak eklenir (buildLineGeometry girdisi). Saf. */
export function withShores(d, shores) {
  const extra = shores.reduce((a, l) => a + l.length, 0), np = extra + d.lon.length;
  const lon = new Float64Array(np), lat = new Float64Array(np), start = new Uint32Array(shores.length + d.start.length);
  let q = 0;
  shores.forEach((l, i) => { for (const [x, y] of l) { lon[q] = x; lat[q++] = y; } start[i + 1] = q; });
  lon.set(d.lon, extra); lat.set(d.lat, extra);
  for (let i = 1; i < d.start.length; i++) start[shores.length + i] = extra + d.start[i];
  return { ...d, n: d.n.map((c, k) => (k ? c : c + shores.length)), lon, lat, start };
}

/** `NGS1` dosyasini boler; geometri kurmaz. */
export function decodeCity(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (b.length < 6 || b[0] !== 78 || b[1] !== 71 || b[2] !== 83 || b[3] !== 49) throw new RangeError('geo: bozuk sehir dosyasi (NGS1 yok)');
  const r = reader(b, 4);
  const lines = r.take(r.u()), areas = r.take(r.u());
  return { lines, areas, spots: decodeSpots(r) };
}

/** index.json `cities` satiri: [slug, lat, lon, ic kutu latMin, lonMin, latMax, lonMax, bytes, dis kutu latMin, lonMin, latMax, lonMax]. */
export function parseCityIndex(j) {
  if (!j || j.v !== 1 || !Array.isArray(j.cities)) throw new RangeError('geo: bozuk sehir listesi');
  // Dosya adi olur: baska bir adrese goturemez.
  if (!j.cities.every(([slug]) => /^[a-z0-9-]+$/.test(slug))) throw new RangeError('geo: bozuk sehir listesi (ad)');
  return j.cities.map(([slug, lat, lon, a, b, c, d, , p = a, q = b, r = c, t = d]) => ({ slug, lat, lon, box: [b, a, d, c], outer: [q, p, t, r] }));
}

/** Ekran merkezine en yakin sehirler: ic kutusu merkeze `pad` dereceden yakin olanlar, yakindan uzaga. */
export function citiesNear(index, lat, lon, pad) {
  const out = [];
  for (const c of index) {
    const [w, s, e, n] = c.box, k = Math.cos((lat * Math.PI) / 180);
    const dx = Math.max(w - lon, 0, lon - e) * k, dy = Math.max(s - lat, 0, lat - n), d = Math.hypot(dx, dy);
    if (d <= pad) out.push([d, Math.hypot((c.lon - lon) * k, c.lat - lat), c]);
  }
  return out.sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
}

/** Ic kutularin arasi: merkezi en yakin olan ve dis kutusu ekran merkezini iceren sehir. */
export function cityAround(index, lat, lon) {
  const k = Math.cos((lat * Math.PI) / 180), far = (c) => Math.hypot((c.lon - lon) * k, c.lat - lat);
  const held = index.filter(({ outer: [w, s, e, n] }) => lon >= w && lon <= e && lat >= s && lat <= n);
  return held.reduce((best, c) => (!best || far(c) < far(best) ? c : best), null);
}

/**
 * Kaydirinca ekranin kenari yuklu dosyalarin (`held`) disina cikarsa: acikta kalan yeri en cok orten sehir, yoksa null.
 * `half`: ekran merkezinden kenara derece, [dogu-bati, kuzey-guney].
 */
export function cityBeside(index, held, lat, lon, [dx, dy]) {
  const inside = ({ outer: [w, s, e, n] }, [x, y]) => x >= w && x <= e && y >= s && y <= n;
  const open = [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => [lon + i * dx, lat + j * dy])).filter((p) => !held.some((c) => inside(c, p)));
  let best = null, most = [0, 0];
  if (open.length) for (const c of index) {
    if (held.includes(c)) continue;
    const count = open.filter((p) => inside(c, p)).length, d = Math.hypot((c.lon - lon) * Math.cos((lat * Math.PI) / 180), c.lat - lat);
    if (count > most[0] || (count && count === most[0] && d < most[1])) { best = c; most = [count, d]; }
  }
  return best;
}

const FADE = /* glsl */ `
  uniform vec4 uBox, uIn, uBy[${YIELD}]; // dis kutu, ic kutu, komsularin ic kutulari: bati, guney, dogu, kuzey (uv)
  uniform float uByA[${YIELD}]; // komsunun gorunurlugu (0: yok)
  float band(vec2 p, vec4 k, vec2 w, float a, float b) {
    vec2 q = min(p - k.xy, k.zw - p) / w;
    return smoothstep(a, b, q.x) * smoothstep(a, b, q.y);
  }
  // Ic kutuda 1, kenarina dogru 0.
  float inside(vec2 p, vec4 k, float a, float b) { return band(p, k, vec2(${(INNER_EDGE / 360).toExponential(3)}, ${(INNER_EDGE / 180).toExponential(3)}), a, b); }
  uniform vec2 uEdge; // yumusama payi: alanlar, cizgiler
  // Dosyanin dis kenarinda ve komsunun ic kutusunda solar. a..b: payin hangi bolumunde belirir. Su disarida (0..0.5), kara iceride
  // (0.5..1): kara su altindan sizmaz, denizde cerceve izi kalmaz.
  float edge(vec2 p, float w, float a, float b) {
    float v = band(p, uBox, (uBox.zw - uBox.xy) * w, a, b), own = inside(p, uIn, a, b);
    for (int i = 0; i < ${YIELD}; i++) v *= max(own, 1.0 - uByA[i] * inside(p, uBy[i], 1.0 - b, 1.0 - a));
    return v;
  }
`;
const areaVert = /* glsl */ `
  attribute float aKind;
  attribute vec2 aUv;
  uniform vec3 uC[4];
  varying vec3 vC;
  varying vec2 vUv;
  varying float vSea, vTown;
  void main() {
    vUv = aUv;
    vSea = (aKind > 0.5 && aKind < 1.5) || aKind > 2.5 ? 1.0 : 0.0;
    vTown = aKind > 1.5 && aKind < 2.5 ? 1.0 : 0.0;
    vC = uC[int(aKind + 0.5)];
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const areaFrag = /* glsl */ `
  uniform float uT;
  varying vec3 vC;
  varying vec2 vUv;
  varying float vSea, vTown;
  ${FADE}
  void main() {
    // Zoom gecisinde de once su, sonra kara.
    float a = vSea > 0.5 ? min(1.0, uT * 2.0) * edge(vUv, uEdge.x, 0.0, 0.5) : max(0.0, uT * 2.0 - 1.0) * edge(vUv, uEdge.x, 0.5, 1.0);
    if (vTown > 0.5) a *= inside(vUv, uIn, 0.0, 1.0);
    gl_FragColor = vec4(vC, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;
const lineVert = /* glsl */ `
  attribute vec2 aLine, aUv;
  uniform float uA[8];
  uniform vec3 uC[8];
  varying float vA, vFar;
  varying vec3 vC;
  varying vec2 vUv;
  void main() {
    int k = int(aLine.y + 0.5);
    vUv = aUv;
    vFar = k < 3 ? 1.0 : 0.0; // kiyi ve buyuk yol dis kutuda surer
    vA = uA[k];
    vC = uC[k];
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const lineFrag = /* glsl */ `
  varying float vA, vFar;
  varying vec3 vC;
  varying vec2 vUv;
  ${FADE}
  void main() {
    float a = vA * edge(vUv, uEdge.y, 0.1, 1.0);
    if (vFar < 0.5) a *= inside(vUv, uIn, 0.0, 1.0);
    if (a <= 0.003) discard;
    gl_FragColor = vec4(vC, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const NONE = Object.freeze(new THREE.Vector4(9, 9, 9, 9)); // hicbir yer
const uvBox = ([w, s, e, n]) => new THREE.Vector4((w + 180) / 360, (s + 90) / 180, (e + 180) / 360, (n + 90) / 180);
const pause = (win) => new Promise((done) => { (win?.setTimeout ?? setTimeout)(done, 0); });

/**
 * @param {object} o {globe, win, frame {c, k}, url (klasor, '/' ile biter), getZoom, getCenter, render, onError, onCity, warm, simple}
 * onCity({slug, lat, lon, outer, spots, areas}): bir sehrin dosyasi cozuldu (kisi yerleri, su alanlari kullanilabilir).
 * simple: yalniz kiyi ve ana yollar (setSimple ile degisir).
 * warm(nesneler): shader programlari hazir olunca biter; sehir o zamana kadar cizilmez (ilk sehirde kare takilmaz).
 */
export function createCityDetail({ globe, win, frame, url, getZoom, getCenter, render, onError, onCity, warm, simple = false }) {
  const ac = new AbortController();
  const uC = CITY_STYLE.areas.map(acesInv), lC = CITY_STYLE.lines.map(([c]) => acesInv(c));
  const have = new Map(); // slug -> {city, state: 'load' | 'ok' | 'fail', area, lines, used}
  const wide = new THREE.Vector2(...EDGE_FAR);
  let index = null, askedAt = -Infinity, gone = false, clock = 0;
  const get = (name) => {
    const host = typeof win?.fetch === 'function' ? win : globalThis;
    return host.fetch(url + name, { signal: ac.signal }).then((r) => {
      if (!r.ok) throw new Error(`geo: ${name} HTTP ${r.status}`);
      return r;
    });
  };
  const fail = (e) => { if (!gone) try { onError(e instanceof Error ? e : new Error(String(e))); } catch (_) { /* geri cagri */ } };
  const mat = (vertexShader, fragmentShader, uniforms) => new THREE.ShaderMaterial({
    vertexShader, fragmentShader, uniforms, transparent: true, depthTest: false, depthWrite: false,
  });
  const parts = (c) => [c.area, c.lines].filter(Boolean);
  // Cizgiler dosyada tur sirasinda: sade gorunum dizinin basidir, ara sokaklar GPU'ya hic gitmez.
  const pick = (c) => c.lines.geometry.setDrawRange(0, simple ? c.main : Infinity);
  const drop = (c) => {
    for (const o of parts(c)) { globe.remove(o); o.geometry.dispose(); o.material.dispose(); }
  };

  const now = () => (win?.performance ?? performance).now();
  const reduced = () => !!win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const grown = (c) => (reduced() ? 1 : Math.min(1, (now() - c.born) / APPEAR_MS));
  let growing = 0;
  /** Belirme surerken kare ister; bitince durur (bosta dongu yok). */
  function grow() {
    if (gone || growing) return;
    render();
    if ([...have.values()].some((c) => c.state === 'ok' && grown(c) < 1) && typeof win?.requestAnimationFrame === 'function')
      growing = win.requestAnimationFrame(() => { growing = 0; grow(); });
  }

  async function load(city) {
    const c = { city, state: 'load', area: null, lines: null, used: ++clock, born: 0 };
    have.set(city.slug, c);
    try {
      const d = decodeCity(await (await get(`${city.slug}.bin`)).arrayBuffer());
      if (gone) return;
      // Parca parca: cozme ve geometri kurma ayri gorevlerde, dokunusa yer kalsin.
      await pause(win);
      const areas = decodeCityAreas(d.areas), areaGeo = buildAreaGeometry(areas.kinds, frame, 0.5);
      onCity?.({ slug: city.slug, lat: city.lat, lon: city.lon, outer: city.outer, spots: d.spots, areas: areas.kinds });
      await pause(win);
      const roads = withShores(decodeMap(d.lines), areas.shores), lineGeo = buildLineGeometry(roads, frame);
      const mains = roads.n.slice(0, LAST_SIMPLE + 1).reduce((a, n) => a + n, 0);
      c.main = 2 * (roads.start[mains] - mains);
      if (gone) { areaGeo.dispose(); lineGeo.dispose(); return; }
      c.box = uvBox(city.box);
      c.place = {
        uBox: { value: uvBox(city.outer) }, uIn: { value: c.box }, uEdge: { value: wide },
        uBy: { value: Array(YIELD).fill(NONE) }, uByA: { value: Array(YIELD).fill(0) },
      };
      c.area = new THREE.Mesh(areaGeo, mat(areaVert, areaFrag, { uC: { value: uC }, uT: { value: 0 }, ...c.place }));
      c.lines = lineSegments(lineGeo, mat(lineVert, lineFrag, { uC: { value: lC }, uA: { value: lC.map(() => 0) }, ...c.place }));
      pick(c);
      // Alan ve cizgi ayni yukseklikte, kisi yerleri gibi yuzeyde: ekran kenarinda kiyi cizgisi sudan ayrilmaz (iki yaricapin
      // farki 2,5 km yukseklik demekti; sehir olceginde kenarda yuzlerce metre kayma).
      c.area.scale.setScalar(1 / AREA_R);
      c.lines.scale.setScalar(1 / LINE_R);
      for (const o of parts(c)) { o.frustumCulled = false; o.visible = false; o.userData.overlay = 'city-detail'; globe.add(o); }
      if (warm) await warm(parts(c));
      if (gone) return; // dispose() hepsini birakti
      c.state = 'ok';
      c.born = now();
      grow();
    } catch (e) { c.state = 'fail'; c.born = now(); if (!gone && e?.name !== 'AbortError') { fail(e); render(); } }
  }

  let mark = null, fast = true, still = false, again = 0;
  /**
   * `fast`: ekran merkezi hizla gecip gidiyor ya da uzaklasiyor (ya da hizi henuz bilinmiyor). `still`: yakinlik da degismiyor.
   * Durulana kadar biraz sonra bakmak icin bir kare daha ister.
   */
  function pace(v, z) {
    const t = now(), ms = mark ? t - mark.t : Infinity;
    if (ms >= PACE_MS) {
      fast = ms > PACE_MS * 5 || z < mark.z * 0.99 || Math.hypot((v.lon - mark.lon) * Math.cos((v.lat * Math.PI) / 180), v.lat - mark.lat) > (FAST * ms) / 1000;
      still = !fast && z < mark.z * 1.01;
      mark = { lat: v.lat, lon: v.lon, z, t };
    }
    if (!still && !again) again = (win?.setTimeout ?? setTimeout)(() => { again = 0; if (!gone) render(); }, PACE_MS * 1.5);
  }

  /** Ekranin merkezden kenara uzakligi, derece: [dogu-bati, kuzey-guney]; ulke olceginde ya da pencere bilinmiyorsa null. */
  function screenHalf(v, z) {
    const h = SCREEN / (z * z), w = (h * win?.innerWidth) / win?.innerHeight;
    return h <= SCREEN_MAX && w > 0 ? [w / Math.cos((v.lat * Math.PI) / 180), h] : null;
  }

  /** Uzaktan yakina siralar: yakin sehir ustte; kendi ic kutusu disinda, yuklu komsularin ic kutusuna yer acar. */
  function arrange(v) {
    const shown = [...have.values()].filter((c) => c.state === 'ok');
    const near = citiesNear(shown.map((c) => c.city), v.lat, v.lon, Infinity).map((city) => have.get(city.slug));
    near.forEach((c, i) => {
      // Ulke haritasinin cizgileri (4.5) ustu, kisi isiklari (5) alti.
      c.area.renderOrder = 4.5 + 0.4 / (i + 1);
      c.lines.renderOrder = c.area.renderOrder + 0.01;
      const others = near.filter((o) => o !== c).slice(0, YIELD);
      c.place.uBy.value = Array.from({ length: YIELD }, (_, k) => others[k]?.box ?? NONE);
      c.place.uByA.value = Array.from({ length: YIELD }, (_, k) => (others[k] ? grown(others[k]) : 0));
    });
  }

  return {
    /** Sade (yalniz kiyi ve ana yol) <-> yogun. Dosya yeniden inmez. */
    setSimple(on) {
      if (gone || on === simple) return;
      simple = on;
      for (const c of have.values()) if (c.lines) pick(c);
      render();
    },
    update() {
      if (gone) return;
      const z = getZoom();
      const t = mapFade(z, CITY_FADE);
      if (z >= CITY_FETCH_ZOOM) {
        if (!index && now() - askedAt > RETRY_MS) {
          askedAt = now();
          get('index.json').then((r) => r.json()).then((j) => { if (!gone) { index = parseCityIndex(j); render(); } }).catch((e) => { if (e?.name !== 'AbortError') fail(e); });
        }
        const v = getCenter();
        pace(v, z);
        if (!fast && index) {
          const wanted = citiesNear(index, v.lat, v.lon, 12 / (z * z) * 1.2).slice(0, 2);
          const around = !wanted.length && t > 0 ? cityAround(index, v.lat, v.lon) : null;
          if (around) wanted.push(around);
          const half = still && wanted.length < 2 && screenHalf(v, z);
          const beside = half && cityBeside(index, wanted, v.lat, v.lon, half);
          if (beside) wanted.push(beside);
          for (const city of wanted) {
            const c = have.get(city.slug);
            if (c && !(c.state === 'fail' && now() - c.born > RETRY_MS)) c.used = ++clock;
            else if ([...have.values()].filter((o) => o.state === 'load').length < LOADS) load(city);
          }
          const ready = [...have].filter(([, c]) => c.state === 'ok');
          if (ready.length > KEEP) {
            const [slug, c] = ready.sort((a, b) => a[1].used - b[1].used)[0];
            drop(c); have.delete(slug);
          }
        }
      }
      const at = getCenter();
      if (t > 0) arrange(at);
      const near = mapFade(z, EDGE_ZOOM);
      wide.set(...EDGE_FAR.map((far, i) => far + (EDGE_NEAR[i] - far) * near));
      for (const c of have.values()) {
        if (c.state !== 'ok') continue;
        const shown = t > 0 && citiesNear([c.city], at.lat, at.lon, FAR).length > 0;
        for (const o of parts(c)) o.visible = shown;
        if (!shown) continue;
        const g = grown(c);
        c.area.material.uniforms.uT.value = t * g;
        c.lines.material.uniforms.uA.value = CITY_STYLE.lines.map(([, a], k) => a * g * mapFade(z, CITY_LINE_FADES[k]));
      }
    },
    /** {index, cities: {slug: durum}} */
    stats: () => ({ index: index?.length ?? 0, cities: Object.fromEntries([...have].map(([k, c]) => [k, c.state])) }),
    dispose() {
      if (gone) return;
      gone = true;
      ac.abort();
      if (growing) win.cancelAnimationFrame(growing);
      if (again) (win?.clearTimeout ?? clearTimeout)(again);
      for (const c of have.values()) drop(c);
      have.clear();
    },
  };
}
