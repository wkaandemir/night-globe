// Dilim 3: surukleme, isaretci (saf matematik). Beklenen degerler elle hesaplandi
// (yorumda kaynak); koddan turetilmez.

import { describe, it, expect } from 'vitest';
import {
  resolveDrag, easeOutCubic, wrapDeg, returnPose, dragStep, dragMatrix, DRAG_DEFAULTS,
} from '../src/interaction.js';
import {
  occludedBySphere, geoDisplayDir, validateMarker,
} from '../src/overlayMath.js';
import { createEarth } from '../src/createEarth.js';

const close = (a, b, eps = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(eps);
const vclose = (v, w, eps = 1e-9) => { close(v.x, w.x, eps); close(v.y, w.y, eps); close(v.z, w.z, eps); };
const D2R = Math.PI / 180;

describe('drag config', () => {
  it('varsayilan (literal)', () => {
    expect(resolveDrag()).toEqual({ enabled: true, sensitivity: 0.25, returnMs: 900 });
    expect(resolveDrag({})).toEqual({ enabled: true, sensitivity: 0.25, returnMs: 900 });
    expect(DRAG_DEFAULTS).toEqual({ enabled: true, sensitivity: 0.25, returnMs: 900 });
  });
  it('kisaltma: false -> kapali, true -> varsayilan', () => {
    expect(resolveDrag(false)).toEqual({ enabled: false, sensitivity: 0.25, returnMs: 900 });
    expect(resolveDrag(true)).toEqual({ enabled: true, sensitivity: 0.25, returnMs: 900 });
  });
  it('kismi alan birlesir', () => {
    expect(resolveDrag({ returnMs: 0 })).toEqual({ enabled: true, sensitivity: 0.25, returnMs: 0 });
    expect(resolveDrag({ sensitivity: 1, enabled: false })).toEqual({ enabled: false, sensitivity: 1, returnMs: 900 });
  });
  it('undefined ve NaN alan varsayilana duser (denetci tur 2 cilasi; eski: NaN TypeError)', () => {
    expect(resolveDrag({ sensitivity: undefined })).toEqual({ enabled: true, sensitivity: 0.25, returnMs: 900 });
    expect(resolveDrag({ sensitivity: NaN, returnMs: NaN, enabled: undefined })).toEqual({ enabled: true, sensitivity: 0.25, returnMs: 900 });
    expect(resolveDrag({ sensitivity: NaN, returnMs: 10 })).toEqual({ enabled: true, sensitivity: 0.25, returnMs: 10 });
    expect(Object.keys(resolveDrag({ extra: 1, sensitivity: 2 }))).toEqual(['enabled', 'sensitivity', 'returnMs']);
  });
  it('gecersiz deger hata', () => {
    expect(() => resolveDrag({ sensitivity: 0 })).toThrow(RangeError);
    expect(() => resolveDrag({ sensitivity: -1 })).toThrow(RangeError);
    expect(() => resolveDrag({ sensitivity: '0.5' })).toThrow(TypeError);
    expect(() => resolveDrag({ returnMs: -1 })).toThrow(RangeError);
    expect(() => resolveDrag({ sensitivity: 2, returnMs: -1 })).toThrow(RangeError);
    expect(() => resolveDrag({ sensitivity: 0, returnMs: 5 })).toThrow(RangeError);
    expect(() => resolveDrag({ returnMs: Infinity })).toThrow(TypeError);
    expect(() => resolveDrag({ enabled: 'evet' })).toThrow(TypeError);
    expect(() => resolveDrag('x')).toThrow(TypeError);
  });
  it('createEarth gecersiz drag -> renderer oncesi hata, kaba dokunulmaz', () => {
    const calls = [];
    const el = { appendChild: (c) => calls.push(c), clientWidth: 100, clientHeight: 100 };
    expect(() => createEarth(el, { drag: { sensitivity: -2 } })).toThrow(RangeError);
    expect(calls).toHaveLength(0);
  });
});

describe('yumusak donus (easeOutCubic)', () => {
  // f(t) = 1 - (1 - t)^3
  it('uc ve ara degerler', () => {
    close(easeOutCubic(0), 0);
    close(easeOutCubic(1), 1);
    close(easeOutCubic(0.5), 0.875); // 1 - 0.125
    close(easeOutCubic(0.25), 0.578125); // 1 - 0.75^3 = 1 - 0.421875
    close(easeOutCubic(-1), 0); // kirpilir
    close(easeOutCubic(2), 1);
  });
  it('returnPose: kalan = baslangic * (1 - f(t/T))', () => {
    const p = returnPose({ yaw: 40, pitch: -16 }, 450, 900);
    close(p.yaw, 5); // 40 * 0.125
    close(p.pitch, -2); // -16 * 0.125
    expect(returnPose({ yaw: 40, pitch: -16 }, 900, 900)).toEqual({ yaw: 0, pitch: 0, done: true });
    expect(returnPose({ yaw: 40, pitch: 8 }, 0, 0)).toEqual({ yaw: 0, pitch: 0, done: true }); // returnMs 0: aninda
    expect(returnPose({ yaw: 40, pitch: 8 }, 100, 900).done).toBe(false);
  });
  it('wrapDeg (-180, 180]', () => {
    close(wrapDeg(370), 10);
    close(wrapDeg(-190), 170);
    close(wrapDeg(180), 180);
    close(wrapDeg(-180), 180);
    close(wrapDeg(725), 5);
  });
});

describe('surukleme adimi', () => {
  it('piksel * duyarlilik (derece); asagi surukleme pozitif pitch', () => {
    expect(dragStep({ yaw: 0, pitch: 0 }, 100, 40, 0.25)).toEqual({ yaw: 25, pitch: 10 });
  });
  it('pitch +-45 dereceye kirpilir, yaw kirpilmaz', () => {
    expect(dragStep({ yaw: 0, pitch: 40 }, 0, 100, 0.25)).toEqual({ yaw: 0, pitch: 45 });
    expect(dragStep({ yaw: 0, pitch: -40 }, 0, -100, 0.25)).toEqual({ yaw: 0, pitch: -45 });
    expect(dragStep({ yaw: 170, pitch: 0 }, 100, 0, 0.25)).toEqual({ yaw: 195, pitch: 0 });
  });
  it('dragMatrix: yaw 90 -> +Z noktasi +X (saga); pitch 90 -> +Z noktasi -Y (asagi)', () => {
    const ap = (M, v) => ({
      x: M[0] * v.x + M[1] * v.y + M[2] * v.z,
      y: M[3] * v.x + M[4] * v.y + M[5] * v.z,
      z: M[6] * v.x + M[7] * v.y + M[8] * v.z,
    });
    vclose(ap(dragMatrix(90, 0), { x: 0, y: 0, z: 1 }), { x: 1, y: 0, z: 0 });
    vclose(ap(dragMatrix(0, 90), { x: 0, y: 0, z: 1 }), { x: 0, y: -1, z: 0 });
    vclose(ap(dragMatrix(0, 0), { x: 0.3, y: 0.4, z: 0.5 }), { x: 0.3, y: 0.4, z: 0.5 });
    // Ry(90) = [0 0 1; 0 1 0; -1 0 0]: (1,0,0) -> (0,0,-1) (dogu kenari arkaya gider)
    vclose(ap(dragMatrix(90, 0), { x: 1, y: 0, z: 0 }), { x: 0, y: 0, z: -1 });
    // Rx(90) = [1 0 0; 0 0 -1; 0 1 0]: (0,1,0) -> (0,0,1) (kuzey kutbu one gelir)
    vclose(ap(dragMatrix(0, 90), { x: 0, y: 1, z: 0 }), { x: 0, y: 0, z: 1 });
    // yaw 30: (0,0,1) -> (sin30, 0, cos30)
    vclose(ap(dragMatrix(30, 0), { x: 0, y: 0, z: 1 }), { x: 0.5, y: 0, z: Math.sqrt(3) / 2 });
  });
});

describe('kure arkasi (gizleme)', () => {
  const C = { x: 0, y: 0, z: 5 };
  it('kure arkasi nokta gizli, onu ve yani gorunur', () => {
    expect(occludedBySphere({ x: 0, y: 0, z: -1.2 }, C)).toBe(true);
    expect(occludedBySphere({ x: 0, y: 0, z: 1.2 }, C)).toBe(false);
    // C->(1.5,0,0) dogrusunun merkeze uzakligi 7.5 / sqrt(27.25) = 1.437 > 1
    expect(occludedBySphere({ x: 1.5, y: 0, z: 0 }, C)).toBe(false);
    // C->(0.5,0,-1.5): uzaklik 2.5 / sqrt(42.5) = 0.383 < 1 ve kesisim P'den once
    expect(occludedBySphere({ x: 0.5, y: 0, z: -1.5 }, C)).toBe(true);
    // Yuzey noktasi (kameraya bakan) gizli degil
    expect(occludedBySphere({ x: 0, y: 0, z: 1 }, C)).toBe(false);
  });
});

describe('isaretci cografya yonu (geoScale ters esleme)', () => {
  it('geoScale 1: latLon yonu', () => {
    // lat 0 lon 90 -> +X; lat 90 -> +Y
    vclose(geoDisplayDir(0, 90, { x: 0, y: 0, z: 1 }, 1), { x: 1, y: 0, z: 0 });
    vclose(geoDisplayDir(90, 0, { x: 0, y: 0, z: 1 }, 1), { x: 0, y: 1, z: 0 });
  });
  it('geoScale 0.5: eksenden 40 derece cografya, ekranda 20 derece', () => {
    vclose(geoDisplayDir(0, 40, { x: 0, y: 0, z: 1 }, 0.5), { x: Math.sin(20 * D2R), y: 0, z: Math.cos(20 * D2R) });
    // eksen uzerindeki nokta yerinde kalir
    vclose(geoDisplayDir(0, 0, { x: 0, y: 0, z: 1 }, 0.5), { x: 0, y: 0, z: 1 });
  });
});

describe('isaretci dogrulama', () => {
  it('marker', () => {
    expect(validateMarker({ id: 'a', lat: 41, lon: 29 })).toEqual({ id: 'a', lat: 41, lon: 29, color: '#ffc47a', label: '' });
    expect(validateMarker({ id: 7, lat: 0, lon: 190, color: '#fff', label: 'X' })).toEqual({ id: '7', lat: 0, lon: -170, color: '#fff', label: 'X' });
    expect(() => validateMarker({ lat: 0, lon: 0 })).toThrow(TypeError);
    expect(() => validateMarker({ id: 'a', lat: 91, lon: 0 })).toThrow(RangeError);
    expect(() => validateMarker({ id: 'a', lat: 0, lon: NaN })).toThrow(TypeError);
    expect(() => validateMarker(null)).toThrow(TypeError);
  });
});
