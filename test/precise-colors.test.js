import { describe, it, expect } from 'vitest';
import { preciseColors, PRECISE_COLOR } from '../src/precise.js';

describe('preciseColors (canli stil dogrulamasi)', () => {
  it('bos girdi varsayilan renkleri verir', () => {
    const c = preciseColors(undefined, undefined);
    expect(Object.keys(c).sort()).toEqual(['core', 'edge', 'halo']);
    expect(preciseColors(null, undefined)).toEqual(c);
    expect(PRECISE_COLOR.core).toBeTruthy();
  });
  it('verilmeyen alan varsayilan kalir', () => {
    const d = preciseColors(undefined, undefined), c = preciseColors({ core: '#ffffff' }, undefined);
    expect(c.edge).toEqual(d.edge);
    expect(c.core).not.toEqual(d.core);
  });
  it('gecersiz renk, bilinmeyen alan ve aralik disi zoom hata verir', () => {
    expect(() => preciseColors({ core: 'kirmizi' })).toThrow();
    expect(() => preciseColors({ glow: '#ffffff' })).toThrow();
    expect(() => preciseColors(undefined, 9)).toThrow();
  });
});
