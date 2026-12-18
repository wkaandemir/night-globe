// Tam konum katmani (src/precise.js): yakin zoomda her kullanici tam konumunda tek, sabit boyutlu nokta.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { packPrecise, createPreciseLayer, PRECISE_R, PRECISE_PX, precisePx } from '../src/precise.js';
import { PRECISE_ZOOM, DOT_R } from '../src/dots.js';
import { latLonToVec3 } from '../src/math.js';

describe('packPrecise', () => {
  it('sinir yok: 500 konumun hepsi (cekirdek nokta katmani en cok 64)', () => {
    const u = Array.from({ length: 500 }, (_, i) => ({ lat: -60 + i * 0.2, lon: -170 + i * 0.6, count: 1 }));
    expect(packPrecise(u).n).toBe(500);
  });
  it('count 0 olanlar cizilmez', () => {
    expect(packPrecise([{ lat: 1, lon: 1, count: 0 }, { lat: 2, lon: 2, count: 3 }]).n).toBe(1);
  });
  it('yuzeyde, tam yonde: yaricap 1 (yukseltme yok), latLonToVec3 ile ayni (float32 hassasligi ~1 m)', () => {
    const pts = [{ lat: 41.0082, lon: 28.9784, count: 1 }, { lat: -33.8688, lon: 151.2093, count: 7 }, { lat: 0, lon: 180, count: 1 }];
    const { pos } = packPrecise(pts);
    expect(PRECISE_R).toBe(1);
    pts.forEach((p, i) => {
      const g = latLonToVec3(p.lat, p.lon);
      const v = new THREE.Vector3(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]);
      expect(v.length()).toBeCloseTo(1, 6);
      // aci farki (rad) x 6371 km < 2 m
      expect(Math.acos(Math.min(1, v.normalize().dot(new THREE.Vector3(g.x, g.y, g.z)))) * 6371e3).toBeLessThan(2);
    });
  });
  it('dots.js katmani yuzeyin ustunde (lift) cizer; tam konum katmani cizmez', () => {
    expect(DOT_R).toBeGreaterThan(1);
    expect(PRECISE_R).toBe(1);
  });
});

describe('createPreciseLayer', () => {
  const mk = () => {
    const globe = new THREE.Group();
    return { globe, l: createPreciseLayer({ globe, frame: { c: { x: 0, y: 0, z: 1 }, k: 1 }, dpr: 2, cityColor: { value: new THREE.Color() } }) };
  };
  it('sabit boyut (CSS px x dpr), sayidan bagimsiz; gecis 0 iken gorunmez', () => {
    const { l } = mk();
    expect(l.points.material.uniforms.uPx.value).toBe(PRECISE_PX * 2);
    expect(l.points.material.vertexShader).not.toMatch(/aSize|count/);
    l.set([{ lat: 1, lon: 1, count: 1 }, { lat: 2, lon: 2, count: 1e6 }]);
    expect(l.stats()).toEqual({ points: 2, fade: 0, visible: false });
    l.update(1);
    expect(l.stats().visible).toBe(true);
  });
  it('nokta capi zoom ile hafif buyur: clamp(3 + 1.2 log2(z / 2), 3, 6) CSS px; sayidan bagimsiz kalir', () => {
    expect(precisePx(1)).toBe(3);
    expect(precisePx(2)).toBe(3);
    expect(precisePx(4)).toBeCloseTo(4.2, 9);
    expect(precisePx(10)).toBeCloseTo(3 + 1.2 * Math.log2(5), 9);
    expect(precisePx(64)).toBe(6);
    expect(precisePx(NaN)).toBe(3);
    const { l } = mk();
    l.update(1, 4);
    expect(l.points.material.uniforms.uPx.value).toBeCloseTo(4.2 * 2, 9);
    l.update(1); // zoom yok -> boyut degismez
    expect(l.points.material.uniforms.uPx.value).toBeCloseTo(4.2 * 2, 9);
  });
  it('toplamali karisim yok (ust uste binen noktalar sahte parlaklik uretmez); dispose sahneden cikarir', () => {
    const { globe, l } = mk();
    expect(l.points.material.blending).toBe(THREE.NormalBlending);
    l.dispose();
    expect(globe.children.length).toBe(0);
  });
  it('gecis araligi [2.3, 2.8]: altinda eski parlama noktalari, 2.8 ve otesi yalniz kisi noktalari (mapStyle.zoom kaydirir)', () => {
    expect(PRECISE_ZOOM).toEqual([2.3, 2.8]);
  });
  it('set tek konum niteligini yeniden kullanir; yetmezse buyutur ve eski GPU tamponu icin geometriyi birakir', () => {
    const { l } = mk();
    const geo = l.points.geometry;
    let disposed = 0;
    geo.addEventListener('dispose', () => { disposed++; });
    l.set([{ lat: 1, lon: 1, count: 1 }]);
    const a = geo.getAttribute('position');
    l.set([{ lat: 2, lon: 2, count: 1 }, { lat: 3, lon: 3, count: 1 }]);
    expect(geo.getAttribute('position')).toBe(a);
    expect(disposed).toBe(0);
    expect(geo.drawRange.count).toBe(2);
    expect(Array.from(a.array.slice(0, 6))).toEqual(Array.from(packPrecise([{ lat: 2, lon: 2, count: 1 }, { lat: 3, lon: 3, count: 1 }]).pos));
    const many = Array.from({ length: 500 }, (_, i) => ({ lat: -60 + i * 0.2, lon: i * 0.6, count: 1 }));
    l.set(many);
    const b = geo.getAttribute('position');
    expect(b).not.toBe(a);
    expect(disposed).toBe(1);
    expect(b.array.length).toBeGreaterThanOrEqual(1500);
    expect(l.stats().points).toBe(500);
    l.set(many.slice(0, 10));
    expect(geo.getAttribute('position')).toBe(b);
    expect(disposed).toBe(1);
  });
  it('mapStyle.zoom 1..6 disi (veya sayi degil) firlatir (cekirdek onerror, katman kurulmaz)', () => {
    const o = { globe: new THREE.Group(), frame: { c: { x: 0, y: 0, z: 1 }, k: 1 }, dpr: 1 };
    for (const zoom of [0.5, 7, NaN, '2']) expect(() => createPreciseLayer({ ...o, zoom })).toThrow(RangeError);
    for (const zoom of [undefined, null, 1, 2.8, 6]) expect(() => createPreciseLayer({ ...o, zoom }).dispose()).not.toThrow();
  });
});
