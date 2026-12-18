// Tam konum katmani (yakin zoom). Ayri tembel parca: createEarth yalniz kullanici varken ve zoom gecis baslangicina
// (dots.js PRECISE_ZOOM[0] + mapStyle.zoom kaymasi) 0.5 kala import() eder. Katman kurulana dek cekirdek eski noktalari/maskeyi tutar.
// Dogruluk once, gorsellik sonra:
// - Her kullanici konumu (count > 0) TEK nokta, tam (lat, lon)'da; sayi siniri yok (cekirdek dots.js en cok maxPoints = 64 cizer).
// - Yukseltme yok: nokta yuzeyde (PRECISE_R = 1). dots.js noktalari yuzeyin ~%0,4 (yaklasik 25 km) ustunde cizer; egik bakista
//   bu, noktayi gercek yerinden kaydirir (paralaks). Burada kayma yok.
// - Boyut kullanici sayisindan bagimsiz (buyuk leke "daha genis alan" gibi okunmasin); yalniz zoom ile hafif buyur: precisePx(z)
//   = clamp(3 + 1.2 log2(z / 2), 3, 6) CSS px (tasarim tur 1: z2 3 px, z4 ~4.2, z10 ~5.8).
// - Normal karisim (toplamali degil): ust uste binen noktalar parlak bir leke uretmez.
// - Bulanik maske, gauss parlama, NASA isigini yakma ve yildiz parlamasi bu aralikta soner (cekirdek uPrecise / uFade).
// Sinir: normalizeUsers ayni konumu (1e-4 derece, ~11 m) birlestirir; o noktadaki kisileri ayirmak icin veri yoktur, tek nokta kalir.
import * as THREE from 'three';
import { geoDisplayDir } from './overlayMath.js';
import { acesInv } from './aces.js';

export const PRECISE_R = 1; // yuzey (yukseltme yok)
export const PRECISE_PX = 4; // nokta capi (CSS px), zoom verilmeden once
/** Zoom -> nokta capi (CSS px). Saf. */
export const precisePx = (z) => Math.min(6, Math.max(3, 3 + 1.2 * Math.log2(z / 2))) || 3;

/**
 * Kullanici noktalari -> konum dizisi (kure cercevesi, geoScale dahil). Yalniz count > 0; sinir yok. Saf.
 * @returns {{pos: Float32Array, n: number}}
 */
export function packPrecise(users, frame = { c: { x: 0, y: 0, z: 1 }, k: 1 }) {
  const live = users.filter((u) => u.count > 0);
  const pos = new Float32Array(live.length * 3);
  live.forEach((u, i) => {
    const v = geoDisplayDir(u.lat, u.lon, frame.c, frame.k);
    pos[3 * i] = v.x * PRECISE_R; pos[3 * i + 1] = v.y * PRECISE_R; pos[3 * i + 2] = v.z * PRECISE_R;
  });
  return { pos, n: live.length };
}

const vert = /* glsl */ `
  uniform float uT, uPx;
  varying float vA;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    // arka yuz: yuzey noktasi kameraya bakmiyorsa gizli (kure dis bukey); ufukta 1-2 px'lik yumusak kesim
    vA = uT * smoothstep(0.0, 0.01, dot(normalize(wp.xyz), normalize(cameraPosition - wp.xyz)));
    gl_PointSize = vA > 0.0 ? uPx * HALO : 0.0; // pus dahil kare; disk yaricapi 1 / HALO
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;
const HALO = 2.2; // pus capi / nokta capi
// Renkler (tasarim tur 2): ACES ton eslemesi sonrasi ekranda TAM bu hex'ler (acesInv). Telafisiz turuncu krem/beyaza kayiyordu.
// Tur 5 (kullanici, 2026-12-18): uzay gorunumundeki gece isiklariyla ayni ton (ekran olcumu z1.4: cekirdek krem ~#ebdcc1,
// govde altin ~#e0c090, kenar kehribar ~#80603f). Eski doygun turuncu: edge #ffad42, core #fff3df, halo #ff8a1f.
export const PRECISE_COLOR = Object.freeze({ edge: '#e6b874', core: '#f4e6c8', halo: '#b88446' });
const frag = /* glsl */ `
  uniform vec3 uEdge, uCore, uHalo;
  uniform float uCoreR;
  varying float vA;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0 * HALO; // 1 = nokta kenari
    if (r > HALO || vA <= 0.0) discard;
    // keskin disk (kenar 1 px yumusak): altin govde (uEdge); >= 5 px'te yaricapin %30'u beyazimsi cekirdek (tam konum). Disinda soluk pus.
    float disk = 1.0 - smoothstep(0.8, 1.0, r);
    vec3 c = mix(uCore, uEdge, smoothstep(uCoreR * 0.6, uCoreR + 1e-3, r));
    float halo = 0.5 * (1.0 - smoothstep(1.0, HALO, r));
    gl_FragColor = vec4(mix(uHalo, c, disk), vA * max(disk, halo));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * mapStyle.lights + mapStyle.zoom dogrulamasi -> {edge, core, halo}. Saf; gecersiz -> firlatir (onerror).
 * zoom: cekirdek gecis kaymasi, datamap.js resolveMapStyle ile ayni kural (1..6). colors: {edge?, core?, halo?} '#rrggbb'; verilmeyen PRECISE_COLOR.
 */
