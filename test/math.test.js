// Saf matematik testleri (WebGL yok). Bu dosya koddan ONCE yazildi.
//
// Koordinat sozlesmesi (kod bunu uygulamak zorunda):
//   - Kure birim yaricapli, merkez orijinde. Kamera +Z ekseninde, orijine bakar.
//   - Dunya cercevesi (donmeden once): lat/lon -> (x, y, z)
//       x = cos(lat) * sin(lon)
//       y = sin(lat)
//       z = cos(lat) * cos(lon)
//     Yani lat=0, lon=0 noktasi +Z'de (kameraya bakar); dogu (+lon) +X'e, kuzey +Y'ye gider.
//     Bu, three.js SphereGeometry + equirectangular dokunun standart esdegeridir
//     (Greenwich +Z'de olacak sekilde kure -90 derece dondurulmus kabul edilir).
//   - centerRotation(lat, lon, tilt): verilen (lat,lon) noktasini +Z'ye (ekran merkezine)
//     getiren donusum. Kamera bu noktaya dik bakar; noktanin izdusumu NDC (0,0) olur.
//     tilt (derece) bakis ekseni (Z) etrafinda ekran-ici donmedir; merkezi degistirmez.
//   - projectToNdc(v, distance, fovDeg): kamera (0,0,distance), -Z'ye bakar, aspect=1 perspektif.
//
// Elle hesap: tum sin/cos degerleri hesap makinesiyle 4 hane alinip yazildi, kaynak satirlarda.

import { describe, it, expect } from 'vitest';
import {
  latLonToVec3,
  centerRotation,
  applyRotation,
  projectToNdc,
  resolveConfig,
  cameraDistanceForZoom,
  lightDirection,
  viewOffset,
} from '../src/math.js';

const P = 3; // 3 ondalik hane hassasiyet

describe('latLonToVec3 (elle hesaplanan birim vektorler)', () => {
  it('0/0 -> (0, 0, 1)', () => {
    // cos0=1, sin0=0 -> x=1*0=0, y=0, z=1*1=1
    const v = latLonToVec3(0, 0);
    expect(v.x).toBeCloseTo(0, P);
    expect(v.y).toBeCloseTo(0, P);
    expect(v.z).toBeCloseTo(1, P);
  });

  it('41/29 (Istanbul) -> (0.3659, 0.6561, 0.6600)', () => {
    // Elle: cos41=0.7547, sin41=0.6561, cos29=0.8746, sin29=0.4848
    // x = 0.7547*0.4848 = 0.3659 ; y = 0.6561 ; z = 0.7547*0.8746 = 0.6601
    const v = latLonToVec3(41, 29);
    expect(v.x).toBeCloseTo(0.3659, P);
    expect(v.y).toBeCloseTo(0.6561, P);
    expect(v.z).toBeCloseTo(0.6601, P);
  });

  it('-33/151 (Sidney) -> (0.4066, -0.5446, -0.7335)', () => {
    // Elle: cos(-33)=0.8387, sin(-33)=-0.5446, cos151=-0.8746, sin151=0.4848
    // x = 0.8387*0.4848 = 0.4066 ; y = -0.5446 ; z = 0.8387*(-0.8746) = -0.7335
    const v = latLonToVec3(-33, 151);
    expect(v.x).toBeCloseTo(0.4066, P);
    expect(v.y).toBeCloseTo(-0.5446, P);
    expect(v.z).toBeCloseTo(-0.7335, P);
  });

  it('90/x kuzey kutbu -> (0, 1, 0)', () => {
    // cos90=0 -> x=z=0, sin90=1
    const v = latLonToVec3(90, 123);
    expect(v.x).toBeCloseTo(0, P);
    expect(v.y).toBeCloseTo(1, P);
    expect(v.z).toBeCloseTo(0, P);
  });
});

