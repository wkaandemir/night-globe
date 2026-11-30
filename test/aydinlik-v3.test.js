// Aydinlik v3 sozlesmesi: varsayilan ve gece yuzu biraz aydinlatildi.
// Disk medyan luma (700 px, SwiftShader): varsayilan 8,7 -> 15,9; gece 9,0 -> 15,7. Gunduz (dBlend 1) birebir ayni.
// Degerler koddan turetilmez, sozlesmedeki secimlerdir. T tablosu disa acik degil: createEarth.js kaynagi okunur.
// 11-29: gunduz/varsayilan yolu kaldirildi (tek gece gorunumu); shader'da okunmayan olu T sabitleri (nightFloor, nightTex, nightTint,
//   moonLand/Sea/Def, hil*, day*, cl gunduz grubu ...) silindi, onlari pinleyen testler de.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const oku = (yol) => readFileSync(fileURLToPath(new URL(yol, import.meta.url)), 'utf8');
const src = oku('../src/createEarth.js');
const dots = oku('../src/dots.js');

function sabit(ad) {
  const m = src.match(new RegExp(`^\\s*${ad}:\\s*'([^']+)'`, 'm'));
  expect(m, `${ad} T tablosunda bulunamadi`).not.toBeNull();
  return m[1];
}
// T tablosunun bir satirinda birden cok anahtar olabilir (hilLo, hilHi, hilA).
function sabitAny(ad) {
  const m = src.match(new RegExp(`\\b${ad}:\\s*'([^']+)'`));
  expect(m, `${ad} T tablosunda bulunamadi`).not.toBeNull();
  return m[1];
}
const satir = (parca) => {
  const i = src.indexOf(parca);
  expect(i, `shader satiri bulunamadi: ${parca}`).toBeGreaterThan(-1);
  return src.slice(i, src.indexOf('\n', i));
};

describe('aydinlik v3: onizleme mekanizmasi yok', () => {
  it('onizleme mekanizmasi kalmadi: ?v= okuma ve varyant tablosu yok', () => {
    expect(src).not.toMatch(/URLSearchParams/);
    expect(src).not.toMatch(/location\.search/);
    expect(src).not.toMatch(/ONIZLEME/);
    expect(src).not.toMatch(/Object\.assign\(T,/);
  });
});

describe('tek gece gorunumu: gunduz yolu kaldirildi (shader ifadeleri)', () => {
  it('dunya shader: kara/okyanus dogrudan gece formulunden (ngLand kabartma, ngSea, oc maskesi)', () => {
    expect(src).toContain('vec3 col = mix(${T.ngLand} * (1.0 - ${T.ngLandK} + ${T.ngLandK} * clamp(pow(lum / 0.25, 0.6), 0.0, 2.2)), ${T.ngSea}, oc);');
  });
  it('isik modu ve gunduz terimleri hicbir shader da yok', () => {
    for (const k of ['uLightMode', 'dBlend', 'nKeep', 'dayAmt', 'dayCol', 'nightCol', 'moonCol']) {
      expect(src, k).not.toContain(k);
      expect(dots, k).not.toContain(k);
    }
    expect(src).not.toMatch(/uniform vec3 tint/);
  });
  it('bulut shader: gece rengi ngCloud x (0.6 + 0.4a), opaklik a x clMax x ngCloudA', () => {
    expect(src).toContain('vec3 col = ${T.ngCloud} * (0.6 + 0.4 * a);');
    // keep = yakin zoom opaklik sonumu (zoom <= 1.3'te 1.0, uzak gorunum aynen).
    expect(src).toContain('float ac = a * ${T.clMax} * ${T.ngCloudA} * mix(1.0, ${T.ngCloudNearA}, uCloudNear) * keep;');
  });
});

describe('aydinlik v3: degismeyenler', () => {
  it('limb / rim terimleri ve pozlama degismedi', () => {
    expect(src).toContain('vec3 rimC = mix(rimCool * 0.012, rimWarm * 0.4, w);');
    expect(src).toContain('rimNight: \'0.25\'');
    expect(src).toMatch(/toneMappingExposure\s*=\s*1(\.0)?\b/);
  });
  it('isik noktalari (dots.js): gunduz maskesi yok, arka yuz solar', () => {
    expect(dots).toContain('* smoothstep(0.0, 0.2, dot(N, normalize(V)))');
    expect(dots).not.toContain('lightDir');
  });
});
