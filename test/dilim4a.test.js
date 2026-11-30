// Dilim 4a: serbest gezinme (saf matematik). TEST ONCE yazildi; kod turu bu dosyayi degistirmez.
// Beklenen degerler elle hesaplandi (her testin yaninda kaynak/hesap yazili); kodun kendisinden turetilmedi.
// Koordinat sozlesmesi math.js ile ayni: (x,y,z) = (cos(lat) sin(lon), sin(lat), cos(lat) cos(lon)).

import { describe, it, expect } from 'vitest';
import {
  FREE_PITCH_LIMIT, resolveNav, clampZoom, clampLat, panSens, panView, wheelDeltaPx, wheelZoom, pinchZoom,
  easeInOut, lonDelta, flyView, resolveView, raySphere, pickLatLon, isDoubleTap,
} from '../src/navigation.js';
import { centerRotation } from '../src/math.js';

const close = (a, b, eps = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe('resolveNav (config.drag.mode, config.zoomRange)', () => {
  it('varsayilan: mode free, zoomRange [0.5, 4.5] (tavan 4 -> 8 -> 4.5; zoom 8 de yer taninmiyordu)', () => {
    expect(resolveNav({})).toEqual({ mode: 'free', zoomRange: [0.5, 4.5] });
    expect(resolveNav()).toEqual({ mode: 'free', zoomRange: [0.5, 4.5] });
    expect(resolveNav({ drag: true })).toEqual({ mode: 'free', zoomRange: [0.5, 4.5] });
    expect(resolveNav({ drag: false }).mode).toBe('free');
    expect(FREE_PITCH_LIMIT).toBe(85);
  });
  it("mode 'return' ve ozel zoomRange", () => {
    expect(resolveNav({ drag: { mode: 'return' }, zoomRange: [1, 2] })).toEqual({ mode: 'return', zoomRange: [1, 2] });
    expect(resolveNav({ drag: { mode: 'free', sensitivity: 0.5 } }).mode).toBe('free');
    expect(resolveNav({ zoomRange: [2, 2] }).zoomRange).toEqual([2, 2]);
  });
  it('gecersiz: tip -> TypeError, aralik -> RangeError', () => {
    expect(() => resolveNav({ drag: { mode: 5 } })).toThrow(TypeError);
    expect(() => resolveNav({ drag: { mode: 'orbit' } })).toThrow(RangeError);
    expect(() => resolveNav({ zoomRange: 3 })).toThrow(TypeError);
    expect(() => resolveNav({ zoomRange: [1] })).toThrow(TypeError);
    expect(() => resolveNav({ zoomRange: [1, NaN] })).toThrow(TypeError);
    expect(() => resolveNav({ zoomRange: [1, Infinity] })).toThrow(TypeError);
    expect(() => resolveNav({ zoomRange: [0, 2] })).toThrow(RangeError);
    expect(() => resolveNav({ zoomRange: [-1, 2] })).toThrow(RangeError);
    expect(() => resolveNav({ zoomRange: [3, 2] })).toThrow(RangeError);
  });
});

describe('kiskaclar', () => {
  it('clampZoom: aralik disi sinira, icindeki degismez', () => {
    expect(clampZoom(0.1, [0.5, 4])).toBe(0.5);
    expect(clampZoom(9, [0.5, 4])).toBe(4);
    expect(clampZoom(2, [0.5, 4])).toBe(2);
    expect(clampZoom(0.5, [0.5, 4])).toBe(0.5);
    expect(clampZoom(4, [0.5, 4])).toBe(4);
  });
  it('clampLat: +-85 (kabul olcutu 1: pitch +-85)', () => {
    expect(clampLat(90)).toBe(85);
    expect(clampLat(-90)).toBe(-85);
    expect(clampLat(85)).toBe(85);
    expect(clampLat(-12.5)).toBe(-12.5);
  });
  it('wheelDeltaPx: piksel x1, satir x16, sayfa x400', () => {
    // WheelEvent.deltaMode: 0 piksel, 1 satir (tarayicilarda ~16 px), 2 sayfa. Sayfa icin 400 px secildi (karar).
    expect(wheelDeltaPx(100, 0)).toBe(100);
    expect(wheelDeltaPx(3, 1)).toBe(48);
    expect(wheelDeltaPx(-1, 2)).toBe(-400);
  });
});

describe('panView: surukle -> yeni gorunum (poz sureklilik, kiskac, sarma)', () => {
  const v0 = { lat: 0, lon: 40, zoom: 1 };
  it('saga 100 px, sens 0.25: yuzey saga -> lon 40 - 25 = 15; enlem ve zoom ayni', () => {
    // 100 * 0.25 = 25 derece; yuzey saga kayinca merkezde daha bati noktasi: lon azalir.
    expect(panView(v0, 100, 0, 0.25, 0)).toEqual({ lat: 0, lon: 15, zoom: 1 });
  });
  it('asagi 40 px: yuzey asagi -> kuzey gorunur, lat 0 + 10', () => {
    expect(panView(v0, 0, 40, 0.25, 0)).toEqual({ lat: 10, lon: 40, zoom: 1 });
  });
  it('sureklilik: iki adim = tek buyuk adim (ekvator, tilt 0)', () => {
    const a = panView(panView(v0, 40, 0, 0.25, 0), 60, 0, 0.25, 0);
    const b = panView(v0, 100, 0, 0.25, 0);
    close(a.lon, b.lon);
    close(a.lat, b.lat);
  });
  it('sifir hareket: gorunum ayni (birakinca poz kalir, kendiliginden donmez)', () => {
    expect(panView({ lat: 33, lon: -120, zoom: 2.5 }, 0, 0, 0.25, 7)).toEqual({ lat: 33, lon: -120, zoom: 2.5 });
  });
  it('pitch kiskaci: lat 80, +100 px (=+25) -> 85; lat -80, -100 px -> -85 (kabul olcutu 1)', () => {
    expect(panView({ lat: 80, lon: 0, zoom: 1 }, 0, 100, 0.25, 0).lat).toBe(85);
    expect(panView({ lat: -80, lon: 0, zoom: 1 }, 0, -100, 0.25, 0).lat).toBe(-85);
    expect(panView({ lat: 0, lon: 0, zoom: 1 }, 0, 100000, 0.25, 0).lat).toBe(85);
  });
  it('yaw sarma: lon 170, sola 100 px (yuzey sola -> lon +25) = 195 -> -165; sinirsiz donus', () => {
    expect(panView({ lat: 0, lon: 170, zoom: 1 }, -100, 0, 0.25, 0).lon).toBe(-165);
    // tam tur: 1440 px * 0.25 = 360 -> ayni boylam
    close(panView({ lat: 0, lon: 40, zoom: 1 }, 1440, 0, 0.25, 0).lon, 40, 1e-9);
    // sag 3 tam tur + 25: lon 40 - 1105*... = 40 - 1100*... hesap: 4420 px * 0.25 = 1105; 40 - 1105 = -1065; -1065 + 1080 = 15
    close(panView({ lat: 0, lon: 40, zoom: 1 }, 4420, 0, 0.25, 0).lon, 15, 1e-9);
  });
  it('yuksek enlemde boylam hizlanir: lat 60, 40 px saga -> dlon = 10 / cos60 = 20 -> lon 20', () => {
    // Merkezde ekran-yatay hareketin a acisi, boylamda a / cos(lat) acisina denk gelir. cos(60) = 0.5.
    const r = panView({ lat: 60, lon: 40, zoom: 1 }, 40, 0, 0.25, 0);
    close(r.lon, 20, 1e-9);
    expect(r.lat).toBe(60);
  });
  it('tilt 90: yatay surukleme enlemi degistirir (Rz(90) kuzeyi sola cevirir; yuzey saga = guneye kayma, lat +25)', () => {
    // g = Rz(-tilt)(sx, sy) = (cos t sx + sin t sy, -sin t sx + cos t sy); t=90, sx=100, sy=0 -> g=(0,-100);
    // lat = lat - g.y * sens = 0 + 25; lon degismez.
    const r = panView({ lat: 0, lon: 40, zoom: 1 }, 100, 0, 0.25, 90);
    close(r.lat, 25, 1e-9);
    close(r.lon, 40, 1e-9);
  });
  it('tilt 5 yatay surukleme: lon cosine, lat ince sapma (elle: sx=100 -> g=(99.6195, -8.7156); *0.25)', () => {
    // cos5 = 0.9961947, sin5 = 0.0871557. g.x = 99.61947, g.y = -8.71557. lon = 40 - 24.90487 = 15.09513; lat = 0 + 2.178892.
    const r = panView({ lat: 0, lon: 40, zoom: 1 }, 100, 0, 0.25, 5);
    close(r.lon, 15.09513, 1e-4);
    close(r.lat, 2.178892, 1e-4);
  });
  it('panSens: yakinlasinca yavaslar (sens * refZoom / zoom)', () => {
    // sens 0.25, ref 0.8: zoom 4 -> 0.25 * 0.8 / 4 = 0.05; zoom 0.5 -> 0.4; zoom = ref -> 0.25
    close(panSens(0.25, 0.8, 4), 0.05);
    close(panSens(0.25, 0.8, 0.5), 0.4);
    close(panSens(0.25, 0.8, 0.8), 0.25);
  });
});

describe('zoom: tekerlek, pinch, kiskac (kabul olcutu 2)', () => {
  const R = [0.5, 4];
  it('wheelZoom: deltaY -100 (yukari) -> zoom * e^0.2; +100 -> e^-0.2', () => {
    // Katsayi 0.002 / px: exp(0.002 * 100) = e^0.2 = 1.2214027582; e^-0.2 = 0.8187307531.
    close(wheelZoom(1, -100, R), 1.2214027582, 1e-8);
    close(wheelZoom(1, 100, R), 0.8187307531, 1e-8);
    expect(wheelZoom(1, 0, R)).toBe(1);
  });
  it('wheelZoom: ctrl (trackpad pinch) katsayi 0.01: deltaY -10 -> e^0.1 = 1.1051709181', () => {
    close(wheelZoom(1, -10, R, true), 1.1051709181, 1e-8);
  });
  it('wheelZoom kiskaci: ust 4, alt 0.5', () => {
    expect(wheelZoom(3.9, -500, R)).toBe(4);
    expect(wheelZoom(0.6, 500, R)).toBe(0.5);
  });
  it('pinchZoom: parmak mesafesi 100 -> 150 px: zoom * 1.5; kiskac; gecersiz mesafe zoomu korur', () => {
    expect(pinchZoom(1, 100, 150, R)).toBe(1.5);
    expect(pinchZoom(2, 100, 50, R)).toBe(1);
    expect(pinchZoom(3, 10, 1000, R)).toBe(4);
    expect(pinchZoom(1, 100, 1, R)).toBe(0.5);
    expect(pinchZoom(2, 0, 100, R)).toBe(2);
    expect(pinchZoom(2, 100, 0, R)).toBe(2);
  });
});

describe('flyTo matematigi (kabul olcutu 3)', () => {
  it('easeInOut (kubik): 0, .25, .5, .75, 1 -> 0, 0.0625, 0.5, 0.9375, 1', () => {
    // t < .5: 4 t^3 -> 4 * 0.015625 = 0.0625; t >= .5: 1 - (-2t + 2)^3 / 2 -> 1 - 0.5^3 / 2 = 0.9375
    expect(easeInOut(0)).toBe(0);
    expect(easeInOut(0.25)).toBe(0.0625);
    expect(easeInOut(0.5)).toBe(0.5);
    expect(easeInOut(0.75)).toBe(0.9375);
    expect(easeInOut(1)).toBe(1);
    expect(easeInOut(-3)).toBe(0);
    expect(easeInOut(7)).toBe(1);
  });
  it('lonDelta: en kisa yol, (-180, 180]', () => {
    expect(lonDelta(170, -170)).toBe(20); // -340 -> +20
    expect(lonDelta(-170, 170)).toBe(-20);
    expect(lonDelta(10, 50)).toBe(40);
    expect(lonDelta(0, 180)).toBe(180);
    expect(lonDelta(40, 40)).toBe(0);
  });
  it('flyView: 170 -> -170 boylam 180 uzerinden kisa yol (t=.5 -> 180), uc noktalar tam', () => {
    const a = { lat: 0, lon: 170, zoom: 1 }, b = { lat: 0, lon: -170, zoom: 1 };
    expect(flyView(a, b, 0)).toEqual(a);
    expect(flyView(a, b, 1)).toEqual(b);
    expect(flyView(a, b, 0.5).lon).toBe(180); // 170 + 20 * 0.5 = 180
    // t=.25 -> e = .0625 -> 170 + 1.25 = 171.25 (uzun yol -170 -> +... olsaydi 170 - 340 * .0625 = 148.75)
    close(flyView(a, b, 0.25).lon, 171.25, 1e-9);
  });
  it('flyView: lat dogrusal, zoom geometrik (t=.5: lat 10->50 = 30; zoom 1->4 = 2; t=.25: lat 12.5, zoom 2^0.125)', () => {
    const a = { lat: 10, lon: 0, zoom: 1 }, b = { lat: 50, lon: 0, zoom: 4 };
    const m = flyView(a, b, 0.5);
    close(m.lat, 30, 1e-9);
    close(m.zoom, 2, 1e-9);
    const q = flyView(a, b, 0.25);
    close(q.lat, 12.5, 1e-9); // 10 + 40 * 0.0625
    close(q.zoom, 1.0905077327, 1e-8); // 4^0.0625 = 2^0.125
  });
  it('flyView: dogu yonune normal yol (10 -> 50, t=.5 -> 30)', () => {
    close(flyView({ lat: 0, lon: 10, zoom: 1 }, { lat: 0, lon: 50, zoom: 1 }, 0.5).lon, 30, 1e-9);
  });
  it('resolveView: eksik alan mevcuttan, lat +-85, lon sarilir, zoom kiskaci, gecersiz -> TypeError', () => {
    const cur = { lat: 10, lon: 20, zoom: 1.5 };
    const R = [0.5, 4];
    expect(resolveView({}, cur, R)).toEqual(cur);
    expect(resolveView({ lat: 90, lon: 190, zoom: 9 }, cur, R)).toEqual({ lat: 85, lon: -170, zoom: 4 });
    expect(resolveView({ zoom: 0.1 }, cur, R)).toEqual({ lat: 10, lon: 20, zoom: 0.5 });
    expect(() => resolveView({ lat: NaN }, cur, R)).toThrow(TypeError);
    expect(() => resolveView({ lon: 'x' }, cur, R)).toThrow(TypeError);
    expect(() => resolveView({ zoom: Infinity }, cur, R)).toThrow(TypeError);
    expect(() => resolveView(null, cur, R)).toThrow(TypeError);
  });
});

describe('isin-kure kesisimi ve yuzey secimi (cift tik)', () => {
  const O = { x: 0, y: 0, z: 3 };
  it('raySphere: (0,0,3) -> -Z: t = 2 (yuzey z=1)', () => {
    close(raySphere(O, { x: 0, y: 0, z: -1 }), 2, 1e-12);
  });
  it('raySphere: yukseklik 0.6 -> vurus z = sqrt(1 - 0.36) = 0.8, t = 3 - 0.8 = 2.2', () => {
    close(raySphere({ x: 0, y: 0.6, z: 3 }, { x: 0, y: 0, z: -1 }), 2.2, 1e-12);
  });
  it('raySphere: kure disi (y = 1.2) -> null; kurenin arkasina bakan isin -> null', () => {
    expect(raySphere({ x: 0, y: 1.2, z: 3 }, { x: 0, y: 0, z: -1 })).toBeNull();
    expect(raySphere(O, { x: 0, y: 1, z: 0 })).toBeNull();
    expect(raySphere(O, { x: 0, y: 0, z: 1 })).toBeNull();
  });
  it('pickLatLon: merkez isini = gorunumun merkezi (M = centerRotation(10, 30, tilt 5)) -> (10, 30)', () => {
    // centerRotation(lat, lon, tilt) (lat, lon) noktasini +Z'ye getirir: merkez isin tam o noktayi vurur.
    const M = centerRotation(10, 30, 5);
    const r = pickLatLon(O, { x: 0, y: 0, z: -1 }, M);
    close(r.lat, 10, 1e-9);
    close(r.lon, 30, 1e-9);
  });
  it('pickLatLon: M = I, vurus (0, 0.6, 0.8): lat = asin(0.6) = 36.8698976, lon 0', () => {
    const d = { x: 0, y: 0.6, z: 0.8 - 3 };
    const l = Math.hypot(d.x, d.y, d.z);
    const r = pickLatLon(O, { x: d.x / l, y: d.y / l, z: d.z / l }, [1, 0, 0, 0, 1, 0, 0, 0, 1]);
    close(r.lat, 36.8698976, 1e-6);
    close(r.lon, 0, 1e-9);
  });
  it('pickLatLon: M = rotY(90) (dunya +Z noktasi kure cercevesinde (-1,0,0)) -> lat 0, lon -90', () => {
    // rotY(90) = [c 0 s; 0 1 0; -s 0 c], c = 0, s = 1. M^T (0,0,1) = (-1, 0, 0): lon = atan2(-1, 0) = -90.
    const r = pickLatLon(O, { x: 0, y: 0, z: -1 }, [0, 0, 1, 0, 1, 0, -1, 0, 0]);
    close(r.lat, 0, 1e-9);
    close(r.lon, -90, 1e-9);
  });
  it('pickLatLon: kure disi -> null', () => {
    expect(pickLatLon({ x: 0, y: 1.2, z: 3 }, { x: 0, y: 0, z: -1 }, [1, 0, 0, 0, 1, 0, 0, 0, 1])).toBeNull();
  });
  it('isDoubleTap: <= 350 ms ve <= 24 px', () => {
    const a = { t: 1000, x: 100, y: 100 };
    expect(isDoubleTap(a, { t: 1300, x: 110, y: 100 })).toBe(true);
    expect(isDoubleTap(a, { t: 1350, x: 100, y: 100 })).toBe(true);
    expect(isDoubleTap(a, { t: 1351, x: 100, y: 100 })).toBe(false);
    expect(isDoubleTap(a, { t: 1100, x: 124, y: 100 })).toBe(true); // tam 24 px
    expect(isDoubleTap(a, { t: 1100, x: 125, y: 100 })).toBe(false);
    expect(isDoubleTap(a, { t: 1100, x: 118, y: 118 })).toBe(false); // 25.46 px
    expect(isDoubleTap(null, a)).toBe(false);
  });
});