export function preciseColors(colors, zoom) {
  if (zoom != null && !(Number.isFinite(zoom) && zoom >= 1 && zoom <= 6)) throw new RangeError(`geo.mapStyle.zoom 1..6 olmali: ${zoom}`);
  if (colors != null && (typeof colors !== 'object' || Array.isArray(colors))) throw new TypeError(`geo.mapStyle.lights nesne olmali: ${colors}`);
  const C = { ...PRECISE_COLOR };
  for (const [k, v] of Object.entries(colors || {})) {
    if (!(k in C)) throw new TypeError(`geo.mapStyle.lights: bilinmeyen anahtar '${k}' (edge, core, halo)`);
    if (typeof v !== 'string' || !/^#[0-9a-f]{6}$/i.test(v)) throw new TypeError(`geo.mapStyle.lights.${k}: '#rrggbb' olmali: ${v}`);
    C[k] = v;
  }
  return C;
}

/**
 * @param {object} o {globe, frame {c, k}, dpr, colors?, zoom?} (cityColor kabul edilir ama kullanilmaz: kisi rengi PRECISE_COLOR)
 * @returns {{set(users), setStyle(colors, zoom), update(t), stats(), dispose()}}
 */
export function createPreciseLayer({ globe, frame, dpr, cityColor, colors, zoom }) {
  const C = preciseColors(colors, zoom);
  const geo = new THREE.BufferGeometry();
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uEdge: { value: acesInv(C.edge) }, uCore: { value: acesInv(C.core) }, uHalo: { value: acesInv(C.halo) },
      uCoreR: { value: 0 }, uT: { value: 0 }, uPx: { value: PRECISE_PX * dpr },
    },
    defines: { HALO: HALO.toFixed(1) },
    vertexShader: vert, fragmentShader: frag,
    transparent: true, depthTest: false, depthWrite: false,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 5; // veri haritasi (4, 4.5) ustu, isaretciler (6) alti
  points.visible = false;
  points.userData.overlay = 'precise';
  globe.add(points);
  let n = 0, t = 0, gone = false, attr = null;
  return {
    points,
    /** Tum normalize kullanici noktalari (kesmesiz). */
    set(users) {
      if (gone) return;
      const p = packPrecise(users, frame);
      // tek konum niteligi, yalniz yetmezse buyur (2 kat). Eski GPU tamponu geo.dispose ile birakilir (three r170 nitelik
      // degisince eskisini silmez); geometri sonraki cizimde yeni nitelikle yeniden kaydolur.
      if (!attr || attr.array.length < p.pos.length) {
        if (attr) geo.dispose();
        attr = new THREE.BufferAttribute(new Float32Array(Math.max(p.pos.length, 2 * (attr ? attr.array.length : 0), 192)), 3);
        geo.setAttribute('position', attr);
      }
      attr.array.set(p.pos);
      attr.needsUpdate = true;
      geo.setDrawRange(0, p.n);
      n = p.n;
      points.visible = t > 0 && n > 0;
    },
    /** t: gecis (0 kapali, 1 tam); zoom verilirse nokta capi precisePx(zoom). */
    update(next, zoom) {
      if (gone) return;
      t = next;
      mat.uniforms.uT.value = t;
      if (zoom > 0) {
        const px = precisePx(zoom);
        mat.uniforms.uPx.value = px * dpr;
        mat.uniforms.uCoreR.value = px >= 5 ? 0.3 : 0; // kucuk noktada cekirdek yok (beyaza kaymasin)
      }
      points.visible = t > 0 && n > 0;
    },
    /** Canli renk (mapStyle.lights) + zoom dogrulamasi; gecersiz -> firlatir, eski renk kalir. */
    setStyle(c, z) {
      if (gone) return;
      const k = preciseColors(c, z);
      mat.uniforms.uEdge.value = acesInv(k.edge); mat.uniforms.uCore.value = acesInv(k.core); mat.uniforms.uHalo.value = acesInv(k.halo);
    },
    /** {points: cizilen nokta, fade, visible} */
    stats: () => ({ points: n, fade: t, visible: points.visible }),
    dispose() {
      if (gone) return;
      gone = true;
      globe.remove(points);
      geo.dispose();
      mat.dispose();
    },
  };
}
