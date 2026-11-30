// Bulut alfa esigi sozlesmesi (tek gece gorunumu, ).
// Bulut sekli NASA Blue Marble bulut dokusundan (nasa-clouds-2048.jpg, ham r kanali) gelir; esik TEK ve moda bagli degil:
//   smoothstep(ngClLo 0.16, ngClHi 0.78, t). Eski moda bagli (dBlend ile mix) clFloor/clTop sabitleri kalkti.
// T tablosu disa acik degil: createEarth.js kaynagi okunur, T satirlari ve bulut shader satiri ayristirilir.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = readFileSync(fileURLToPath(new URL('../src/createEarth.js', import.meta.url)), 'utf8');

function sabit(ad) {
  const m = src.match(new RegExp(`(?:^|[\\s,])${ad}:\\s*'([0-9.]+)'`, 'm'));
  expect(m, `${ad} T tablosunda bulunamadi`).not.toBeNull();
  return m[1];
}

describe('bulut alfa esigi: NASA dokusu, tek esik', () => {
  it('esik sabitleri 0.16 / 0.78 (sayisal)', () => {
    expect(Number(sabit('ngClLo'))).toBe(0.16);
    expect(Number(sabit('ngClHi'))).toBe(0.78);
  });

  it('eski moda bagli esik sabitleri kaldirildi (olu kod yok)', () => {
    for (const ad of ['clFloor', 'clTop', 'clFloorDay', 'clTopDay', 'clBlur']) {
      expect(src.match(new RegExp(`^\\s*${ad}:`, 'm')), `${ad} T tablosunda kalmamali`).toBeNull();
      expect(src.includes(`T.${ad}`), `${ad} shaderda kullanilmamali`).toBe(false);
    }
  });

  it('shader: doku r kanali, smoothstep(ngClLo, ngClHi, t), esik dBlend\'e bagli degil', () => {
    expect(src).toContain('float t = geoTex(cloudMap, geoUv(vUv, vO), vUv, 1.0).r;');
    expect(src).toContain('float a = pow(smoothstep(${T.ngClLo}, ${T.ngClHi}, t), ${T.clGamma});');
  });

  it('bulut shader: isik modu / dBlend yok, esik dogrudan (tek gece gorunumu)', () => {
    const i = src.indexOf('const cloudFrag');
    const j = src.indexOf('const atmoVert');
    const blok = src.slice(i, j);
    expect(blok).not.toMatch(/dBlend|uLightMode|nKeep|dayAmt/);
    expect(blok).toContain('smoothstep(${T.ngClLo}, ${T.ngClHi}, t)');
  });

  it('diger bulut sabitleri degismedi', () => {
    expect(sabit('clGamma')).toBe('0.9');
    expect(sabit('clMax')).toBe('0.96');
    expect(sabit('ngCloudA')).toBe('0.40');
  });
});

// yakin zoom bulut sonumu, yordamsal ayrinti, icinden gecis;
// tam kure ve orta gorunum (zoom <= 2.5) degismez.
describe('bulut yakin gorunum: zoom sonumu + ayrinti + gecis (uCloudNear zoom <= 1.8 kapali; detail 2.5, pass 3.3)', () => {
  it('uniform kapilari zoom 2.5 alti 0: sm(2.5, 4), sm(2.5, 3); gecis sm(3.3, 4)', () => {
    expect(src).toContain('uCloudNear: { value: cloudNearOf(cfg.zoom) }, uCloudDetail: { value: sm(2.5, 3, cfg.zoom) }, uCloudPass: { value: sm(3.3, 4, cfg.zoom) }');
    expect(src).toContain('cloudUni.uCloudNear.value = cloudNearOf(zoom);');
    expect(src).toContain('const cloudNearOf = (z) => sm(1.8, 3.2, z);');
    expect(src).toContain('cloudUni.uCloudDetail.value = sm(2.5, 3, zoom);');
    expect(src).toContain('cloudUni.uCloudPass.value = sm(3.3, 4, zoom);');
  });

  it('gecis: yalniz uCloudPass > 0 iken; pece aksi halde 0; ekran boyu resize ile', () => {
    const blok = src.slice(src.indexOf('const cloudFrag'), src.indexOf('const atmoVert'));
    expect(blok.match(/if \(uCloudPass > 0\.0\) \{/g)?.length).toBe(2);
    expect(blok).toContain('float veil = 0.0;');
    expect(blok).toContain('ac = ac + veil * (1.0 - ac);');
    expect(src).toContain('renderer.getDrawingBufferSize?.(cloudUni.uScreen.value);');
  });

  it('shader: ek yol yalniz near/detail > 0 iken; ayni esik; ayrinti px/texel ile kapili', () => {
    const blok = src.slice(src.indexOf('const cloudFrag'), src.indexOf('const atmoVert'));
    expect(blok).toContain('if (uCloudNear > 0.0 || uCloudDetail > 0.0) {');
    expect(blok).toContain('smoothstep(2.0, 4.0, uCloudTexel / fw)');
    expect(blok).toContain('a = pow(smoothstep(${T.ngClLo}, ${T.ngClHi}, td), ${T.clGamma});');
    expect(blok).toContain('${T.ngCloud} * (0.6 + 0.4 * a)'); // renk formulu ayni
  });

  it('bulut dokusu anizotropisi donanim sinirindan', () => {
    expect(src).toContain('cloudT.anisotropy = Math.max(1, renderer.capabilities.getMaxAnisotropy?.() || 1);');
  });
});
