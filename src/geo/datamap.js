// Karanlik veri haritasi (opt-in layers.dataMap). Ayri tembel parca: geo/layer.js yalniz dataMap acilinca import() eder.
// Uzak gorunum (zoom < MAP_ZOOM[0]) AYNEN uzay gorunumu: hicbir nesne cizilmez. Bolge/sehir zoomunda (MAP_ZOOM araliginda yumusak gecis)
// kurenin ustune tek opak harita kabugu biner: duz koyu kara, ondan da koyu deniz, ince acik kiyi cizgisi; bulut, gece dokusu
// parlamasi, limb pusu ve yildiz parlamalari (glints) altinda kalir/gizlenir; kullanici isiklari (kullanici maskesi x gece dokusu) sicak
// nokta olarak, kullanici noktalari (dots, renderOrder 5) ve isaretciler en ustte kalir.
// Kara/deniz ve kiyi cizgisi: dunya malzemesinin zaten yuklu gunduz dokusundan (okyanus maskesi, earth shader ile ayni esik): ek veri yok.
// Ulke ve il sinirlari: harita.bin (Natural Earth 10m, kamu mali) yalniz katman acik VE zoom >= MAP_FETCH_ZOOM iken bir kez istenir;
// tek LineSegments (tek cizim cagrisi), il kesigi shader'da.
import * as THREE from 'three';
import { geoDisplayDir } from '../overlayMath.js';

export const MAP_ZOOM = Object.freeze([2.8, 3.4]); // gecis basi / tam harita (kaplamasiz en yakin 3.4; dosemeli 4.5'e dek tam)
export const MAP_FETCH_ZOOM = 2.4; // cizgi verisi gecisten biraz once istenir; tam kure / ulke gorunumunde ag istegi yok
export const LINE_R = 1.0008; // yuzeyin hemen ustu (nokta katmani 1.004)
export const MAP_DASH = [3, 3]; // il kesigi: dolu, bos (CSS px)
// Cizgi turleri (harita.bin sirasi): 0 kiyi (veri dosyasinda varsa), 1 ulke, 2 il. Renk sRGB, alfa tam haritada.
export const MAP_STYLE = Object.freeze({
  land: '#1c1e22', sea: '#08090c', coast: ['#8a94a0', 0.7], lines: [['#7d8794', 0.75], ['#d2b077', 0.95], ['#9c8d72', 0.8]],
});

/** zoom -> gecis (0 uzay, 1 tam harita), smoothstep. Saf. */
export function mapFade(zoom, [a, b] = MAP_ZOOM) {
  if (!(zoom > a)) return 0;
  if (zoom >= b) return 1;
  const t = (zoom - a) / (b - a);
  return t * t * (3 - 2 * t);
}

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
  const nl = n.reduce((a, c) => a + c, 0), start = new Uint32Array(nl + 1);
  let lon = new Float64Array(1024), lat = new Float64Array(1024), np = 0, x = 0, y = 0;
  for (let i = 0; i < nl; i++) {
    const k = u();
    if (k < 2) throw new RangeError('geo: bozuk harita dosyasi (cizgi)');
    if (np + k > lon.length) {
      const L = Math.max(lon.length * 2, np + k), a = new Float64Array(L), c = new Float64Array(L);
      a.set(lon); c.set(lat); lon = a; lat = c;
    }
    for (let j = 0; j < k; j++, np++) { x += z(); y += z(); lon[np] = x / S; lat[np] = y / S; }
    start[i + 1] = np;
  }
  if (o !== b.length) throw new RangeError('geo: bozuk harita dosyasi (fazla bayt)');
  return { step: 1 / S, n, lon: lon.slice(0, np), lat: lat.slice(0, np), start };
}

/**
 * Cozulmus veri -> tek BufferGeometry (LineSegments icin indeksli). position: kure cercevesinde (geoScale dahil) LINE_R yaricapta;
 * aLine = (cizgi boyunca birikimli aci (rad), tur).
 */
