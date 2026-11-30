// Kullanici isik ayarlari: USERS_DEFAULTS / resolveUsers dogrulamasi (maxDots, dotCurve, brightFraction, seed hala kabul edilir, etkisizdir).

import { describe, it, expect } from 'vitest';
import { USERS_DEFAULTS, resolveUsers } from '../src/users.js';

const close = (a, b, eps = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(eps);

// ---------------------------------------------------------------- yeni users alanlari
describe('USERS_DEFAULTS / resolveUsers: gainMax 0 ve nokta alanlari', () => {
  it('varsayilanlar: gainMax 0 (genel parlaklik yok), maxDots 2000, dotCurve 2, brightFraction 0.2', () => {
    // Kaynak: karari + gorev sozlesmesi. seed varsayilani 1 (tohum sozlesmede sayi; deger serbest, sabit olmali).
    expect(USERS_DEFAULTS.gainMax).toBe(0);
    expect(USERS_DEFAULTS.maxDots).toBe(2000);
    expect(USERS_DEFAULTS.dotCurve).toBe(2);
    expect(USERS_DEFAULTS.brightFraction).toBe(0.2);
    expect(Number.isFinite(USERS_DEFAULTS.seed)).toBe(true);
    expect(resolveUsers()).toEqual(USERS_DEFAULTS);
  });
  it('gainMax 0 gecerli; pozitif deger hala verilebilir (alan kalkmadi)', () => {
    expect(resolveUsers({ gainMax: 0 }).gainMax).toBe(0);
    expect(resolveUsers({ gainMax: 0.8 }).gainMax).toBe(0.8);
  });
  it('maxDots: 0 ve 4000 gecerli; -1, 4001, 1.5 RangeError; dize TypeError', () => {
    expect(resolveUsers({ maxDots: 0 }).maxDots).toBe(0);
    expect(resolveUsers({ maxDots: 4000 }).maxDots).toBe(4000);
    for (const v of [-1, 4001, 1.5]) expect(() => resolveUsers({ maxDots: v }), `maxDots ${v}`).toThrow(RangeError);
    expect(() => resolveUsers({ maxDots: '5' })).toThrow(TypeError);
    expect(() => resolveUsers({ maxDots: NaN })).toThrow(TypeError);
  });
  it('dotCurve: 0.5 ve 4 gecerli; 0.4999, 4.0001, Infinity RangeError', () => {
    expect(resolveUsers({ dotCurve: 0.5 }).dotCurve).toBe(0.5);
    expect(resolveUsers({ dotCurve: 4 }).dotCurve).toBe(4);
    for (const v of [0.4999, 4.0001, Infinity, -2]) expect(() => resolveUsers({ dotCurve: v }), `dotCurve ${v}`).toThrow(RangeError);
    expect(() => resolveUsers({ dotCurve: 'a' })).toThrow(TypeError);
  });
  it('brightFraction: 0 ve 1 gecerli; -0.01, 1.01 RangeError', () => {
    expect(resolveUsers({ brightFraction: 0 }).brightFraction).toBe(0);
    expect(resolveUsers({ brightFraction: 1 }).brightFraction).toBe(1);
    for (const v of [-0.01, 1.01]) expect(() => resolveUsers({ brightFraction: v }), `bf ${v}`).toThrow(RangeError);
    expect(() => resolveUsers({ brightFraction: '0.5' })).toThrow(TypeError);
  });
  it('seed: sonlu her sayi gecerli (0, negatif, kesirli); Infinity RangeError; NaN ve dize TypeError', () => {
    for (const v of [0, -7, 3.25, 1e9]) expect(resolveUsers({ seed: v }).seed).toBe(v);
    expect(() => resolveUsers({ seed: Infinity })).toThrow(RangeError);
    expect(() => resolveUsers({ seed: NaN })).toThrow(TypeError);
    expect(() => resolveUsers({ seed: '3' })).toThrow(TypeError);
  });
});
