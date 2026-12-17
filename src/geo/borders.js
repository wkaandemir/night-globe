// Sinir cizgileri (opt-in layers.borders): ulke kara sinirlari (duz) + il/eyalet (admin-1, kesikli).
// Ayri tembel parca: geo/layer.js yalniz borders acilinca import() eder. Veri (sinir.bin, Natural Earth 10m, kamu mali)
// yalniz katman acik VE zoom >= BORDER_FETCH_ZOOM iken bir kez istenir. Cizim: TEK LineSegments (tek cizim cagrisi),
// kesik shader'da (cizgi boyu mesafe x piksel olcegi); gorunmez zoomda (alfa 0) mesh.visible = false (GPU isi yok).
import * as THREE from 'three';
import { geoDisplayDir } from '../overlayMath.js';

export const BORDER_FETCH_ZOOM = 1.0; // veri bu zoomdan once istenmez (tam kure gorunumunde ag istegi yok)
export const BORDER_R = 1.0008; // yuzeyin hemen ustu (nokta katmani 1.004)
// Alfa duraklari [zoom, alfa], arasi dogrusal (MapLibre "interpolate linear" gibi); ilk duraktan once 0, sondan sonra son deger.
// Eski ragang tasarimi (MapLibre zoom 1.35+ il, 0+ ulke) night-globe zoom'una tasindi: zoom = kure yaricapi / kap yarim-yuksekligi
// (varsayilan 0.82 tam kure, en yakin 4.5). Ulke sinirlari ulke adlariyla (NAME_LOD 1.3 -> 1.7) birlikte gelir; il sinirlari
// bolge/ulke kadrajinda (zoom ~2: Turkiye + komsulari ekranda, ~3: Turkiye ekrani doldurur) belirir. Alfa = renk alfasi x opaklik x
// (1 px GL cizgisinde) genislik payi.
export const BORDER_LOD = Object.freeze({
  country: [[1.2, 0], [1.8, 0.42], [4.5, 0.62]],
  region: [[1.8, 0], [2.6, 0.3], [4.5, 0.46]],
});
export const BORDER_DASH = [2, 2.6]; // il kesigi: dolu, bos (CSS px; eski tasarimla ayni oran)

/** Parcali dogrusal rampa. */
export function rampAt(stops, z) {
  if (!(z > stops[0][0])) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [b, vb] = stops[i];
    if (z <= b) {
      const [a, va] = stops[i - 1];
      return va + ((z - a) / (b - a)) * (vb - va);
    }
  }
  return stops[stops.length - 1][1];
}

/** zoom -> {country, region} alfa (0..1). Saf. */
export const borderAlpha = (zoom, lod = BORDER_LOD) => ({ country: rampAt(lod.country, zoom), region: rampAt(lod.region, zoom) });

/**
 * sinir.bin (NGB1, scripts/veri-hazirla.mjs sinirlar()) cozucu. Saf.
 * @returns {{step: number, n0: number, n1: number, lon: Float64Array, lat: Float64Array, start: Uint32Array}}
 *   cizgi i noktalari [start[i], start[i + 1]); ilk n0 cizgi ulke, kalan n1 il. Bozuksa RangeError.
 */
export function decodeBorders(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (b.length < 7 || b[0] !== 78 || b[1] !== 71 || b[2] !== 66 || b[3] !== 49) throw new RangeError('geo: bozuk sinir dosyasi (NGB1 yok)');
  let o = 4;
  const u = () => {
    let v = 0, m = 1, c;
    do {
      if (o >= b.length) throw new RangeError('geo: bozuk sinir dosyasi (kisa)');
      c = b[o++];
      v += (c & 127) * m;
      m *= 128;
    } while (c & 128 && m < 2 ** 35);
    return v;
  };
  const z = () => { const v = u(); return v % 2 ? -(v + 1) / 2 : v / 2; };
  const S = u(), n0 = u(), n1 = u();
  if (!(S > 0)) throw new RangeError('geo: bozuk sinir dosyasi (olcek)');
  const n = n0 + n1, start = new Uint32Array(n + 1);
  let lon = new Float64Array(1024), lat = new Float64Array(1024), np = 0, x = 0, y = 0;
  for (let i = 0; i < n; i++) {
    const k = u();
    if (k < 2) throw new RangeError('geo: bozuk sinir dosyasi (cizgi)');
    if (np + k > lon.length) {
      const L = Math.max(lon.length * 2, np + k), a = new Float64Array(L), c = new Float64Array(L);
      a.set(lon); c.set(lat); lon = a; lat = c;
    }
    for (let j = 0; j < k; j++, np++) { x += z(); y += z(); lon[np] = x / S; lat[np] = y / S; }
    start[i + 1] = np;
  }
  if (o !== b.length) throw new RangeError('geo: bozuk sinir dosyasi (fazla bayt)');
  return { step: 1 / S, n0, n1, lon: lon.slice(0, np), lat: lat.slice(0, np), start };
}

/**
 * Cozulmus veri -> tek BufferGeometry (LineSegments icin indeksli). position: kure cercevesinde (geoScale dahil) BORDER_R yaricapta;
 * aLine = (cizgi boyunca birikimli aci (rad), tur: 0 ulke / 1 il).
 */
