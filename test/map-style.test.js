// config.geo.mapStyle: kullanici harita / isik stili.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { resolveMapStyle, MAP_STYLE, MAP_FULL_ZOOM, MAP_ZOOM } from '../src/geo/datamap.js';
import { resolveGeo } from '../src/geo/config.js';
import { createPreciseLayer, PRECISE_COLOR } from '../src/precise.js';
import { acesInv } from '../src/aces.js';

describe('resolveMapStyle', () => {
  it('verilmezse varsayilan stil, kayma 0', () => {
    expect(resolveMapStyle(undefined)).toEqual({ style: MAP_STYLE, shift: 0 });
    expect(resolveMapStyle(null).shift).toBe(0);
    const { style, shift } = resolveMapStyle({});
    expect(shift).toBe(0);
    expect(style.lines).toEqual(MAP_STYLE.lines);
    expect(style.areas).toEqual(MAP_STYLE.areas);
    expect(MAP_FULL_ZOOM).toBe(MAP_ZOOM[1]);
  });
  it('renk ve alfa ezilir; verilmeyen alfa korunur', () => {
    const { style } = resolveMapStyle({ land: '#101010', sea: '#000000', country: ['#ff0000', 0.4], province: '#00ff00', river: '#0000ff' });
    expect(style.land).toBe('#101010');
    expect(style.areas[0]).toBe('#101010');
    expect(style.lines[1]).toEqual(['#ff0000', 0.4]);
    expect(style.lines[2]).toEqual(['#00ff00', MAP_STYLE.lines[2][1]]);
    expect(style.lines[4][0]).toBe('#0000ff');
    expect(style.lines[7][0]).toBe('#0000ff');
    expect(style.lines[0]).toEqual(MAP_STYLE.lines[0]);
  });
  it('gol verilmezse deniz rengi; gol kiyisi alfasi kiyinin yarisi', () => {
    const a = resolveMapStyle({ sea: '#050505' }).style;
    expect(a.areas[3]).toBe('#050505');
    expect(a.areas[4]).toBe('#050505');
    const b = resolveMapStyle({ sea: '#050505', lake: '#0a0a20' }).style;
    expect(b.areas[3]).toBe('#0a0a20');
    const c = resolveMapStyle({ coast: ['#aaaaaa', 0.8] }).style;
    expect(c.coast).toEqual(['#aaaaaa', 0.8]);
    expect(c.lines[8]).toEqual(['#aaaaaa', 0.4]);
  });
  it('zoom tum gecisleri kaydirir', () => {
    expect(resolveMapStyle({ zoom: MAP_FULL_ZOOM + 1 }).shift).toBeCloseTo(1, 9);
    expect(resolveMapStyle({ zoom: 2 }).shift).toBeCloseTo(2 - MAP_FULL_ZOOM, 9);
  });
  it.each([
    [{ renk: '#000000' }], [{ land: 'red' }], [{ land: '#fff' }], [{ country: ['#ffffff', 2] }],
    [{ zoom: 0.5 }], [{ zoom: 7 }], [{ zoom: '3' }], ['koyu'], [[1]],
  ])('gecersiz deger firlatir: %j', (v) => {
    expect(() => resolveMapStyle(v)).toThrow();
  });
});

describe('resolveGeo mapStyle', () => {
  it('oldugu gibi gecer (dogrulama tembel katmanda)', () => {
    const ms = { land: '#000000' };
    expect(resolveGeo({ mapStyle: ms }, '/geo/').mapStyle).toBe(ms);
  });
});

describe('createPreciseLayer colors', () => {
  const mk = (colors) => createPreciseLayer({ globe: new THREE.Group(), frame: { c: { x: 0, y: 0, z: 1 }, k: 1 }, dpr: 1,
    cityColor: { value: new THREE.Color() }, colors });
  it('verilen renk kullanilir, verilmeyen varsayilan', () => {
    const u = mk({ core: '#ffffff' }).points.material.uniforms;
    expect(u.uCore.value.equals(acesInv('#ffffff'))).toBe(true);
    expect(u.uEdge.value.equals(acesInv(PRECISE_COLOR.edge))).toBe(true);
  });
  it.each([[{ glow: '#ffffff' }], [{ core: 'white' }], ['x']])('gecersiz firlatir: %j', (c) => {
    expect(() => mk(c)).toThrow();
  });
});
