// Dilim 2 testleri. Bu dosya koddan ONCE yazildi (ayri tur).
// Beklenen degerler koddan turetilmedi: kaynak her testin yaninda.

import { describe, it, expect } from 'vitest';
import { resolveConfig, nightTextureVariant, centerRotation } from '../src/math.js';

describe('resolveConfig: sifir gecerli bir degerdir (|| degil ??)', () => {
  it('tilt 0 -> 0 (varsayilan 5 DEGIL)', () => {
    // Kaynak: sozlesme. Gelistirici 0 yazarsa egim yok demektir; varsayilan 5'e dusmemeli.
    expect(resolveConfig({ tilt: 0 }).tilt).toBe(0);
  });
  it('light.elevation 0 ve offset.x 0 korunur', () => {
    const c = resolveConfig({ light: { elevation: 0 }, offset: { x: 0, y: 0.2 } });
    expect(c.light.elevation).toBe(0);
    expect(c.offset.x).toBe(0);
  });
});

describe('resolveConfig: sonsuz deger hata (Number.isFinite)', () => {
  // Kaynak: karar. Infinity bir sayi tipi ama gecerli bir aci / olcek degil;
  // lon=Infinity sarma sonrasi NaN uretir (Infinity % 360 = NaN, ECMAScript 13.7.3).
  it('tilt Infinity -> TypeError', () => {
    expect(() => resolveConfig({ tilt: Infinity })).toThrow(TypeError);
  });
  it('center.lon -Infinity -> TypeError', () => {
    expect(() => resolveConfig({ center: { lat: 0, lon: -Infinity } })).toThrow(TypeError);
  });
  it('zoom Infinity -> TypeError', () => {
    expect(() => resolveConfig({ zoom: Infinity })).toThrow(TypeError);
  });
  it('light.azimuth Infinity -> TypeError', () => {
    expect(() => resolveConfig({ light: { azimuth: Infinity } })).toThrow(TypeError);
  });
});

describe('DUZELT tur 1: sinir, katman ve varsayilan tilt', () => {
  it('lat -90 (guney kutbu) gecerli, hata yok', () => {
    // Kaynak: enlem tanimi [-90, 90] kapali aralik; -90 Guney Kutbu.
    expect(resolveConfig({ center: { lat: -90, lon: 0 } }).center.lat).toBe(-90);
  });
  it('katmanlar tek tek kapatilir: stars/cities false', () => {
    // Kaynak: sozlesme; verilen false aynen korunur, verilmeyen varsayilan (true) kalir.
    expect(resolveConfig({ layers: { stars: false, cities: false } }).layers)
      .toEqual({ stars: false, clouds: true, cities: false, bloom: true, haze: true, glints: true, daylight: false });
    expect(resolveConfig({ layers: { clouds: false } }).layers)
      .toEqual({ stars: true, clouds: false, cities: false, bloom: true, haze: true, glints: true, daylight: false }); // cities varsayilan KAPALI (11-27)
    expect(resolveConfig({ layers: { cities: true } }).layers.cities).toBe(true);
  });
  it('centerRotation(0, 90) tiltsiz = Ry(-90): [0,0,-1, 0,1,0, 1,0,0]', () => {
    // Elle: Rx(0)=I; Ry(a) = [cos a,0,sin a; 0,1,0; -sin a,0,cos a], a=-90 -> cos 0, sin -1.
    // Tilt verilmezse 0 olmali; 1 derece olsaydi R[1] = -sin(1) = -0.0175 olurdu.
    const R = centerRotation(0, 90);
    const want = [0, 0, -1, 0, 1, 0, 1, 0, 0];
    R.forEach((v, i) => expect(v).toBeCloseTo(want[i], 6));
  });
});

describe('nightTextureVariant(kapGenisligiPx, maxTextureSize): 8k ya da 2k', () => {
  // Kaynak: sartname karari "doku 4K/2K, mobil 2K" + bu dilimin karari:
  // 8k yalniz GPU 8192 px dokuyu destekliyorsa (WebGL MAX_TEXTURE_SIZE >= 8192)
  // VE kap genisligi >= 768 CSS px ise (768 = yaygin tablet/mobil kesim noktasi). Aksi 2k.
  it('masaustu 1672 px, max 16384 -> 8k', () => {
    expect(nightTextureVariant(1672, 16384)).toBe('8k');
  });
  it('sinir: 768 px, max 8192 -> 8k (iki esik de dahil)', () => {
    expect(nightTextureVariant(768, 8192)).toBe('8k');
  });
  it('sinir: 767 px, max 8192 -> 2k', () => {
    expect(nightTextureVariant(767, 8192)).toBe('2k');
  });
  it('sinir: 1280 px, max 8191 -> 2k', () => {
    expect(nightTextureVariant(1280, 8191)).toBe('2k');
  });
  it('mobil 390 px, max 16384 -> 2k', () => {
    expect(nightTextureVariant(390, 16384)).toBe('2k');
  });
  it('bilinmeyen deger (NaN / undefined) -> guvenli 2k', () => {
    expect(nightTextureVariant(NaN, 16384)).toBe('2k');
    expect(nightTextureVariant(1280, undefined)).toBe('2k');
  });
});