describe('center {lat,lon} noktasi ekran merkezine gelir (NDC 0,0)', () => {
  // Beklenen: merkez nokta donusumden sonra (0,0,1) olur ve izdusumu (0,0)'dir.
  // Kaynak: tanim geregi (kamera +Z'den orijine bakar; +Z'deki yuzey noktasi ekran merkezidir).
  const cases = [
    { name: '0/0', lat: 0, lon: 0 },
    { name: '41/29 Istanbul', lat: 41, lon: 29 },
    { name: '-33/151 Sidney', lat: -33, lon: 151 },
  ];
  for (const c of cases) {
    it(`${c.name}: donusmus vektor (0,0,1), NDC (0,0)`, () => {
      const R = centerRotation(c.lat, c.lon, 0);
      const v = applyRotation(R, latLonToVec3(c.lat, c.lon));
      expect(v.x).toBeCloseTo(0, P);
      expect(v.y).toBeCloseTo(0, P);
      expect(v.z).toBeCloseTo(1, P);
      const ndc = projectToNdc(v, 3, 45);
      expect(ndc.x).toBeCloseTo(0, P);
      expect(ndc.y).toBeCloseTo(0, P);
    });
  }

  it('tilt merkezi degistirmez (41/29, tilt=23)', () => {
    const R = centerRotation(41, 29, 23);
    const v = applyRotation(R, latLonToVec3(41, 29));
    expect(v.x).toBeCloseTo(0, P);
    expect(v.y).toBeCloseTo(0, P);
    expect(v.z).toBeCloseTo(1, P);
  });
});

describe('ayirt edici: merkez disi noktanin yeri ve isareti', () => {
  it('merkez 0/0 iken 41/29 ekranda sag-ust (x>0, y>0)', () => {
    // Merkez 0/0'da donusum birimdir; nokta (0.3659, 0.6561, 0.6601) kalir.
    // Izdusum, kamera mesafesi d=3, fov=45: f = 1/tan(22.5) = 2.4142
    //   ndc.x = f * x / (d - z) = 2.4142*0.3659/(3-0.6601) = 0.8834/2.3399 = 0.3775
    //   ndc.y = f * y / (d - z) = 2.4142*0.6561/2.3399 = 1.5840/2.3399 = 0.6769
    // Kaynak: standart perspektif izdusum, elle hesap.
    const R = centerRotation(0, 0, 0);
    const v = applyRotation(R, latLonToVec3(41, 29));
    const ndc = projectToNdc(v, 3, 45);
    expect(ndc.x).toBeCloseTo(0.3775, 2);
    expect(ndc.y).toBeCloseTo(0.6769, 2);
  });

  it('merkez 41/29 iken 0/0 noktasi ekranin sol-alt tarafinda (x<0, y<0)', () => {
    // Istanbul merkezde ise Gine Korfezi (0/0) guneybatida kalir -> ekranda sol-alt.
    // Kaynak: cografya (0/0, 41/29'un hem guneyinde hem batisinda).
    const R = centerRotation(41, 29, 0);
    const v = applyRotation(R, latLonToVec3(0, 0));
    expect(v.x).toBeLessThan(0);
    expect(v.y).toBeLessThan(0);
    expect(v.z).toBeGreaterThan(0); // hala gorunur yarim kurede
  });

  it('merkez 0/0 iken 0/90 noktasi tam sag kenarda (x=1, z=0)', () => {
    // lon=90: x=cos0*sin90=1, z=cos0*cos90=0 -> kurenin sag limbi.
    const v = applyRotation(centerRotation(0, 0, 0), latLonToVec3(0, 90));
    expect(v.x).toBeCloseTo(1, P);
    expect(v.z).toBeCloseTo(0, P);
  });

  it('tilt=90 ile merkez 0/0 iken dogudaki nokta (0/90) ekranin ustune doner', () => {
    // Saat yonunun tersine (pozitif) Z etrafinda 90 derece: (1,0,0) -> (0,1,0).
    // Kaynak: sag el kurali, Z ekseni etrafinda donme matrisi [cos -sin; sin cos].
    const v = applyRotation(centerRotation(0, 0, 90), latLonToVec3(0, 90));
    expect(v.x).toBeCloseTo(0, P);
    expect(v.y).toBeCloseTo(1, P);
  });
});

// Varsayilan sozlesme LITERAL olarak sabitlenir (koddaki DEFAULTS nesnesine karsi kiyas YOK).
// Kaynak: dilim 1 karari (center -2/40, tilt 5, zoom 0.82, light 125/-70) + dilim 1b offset (0,0).
const EXPECTED_DEFAULTS = {
  center: { lat: -2, lon: 40 },
  tilt: 5,
  zoom: 0.82,
  geoScale: 1, // dilim 2b karari: varsayilan gercek kure (olcek yok)
  offset: { x: 0, y: 0 },
  light: { azimuth: 125, elevation: -70 },
  theme: 'gold',
  layers: { stars: true, clouds: true, cities: false, bloom: true, haze: true, glints: true, daylight: false },
  // dilim 4b karari: kullanici sayisina bagli sehir isigi varsayilanlari
  users: { gainMax: 0, saturation: 1e7, radiusDeg: 2.5, boostMax: 1.0, maxPoints: 64, maxDots: 2000, dotCurve: 2, brightFraction: 0.2, seed: 1 }, // gainMax 0 + nokta alanlari
  autoRotate: { enabled: false, speed: 4, resumeMs: 2000 }, // otomatik donus: kutuphane varsayilani KAPALI
  zoomFade: true, // D3 sozlesmesi
};

