// Isik noktalari cizim katmani: her kullanici konumu (setUsers) BIR gorunur isik noktasi; kullanici yoksa nokta yok.
// Parlaklik ve boyut log(1 + count) ile artar (lights.js dotSizeFor).
// Tek THREE.Points, kure grubunun cocugu (dunyayla ve geoScale cercevesiyle birlikte doner, isaretciler gibi).
// Nokta i opakligi = dotAlpha(i, n) (gl_VertexID); n kesirliyse son nokta yavasca belirir. Parlaklik = boyut carpani.
// Tek gece gorunumu: gunduz maskesi yok; arka yuz ve kenar solar.

import * as THREE from 'three';
import { dotSizeFor } from './lights.js';
import { geoDisplayDir } from './overlayMath.js';
import { liftScale } from './overlayMath.js';

export const DOT_R = 1.004; // yuzeyin hemen ustu (isaretci 1.012)
// Tam konum gecisi (src/precise.js): bu aralikta bu katman ve parlamalar soner (uFade), tam konum noktalari belirir.
export const PRECISE_ZOOM = [2.3, 2.8]; // 2026-12-18: +0.8 (kullanici: harita daha gec gelsin; eski [1.5, 2.0])

const vert = /* glsl */ `
  attribute float aSize;
  uniform float uDots, dpr, uFade;
  varying float vA, vB;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vec3 N = normalize(wp.xyz);
    vec3 V = cameraPosition - wp.xyz;
    float d = length(cameraPosition);
    vA = clamp(uDots - float(gl_VertexID), 0.0, 1.0) * smoothstep(0.0, 0.2, dot(N, normalize(V))) * uFade;
    vB = clamp((aSize - 0.6) / 2.4, 0.0, 1.0);
    gl_PointSize = vA > 0.0 ? max(aSize * 2.2 * dpr * pow(projectionMatrix[1][1] / sqrt(max(d * d - 1.0, 1e-4)), 0.7), 2.0 * dpr) : 0.0;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;
const frag = /* glsl */ `
  uniform vec3 cityColor, cityLow;
  varying float vA, vB;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    if (r > 1.0 || vA <= 0.0) discard;
    gl_FragColor = vec4(mix(cityLow, cityColor, smoothstep(0.1, 0.6, vB)) * exp(-r * r * 5.0) * (0.6 + 0.8 * vB) * vA, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * @param {THREE.Object3D} parent kure grubu
 * @param {object} ucfg cozulmus users ayarlari (saturation, maxPoints)
 * @param {{c, k}} frame geoScale cercevesi (isaretcilerle ayni)
 * @param {number} dpr
 * @param {{cityColor, cityLow}} shared dunya shader'i ile paylasilan uniform nesneleri
 * @returns {{points: THREE.Points, set(users: {lat, lon, count}[]): void, dispose(): void}}
 */
export function createDotLayer(parent, ucfg, frame, dpr, shared) {
  const cap = ucfg.maxPoints;
  const pos = new Float32Array(cap * 3);
  const size = new Float32Array(cap);
  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(pos, 3);
  const sizeAttr = new THREE.BufferAttribute(size, 1);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('aSize', sizeAttr);
  geo.setDrawRange(0, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...shared, uDots: { value: 0 }, dpr: { value: dpr } },
    vertexShader: vert, fragmentShader: frag,
    transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 5;
  points.visible = false;
  points.userData.overlay = 'dots';
  parent.add(points);
  let gone = false;
  return {
    points,
    /** Zoom'a gore yukseklik (liftScale): zoom <= 4 degismez. */
    setZoom(zoom) { points.scale.setScalar(liftScale(zoom, DOT_R)); },
    /** users: count'a gore azalan normalize noktalar; count > 0 olanlar cizilir (en fazla maxPoints). */
    set(users) {
      let n = 0;
      for (const u of users) {
        if (!(u.count > 0) || n >= cap) continue;
        const v = geoDisplayDir(u.lat, u.lon, frame.c, frame.k);
        pos.set([v.x * DOT_R, v.y * DOT_R, v.z * DOT_R], n * 3);
        size[n] = dotSizeFor(u.count, ucfg);
        n++;
      }
      posAttr.needsUpdate = true;
      sizeAttr.needsUpdate = true;
      mat.uniforms.uDots.value = n;
      geo.setDrawRange(0, n);
      points.visible = n > 0;
    },
    dispose() {
      if (gone) return;
      gone = true;
      parent.remove(points);
      geo.dispose();
      mat.dispose();
    },
  };
}

// yildiz parlamasi (glint) katmani. Yalniz kullanici yogunlugu yuksek tepelerde
// (buildUserMask peaks; az kullanicida tepe yok -> parlama yok). Yordamsal: cekirdek + 4 ana + 4 ince capraz isin.
const glintVert = /* glsl */ `
  attribute float aG;
  uniform float dpr, uVH, uFade; // uVH: kap yuksekligi (CSS px)
  varying float vA, vG;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vec3 N = normalize(wp.xyz);
    float f = dot(N, normalize(cameraPosition - wp.xyz));
    vG = aG;
    vA = pow(aG, 1.2) * smoothstep(0.05, 0.3, f) * uFade;
    float d = length(cameraPosition);
    float rpx = 0.5 * uVH * projectionMatrix[1][1] / sqrt(max(d * d - 1.0, 1e-4)); // kure ekran yaricapi (CSS px)
    gl_PointSize = vA > 0.0 ? (10.0 + 40.0 * pow(aG, 1.2)) * dpr * clamp(pow(rpx / 500.0, 0.5), 0.35, 1.8) : 0.0;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;
const glintFrag = /* glsl */ `
  uniform vec3 cityColor;
  varying float vA, vG;
  void main() {
    vec2 p = (gl_PointCoord - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0 || vA <= 0.0) discard;
    vec2 q = abs(p), d = abs(vec2(p.x + p.y, p.x - p.y)) * 0.7071;
    // TUR 3: ince, yogunluga gore cesitli (isin boyu vG ile), kucuk cekirdek
    float k = 3.4 - 1.6 * vG;
    float ray = exp(-q.x * 170.0) * exp(-q.y * k) + exp(-q.y * 170.0) * exp(-q.x * k)
      + 0.3 * (exp(-d.x * 180.0) * exp(-d.y * k * 1.7) + exp(-d.y * 180.0) * exp(-d.x * k * 1.7));
    float core = exp(-r * r * 220.0) * 1.1 + exp(-r * r * 18.0) * 0.08;
    vec3 c = mix(cityColor, vec3(1.0, 0.93, 0.8), clamp(core * 0.5, 0.0, 1.0));
    gl_FragColor = vec4(c * (1.5 * ray * (1.0 - r) + core) * vA, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createGlintLayer(parent, cap, frame, dpr, shared) {
  const pos = new Float32Array(cap * 3), g = new Float32Array(cap);
  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(pos, 3), gAttr = new THREE.BufferAttribute(g, 1);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('aG', gAttr);
  geo.setDrawRange(0, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...shared, dpr: { value: dpr }, uVH: { value: 800 } }, vertexShader: glintVert, fragmentShader: glintFrag,
    transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 6;
  points.visible = false;
  points.userData.overlay = 'glints';
  parent.add(points);
  let gone = false;
  return {
    points,
    setZoom(zoom) { points.scale.setScalar(liftScale(zoom, DOT_R)); },
    /** peaks: [{lat, lon, d}] (D azalan). Parlama = smoothstep(lo, hi, log(1 + d)); ~0 olanlar cizilmez. Cizilen sayiyi doner. */
    set(peaks, lo = Math.log1p(12), hi = Math.log1p(80), most = 16) { // TUR 3: az sayida (en cok 16), yalniz en yogun tepeler
      let n = 0;
      for (const p of peaks) {
        if (n >= Math.min(cap, most)) break;
        const t = Math.min(1, Math.max(0, (Math.log1p(p.d) - lo) / (hi - lo))), s = t * t * (3 - 2 * t);
        if (s <= 0.02) continue;
        const v = geoDisplayDir(p.lat, p.lon, frame.c, frame.k);
        pos.set([v.x * DOT_R, v.y * DOT_R, v.z * DOT_R], n * 3);
        g[n++] = s;
      }
      posAttr.needsUpdate = gAttr.needsUpdate = true;
      geo.setDrawRange(0, n);
      points.visible = n > 0;
      return n;
    },
    dispose() {
      if (gone) return;
      gone = true;
      parent.remove(points);
      geo.dispose();
      mat.dispose();
    },
  };
}