export function buildBorderGeometry(d, frame = { c: { x: 0, y: 0, z: 1 }, k: 1 }) {
  const np = d.lon.length, nl = d.start.length - 1;
  const pos = new Float32Array(np * 3), line = new Float32Array(np * 2);
  const idx = np > 65535 ? new Uint32Array((np - nl) * 2) : new Uint16Array((np - nl) * 2);
  let q = 0;
  for (let i = 0; i < nl; i++) {
    const kind = i < d.n0 ? 0 : 1;
    let s = 0, px = 0, py = 0, pz = 0;
    for (let j = d.start[i]; j < d.start[i + 1]; j++) {
      const v = geoDisplayDir(d.lat[j], d.lon[j], frame.c, frame.k);
      if (j > d.start[i]) {
        s += Math.acos(Math.max(-1, Math.min(1, v.x * px + v.y * py + v.z * pz)));
        idx[q++] = j - 1; idx[q++] = j;
      }
      px = v.x; py = v.y; pz = v.z;
      pos[3 * j] = v.x * BORDER_R; pos[3 * j + 1] = v.y * BORDER_R; pos[3 * j + 2] = v.z * BORDER_R;
      line[2 * j] = s; line[2 * j + 1] = kind;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aLine', new THREE.BufferAttribute(line, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

const vert = /* glsl */ `
  attribute vec2 aLine;
  uniform float uA0, uA1, uDash;
  varying float vD, vA, vK;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    float f = dot(normalize(wp.xyz), normalize(cameraPosition - wp.xyz)); // arka yuz/ufuk soner (kure dis bukey: f > 0 gorunur)
    vK = aLine.y;
    vA = mix(uA0, uA1, vK) * smoothstep(0.02, 0.18, f);
    vD = aLine.x * uDash;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;
const frag = /* glsl */ `
  uniform vec3 uC0, uC1;
  uniform float uOn;
  varying float vD, vA, vK;
  void main() {
    float on = vK < 0.5 ? 1.0 : step(fract(vD), uOn);
    float a = vA * on;
    if (a <= 0.003) discard;
    gl_FragColor = vec4(mix(uC0, uC1, step(0.5, vK)), a);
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

/**
 * @param {object} o {globe, el, win, frame {c, k}, url, getZoom, render, onError}
 * @returns {{set(on: boolean), update(), stats(), dispose()}}
 */
export function createBorderLayer({ globe, el, win, frame, url, getZoom, render, onError }) {
  const ac = new AbortController();
  let st = '', on = false, gone = false, mesh = null, mat = null, segs = 0;
  const fail = (e) => {
    st = 'fail';
    try { onError(e instanceof Error ? e : new Error(String(e))); } catch (_) { /* kullanici geri cagrisi */ }
  };
  function load() {
    st = 'load';
    let p;
    try {
      const host = typeof win?.fetch === 'function' ? win : globalThis;
      p = host.fetch(url, { signal: ac.signal });
    } catch (e) { p = Promise.reject(e); }
    p.then((r) => {
      if (!r.ok) throw new Error(`geo: sinir.bin HTTP ${r.status}`);
      return r.arrayBuffer();
    }).then((ab) => {
      if (gone) return;
      const g = buildBorderGeometry(decodeBorders(ab), frame);
      mat = new THREE.ShaderMaterial({
        uniforms: {
          uA0: { value: 0 }, uA1: { value: 0 }, uDash: { value: 1 }, uOn: { value: BORDER_DASH[0] / (BORDER_DASH[0] + BORDER_DASH[1]) },
          uC0: { value: new THREE.Color('rgb(190,151,83)') }, uC1: { value: new THREE.Color('rgb(164,132,79)') },
        },
        vertexShader: vert, fragmentShader: frag,
        transparent: true, depthTest: false, depthWrite: false,
      });
      mesh = lineSegments(g, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = -1; // bulut kabugundan once: bulut cizginin ustune biner
      mesh.visible = false;
      mesh.userData.overlay = 'borders';
      segs = g.index.count / 2;
      globe.add(mesh);
      st = 'ok';
      update();
      render();
    }).catch((e) => { if (!gone) fail(e); });
  }
  function update() {
    if (gone) return;
    const z = getZoom();
    if (on && !st && z >= BORDER_FETCH_ZOOM) load();
    if (!mesh) return;
    const a = borderAlpha(z), u = mat.uniforms;
    u.uA0.value = a.country;
    u.uA1.value = a.region;
    // kesik periyodu CSS px: 1 rad yuzey ~ zoom x yarim yukseklik (px); kesik = rad x uDash periyot
    u.uDash.value = (z * (el.clientHeight || 1)) / 2 / (BORDER_DASH[0] + BORDER_DASH[1]);
    mesh.visible = on && (a.country > 0 || a.region > 0);
  }
  return {
    set(w) {
      if (gone) return;
      on = !!w;
      if (!on && st === 'fail') st = ''; // kapat-ac yeniden dener (sehir katmani gibi)
      update();
    },
    update,
    /** {state: ''|'load'|'ok'|'fail', segments, visible} */
    stats: () => ({ state: st, segments: segs, visible: !!mesh?.visible }),
    dispose() {
      if (gone) return;
      gone = true;
      ac.abort();
      if (mesh) { globe.remove(mesh); mesh.geometry.dispose(); mat.dispose(); mesh = mat = null; }
    },
  };
}