describe('resolveConfig: varsayilan ve gecersiz deger', () => {
  it('bos config varsayilana duser (literal degerler)', () => {
    expect(resolveConfig()).toEqual(EXPECTED_DEFAULTS);
    expect(resolveConfig({})).toEqual(EXPECTED_DEFAULTS);
    expect(resolveConfig(null)).toEqual(EXPECTED_DEFAULTS);
  });

  it('eski config.lightMode (gecerli ya da bozuk) diger bilinmeyen anahtarlar gibi sessizce yok sayilir (11-29)', () => {
    for (const lm of [{ value: 'day' }, { value: 'noon', transitionMs: -1 }, 'night', 5, null]) {
      expect(resolveConfig({ lightMode: lm, bilinmeyenAnahtar: 1 })).toEqual(EXPECTED_DEFAULTS);
    }
    expect(resolveConfig({ lightMode: { value: 'day' } })).not.toHaveProperty('lightMode');
  });

  it('eksik alanlar varsayilandan tamamlanir (derin birlestirme)', () => {
    const c = resolveConfig({ center: { lat: 10 }, layers: { bloom: false }, offset: { y: 0.3 } });
    expect(c.center).toEqual({ lat: 10, lon: 40 });
    expect(c.layers).toEqual({ stars: true, clouds: true, cities: false, bloom: false, haze: true, glints: true, daylight: false });
    expect(c.light).toEqual({ azimuth: 125, elevation: -70 });
    expect(c.offset).toEqual({ x: 0, y: 0.3 });
    expect(c.theme).toBe('gold');
    expect(c.tilt).toBe(5);
    expect(c.zoom).toBe(0.82);
  });

  it('karar: bilinmeyen tema HATA firlatir (simdilik yalniz gold)', () => {
    expect(() => resolveConfig({ theme: 'blue' })).toThrow(RangeError);
    expect(() => resolveConfig({ theme: '' })).toThrow(RangeError);
    expect(() => resolveConfig({ theme: 'gold' })).not.toThrow();
  });

  it('karar: config nesne degilse HATA (sessiz varsayilan YOK)', () => {
    expect(() => resolveConfig('gold')).toThrow(TypeError);
    expect(() => resolveConfig(42)).toThrow(TypeError);
    expect(() => resolveConfig([1, 2])).toThrow(TypeError);
  });

  it('offset sayi olmali', () => {
    expect(() => resolveConfig({ offset: { x: 'sag' } })).toThrow(TypeError);
    expect(() => resolveConfig({ offset: { y: NaN } })).toThrow(TypeError);
  });

  it('karar: lat > 90 veya < -90 HATA firlatir (kistirma YOK)', () => {
    // Gerekce: 91 yazan gelistirici buyuk olasilikla lat/lon'u karistirmistir; sessiz kistirma
    // bu hatayi gizler. Bu nedenle RangeError.
    expect(() => resolveConfig({ center: { lat: 91, lon: 0 } })).toThrow(RangeError);
    expect(() => resolveConfig({ center: { lat: -90.5, lon: 0 } })).toThrow(RangeError);
    expect(() => resolveConfig({ center: { lat: 90, lon: 0 } })).not.toThrow();
  });

  it('karar: lon [-180,180] disina cikarsa SARILIR (hata yok): 190 -> -170, -200 -> 160', () => {
    // Gerekce: boylam dairesel; 190 dogu = 170 bati. Elle: 190-360 = -170 ; -200+360 = 160.
    expect(resolveConfig({ center: { lat: 0, lon: 190 } }).center.lon).toBeCloseTo(-170, 6);
    expect(resolveConfig({ center: { lat: 0, lon: -200 } }).center.lon).toBeCloseTo(160, 6);
    expect(resolveConfig({ center: { lat: 0, lon: 540 } }).center.lon).toBeCloseTo(180, 6);
  });

  it('sayi olmayan lat hata firlatir', () => {
    expect(() => resolveConfig({ center: { lat: 'kuzey', lon: 0 } })).toThrow(TypeError);
    expect(() => resolveConfig({ center: { lat: NaN, lon: 0 } })).toThrow(TypeError);
  });

  it('zoom <= 0 hata firlatir', () => {
    expect(() => resolveConfig({ zoom: 0 })).toThrow(RangeError);
    expect(() => resolveConfig({ zoom: -1 })).toThrow(RangeError);
  });
});