export function buildLineGeometry(d, frame = { c: { x: 0, y: 0, z: 1 }, k: 1 }) {
  const np = d.lon.length, nl = d.start.length - 1;
  const pos = new Float32Array(np * 3), line = new Float32Array(np * 2);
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
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aLine', new THREE.BufferAttribute(line, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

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
  uniform float geoScale, cityOn, uT, uCoastA;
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
  void main() {
    vec2 uv = geoUv(vUv, vO);
    vec3 day = geoTex(dayMap, uv, vUv, 1.0).rgb;
    float oc = smoothstep(0.003, 0.02, day.b - max(day.r, day.g)); // earth shader okyanus maskesiyle ayni esik
    vec3 col = mix(uLand, uSea, oc);
    float w = max(fwidth(oc), 1e-4);
    // ~1 px kiyi cizgisi; doku piksele gore kuculdukce (ufuk, uzak) maske gurultulu: rho > 1.5 texel/px'te soner
    float rho = length(dFdx(vUv) * vec2(textureSize(dayMap, 0))) / geoScale;
    col = mix(col, uCoast, uCoastA * (1.0 - smoothstep(1.5, 3.0, rho)) * (1.0 - smoothstep(0.0, 1.2 * w, abs(oc - 0.5) - 0.25 * w)));
    // kullanici isiklari: earth shader'daki ince ag (yerel ortalama cikarilir) x kullanici maskesi; sicak parlak nokta
    float n = geoTex(nightMap, uv, vUv, 1.0).r, nb = geoTex(nightMap, uv, vUv, 12.0).r;
    float city = smoothstep(0.06, 0.6, max(n - nb, 0.0) + 0.25 * min(n, 0.25));
    float rv = max(cityOn, texture2D(userMask, uv).r);
    col += mix(cityLow, cityColor, city) * city * city * rv * 0.8;
    gl_FragColor = vec4(col, uT);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const lineVert = /* glsl */ `
  attribute vec2 aLine;
  uniform vec3 uA;
  uniform float uDash;
  varying float vD, vA, vK;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    float f = dot(normalize(wp.xyz), normalize(cameraPosition - wp.xyz)); // arka yuz/ufuk soner (kure dis bukey: f > 0 gorunur)
    vK = aLine.y;
    vA = (vK < 0.5 ? uA.x : vK < 1.5 ? uA.y : uA.z) * smoothstep(0.0, 0.08, f);
    vD = aLine.x * uDash;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;
const lineFrag = /* glsl */ `
  uniform vec3 uC0, uC1, uC2;
  uniform float uOn;
  varying float vD, vA, vK;
  void main() {
    float a = vA * (vK < 1.5 ? 1.0 : step(fract(vD), uOn));
    if (a <= 0.003) discard;
    gl_FragColor = vec4(vK < 0.5 ? uC0 : vK < 1.5 ? uC1 : uC2, a);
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
const lin = (hex) => new THREE.Color(hex); // sRGB hex -> lineer (ColorManagement)

/**
 * @param {object} o {globe, el, win, frame {c, k}, url, getZoom, render, onError}
 * @returns {{set(on: boolean), update(), stats(), dispose()}}
 */
export function createDataMapLayer({ globe, el, win, frame, url, getZoom, render, onError }) {
  const ac = new AbortController();
  let st = '', on = false, gone = false, base = null, lines = null, segs = 0, t = 0, glintsHidden = null;
  const fail = (e) => {
    st = 'fail';
    try { onError(e instanceof Error ? e : new Error(String(e))); } catch (_) { /* kullanici geri cagrisi */ }
  };
  const find = (f) => { let r = null; globe.traverse((o) => { if (!r && f(o)) r = o; }); return r; };
  function mkBase() {
    const earth = find((o) => o.isMesh && o.material?.uniforms?.dayMap && o.material.uniforms.nightMap);
    if (!earth) return;
    const eu = earth.material.uniforms;
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        dayMap: eu.dayMap, nightMap: eu.nightMap, userMask: eu.userMask, cityOn: eu.cityOn, cityColor: eu.cityColor, cityLow: eu.cityLow,
        geoScale: eu.geoScale, lensC: eu.lensC, uT: { value: 0 },
        uLand: { value: lin(MAP_STYLE.land) }, uSea: { value: lin(MAP_STYLE.sea) },
        uCoast: { value: lin(MAP_STYLE.coast[0]) }, uCoastA: { value: MAP_STYLE.coast[1] },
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
  function load() {
    st = 'load';
    let p;
    try {
      const host = typeof win?.fetch === 'function' ? win : globalThis;
      p = host.fetch(url, { signal: ac.signal });
    } catch (e) { p = Promise.reject(e); }
    p.then((r) => {
      if (!r.ok) throw new Error(`geo: harita.bin HTTP ${r.status}`);
      return r.arrayBuffer();
    }).then((ab) => {
      if (gone) return;
      const g = buildLineGeometry(decodeMap(ab), frame);
      const L = MAP_STYLE.lines;
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uA: { value: new THREE.Vector3() }, uDash: { value: 1 }, uOn: { value: MAP_DASH[0] / (MAP_DASH[0] + MAP_DASH[1]) },
          uC0: { value: lin(L[0][0]) }, uC1: { value: lin(L[1][0]) }, uC2: { value: lin(L[2][0]) },
        },
        vertexShader: lineVert, fragmentShader: lineFrag,
        transparent: true, depthTest: false, depthWrite: false,
      });
      lines = lineSegments(g, mat);
      lines.frustumCulled = false;
      lines.renderOrder = 4.5; // harita kabugu ustu, kullanici noktalari alti
      lines.visible = false;
      lines.userData.overlay = 'datamap-lines';
      segs = g.index.count / 2;
      globe.add(lines);
      st = 'ok';
      update();
      render();
    }).catch((e) => { if (!gone) fail(e); });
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
    if (on && !st && z >= MAP_FETCH_ZOOM) load();
    t = on ? mapFade(z) : 0;
    if (t > 0 && !base) mkBase();
    if (base) {
      base.material.uniforms.uT.value = t;
      base.visible = t > 0;
    }
    glints(t > 0.25);
    if (t > 0 || atmo) atmoFade();
    if (!lines) return;
    const u = lines.material.uniforms, L = MAP_STYLE.lines;
    u.uA.value.set(L[0][1] * t, L[1][1] * t, L[2][1] * t);
    // kesik periyodu CSS px: 1 rad yuzey ~ zoom x yarim yukseklik (px); kesik = rad x uDash periyot
    u.uDash.value = (z * (el.clientHeight || 1)) / 2 / (MAP_DASH[0] + MAP_DASH[1]);
    lines.visible = t > 0;
  }
  return {
    set(w) {
      if (gone) return;
      on = !!w;
      if (!on && st === 'fail') st = ''; // kapat-ac yeniden dener (sehir katmani gibi)
      update();
    },
    update,
    /** {state: ''|'load'|'ok'|'fail', segments, fade (0..1), visible} */
    stats: () => ({ state: st, segments: segs, fade: t, visible: !!base?.visible }),
    dispose() {
      if (gone) return;
      gone = true;
      ac.abort();
      glints(false);
      if (atmo) { atmo.material.uniforms.uZoomFade = atmoU; atmo.material.needsUpdate = true; }
      if (base) { base.parent?.remove(base); base.material.dispose(); base = null; }
      if (lines) { globe.remove(lines); lines.geometry.dispose(); lines.material.dispose(); lines = null; }
    },
  };
}
