// Dilim 3: isaretci (lat/lon'da nokta + istege bagli DOM etiketi). Nokta yuzeyin hemen ustunde
// (r = MARKER_R); kure arkasinda gizlenir (shader + JS ayni isin testi). Tek Points, her degisimde yeniden kurulur.

import * as THREE from 'three';
import { geoDisplayDir, validateMarker, FADE_MIN_F, liftScale } from './overlayMath.js';

// Kameradan noktaya isin birim kureyi (orijin) noktadan once keserse 0.
const VIS_GLSL = /* glsl */ `
  float visOf(vec3 P) {
    vec3 C = cameraPosition;
    vec3 d = P - C;
    float a = dot(d, d), b = 2.0 * dot(C, d), c = dot(C, C) - 1.0;
    float D = b * b - 4.0 * a * c;
    if (D < 0.0) return 1.0;
    float s = (-b - sqrt(D)) / (2.0 * a);
    return (s > 0.0 && s < 0.999999) ? 0.0 : 1.0;
  }
  // Yumusak sonum: overlayMath.fadeAlpha(facing()) ile ayni. Kure arkasi (visOf) 0.
  float fadeOf(vec3 P) {
    float f = dot(normalize(P), normalize(cameraPosition - P));
    return visOf(P) * clamp((f - ${FADE_MIN_F.toFixed(2)}) * 8.0, 0.0, 1.0);
  }
`;

// Isaretci noktasi: yumusak cekirdek + ince hale.
const pointVert = /* glsl */ `
  attribute vec3 aCol;
  attribute float aSize;
  uniform float dpr;
  varying vec3 vCol;
  varying float vVis;
  ${VIS_GLSL}
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vVis = fadeOf(wp.xyz);
    vCol = aCol;
    gl_PointSize = vVis > 0.0 ? aSize * dpr : 0.0;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;
const pointFrag = /* glsl */ `
  uniform float ring;
  varying vec3 vCol;
  varying float vVis;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    if (r > 1.0 || vVis <= 0.0) discard;
    float core = exp(-r * r * 18.0);
    float halo = exp(-r * r * 4.0) * 0.35;
    float rim = ring * smoothstep(0.62, 0.72, r) * (1.0 - smoothstep(0.8, 0.92, r)) * 0.8;
    gl_FragColor = vec4(vCol * (core + halo + rim), vVis); // toplamsal karisim: renk x vVis
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const blend = { transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending };
/** Isaretci nokta malzemesi (ring 1). */
const pointMat = (dpr, ring) => new THREE.ShaderMaterial({
  uniforms: { dpr: { value: dpr }, ring: { value: ring } }, vertexShader: pointVert, fragmentShader: pointFrag, ...blend,
});

export const MARKER_R = 1.012;
const SIZE = 13; // CSS px

/**
 * @param {THREE.Object3D} parent kure grubu
 * @param {HTMLElement} el kap (etiket katmani buraya eklenir)
 * @param {{c, k}} frame geoScale ters eslemesi
 * @param {number} dpr
 */
export function createMarkerLayer(parent, el, frame, dpr) {
  const mat = pointMat(dpr, 1);
  const items = new Map(); // id -> { m, local: Vector3, label: HTMLElement|null }
  let points = null;
  let layer = null;
  let prevPos = null;
  let lift = liftScale(0, MARKER_R); // yaricap carpani (zoom'a gore; setZoom)
  const lifted = (v) => (lift === 1 ? v : v.clone().multiplyScalar(lift));

  function labelLayer() {
    if (layer) return layer;
    const win = el.ownerDocument.defaultView;
    if (win.getComputedStyle(el).position === 'static') { prevPos = el.style.position; el.style.position = 'relative'; }
    layer = el.ownerDocument.createElement('div');
    layer.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden';
    layer.dataset.earthLabels = '';
    el.appendChild(layer);
    return layer;
  }

  function rebuild() {
    if (points) { parent.remove(points); points.geometry.dispose(); points = null; }
    if (!items.size) return;
    const pos = [], col = [], size = [];
    const c = new THREE.Color();
    for (const it of items.values()) {
      c.set(it.m.color);
      pos.push(it.local.x, it.local.y, it.local.z);
      col.push(c.r, c.g, c.b);
      size.push(SIZE);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('aSize', new THREE.Float32BufferAttribute(size, 1));
    points = new THREE.Points(g, mat);
    points.frustumCulled = false;
    points.renderOrder = 6;
    points.userData.overlay = 'marker';
    points.scale.setScalar(lift);
    parent.add(points);
  }

  return {
    /** Ayni id varsa degistirilir. */
    add(raw) {
      const m = validateMarker(raw);
      const old = items.get(m.id);
      if (old?.label) old.label.remove();
      const d = geoDisplayDir(m.lat, m.lon, frame.c, frame.k);
      const local = new THREE.Vector3(d.x, d.y, d.z).multiplyScalar(MARKER_R);
      let label = null;
      if (m.label) {
        label = el.ownerDocument.createElement('div');
        label.textContent = m.label;
        label.style.cssText = 'position:absolute;left:0;top:0;transform:translate(-9999px,0);white-space:nowrap;'
          + 'font:500 12px/1.2 system-ui,sans-serif;letter-spacing:.02em;color:rgba(255,240,220,.88);'
          + 'text-shadow:0 0 6px #000,0 0 2px #000';
        labelLayer().appendChild(label);
      }
      items.set(m.id, { m, local, label });
      rebuild();
      return m.id;
    },
    remove(id) {
      const it = items.get(String(id));
      if (!it) return false;
      it.label?.remove();
      items.delete(String(id));
      rebuild();
      return true;
    },
    has: (id) => items.has(String(id)),
    /** Zoom'a gore yukseklik (liftScale): zoom <= 4 degismez, yakinda yuzeye iner. */
    setZoom(zoom) { lift = liftScale(zoom, MARKER_R); if (points) points.scale.setScalar(lift); },
    /** project(localVec3) -> {x, y, visible, alpha} CSS px (kap cercevesi) */
    screen(id, project) {
      const it = items.get(String(id));
      return it ? project(lifted(it.local)) : null;
    },
    updateLabels(project) {
      for (const it of items.values()) {
        if (!it.label) continue;
        const p = project(lifted(it.local));
        it.label.style.transform = `translate(${(p.x + 10).toFixed(1)}px, ${(p.y - 8).toFixed(1)}px)`;
        it.label.style.opacity = p.alpha.toFixed(3);
      }
    },
    dispose() {
      if (points) { parent.remove(points); points.geometry.dispose(); points = null; }
      mat.dispose();
      items.clear();
      if (layer) { layer.remove(); layer = null; if (prevPos !== null) el.style.position = prevPos; }
    },
  };
}
