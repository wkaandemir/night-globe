// Yakin zoomda isaretci/nokta yuksekligi ve otomatik donus hizi.
// zoom <= 4: main ile AYNI; z8: ekran kaymasi < 8 px; autoRotate yuzey px/sn z4 ile ayni.

import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { liftScale } from '../src/overlayMath.js';
import { createMarkerLayer, MARKER_R } from '../src/markers.js';
import { DOT_R } from '../src/dots.js';
import { cameraDistanceForZoom } from '../src/math.js';

const pitchOf = (z) => { const s = Math.min(1, Math.max(0, (z - 1.3) / 2.3)); return 0.95 * s * s * (3 - 2 * s); };
function cam(zoom) {
  const c = new THREE.PerspectiveCamera(30, 1, 0.01, 500);
  const h = cameraDistanceForZoom(zoom, 30) - 1, p = pitchOf(zoom);
  c.position.set(0, -h * Math.sin(p), 1 + h * Math.cos(p));
  c.lookAt(0, 0, p > 0 ? 1 : 0);
  c.updateMatrixWorld(); c.updateProjectionMatrix();
  return c;
}
// yuzey noktasi (0,0,1) uzerinde, yaricap r'deki noktanin ekran y konumu (px, yukseklik H)
const sy = (c, r, H = 900) => { const v = new THREE.Vector3(0, 0, r).project(c); return (v.y * H) / 2; };

describe('liftScale', () => {
  it('zoom <= 4: tam 1 (yukseklik degismez, gorunum main ile ayni); 4 ustunde azalir; >= 8: %2', () => {
    for (const z of [0.5, 1, 2.5, 3.9, 4]) { expect(liftScale(z, MARKER_R)).toBe(1); expect(liftScale(z, DOT_R)).toBe(1); }
    expect(liftScale(6, MARKER_R)).toBeLessThan(1);
    expect(liftScale(6, MARKER_R)).toBeGreaterThan(liftScale(7, MARKER_R));
    expect(liftScale(8, MARKER_R) * MARKER_R - 1).toBeCloseTo((MARKER_R - 1) * 0.02, 9);
    expect(liftScale(12, DOT_R) * DOT_R - 1).toBeCloseTo((DOT_R - 1) * 0.02, 9);
    expect(liftScale(NaN, MARKER_R)).toBe(1);
  });
  it('z8 egik kamerada ekran kaymasi: eski sabit yukseklik buyuk, yeni < 8 px (900 px yukseklik)', () => {
    const c = cam(8);
    const surf = sy(c, 1);
    const eskiM = Math.abs(sy(c, MARKER_R) - surf), eskiD = Math.abs(sy(c, DOT_R) - surf);
    const yeniM = Math.abs(sy(c, liftScale(8, MARKER_R) * MARKER_R) - surf), yeniD = Math.abs(sy(c, liftScale(8, DOT_R) * DOT_R) - surf);
    expect(eskiM).toBeGreaterThan(60);
    expect(eskiD).toBeGreaterThan(20);
    expect(yeniM).toBeLessThan(8);
    expect(yeniD).toBeLessThan(8);
  });
  it('z4: kayma main ile ayni (carpan 1)', () => {
    const c = cam(4);
    expect(sy(c, liftScale(4, MARKER_R) * MARKER_R)).toBe(sy(c, MARKER_R));
  });
});

describe('isaretci katmani zoom ile', () => {
  const mk = () => {
    const parent = new THREE.Group();
    const L = createMarkerLayer(parent, {}, { c: { x: 0, y: 0, z: 1 }, k: 1 }, 1);
    L.add({ id: 'a', lat: 0, lon: 0 });
    return { parent, L };
  };
  it('setZoom: Points olcegi liftScale; zoom 4te 1; yeniden kurulunca korunur; screen() kaldirilmis yaricapla projekte eder', () => {
    const { parent, L } = mk();
    const pts = () => parent.children.find((o) => o.userData.overlay === 'marker');
    expect(pts().scale.x).toBe(1);
    L.setZoom(8);
    expect(pts().scale.x).toBeCloseTo(liftScale(8, MARKER_R), 12);
    L.add({ id: 'b', lat: 10, lon: 10 }); // rebuild
    expect(pts().scale.x).toBeCloseTo(liftScale(8, MARKER_R), 12);
    let seen = null;
    L.screen('a', (v) => { seen = v.length(); return {}; });
    expect(seen).toBeCloseTo(liftScale(8, MARKER_R) * MARKER_R, 9);
    L.setZoom(3);
    L.screen('a', (v) => { seen = v.length(); return {}; });
    expect(seen).toBeCloseTo(MARKER_R, 12);
    L.dispose();
  });
});