describe('cameraDistanceForZoom (elle)', () => {
  it('zoom 1, fov 30 -> 1/sin(15) = 3.8637', () => {
    // tan(a) = 1 * tan(15) -> a = 15 derece; d = 1/sin(15) = 1/0.258819 = 3.8637
    expect(cameraDistanceForZoom(1, 30)).toBeCloseTo(3.8637, 3);
  });
  it('zoom 0.5, fov 90 -> 1/sin(atan 0.5) = sqrt(5) = 2.2361', () => {
    // tan(45)=1 -> tan(a)=0.5 ; sin(a) = 0.5/sqrt(1.25) = 0.4472 ; d = 2.2361
    expect(cameraDistanceForZoom(0.5, 90)).toBeCloseTo(2.2361, 3);
  });
});

describe('lightDirection (elle, birim vektor)', () => {
  // Sozlesme: (cos el cos az, cos el sin az, sin el). az ekranda sagdan saat yonu tersine.
  it('az 0, el 0 -> (1, 0, 0) ekranin sagi', () => {
    const v = lightDirection(0, 0);
    expect([v.x, v.y, v.z].map((n) => +n.toFixed(4))).toEqual([1, 0, 0]);
  });
  it('az 90, el 0 -> (0, 1, 0) ekranin ustu', () => {
    const v = lightDirection(90, 0);
    expect(v.x).toBeCloseTo(0, P);
    expect(v.y).toBeCloseTo(1, P);
    expect(v.z).toBeCloseTo(0, P);
  });
  it('az 0, el -90 -> (0, 0, -1) kurenin tam arkasi', () => {
    const v = lightDirection(0, -90);
    expect(v.x).toBeCloseTo(0, P);
    expect(v.y).toBeCloseTo(0, P);
    expect(v.z).toBeCloseTo(-1, P);
  });
  it('az 125, el -70 -> (-0.1962, 0.2802, -0.9397)', () => {
    // cos70=0.3420, sin70=0.9397, cos125=-0.5736, sin125=0.8192
    // x=0.3420*-0.5736=-0.1962 ; y=0.3420*0.8192=0.2802 ; z=-0.9397
    const v = lightDirection(125, -70);
    expect(v.x).toBeCloseTo(-0.1962, P);
    expect(v.y).toBeCloseTo(0.2802, P);
    expect(v.z).toBeCloseTo(-0.9397, P);
  });
});

describe('viewOffset: offset {x,y} (gorunum alani orani) -> camera.setViewOffset', () => {
  // Sozlesme: offset.x > 0 kureyi saga, offset.y > 0 asagi kaydirir (CSS yonu).
  // three.js setViewOffset(fullW, fullH, x, y, w, h): pencere tam karenin (x,y)'sinden baslar;
  // tam karenin merkezi (fullW/2, fullH/2) penceredeki (fullW/2 - x, fullH/2 - y)'ye duser.
  it('offset 0 -> kaydirma yok', () => {
    expect(viewOffset(800, 600, { x: 0, y: 0 })).toEqual({ fullWidth: 800, fullHeight: 600, x: 0, y: 0, width: 800, height: 600 });
  });
  it('1000x500, offset (0.25, -0.1) -> x=-250, y=50', () => {
    // x = -0.25*1000 = -250 ; y = -(-0.1)*500 = 50
    const o = viewOffset(1000, 500, { x: 0.25, y: -0.1 });
    expect(o.x).toBeCloseTo(-250, 6);
    expect(o.y).toBeCloseTo(50, 6);
    expect([o.fullWidth, o.fullHeight, o.width, o.height]).toEqual([1000, 500, 1000, 500]);
  });
  it('hedef (8): 1672x941, offset (0.4306, 0.7893) -> kure merkezi pikselde (1556, 1213)', () => {
    // Hedef olcumu (dilim 1): disk merkezi (0.9306W, 1.2893H) = (1555.9, 1213.2).
    // x = -0.4306*1672 = -719.96 ; y = -0.7893*941 = -742.73
    // merkez = (836 + 719.96, 470.5 + 742.73) = (1555.96, 1213.23)
    const o = viewOffset(1672, 941, { x: 0.4306, y: 0.7893 });
    expect(o.fullWidth / 2 - o.x).toBeCloseTo(1555.96, 1);
    expect(o.fullHeight / 2 - o.y).toBeCloseTo(1213.23, 1);
  });
});
