// layers.daylight: shader patches, fade range, scene wiring.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { resolveConfig } from '../src/math.js';
import { patch, patchEarth, patchAtmosphere, dayAmount, applyDaylight } from '../src/daylight.js';

const src = fs.readFileSync(new URL('../src/createEarth.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const frag = (name) => {
  const from = src.indexOf(`const ${name} =`);
  const a = src.indexOf('/* glsl */ `', from) + 12;
  return src.slice(a, src.indexOf('`;', a));
};
const balanced = (s) => s.split('{').length === s.split('}').length && s.split('(').length === s.split(')').length;

describe('layers.daylight option', () => {
  it('is off by default and can be switched on', () => {
    expect(resolveConfig({}).layers.daylight).toBe(false);
    expect(resolveConfig({ layers: { daylight: true } }).layers.daylight).toBe(true);
  });
});

describe('dayAmount: full in the space view, gone on the map', () => {
  it('1 up to zoom 2.4, 0 from 2.8, falls in between', () => {
    expect(dayAmount(1)).toBe(1);
    expect(dayAmount(2.4)).toBe(1);
    expect(dayAmount(2.6)).toBeCloseTo(0.5, 5);
    expect(dayAmount(2.8)).toBe(0);
    expect(dayAmount(12)).toBe(0);
  });
});

describe('shader patches', () => {
  it('fit the current base shaders and declare the uniform once', () => {
    for (const [name, fn] of [['earthFrag', patchEarth], ['atmoFrag', patchAtmosphere]]) {
      const base = frag(name);
      expect(balanced(base), name).toBe(true);
      const out = fn(base);
      expect(out.split('uniform float uDay;').length, name).toBe(2);
      expect(balanced(out), name).toBe(true);
    }
  });
  it('a missing or repeated anchor throws instead of silently losing the effect', () => {
    expect(() => patch('abc', 'x', 'y')).toThrow(/anchor/);
    expect(() => patch('x x', 'x', 'y')).toThrow(/anchor/);
    expect(patch('a x b', 'x', '$&')).toBe('a $& b');
  });
});

describe('applyDaylight', () => {
  const FOV = 45;
  const cam = (zoom) => {
    const d = 1 / Math.sin(Math.atan(zoom * Math.tan(FOV * Math.PI / 360)));
    return { position: { x: 0, y: 0, z: d } };
  };
  it('a failing anchor leaves every material untouched', () => {
    const good = { material: { uniforms: { nightMap: {}, dayMap: {} }, fragmentShader: frag('earthFrag') } };
    const bad = { material: { uniforms: { limbNz: {} }, fragmentShader: 'changed' } };
    expect(() => applyDaylight({ traverse: (f) => [good, bad].forEach(f) }, FOV)).toThrow(/anchor/);
    expect(good.material.fragmentShader).toBe(frag('earthFrag'));
    expect(good.material.uniforms.uDay).toBeUndefined();
  });
  it('patches ground and atmosphere only, leaves others alone, follows the zoom', () => {
    const mk = (uniforms, name) => ({ material: { uniforms, fragmentShader: name ? frag(name) : 'keep' } });
    const objs = [mk({ nightMap: {}, dayMap: {} }, 'earthFrag'), mk({ cloudMap: {} }, 'cloudFrag'), mk({ limbNz: {} }, 'atmoFrag'), mk({ size: {} }), {}];
    const u = applyDaylight({ traverse: (f) => objs.forEach(f) }, FOV);
    for (const o of [objs[0], objs[2]]) expect(o.material.uniforms.uDay).toBe(u);
    expect(objs[1].material.fragmentShader).toBe(frag('cloudFrag'));
    expect(objs[3].material.fragmentShader).toBe('keep');
    objs[0].onBeforeRender(null, null, cam(1));
    expect(u.value).toBe(1);
    objs[0].onBeforeRender(null, null, cam(2.6));
    expect(u.value).toBeCloseTo(0.5, 2);
    objs[0].onBeforeRender(null, null, cam(3.2));
    expect(u.value).toBe(0);
  });
});
