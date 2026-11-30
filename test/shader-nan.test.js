// Shader kaynak sozlesmesi: pow() tabani negatife dusmez (NaN bloom zincirinde yayilip kareyi karartir).
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

describe('earthFrag/cloudFrag: pow tabani negatif olamaz (NaN siyah kare)', () => {
  const src = fs.readFileSync(new URL('../src/createEarth.js', import.meta.url), 'utf8');
  it('dot(N, V) sikistirilir: max(dot(N, V), 0.0) kalmadi, 3 clamp(dot(N, V), 0.0, 1.0) var', () => {
    expect(src).not.toMatch(/max\(dot\(N, V\), 0\.0\)/);
    expect((src.match(/clamp\(dot\(N, V\), 0\.0, 1\.0\)/g) || []).length).toBe(3);
  });
  it('bulut limbi: lmc = 1 - clamp(mu, 0, 1)', () => {
    expect(src).toContain('float lmc = 1.0 - clamp(mu, 0.0, 1.0);');
    expect(src).not.toContain('1.0 - max(mu, 0.0)');
  });
});
