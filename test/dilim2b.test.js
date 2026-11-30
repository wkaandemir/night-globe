// Dilim 2b: geoScale, bulut varyanti, kadraj. Beklenen degerler elle hesap ya da hedef (8)
// goruntusunden olculen piksel; kaynak her testin yaninda.
import { describe, it, expect } from 'vitest';
import {
  resolveConfig, geoRemap, centerRotation, applyRotation, latLonToVec3,
  projectToNdc, cameraDistanceForZoom,
} from '../src/math.js';

const close = (v, e, p = 5) => {
  expect(v.x).toBeCloseTo(e.x, p);
  expect(v.y).toBeCloseTo(e.y, p);
  expect(v.z).toBeCloseTo(e.z, p);
};
const C = { x: 0, y: 0, z: 1 };

describe('geoScale (resolveConfig)', () => {
  it('varsayilan 1, verilen deger korunur', () => {
    expect(resolveConfig().geoScale).toBe(1);
    expect(resolveConfig({ geoScale: 0.6 }).geoScale).toBe(0.6);
  });
  it('sinirlar [0.4, 1.5] dahil; disi ve sayi olmayan HATA', () => {
    expect(resolveConfig({ geoScale: 0.4 }).geoScale).toBe(0.4);
    expect(resolveConfig({ geoScale: 1.5 }).geoScale).toBe(1.5);
    expect(() => resolveConfig({ geoScale: 0.39 })).toThrow(RangeError);
    expect(() => resolveConfig({ geoScale: 1.51 })).toThrow(RangeError);
    expect(() => resolveConfig({ geoScale: NaN })).toThrow(TypeError);
    expect(() => resolveConfig({ geoScale: '0.6' })).toThrow(TypeError);
  });
});

describe('geoRemap(n, c, k): c etrafinda aci olcegi', () => {
  it('k = 1 kimlik', () => {
    const n = { x: 0.48, y: -0.6, z: 0.64 }; // birim: 0.2304 + 0.36 + 0.4096 = 1
    close(geoRemap(n, C, 1), n);
  });
  it('merkez noktasi sabit kalir', () => close(geoRemap(C, C, 0.6), C));
  it('30 derece, k 0.6 -> 50 derece (elle: sin50 = 0.766044, cos50 = 0.642788)', () => {
    close(geoRemap({ x: 0.5, y: 0, z: Math.sqrt(3) / 2 }, C, 0.6), { x: 0.766044, y: 0, z: 0.642788 });
  });
  it('azimut korunur: 20 derece +Y, k 0.5 -> 40 derece (sin40 = 0.642788, cos40 = 0.766044)', () => {
    const t = (20 * Math.PI) / 180;
    close(geoRemap({ x: 0, y: Math.sin(t), z: Math.cos(t) }, C, 0.5), { x: 0, y: 0.642788, z: 0.766044 });
  });
  it('k ve 1/k birbirinin tersi', () => {
    const n = { x: 0.48, y: -0.6, z: 0.64 };
    close(geoRemap(geoRemap(n, C, 0.6), C, 1 / 0.6), n);
  });
});

describe('demo kadraji (lat -4, lon 52, tilt -8, geoScale 0.6) hedef (8) isaretlerine yakin', () => {
  // Hedef pikselleri: (8).png 1672x941 uzerinde elle isaretlendi (scripts/kadraj_fit.py MARKS, +-10 px).
  const W = 1672, H = 941, CX = 0.9306 * W, CY = 1.2893 * H;
  const d = cameraDistanceForZoom(1.0627 * 2, 30);
  const R = centerRotation(-4, 52, -8);
  // Cografi nokta -> ekran: geoRemap(g, c, 1/k) (shader'in tersi; ters ozellik yukarida test edildi).
  const px = (lat, lon) => {
    const s = geoRemap(applyRotation(R, latLonToVec3(lat, lon)), C, 1 / 0.6);
    const p = projectToNdc(s, d, 30);
    return { x: CX + (p.x * H) / 2, y: CY - (p.y * H) / 2 };
  };
  const marks = [
    ['Cebelitarik', 36.14, -5.35, 1015, 518],
    ['Istanbul', 41.0, 29.0, 1330, 460],
    ['Kahire', 30.05, 31.25, 1345, 595],
    ['Bagdat', 33.3, 44.4, 1535, 595],
  ];
  for (const [ad, lat, lon, tx, ty] of marks) {
    it(`${ad} hedef pikselin 45 px icinde`, () => {
      const p = px(lat, lon);
      expect(Math.hypot(p.x - tx, p.y - ty)).toBeLessThan(45);
    });
  }
  it('Akdeniz kadrajin sag-ortasinda (x 0.55W-0.95W, y 0.4H-0.7H): Sicilya, Atina', () => {
    for (const [lat, lon] of [[37.6, 14.0], [37.98, 23.7]]) {
      const p = px(lat, lon);
      expect(p.x / W).toBeGreaterThan(0.55);
      expect(p.x / W).toBeLessThan(0.95);
      expect(p.y / H).toBeGreaterThan(0.4);
      expect(p.y / H).toBeLessThan(0.7);
    }
  });
});
