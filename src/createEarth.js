// createEarth: kendi three.js Dunya cekirdegi, dilim 1 (tek kadraj, 3/4 altin).
// Isik sabit sanatsal degerdir; gercek gunes / gun-gece hesabi YOK.
// Dilim 3: surukleme, isaretci ayri dosyalarda (overlay.js, interaction.js, markers.js).

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  resolveConfig, centerRotation, cameraDistanceForZoom, zoomFade, lightDirection, viewOffset, nightTextureVariant,
  geoRemap,
} from './math.js';
import { resolveDrag, wrapDeg } from './interaction.js'; // dilim 3
import { resolveNav } from './navigation.js'; // dilim 4a
import { normalizeUsers, packUsers, globalGain, buildUserMask } from './users.js'; // dilim 4b
import { createDotLayer, createGlintLayer, PRECISE_ZOOM } from './dots.js'; // isik noktalari cizimi + yildiz parlamasi (gece-ornek)
import { attachOverlay } from './overlay.js'; // dilim 3: surukleme, isaretci
import { createQualityMonitor, resolveQuality, pixelRatioFor } from './quality.js'; // FPS kalite kademesi (saf cekirdek)
import { resolveGeo, siblingGeoBase } from './geo/config.js'; // geo (sehir adi) ayari dogrulamasi (hafif, ana pakette; katman parcasi ayri)
import { resolveAutoRotate, createRotor, pauseRotor, stepRotor, spinFade } from './autorotate.js'; // otomatik donus

const FOV = 30;
// gokyuzu (Samanyolu + yildizlar) gorunum boylaminin bu kati kadar doner (0.1 = yuzeyden 10 kat yavas).
const SKY_DRIFT = 0.1;
// Gorsel ayar sabitleri (dilim 2b; hedef 8 olcumune gore, bkz. scripts/olcum.py).
// GLSL'e dize olarak girenler ondalik yazilir.
const T = {
  lineW: '0.24', // limb cizgisi aci agirligi (gauss varyansi, rad^2)
  lineSurf: '0.12', // yuzey fresnel cizgisi gucu
  lineAtmo: '0.36', // atmosfer kabugu cizgisi gucu
  flStar: 0.22, // yildiz patlamasi karesi (dunya birimi; ~1000 px / birim, demo kadraji)
  flCore: 8, // tur 3: cekirdek gauss dususu exp(-t^2 * flCore) (10 -> 8)
  flHaze: 0.6, // tur 3: hale boyu 0.42 -> 0.6 (hedef 8: 90-140 px halkasi luma 48)
  flHazeOp: 0.14, // hale opakligi (tur 3: 0.13; gorsel-duzeltme flare: 0.14)
  ctBlur: '0.8', // gece dokusu mip carpani (uzak gorunum; eski 1.0, < 0.8 bulut kontrastini bozar)
  ctMg0: '0.35', // texel/piksel bunun altinda B-spline + gren devreye girer
  ctGrainF: '2.7', // gren frekansi (texel basina)
  ctGrainLo: '0.4',
  ctGrainK: '1.0',
  cityGain: '0.515', // tur 3: sehir isigi kazanci (0.5 -> 0.515; B/R artisi Nil luma>180'i dusurdu, ~300'e geri)
  // Dilim 4b: kullanici isigi carpani x = uCityGain (1..1.8) x (1 + boostMax x yerel) (teorik tepe >= 3.6) tavana yumusakca yaklasir.
  // Gerekce: sehir isigi tepesi ~0.39 luma (cc 0.36 + pus 0.03, cityGain dahil, dokuda en parlak nokta);
  // gece zemini ~0.03; bloom esigi 0.88. Tavan 2.1 -> tepe 0.39 x 2.1 + 0.03 = 0.85 < 0.88: en kalabalik durumda bile bloom'a girmez.
  // Egri: x - 1 = d icin carpan 1 + d (d <= userKnee), sonra tavana ussel yaklasir. d = 0 icin tam 1:
  // kullanici yokken goruntu ESKISIYLE birebir. Sert min() yerine yumusak: tepede duz leke olusmaz.
  userKnee: 0.8,
  userCap: 2.1,
  clGamma: '0.9', // gri-bulut: kalinlik egrisi (< 1: orta kalinlik daha opak)
  clMax: '0.96', // gri-bulut: en kalin bulut opakligi (eski fiili tavan ~0.7)
  // Dilim 4c: isik modu. Deniz maskesi (gunduz dokusunda b - max(r, g)), gece deniz/kara dolgusu, gunduz/gece kenar.
  ocLo: '0.003', // gunduz dokusu lineer: derin okyanus (8,14,38) b - max(r,g) ~ 0.015; kara negatif
  ocHi: '0.02',
  rimNight: '0.25', // gece kenar/atmosfer sonumu (m = 0'da carpan)
  // Gorsel tur 4 (sinematik varsayilan): limb ic parlamasi, genis atmosfer kabugu, ince bulut detayi.
  inK: '0.6', // limb ic parlama gucu (lineer; yuzeyin ustune eklenir)
  inP: '9.0', // limb ic parlama ussu: pow(1 - N.V, inP)
  inFade: '0.6', // ic parlama limb kenarinda soner (tepe ic tarafta, r ~0.98)
  inBase: '0.4', // ic parlama tum cevre tabani (isik yonunde 1'e cikar)
  shell: 1.05, // atmosfer kabugu yaricapi (tur 3: 1.028)
  shellP: '3.0', // kabuk yumusak dusus ussu (tur 3: 5)
  shellCool: '0.03', // kabuk soguk taban (tum cevre; tur 3: 0.015)
  shellWide: '0.042', // kabuk genis notr terim (isik yani)
  shellWn: '0.012', // kabuk dar sicak terim acisal varyans (rad^2)
  flTan: 0.45,
  flTanOp: 0.15,
  // GECE yalniz gece yolunda (moon = 1, m = 0) etkin. Diger modlar degismez.
  ngLand: 'vec3(0.0130, 0.0170, 0.0262)', // gece kara: lacivert-gri (lineer) x kabartma (DUZELT 11-28: once 0.011, 0.014, 0.021)
  ngLandK: '0.85', // kara kabartma payi: ngLand * (1 - k + k * lum/0.25) (DUZELT: once 0.6)
  ngSea: 'vec3(0.0045, 0.0082, 0.0205)', // gece okyanus: cok koyu lacivert (DUZELT: once 0.0016, 0.0028, 0.0068)
  ngRim: 'vec3(0.16, 0.42, 1.0)', // ince mavi atmosfer kenari (lineer)
  ngRimK: '0.9', // yuzey fresnel mavi kenar gucu
  ngLine: '1.25', // kabuk keskin mavi cizgi gucu
  ngHalo: '0.10', // kabuk mavi hale gucu
  ngWarm: '0.20', // isik azimutunda cok hafif sicak kenar
  ngCity: '2.3', // kullanici maskesi altinda sehir isigi kazanci (cityGain ustune)
  ngSpark: '0.02',
  ngHalo2: '0.06', // TUR 3: sehir hale gucu (gece) // isigi olmayan yerde kullanici: sonuk altin nokta tabani
  ngCloud: 'vec3(0.075, 0.082, 0.098)', // ay isiginda bulut: soluk mavi-gri; sehir isiklari bulutun ardindan okunsun diye kisik
  ngCloudNearA: '0.6', // yakinda gece bulutu opaklik carpani (uCloudNear = 1'de ngCloudA x bu)
  ngCloudA: '0.40', // gece bulut opaklik carpani; isiklar bulutun arkasindan gorunsun
  ngClLo: '0.16', ngClHi: '0.78', // TUR 3: NASA doku esigi (ham r); alti saydam // DUZELT: bulut esigi (dusuk kapsama, kopuk kumeler)
  clNearCut: '0.28', // en yakin zoomda ekran ortasinda bulut esigi bu kadar yukselir (ince bulut kalkar)
  clNearKeep: '0.35', // en yakin zoomda ekran ortasinda kalan opaklik orani (ufukta 1)
  clPassMag: '0.6', // zoom 4'te bulut kabugunun ekran merkezinden ek buyumesi (1 / (1 - 0.6) = 2.5x)
  clPassHole: '0.7', // zoom 4'te merkezde acilan temiz alan yaricapi (ekran yarim yuksekligi biriminde)
  clPassVeil: '0.35', // gecis ortasinda (zoom ~3.55) merkezdeki kisa bulut peci opakligi
  clDetailAmp: '0.7', // yakin ayrinti fbm genligi (doku r biriminde; kenarda tam, cekirdekte 1/4)
  pitchMax: 0.95, // en yakin zoom'da kamera egimi (rad, ~54 derece); zoom 1.3 alti 0
  // yakin zoom NASA 500 m gece isigi yamasi (src/nightPatch.js). Karo r kanali -> gece dokusu birimi:
  // n = max(r - pfLo, 0) * pfK (6 bolge, 8k dokusuyla 10x kucultulmus karo karsilastirmasi). pfEdge: kutu kenarinda gecis payi.
  pfLo: '0.10', pfK: '0.5', pfEdge: '0.08',
  // gunes yonundeki limbde ince sicak altin-turuncu yay (kabuk + yuzey kenari).
  // Gunese en yakin noktada en parlak ve altin; iki yana turuncuya doner, incelir, mavi kenara karisir. Yeni katman yok.
  dawnK: '2.5', // yay gucu (lineer; kabuk tepesi). 1.4 -> 2.5 (dawnLum korumasiyla: serit kalinlasir ve doygunlasir, tepe parlamaz)
  dawnLum: '0.25', // parlaklik korumasi: yay pikseli max(yaysiz luminans, dawnLum) ustune cikmaz. Yay rengi degistirir ama bloom'a
  // yeni enerji sokmaz (yoksa bloom tum kareye yayar: probe gece bulut Libya/DoG ve dis kuyruk kayar; olculdu 11-29)
  dawnW: '0.05', // acisal varyans (rad^2): yayin boyu (~+-25 derece gorunur; 25 derece otesi orta aci limbi degismez)
  dawnP: '24.0', // kabuk dusus ussu pow(g, dawnP): yuksek = limbe yapisik ince serit (daha belirgin: 36 -> 24)
  dawnBlue: '0.9', // yay tepesinde mavi kenar bu oranda soner (sicak renk beyaza karismasin); yanlara dogru mavi geri gelir. daha belirgin: 0.7 -> 0.9 (soluk ilik-gri piksel yerine doygun altin; probe Libya ilik-gri bandi)
};
// Ayni kapta ikinci createEarth'i yakalamak icin etkin kaplar.
const ACTIVE = new WeakSet();

const THEMES = {
  gold: {
    // Tur 3: daha az turuncu, ayni luma (Nil parlakligi degismesin): B/R 0.32 -> 0.44 / 0.1 -> 0.2.
    // GECE altin sarisi sodyum (~2400 K). Eski: city (0.92, 0.65, 0.38), cityLow (0.86, 0.4, 0.15).
    city: new THREE.Color(1.0, 0.62, 0.3), // TUR 3: daha az doygun (once 1.0, 0.56, 0.2)
    cityLow: new THREE.Color(0.95, 0.5, 0.2),
    rimWarm: new THREE.Color(1.0, 0.92, 0.8), // tur 4: notr beyaza yakin (B/R 0.58 -> 0.80)
    rimCool: new THREE.Color(0.62, 0.72, 0.85),
    flare: [255, 214, 160],
    flareHaze: [255, 214, 172], // tur 3: hale sicak (hedef 8 halka B/R 0.65-0.79)
    tint: new THREE.Color(0.92, 0.9, 0.86),
  },
};

// Deger gurultusu + fbm (Samanyolu; gri-bulut 11-27: bulut artik yordamsal gurultu kullanmaz).
const NOISE = /* glsl */ `
  float h(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float noise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h(i), h(i + vec3(1,0,0)), f.x), mix(h(i + vec3(0,1,0)), h(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(h(i + vec3(0,0,1)), h(i + vec3(1,0,1)), f.x), mix(h(i + vec3(0,1,1)), h(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p) {
    float s = 0.0, a = 0.5;
    for (int k = 0; k < 5; k++) { s += a * noise(p); p *= 2.07; a *= 0.5; }
    return s;
  }
`;

// geoScale: bakis ekseni (lensC, nesne cercevesi) etrafinda acisal olcek; math.js geoRemap ile ayni.
// Mip secimi orijinal UV turevinden (dikis cizgisi olusmaz).
const GEO = /* glsl */ `
  uniform vec3 lensC;
  uniform float geoScale;
  vec2 geoUv(vec2 uv0, vec3 o) {
    if (geoScale == 1.0) return uv0;
    vec3 n = normalize(o);
    float d = clamp(dot(n, lensC), -1.0, 1.0);
    vec3 p = n - lensC * d;
    float pl = length(p);
    if (pl < 1e-6) return uv0;
    float a = acos(d) / geoScale;
    vec3 s = lensC * cos(a) + p / pl * sin(a);
    float u = atan(s.z, -s.x) / 6.28318530718;
    return vec2(fract(u), 1.0 - acos(clamp(s.y, -1.0, 1.0)) / 3.14159265359);
  }
  vec4 geoTex(sampler2D m, vec2 uv, vec2 uv0, float blur) {
    return textureGrad(m, uv, dFdx(uv0) * blur / geoScale, dFdy(uv0) * blur / geoScale);
  }
`;

const earthVert = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vN;
  varying vec3 vP;
  varying vec3 vO;
  void main() {
    vUv = uv;
    vO = position;
    vN = normalize(mat3(modelMatrix) * normal);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vP = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const f1 = (x) => (Number.isInteger(x) ? `${x}.0` : x.toFixed(4));
const earthFrag = (maxPoints) => /* glsl */ `
  #define MAX_USERS ${maxPoints}
  uniform vec4 uUsers[MAX_USERS]; // (x, y, z) = kure cercevesinde goruntu yonu, w = agirlik [0, 1]
  uniform int uUserCount;
  uniform float uCityGain;
  uniform float uBoostMax;
  uniform float uUserInvR2; // 1 / (yaricap rad)^2
  uniform float uUserCos; // cos(3 yaricap): bunun ardindaki katki < exp(-9), atlanir
  uniform sampler2D dayMap;
  uniform sampler2D nightMap;
  uniform sampler2D userMask; // gece-ornek: kullanici isik maskesi (0 kullanici = 0)
  uniform sampler2D uPatch; // yakin zoom NASA 500 m gece yamasi (src/nightPatch.js), r = isik, a = kapsama
  uniform vec4 uPatchBox; // yama kutusu (uv): u0, v0 (guney), u1, v1 (kuzey)
  uniform float uPatchOn; // 0 = yama yok (uzak/orta gorunum main ile ayni), 1 = tam
  uniform vec3 lightDir;
  uniform vec3 cityColor;
  uniform vec3 cityLow;
  uniform vec3 rimWarm;
  uniform vec3 rimCool;
  uniform float cityOn;
  uniform float uHaze; // 0: kullanici maskesi altindaki sicak taban ve hale kapali
  uniform float uPrecise; // tam konum gecisi (0..1): kullanici maskesi ve gauss parlama soner (src/precise.js)
  uniform float uZoomFade; // D3: limb isimasi carpani (zoomFade)
  varying vec2 vUv;
  varying vec3 vN;
  varying vec3 vP;
  varying vec3 vO;
  ${GEO}
  float hs(vec2 c) { vec3 p = fract(vec3(c.xyx) * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
  void main() {
    vec3 N = normalize(vN);
    vec3 V = normalize(cameraPosition - vP);
    vec3 L = normalize(lightDir);
    vec2 uv = geoUv(vUv, vO);
    vec3 day = geoTex(dayMap, uv, vUv, 1.0).rgb;
    float lum = dot(day, vec3(0.299, 0.587, 0.114));
    // Tek gece gorunumu: gunduz dokusu yalniz kabartma (lum) ve okyanus maskesi (oc) icin okunur.
    // Gece yuzu: koyu lacivert-gri kara (kabartma lum'dan), neredeyse siyah okyanus. Gunduz yolu (isik modu) kaldirildi.
    // Okyanus: gunduz dokusunda mavi baskin yer = acik deniz (kara degil).
    float oc = smoothstep(${T.ocLo}, ${T.ocHi}, day.b - max(day.r, day.g));
    vec3 col = mix(${T.ngLand} * (1.0 - ${T.ngLandK} + ${T.ngLandK} * clamp(pow(lum / 0.25, 0.6), 0.0, 2.2)), ${T.ngSea}, oc);

    // Sehir isiklari: NASA Black Marble 2016 gri (tek kanal, ham deger; sRGB cozulmez).
    // Ince ag: yerel ortalama (bulanik mip) cikarilir; genis parlak alan (Nil) ici sonumlenir, nokta ve cizgi kalir.
    // Gorsel-duzeltme sehir: uzakta biraz keskin mip (0.8); yakinda (texel > 1 px) B-spline + ince gren.
    vec2 nz = vec2(textureSize(nightMap, 0));
    float rho = max(length(dFdx(vUv) * nz), length(dFdy(vUv) * nz)) / geoScale; // texel / piksel
    vec2 pdx = dFdx(vUv) / geoScale, pdy = dFdy(vUv) / geoScale; // yama turevleri (dal disinda)
    float mg = 1.0 - smoothstep(${T.ctMg0}, 1.0, rho);
    float n = geoTex(nightMap, uv, vUv, ${T.ctBlur}).r;
    if (mg > 0.0) {
      vec2 p = uv * nz - 0.5, i = floor(p), f = p - i, f2 = f * f, f3 = f2 * f;
      vec2 a0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, a1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0, a3 = f3 / 6.0, a2 = 1.0 - a0 - a1 - a3;
      vec2 s0 = a0 + a1, s1 = a2 + a3, o0 = (i + 0.5 + a1 / s0 - 1.0) / nz, o1 = (i + 0.5 + a3 / s1 + 1.0) / nz;
      float b = mix(mix(textureLod(nightMap, vec2(o1.x, o1.y), 0.0).r, textureLod(nightMap, vec2(o0.x, o1.y), 0.0).r, s0.x),
                    mix(textureLod(nightMap, vec2(o1.x, o0.y), 0.0).r, textureLod(nightMap, vec2(o0.x, o0.y), 0.0).r, s0.x), s0.y);
      vec2 q = uv * nz * ${T.ctGrainF}, qi = floor(q), qf = q - qi;
      qf = qf * qf * (3.0 - 2.0 * qf);
      vec4 h = vec4(hs(qi), hs(qi + vec2(1.0, 0.0)), hs(qi + vec2(0.0, 1.0)), hs(qi + 1.0));
      float vn = mix(mix(h.x, h.y, qf.x), mix(h.z, h.w, qf.x), qf.y);
      n = mix(n, b * (${T.ctGrainLo} + ${T.ctGrainK} * vn * vn), mg);
    }
    float nb = geoTex(nightMap, uv, vUv, 12.0).r;
    // yama kutusu icinde (yalniz zoom > ~3.7) 500 m karolari 8k dokunun YERINE girer (n, nb); kenarda smoothstep.
    // Kullanici kurali ayni: yalniz n / nb degisir, maske (um0), reveal ve carpanlar asagida ayni kalir (0 kullanici = isik yok).
    // Turevler dal disinda (pdx, pdy); yama dokusu mip'li, texel < piksel ise B-spline (8k yolu gibi).
    if (uPatchOn > 0.0) {
      vec2 pbs = uPatchBox.zw - uPatchBox.xy;
      vec2 pu = (uv - uPatchBox.xy) / pbs;
      float pe = min(min(pu.x, 1.0 - pu.x), min(pu.y, 1.0 - pu.y));
      if (pe > 0.0) {
        vec2 pnz = vec2(textureSize(uPatch, 0)), pgx = pdx / pbs, pgy = pdy / pbs;
        vec4 pt = textureGrad(uPatch, pu, pgx * ${T.ctBlur}, pgy * ${T.ctBlur});
        float pr = pt.r;
        float pmg = 1.0 - smoothstep(${T.ctMg0}, 1.0, max(length(pgx * pnz), length(pgy * pnz)));
        if (pmg > 0.0) {
          vec2 pp = pu * pnz - 0.5, pi = floor(pp), pf = pp - pi, pf2 = pf * pf, pf3 = pf2 * pf;
          vec2 pa0 = (1.0 - pf) * (1.0 - pf) * (1.0 - pf) / 6.0, pa1 = (4.0 - 6.0 * pf2 + 3.0 * pf3) / 6.0, pa3 = pf3 / 6.0, pa2 = 1.0 - pa0 - pa1 - pa3;
          vec2 ps0 = pa0 + pa1, ps1 = pa2 + pa3, po0 = (pi + 0.5 + pa1 / ps0 - 1.0) / pnz, po1 = (pi + 0.5 + pa3 / ps1 + 1.0) / pnz;
          float pb = mix(mix(textureLod(uPatch, vec2(po1.x, po1.y), 0.0).r, textureLod(uPatch, vec2(po0.x, po1.y), 0.0).r, ps0.x),
                         mix(textureLod(uPatch, vec2(po1.x, po0.y), 0.0).r, textureLod(uPatch, vec2(po0.x, po0.y), 0.0).r, ps0.x), ps0.y);
          pr = mix(pr, pb, pmg);
        }
        float pnb = textureGrad(uPatch, pu, pgx * 12.0, pgy * 12.0).r;
        float pw = uPatchOn * smoothstep(0.0, ${T.pfEdge}, pe) * pt.a;
        n = mix(n, max(pr - ${T.pfLo}, 0.0) * ${T.pfK}, pw);
        nb = mix(nb, max(pnb - ${T.pfLo}, 0.0) * ${T.pfK}, pw);
      }
    }
    float net = max(n - 1.0 * nb, 0.0) + 0.25 * min(n, 0.25);
    float city = smoothstep(0.015, 0.45, net);
    vec3 cc = mix(cityLow, cityColor, smoothstep(0.4, 1.0, city));
    // Dilim 4b: kullanici isigi. Yuzey yonu kure cercevesine (inner donmesi: lokal +X = lon 0 = +Z) cevrilir;
    // isaretcilerle ayni cerceve (geoScale dahil, slotlar goruntu yonudur). Dongu sabit ust sinirli.
    float ub = 0.0;
    if (uUserCount > 0) {
      vec3 sg = normalize(vec3(-vO.z, vO.y, vO.x));
      for (int i = 0; i < MAX_USERS; i++) {
        if (i >= uUserCount) break;
        vec4 u = uUsers[i];
        float cs = clamp(dot(sg, u.xyz), -1.0, 1.0);
        if (cs < uUserCos) continue;
        float th = acos(cs);
        ub += u.w * exp(-th * th * uUserInvR2);
      }
    }
    float ux = uCityGain * (1.0 + uBoostMax * ub * (1.0 - uPrecise)); // >= 1; hic kullanici yoksa tam 1.0
    float ud = ux - 1.0; // >= 0
    float um = 1.0 + min(ud, ${f1(T.userKnee)}) + ${f1(T.userCap - 1 - T.userKnee)} * (1.0 - exp(-max(ud - ${f1(T.userKnee)}, 0.0) / ${f1(T.userCap - 1 - T.userKnee)})); // ud = 0 -> tam 1
    // Gece ornek: sehir isigi yalniz kullanici maskesi altinda (cityOn 1 ise her yerde). 0 kullanici -> maske 0 -> isik yok.
    float um0 = texture2D(userMask, uv).r * max(1.0 - 2.0 * uPrecise, 0.0);
    float reveal = max(cityOn, um0);
    col += cc * pow(city, 1.0) * ${T.cityGain} * um * reveal * ${T.ngCity};
    // Sicak pus: sehir kumeleri cevresinde sonuk turuncu hale (bloom degil; esigin cok altinda).
    col += cityLow * smoothstep(0.02, 0.4, nb) * 0.06 * um * reveal * 0.25 * uHaze;
    col += cityLow * um0 * um0 * ${T.ngSpark} * (1.0 - smoothstep(0.0, 0.3, city)) * uHaze;
    // TUR 3: yumusak hale (bulanik gece dokusu x maske): tek tek benek yerine surekli sehir dokusu.
    col += mix(cityLow, cityColor, 0.4) * smoothstep(0.01, 0.35, nb) * um0 * ${T.ngHalo2} * uHaze;

    // Fresnel kenar: genis ve yumusak; isik azimutu cevresinde acisal (gauss) agirlik.
    float fr = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 11.0);
    vec2 sp = normalize(N.xy + 1e-5);
    float ang = acos(clamp(dot(sp, normalize(L.xy + 1e-5)), -1.0, 1.0));
    float w = exp(-ang * ang / 0.06) + 0.02 * exp(-ang * ang / 0.5);
    vec3 rimC = mix(rimCool * 0.012, rimWarm * 0.4, w);
    rimC *= ${T.rimNight}; // gecede kenar soner
    col += rimC * fr * uZoomFade;
    // Tur 4: limb ic parlamasi (atmosferin yuzey uzerindeki ince katmani). Isik yonunde sicak, tum cevrede soguk taban; gecede soner.
    float lm = 1.0 - clamp(dot(N, V), 0.0, 1.0);
    float aw = exp(-ang * ang / 0.5);
    vec3 inC = mix(rimCool, rimWarm, aw);
    col += inC * ${T.inK} * pow(lm, ${T.inP}) * (1.0 - ${T.inFade} * smoothstep(0.86, 1.0, lm)) * (${T.inBase} + (1.0 - ${T.inBase}) * aw) * ${T.rimNight} * uZoomFade;
    // Ince parlak limb cizgisi: genis aci agirligi (sol limb boyunca iner), cok dar fresnel.
    float wl = exp(-ang * ang / ${T.lineW});
    wl *= ${T.rimNight};
    col += rimWarm * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 40.0) * ${T.lineSurf} * wl * uZoomFade;
    // Gece ornek: tum cevrede ince mavi atmosfer (yuzey tarafi) + isik yonunde cok hafif sicak.
    // gunes yonunde mavi kenar soner, yerine ince sicak yay (kabuktaki yayin yuzey tarafi).
    float wd = exp(-ang * ang / ${T.dawnW});
    col += (${T.ngRim} * ${T.ngRimK} * (pow(lm, 3.0) * 0.06 + pow(lm, 7.0) * 0.35) + vec3(1.0, 0.55, 0.25) * ${T.ngWarm} * pow(lm, 4.0) * aw);
    vec3 blS = ${T.ngRim} * ${T.ngRimK} * pow(lm, 14.0) * 0.9;
    float loS = dot(col + blS, vec3(0.2126, 0.7152, 0.0722)); // yaysiz parlaklik
    col += blS * (1.0 - ${T.dawnBlue} * wd) + mix(vec3(1.0, 0.34, 0.07), vec3(1.0, 0.64, 0.28), wd * wd) * ${T.dawnK} * 0.25 * wd * pow(lm, 28.0);
    float lnS = dot(col, vec3(0.2126, 0.7152, 0.0722)), limS = max(loS, ${T.dawnLum}); // kabuktaki parlaklik korumasi
    if (lnS > limS) col *= limS / lnS;

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const cloudFrag = /* glsl */ `
  uniform sampler2D cloudMap; // TUR 3: NASA Blue Marble cloud_combined_2048 (gri; r = kalinlik)
  uniform vec3 lightDir;
  uniform float uCloudNear; // zoom sonumu, smoothstep(1.8, 3.2, zoom); <= 1.8'de 0 (gorunum aynen)
  uniform float uCloudDetail; // ince ayrinti izni, smoothstep(2.5, 3, zoom); <= 2.5'te 0
  uniform float uCloudPass; // bulutun icinden gecis, smoothstep(3.3, 4, zoom); < 3.3'te 0
  uniform vec2 uScreen; // cizim tamponu boyu (piksel); gecis ekran merkezinden radyal
  uniform float uCloudTexel; // bir bulut texelinin nesne uzayindaki boyu (2 pi r / doku genisligi / geoScale)
  varying vec2 vUv;
  varying vec3 vN;
  varying vec3 vP;
  varying vec3 vO;
  ${GEO}
  float hash3(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float vnoise(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + 1.0), f.x), f.y), f.z);
  }
  // Ayrinti fbm: taban periyot 1 texel, 4 oktav; ekran pikselinden ince oktav soner (titresim/aliasing yok).
  float cloudFbm(vec3 p, float fwT) {
    float s = 0.0, w = 0.5, sw = 0.0, f = 1.0;
    for (int i = 0; i < 4; i++) {
      float k = w * smoothstep(1.5, 3.5, 1.0 / (f * fwT)); // oktav periyodu / piksel izi
      s += k * vnoise(p * f);
      sw += k;
      f *= 2.03;
      w *= 0.5;
      p = p.yzx + vec3(1.7, 9.2, 4.1);
    }
    return sw > 0.0 ? s / sw : 0.5;
  }
  void main() {
    vec3 N = normalize(vN);
    vec3 V = normalize(cameraPosition - vP);
    vec3 L = normalize(lightDir);
    // TUR 3: yordamsal fbm kalkti; gercek uydu bulutu (girdap, cephe). Doku ham (sRGB cozulmez).
    float t = geoTex(cloudMap, geoUv(vUv, vO), vUv, 1.0).r;
    float a = pow(smoothstep(${T.ngClLo}, ${T.ngClHi}, t), ${T.clGamma});
    float mu = dot(N, V);
    // Piksel izi (nesne uzayi, egik bakista uzun eksen); turevler dal disinda.
    vec3 dOx = dFdx(vO), dOy = dFdy(vO);
    float fw = max(length(dOx), length(dOy));
    vec2 sp = gl_FragCoord.xy - 0.5 * uScreen; // ekran merkezinden piksel
    float r = length(sp) / (0.5 * uScreen.y); // 1 = ekran yarim yuksekligi
    float keep = 1.0;
    float veil = 0.0;
    if (uCloudNear > 0.0 || uCloudDetail > 0.0) {
      float hz = 1.0 - smoothstep(0.2, 0.55, mu);
      if (uCloudPass > 0.0) {
        // Gecis (ek): bulut kabugu yeryuzunden hizli buyur (paralaks) -> bulut ekran merkezinden kenarlara acilir.
        // Ekran pikseli sp, bulutta sp * (1 - m) noktasini gosterir; ufuk (hz) bolgesi yerinde kalir.
        float m = ${T.clPassMag} * uCloudPass * (1.0 - hz);
        vec3 po = vO - m * (dOx * sp.x + dOy * sp.y);
        vec3 pn = normalize(po);
        vec2 uvp = vec2(fract(atan(pn.z, -pn.x) / 6.28318530718), 1.0 - acos(clamp(pn.y, -1.0, 1.0)) / 3.14159265359);
        t = geoTex(cloudMap, geoUv(uvp, po), vUv, 1.0).r;
      }
      // C (detail texture): doku > ~2 px/texel iken dusuk cozunurluklu alfa yordamsal fbm ile kemirilir (yirtik ince kenar, ic doku).
      float dk = uCloudDetail * smoothstep(2.0, 4.0, uCloudTexel / fw);
      float fwT = fw / (2.0 * uCloudTexel); // piksel izi, taban oktav biriminde (taban periyot = 2 texel)
      float n = dk > 0.0 ? cloudFbm(normalize(vO) / (2.0 * uCloudTexel), fwT) : 0.5;
      // A: yakinda kapsama + opaklik azalir; ekran ortasi (mu buyuk) seyrek, ufka dogru (mu kucuk) bulut kalir.
      float cut = uCloudNear * (1.0 - hz) * ${T.clNearCut};
      keep = mix(1.0, mix(${T.clNearKeep}, 1.0, hz), uCloudNear);
      // Kemirme kenarda guclu (ince bulut yirtilir), kalin cekirdekte zayif (ic yalniz hafif doku); ortalama ~0.
      float edge = 1.0 - smoothstep(0.45, 0.9, t);
      float td = t - cut + dk * (n - 0.52) * ${T.clDetailAmp} * (0.25 + 0.75 * edge);
      a = pow(smoothstep(${T.ngClLo}, ${T.ngClHi}, td), ${T.clGamma}); // ayni esik; near = dk = 0 iken td = t (degismez)
      if (uCloudPass > 0.0) {
        // Kisa yogunlasma (bulutun icindeyiz) -> merkezde acilan delik (gectik); delik kenari yumusak, ufuk bulutu kalir.
        float dens = smoothstep(0.0, 0.35, uCloudPass) * (1.0 - smoothstep(0.35, 0.8, uCloudPass));
        float open = smoothstep(0.3, 1.0, uCloudPass);
        float hole = mix(1.0, smoothstep(0.5 * ${T.clPassHole} * open, ${T.clPassHole} * open + 0.05, r), open);
        keep *= hole;
        // Pece duz tabaka olmasin: ayrinti fbm'i ile yamali (ortalama ~1), kalin bulut altinda daha yogun.
        veil = dens * ${T.clPassVeil} * (1.0 - smoothstep(0.15, 1.0, r)) * (1.0 - hz) * hole * clamp(0.2 + 1.6 * (n - 0.5) + 0.8 * a, 0.0, 1.6);
      }
    }
    float toward = dot(normalize(N.xy + 1e-5), normalize(L.xy + 1e-5));
    float hot = smoothstep(0.95, 1.0, toward) * smoothstep(0.45, 0.08, mu);
    // Gece bulutu: cok sonuk, soguk mavi ay isigi (tek gece gorunumu; gunduz yolu kaldirildi).
    vec3 col = ${T.ngCloud} * (0.6 + 0.4 * a);
    float lmc = 1.0 - clamp(mu, 0.0, 1.0);
    float frc = max(pow(lmc, 6.0), smoothstep(0.78, 0.97, lmc));
    float ac = a * ${T.clMax} * ${T.ngCloudA} * mix(1.0, ${T.ngCloudNearA}, uCloudNear) * keep;
    ac = ac + veil * (1.0 - ac); // gecis peci (yalniz uCloudPass > 0; aksi halde veil = 0, ac aynen)
    gl_FragColor = vec4(col, (1.0 - (1.0 - ac)) * (1.0 - frc * (1.0 - 0.7 * hot)));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const atmoVert = /* glsl */ `
  varying vec3 vNV;
  varying vec3 vPV;
  void main() {
    vNV = normalize(normalMatrix * normal);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vPV = mv.xyz;
    gl_Position = projectionMatrix * mv;
  }
`;

// Arka yuz kabugu: limbin hemen disinda incelen hale.
const atmoFrag = /* glsl */ `
  uniform vec3 lightDirView;
  uniform float uZoomFade; // D3: kabuk carpani (zoomFade)
  uniform vec3 rimWarm;
  uniform vec3 rimCool;
  uniform float limbNz;
  varying vec3 vNV;
  varying vec3 vPV;
  void main() {
    vec3 N = normalize(vNV);
    // Perspektif dogru: uzak yuz normali ile bakis isini arasindaki aci (limbde = limbNz).
    float g = clamp(dot(N, normalize(vPV)) / limbNz, 0.0, 1.0);
    float soft = pow(g, ${T.shellP}); // tur 4: genis ve yumusak (notr/soguk terim)
    float softW = pow(g, 10.0); // dar sicak terim: eski kabuk dususu (flare halesi B/R korunur) // yumusak dusus; aci agirligi dar (yalniz isik cevresi)
    float line = pow(g, 70.0); // limbe yapisik ince cizgi
    vec2 sp = normalize(N.xy + 1e-5);
    float ang = acos(clamp(dot(sp, normalize(lightDirView.xy + 1e-5)), -1.0, 1.0));
    float w = exp(-ang * ang / ${T.shellWn}); // dar sicak terim (flare cevresi)
    float wn = exp(-ang * ang / 0.5); // genis notr terim (isik yani); soguk taban tum cevrede (shellCool)
    float wl = exp(-ang * ang / ${T.lineW});
    vec3 c = ((rimCool * ${T.shellCool} + vec3(1.0, 0.88, 0.7) * ${T.shellWide} * wn) * soft + vec3(1.0, 0.7, 0.42) * 0.5 * w * softW) + vec3(1.0, 0.82, 0.58) * line * ${T.lineAtmo} * wl;
    c *= ${T.rimNight} * uZoomFade; // gecede sonuk
    // Gece ornek: tum cevrede ince keskin mavi cizgi + dar mavi hale; isik yonunde cok hafif sicak. Yakinda (zoomFade) sonmez.
    // gunes yonunde limbe yapisik ince sicak yay; tepede altin, yanlarda turuncu ve incelir.
    // Yay tepesinde mavi kenar (dawnBlue) soner; yanlara dogru mavi geri gelir, yay ona karisir.
    float wd = exp(-ang * ang / ${T.dawnW});
    vec3 bl = vec3(0.55, 0.78, 1.0) * pow(g, 90.0) * 0.9 + ${T.ngRim} * (pow(g, 28.0) * ${T.ngLine} + pow(g, 6.0) * ${T.ngHalo});
    c += vec3(1.0, 0.55, 0.25) * ${T.ngWarm} * 0.5 * pow(g, 10.0) * wn;
    float lo = dot(c + bl, vec3(0.2126, 0.7152, 0.0722)); // yaysiz parlaklik
    c += bl * (1.0 - ${T.dawnBlue} * wd) + mix(vec3(1.0, 0.34, 0.07), vec3(1.0, 0.64, 0.28), wd * wd) * ${T.dawnK} * wd * pow(g, ${T.dawnP});
    // Parlaklik korumasi: yay rengi degistirir, parlakligi max(eski, dawnLum) ustune cikaramaz -> bloom'a yeni enerji girmez (hale yok).
    float ln = dot(c, vec3(0.2126, 0.7152, 0.0722)), lim = max(lo, ${T.dawnLum});
    if (ln > lim) c *= lim / ln;
    gl_FragColor = vec4(c, 1.0);
    // Tur 4 kod 3: bloom:false yolunda kabuk da ton esleme + sRGB kodlamasindan gecer (RT'ye cizimde ikisi de no-op,
    // OutputPass yapar). Onceden kapali yolda ham lineer deger ekrana yazilirdi: genis kabukta bloom acik/kapali farki ~9.
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// Samanyolu: yordamsal bant (doku yok). Dunya yonunden hesaplanir; setViewOffset/resize kaydirmaz.
const skyVert = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const skyFrag = /* glsl */ `
  uniform vec3 bandN;   // bant buyuk cemberinin normali
  uniform vec3 bandC;   // bant uzerinde en parlak yon
  varying vec3 vDir;
  ${NOISE}
  void main() {
    vec3 d = normalize(vDir);
    float off = dot(d, bandN);                       // banttan acisal uzaklik (sinus)
    float along = dot(d, bandC);                     // bant merkezine yakinlik
    float n1 = fbm(d * 9.0);
    float n2 = fbm(d * 26.0 + 3.1);
    float width = 0.03 * (0.7 + 0.6 * n1);
    float band = exp(-off * off / (2.0 * width * width));
    float core = exp(-off * off / (2.0 * 0.01 * 0.01));
    float dust = 1.0 - 0.75 * smoothstep(0.35, 0.65, n2) * exp(-(off - 0.003) * (off - 0.003) / (2.0 * 0.007 * 0.007));
    float fade = smoothstep(0.93, 0.995, along);
    float clump = fbm(d * 70.0);
    float glow = (band * 0.75 + core * 0.5) * (0.15 + 1.6 * clump * clump) * (0.5 + n2) * dust * fade;
    vec3 col = vec3(0.012) + vec3(0.05, 0.047, 0.043) * glow;
    gl_FragColor = vec4(col, 1.0);
    // bloom:false (dogrudan ekran) yolunda da ayni ton eslemesi (bloom yolunda OutputPass yapar).
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// Yuvarlak yildiz: nokta basina boyut, gl_PointCoord ile dairesel dusus (kare piksel yok).
const starVert = /* glsl */ `
  attribute float aSize;
  attribute vec3 aCol;
  varying vec3 vCol;
  uniform float dpr;
  void main() {
    vCol = aCol;
    gl_PointSize = aSize * dpr;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const starFrag = /* glsl */ `
  varying vec3 vCol;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    float a = exp(-r * r * 5.0) * (1.0 - smoothstep(0.85, 1.0, r));
    gl_FragColor = vec4(vCol * a, 1.0);
  }
`;

function starburstTexture([r, g, b]) {
  // Kucuk cekirdek + ince isinlar (yildiz patlamasi). Sabit tohum: her render ayni.
  const s = 512;
  const cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const x = cv.getContext('2d');
  const h = s / 2;
  x.globalCompositeOperation = 'lighter';
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const RAYS = 16; // gorsel-duzeltme flare: 28 -> 16 (hedef 8: isinlar belli belirsiz)
  for (let i = 0; i < RAYS; i++) {
    const a = (i / RAYS) * Math.PI * 2 + (rnd() - 0.5) * 0.12;
    const len = h * (0.2 + 0.3 * Math.pow(rnd(), 1.5)); // 0.35-1.0 -> 0.2-0.5 (kisa isin)
    const gr = x.createLinearGradient(h, h, h + Math.cos(a) * len, h + Math.sin(a) * len);
    gr.addColorStop(0, `rgba(255,196,128,${ // gorsel-duzeltme: isin turuncu (218,170 -> 196,128), sonuk
(0.16 + 0.14 * rnd()).toFixed(3)})`);
    gr.addColorStop(0.35, `rgba(${r},${g},${b},0.04)`);
    gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
    x.strokeStyle = gr;
    x.lineWidth = 2 + rnd() * 1.5; // yumusak (1.2-2.5 -> 2-3.5)
    x.beginPath();
    x.moveTo(h, h);
    x.lineTo(h + Math.cos(a) * len, h + Math.sin(a) * len);
    x.stroke();
  }
  // Cekirdek: dar gauss (yaricapin ~%12'si).
  const cg = x.createRadialGradient(h, h, 0, h, h, h * 0.42);
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const a = Math.exp(-t * t * T.flCore) * (1 - t);
    // gorsel-duzeltme flare: egim G 100 -> 150, B 130 -> 190 (hedef 8 uzay tarafi 12-40 px G/R 0.80, B/R 0.65). Tur 3: cekirdek kenari sicak (hedef 8: 20-50 px halkasi B/R 0.65). Tur 4 kod 3: G egimi 60 -> 100 (kenar G/R 0.927 -> 0.913; f240 624 -> 586, alt sinir 560).
    cg.addColorStop(t, `rgba(255,${Math.max(0, Math.round(248 - 30 * t - 160 * t * t))},${Math.max(0, Math.round(232 - 40 * t - 260 * t * t))},${a.toFixed(4)})`);
  }
  x.fillStyle = cg;
  x.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function flareTexture([r, g, b]) {
  // Yumusak parlama: radyal gradyan, isin yok (genis sicak pus icin).
  const s = 512;
  const cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const x = cv.getContext('2d');
  const h = s / 2;
  const gr = x.createRadialGradient(h, h, 0, h, h, h);
  // Gauss benzeri dusus: belirgin halka ya da yuvarlak hale kenari olusmaz.
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const a = Math.exp(-t * t * 9) * (1 - t);
    const k = Math.min(1, t * 6); // gorsel-duzeltme flare: 3 -> 6 (hale merkezden itibaren turuncu)
    const cr = Math.round(255 + (r - 255) * k), cg = Math.round(238 + (g - 238) * k), cb = Math.round(205 + (b - 205) * k);
    gr.addColorStop(t, `rgba(${cr},${cg},${cb},${a.toFixed(4)})`);
  }
  x.fillStyle = gr;
  x.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function loadTex(loader, url, srgb = true) {
  return new Promise((res, rej) =>
    loader.load(
      url,
      (t) => {
        if (srgb) t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 8;
        res(t);
      },
      undefined,
      () => rej(new Error(`doku yuklenemedi: ${url}`)),
    ),
  );
}

/**
 * @param {HTMLElement} el kap
 * @param {object} config {center:{lat,lon}, tilt, zoom, offset:{x,y}, geoScale, light:{azimuth,elevation}, theme, layers,
 *   autoRotate:{enabled (varsayilan false), speed (derece/sn, varsayilan 4, |speed| <= 60), resumeMs (varsayilan 2000)}}
 *   autoRotate: merkez boylami azalir (yuzey ekranda soldan saga akar); surukleme, ucus, setView, tekerlekte durur;
 *   prefers-reduced-motion: reduce ise donmez. API: setAutoRotate({enabled?, speed?}), getAutoRotate().
 *   pitchMax: en yakin zoom'da kamera egimi (rad, [0, 1.2], varsayilan 0.95); 0 = hep tepeden bakis.
 *   geoScale: cografyanin aci olcegi, [0.4, 1.5], varsayilan 1 (gercek kure); < 1 kitalari kucultur (sanatsal).
 *   drag.mode: 'free' (varsayilan, kalici gezinme) | 'return' (birakinca kadraja doner); zoomRange [min, max] (varsayilan [0.5, 4.5] 8 denendi, yer taninmadi; eskiden 4).
 * @returns api {config, nightVariant ('8k'|'2k'), ready, render, resize, renderer, scene,
 *   camera, addMarker, removeMarker, markerScreen, dragPose, getView, setView, flyTo, resetView, dispose}
 *   layers.cityNames: sehir adlari (varsayilan KAPALI); config.geo {baseUrl, maxLabels};
 *   api.setGeo({cityNames?, dataMap?, mapStyle?}), api.getGeo(), api.onerror. (Ulke/il sinir katmani 11-27'de kaldirildi.)
 * @param {object} [opts] {assetBase} doku klasoru (varsayilan 'textures/', sayfaya gore goreli)
 */
export function createEarth(el, config = {}, opts = {}) {
  // Tum dogrulama renderer (WebGL context) olusmadan ONCE.
  if (!el || typeof el.appendChild !== 'function') throw new TypeError(`el bir DOM ogesi olmali: ${el}`);
  if (opts == null || typeof opts !== 'object') throw new TypeError(`opts nesne olmali: ${opts}`);
  const base = opts.assetBase ?? 'textures/';
  if (typeof base !== 'string') throw new TypeError(`opts.assetBase dize olmali: ${base}`);
  const PM = config?.pitchMax ?? T.pitchMax; // en yakin zoom egimi (rad); 0 = hep tepeden (harita gibi)
  if (!(PM >= 0 && PM <= 1.2)) throw new RangeError(`pitchMax [0, 1.2] olmali: ${PM}`);
  const cfg = resolveConfig(config); // dilim 4b: cfg.users resolveUsers uzerinden dogrulanir
  cfg.drag = resolveDrag(config?.drag); // dilim 3: {enabled, sensitivity, returnMs}
  const nav = resolveNav(config); // dilim 4a: {mode, zoomRange}; renderer'dan once dogrulanir
  cfg.drag.mode = nav.mode;
  cfg.zoomRange = nav.zoomRange;
  cfg.quality = resolveQuality(config?.quality); // 'auto' (varsayilan) | 'high' | 'medium' | 'low'; renderer'dan once dogrulanir
  const qm = createQualityMonitor(cfg.quality);
  const theme = THEMES[cfg.theme];
  if (ACTIVE.has(el)) throw new Error('bu kapta zaten bir createEarth var; once dispose() cagir');
  ACTIVE.add(el);
  let disposed = false;

  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(pixelRatioFor(qm.tier(), window.devicePixelRatio));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  el.appendChild(renderer.domElement);
  // TUR 3 sinematik: cok hafif vinyet (CSS, GPU kare maliyeti yok); etiketlerin altinda, tiklanmaz.
  const vig = el.ownerDocument.createElement('div');
  vig.style.cssText = 'position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse at 50% 50%,rgba(0,0,0,0) 58%,rgba(0,0,0,.32) 100%)';
  const vigPos = (el.ownerDocument.defaultView || window).getComputedStyle(el).position === 'static' ? el.style.position : null;
  if (vigPos !== null) el.style.position = 'relative';
  el.appendChild(vig);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  let dist = cameraDistanceForZoom(cfg.zoom, FOV);
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.01, 500);
  camera.position.set(0, 0, dist);
  camera.lookAt(0, 0, 0);

  const L = lightDirection(cfg.light.azimuth, cfg.light.elevation);
  const lightVec = new THREE.Vector3(L.x, L.y, L.z).normalize();

  // Dunya grubu: centerRotation (lat,lon)'u +Z'ye getirir.
  const R = centerRotation(cfg.center.lat, cfg.center.lon, cfg.tilt);
  const globe = new THREE.Group();
  globe.matrixAutoUpdate = false;
  globe.matrix.set(R[0], R[1], R[2], 0, R[3], R[4], R[5], 0, R[6], R[7], R[8], 0, 0, 0, 0, 1);
  scene.add(globe);
  // Dilim 3: surukleme + isaretciler (src/overlay.js).
  // Dilim 4a: zoom degisince kamera mesafesi + flare konumu (limb teget noktasi mesafeye baglidir).
  const initialMatrix = globe.matrix.clone();
  const flares = [];
  const az = (cfg.light.azimuth * Math.PI) / 180;
  const limbAt = (d) => {
    const sinA = 1 / d; // limb koni yarim acisinin sinusu
    const rr = Math.sqrt(1 - sinA * sinA);
    return new THREE.Vector3(Math.cos(az) * rr, Math.sin(az) * rr, sinA).multiplyScalar(1.004);
  };
  let curZoom = cfg.zoom; // geo katmani: guncel zoom (onZoom ile)
  const fadeOf = (z) => (cfg.zoomFade ? zoomFade(z) : 1); // config.zoomFade:false -> sonum yok (sabit 1)
  const zoomUni = { uZoomFade: { value: fadeOf(cfg.zoom) } }; // D3: dunya + kabuk ortak; flare opakligi da buna bagli
  // bulut zoom sonumu, yakin ayrinti, icinden gecis; zoom <= 2.5'te hepsi 0 (kure + orta aynen).
  const sm = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
  // Tam konum gecisi: uPrecise dunya shader'inda kullanici maskesini/parlamayi, preciseFade nokta ve parlama katmanlarini sondurur.
  const preciseUni = { uPrecise: { value: 0 } }, preciseFade = { value: 1 };
  let precise = null, preciseBusy = false, preciseDead = false, cityU = null;
  // config.geo.mapStyle.zoom (haritanin tam gorundugu zoom; datamap.js resolveMapStyle ile ayni aralik): tek isik gecisi de kayar.
  // Aralik disi: precise.js firlatir (onerror bir kez, katman kapanir, eski gorunum kalir).
  // setGeo({mapStyle}) ile canli degisir (msSet).
  let ms = config?.geo?.mapStyle, pz, pzShift;
  const msSet = () => { pz = ms?.zoom; pzShift = pz >= 1 && pz <= 6 ? pz - PRECISE_ZOOM[1] : 0; };
  msSet();
  const cloudNearOf = (z) => sm(1.8, 3.2, z); // inceltme rampasi (ilk deger + setCameraZoom ortak); <= 1.8'de 0
  const cloudUni = {
    uCloudNear: { value: cloudNearOf(cfg.zoom) }, uCloudDetail: { value: sm(2.5, 3, cfg.zoom) }, uCloudPass: { value: sm(3.3, 4, cfg.zoom) },
    uScreen: { value: new THREE.Vector2(1, 1) },
  };
  // yakin zoom yerel gece yamasi. config.nightPatch: false | {urlTemplate, minZoom (3.5), maxTiles (64), concurrency (6), sessionLimit (2000)}.
  // Kod ayri tembel parca (src/nightPatch.js); zoom > minZoom olana dek ne parca ne ag istegi. Ayrintili dogrulama parcada (hata -> onerror, yama kapanir).
  const patchRaw = config?.nightPatch;
  const patchWant = patchRaw !== false;
  const patchMinZoom = typeof patchRaw?.minZoom === 'number' && patchRaw.minZoom > 0 ? patchRaw.minZoom : 3.5;
  const patchUni = {
    uPatch: { value: new THREE.DataTexture(new Uint8Array(4), 1, 1) }, // yama gelene kadar 1x1 yer tutucu
    uPatchBox: { value: new THREE.Vector4(0, 0, 1, 1) },
    uPatchOn: { value: 0 },
  };
  patchUni.uPatch.value.needsUpdate = true;
  let pitchRad = 0; // guncel kamera egimi (setCameraZoom)
  // Gece ornek: flare gecede soner (yildiz patlamasi 0, hale/tegetsel kisa pay), egimde (pitch) de soner.
  let pitchK = 0;
  const flareOp = () => {
    flares.forEach((f) => { f.material.opacity = f.userData.baseOpacity * zoomUni.uZoomFade.value * f.userData.night * (1 - pitchK); });
  };
  const setCameraZoom = (zoom) => {
    curZoom = zoom;
    zoomUni.uZoomFade.value = fadeOf(zoom);
    cloudUni.uCloudNear.value = cloudNearOf(zoom);
    cloudUni.uCloudDetail.value = sm(2.5, 3, zoom);
    cloudUni.uCloudPass.value = sm(3.3, 4, zoom);
    dist = cameraDistanceForZoom(zoom, FOV);
    // Gece ornek: yakinlasinca kamera yavasca egilir (pitch). Kamera bakis noktasi (0,0,1) cevresinde doner:
    // uzakta tam kure, en yakinda ufuk + ince mavi kenar ustte. Egim = pitchMax * smoothstep(1.3, 3.6, zoom).
    const s = Math.min(1, Math.max(0, (zoom - 1.3) / 2.3));
    pitchK = s * s * (3 - 2 * s);
    const p = PM * pitchK, h = dist - 1;
    pitchRad = p;
    dotLayer?.setZoom(zoom); // isaretci/nokta yuksekligi zoom'a gore (liftScale)
    glintLayer?.setZoom(zoom);
    camera.position.set(0, -h * Math.sin(p), 1 + h * Math.cos(p));
    camera.lookAt(0, 0, p > 0 ? 1 : 0);
    camera.updateMatrixWorld();
    flareOp();
    const fp = limbAt(dist);
    flares.forEach((f) => f.position.copy(fp));
  };
  let rotor = null; // otomatik donus durumu (autorotate.js); dongu calismiyorsa null
  const overlay = attachOverlay({
    el, globe, camera, renderer, R, geoScale: cfg.geoScale, drag: cfg.drag, render, runFrame: frame,
    onInteract: () => { if (rotor) pauseRotor(rotor, win.performance.now(), cfg.autoRotate.resumeMs); },
    nav, tilt: cfg.tilt, home: { lat: cfg.center.lat, lon: cfg.center.lon, zoom: cfg.zoom }, onZoom: setCameraZoom,
  });

  // three.js SphereGeometry'de lon=0 +X'te; -90 derece Y donmesiyle +Z'ye alinir.
  const inner = new THREE.Group();
  inner.rotation.y = -Math.PI / 2;
  globe.add(inner);

  const loader = new THREE.TextureLoader();
  let softErr = null; // bulut dokusu / gunduz parcasi hatasi (ready'de bir kez bildirilir)
  const soft = (e) => { softErr = e; return null; };
  // Gece dokusu varyanti: GPU siniri + kap genisligi (mobil 2k).
  const nightVariant = nightTextureVariant(el.clientWidth, renderer.capabilities.maxTextureSize);
  const want = [
    loadTex(loader, base + 'earth-blue-marble.jpg'),
    loadTex(loader, base + `earth-night-${nightVariant}.jpg`, false),
    // TUR 3: NASA Blue Marble bulut dokusu (kamu mali; ASSETS.md). clouds*.png (SSS) kullanilmaz, repoda kalir.
    // Bulut dokusu yuklenemezse kure BULUTSUZ acilir: onerror bir kez (ulke.json kalibi), ready reddedilmez.
    cfg.layers.clouds ? loadTex(loader, base + 'nasa-clouds-2048.jpg', false).catch(soft) : null,
    cfg.layers.daylight ? import('./daylight.js').catch(soft) : null, // gunes yonlu kenar: ayri tembel parca; yuklenemezse gece gorunumu kalir
  ];

  // Dilim 4b: kullanici isiklari. Uniform nesneleri malzemeden once kurulur; setUsers ready oncesi de calisir.
  const uc = cfg.users;
  const userUni = {
    uUsers: { value: Array.from({ length: uc.maxPoints }, () => new THREE.Vector4(0, 0, 0, 0)) },
    uUserCount: { value: 0 },
    uCityGain: { value: 1 },
    uBoostMax: { value: uc.boostMax },
    uUserInvR2: { value: 1 / ((uc.radiusDeg * Math.PI / 180) ** 2) },
    uUserCos: { value: Math.cos(Math.min(3 * uc.radiusDeg * Math.PI / 180, Math.PI)) },
  };
  let usersState = { points: [], total: 0 };
  let isReady = false;
  let dotLayer = null; // isik noktalari katmani (ready'de kurulur); kullanici yoksa nokta yok
  // Gece ornek: kullanici isik maskesi (tum noktalar, maxPoints kesmesi yok) + yildiz parlamasi tepeleri.
  const MASK_W = 1024, MASK_H = 512;
  const maskTex = new THREE.DataTexture(new Uint8Array(MASK_W * MASK_H), MASK_W, MASK_H, THREE.RedFormat, THREE.UnsignedByteType);
  maskTex.magFilter = maskTex.minFilter = THREE.LinearFilter;
  maskTex.wrapS = THREE.RepeatWrapping;
  maskTex.needsUpdate = true;
  let glintLayer = null, glintPeaks = [], litCount = 0, glintCount = 0, usersAll = [];
  const syncDots = () => {
    dotLayer?.set(usersState.points);
    if (glintLayer) glintCount = glintLayer.set(glintPeaks);
  };
  const frameC = { x: R[6], y: R[7], z: R[8] }; // overlay.js frame.c ile ayni
  const toDisplay = cfg.geoScale === 1 ? null : (v) => geoRemap(v, frameC, 1 / cfg.geoScale);

  const win = el.ownerDocument?.defaultView || window;
  const reducedMotion = () => {
    try { return !!win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches; } catch (_) { return false; }
  };

  // Otomatik donus: tek rAF dongusu, yalniz enabled iken. Isik kamera goreli (kure doner, gunes sabit); bulut yuzeyle doner.
  let spinRaf = 0;
  const stopSpin = () => {
    if (spinRaf) win.cancelAnimationFrame(spinRaf);
    spinRaf = 0;
    rotor = null;
  };
  function spinFrame(ts) {
    spinRaf = 0;
    if (disposed || !cfg.autoRotate.enabled) return;
    const ar = cfg.autoRotate;
    const lon = overlay.view().lon;
    const r = stepRotor(rotor, {
      now: win.performance.now(), lon, speed: ar.speed, resumeMs: ar.resumeMs, busy: overlay.busy(), reduced: reducedMotion(), scale: spinFade(overlay.view().zoom),
    });
    if (r.lon !== lon) frame(() => overlay.spinTo(r.lon), ts);
    spinRaf = win.requestAnimationFrame(spinFrame);
  }
  function startSpin() {
    if (disposed || !isReady || !cfg.autoRotate.enabled || spinRaf) return;
    rotor = createRotor(win.performance.now());
    spinRaf = win.requestAnimationFrame(spinFrame);
  }
  /**
   * Otomatik donus: {enabled?, speed?} (eksik alan mevcuttan). Gecersiz girdi TypeError/RangeError, durum degismez.
   * Dispose sonrasi no-op.
   */
  function setAutoRotate(p) {
    if (disposed) return;
    if (p == null || typeof p !== 'object' || Array.isArray(p)) throw new TypeError(`setAutoRotate nesne bekler: ${String(p)}`);
    const m = { ...cfg.autoRotate };
    if (p.enabled !== undefined) m.enabled = p.enabled;
    if (p.speed !== undefined) m.speed = p.speed;
    cfg.autoRotate = resolveAutoRotate(m);
    if (cfg.autoRotate.enabled) startSpin();
    else stopSpin();
  }

  // Gokyuzu kaymasi (11-29): tek yer; render() her cizimde cagirir (surukleme, otomatik donus, ucus hep render'a gider).
  // Aci surekli (sarmasiz): lon farki wrap'lenip eklenir, +-180 gecisinde sicrama olmaz. Lon azalinca (yuzey soldan saga) gok de saga;
  // three.js'te +rotation.y icerigi sola alir, bu yuzden aci = +dlon * SKY_DRIFT. dlon = acilis boylamina gore (skyLon 0'dan baslar):
  // acilis kadraji her center.lon icin eskisiyle piksel piksel ayni (Samanyolu bandi kompozisyonu bozulmaz); merkez 0/0'da aci = lon * SKY_DRIFT.
  let skyGroup = null;
  let skyLon = 0, skyPrev = cfg.center.lon;
  function skySync() {
    if (!skyGroup) return;
    const lon = overlay.view().lon;
    skyLon += wrapDeg(lon - skyPrev);
    skyPrev = lon;
    skyGroup.rotation.y = skyLon * SKY_DRIFT * Math.PI / 180;
  }

  let composer = null;
  let bloomPass = null;
  const disposables = [];

  // Bir doku yuklenemezse, yuklenmis olanlar birakilir (dispose) ve hata iletilir.
  const loaded = Promise.allSettled(want).then((rs) => {
    const bad = rs.find((r) => r.status === 'rejected');
    if (bad) {
      rs.forEach((r) => r.status === 'fulfilled' && r.value?.dispose?.());
      throw bad.reason;
    }
    return rs.map((r) => r.value);
  });

  const ready = loaded.then(([dayT, nightT, cloudT, daylight]) => {
    if (disposed) {
      // Erken dispose: sahneye bir sey ekleme, render etme, yuklenenleri birak.
      [dayT, nightT, cloudT].forEach((t) => t?.dispose?.());
      return api;
    }
    // Bakis ekseni (dunya +Z) her mesh'in kendi cercevesinde (geoScale merkezi).
    const lensFor = (mesh) => {
      // Config kadrajinda hesaplanir (ready'den once gezinildiyse de ayni merkez).
      const keep = globe.matrix.clone();
      globe.matrix.copy(initialMatrix);
      scene.updateMatrixWorld(true);
      const c = mesh.worldToLocal(new THREE.Vector3(0, 0, 1)).normalize();
      globe.matrix.copy(keep);
      globe.matrixWorldNeedsUpdate = true;
      return c;
    };
    const common = {
      geoScale: { value: cfg.geoScale },
      lightDir: { value: lightVec },
      rimWarm: { value: theme.rimWarm },
      rimCool: { value: theme.rimCool },
    };
    const earthMat = new THREE.ShaderMaterial({
      uniforms: {
        ...common,
        dayMap: { value: dayT },
        nightMap: { value: nightT },
        userMask: { value: maskTex },
        cityColor: { value: theme.city },
        cityLow: { value: theme.cityLow },
        lensC: { value: new THREE.Vector3(0, 0, 1) },
        cityOn: { value: cfg.layers.cities ? 1 : 0 },
        uHaze: { value: cfg.layers.haze ? 1 : 0 },
        ...userUni,
        ...preciseUni,
        ...zoomUni,
        ...patchUni,
      },
      vertexShader: earthVert,
      fragmentShader: earthFrag(uc.maxPoints),
    });
    const earth = new THREE.Mesh(new THREE.SphereGeometry(1, 192, 128), earthMat);
    inner.add(earth);
    earthMat.uniforms.lensC.value = lensFor(earth);
    disposables.push(earth.geometry, earthMat, dayT, nightT, maskTex, patchUni.uPatch.value);

    // Isik noktalari: her kullanici konumu bir nokta; 0 kullanici = 0 nokta.
    dotLayer = createDotLayer(globe, uc, { c: frameC, k: cfg.geoScale }, renderer.getPixelRatio(), {
      cityColor: earthMat.uniforms.cityColor, cityLow: earthMat.uniforms.cityLow, uFade: preciseFade,
    });
    cityU = earthMat.uniforms.cityColor;
    disposables.push(dotLayer);
    if (cfg.layers.glints) {
      glintLayer = createGlintLayer(globe, 64, { c: frameC, k: cfg.geoScale }, renderer.getPixelRatio(), {
        cityColor: earthMat.uniforms.cityColor, uFade: preciseFade,
      });
      disposables.push(glintLayer);
    }
    syncDots();

    if (cloudT) {
      // Anizotropi: egik yakin bakista doku bulanmasin; donanim siniri (8 sabit yerine), en az 1.
      cloudT.anisotropy = Math.max(1, renderer.capabilities.getMaxAnisotropy?.() || 1);
      cloudT.needsUpdate = true;
      const cm = new THREE.ShaderMaterial({
        uniforms: {
          ...common, cloudMap: { value: cloudT }, lensC: { value: new THREE.Vector3(0, 0, 1) }, ...cloudUni,
          uCloudTexel: { value: (2 * Math.PI * 1.006) / (cloudT.image?.width || 2048) / cfg.geoScale },
        },
        vertexShader: earthVert,
        fragmentShader: cloudFrag,
        transparent: true,
        depthWrite: false,
      });
      const clouds = new THREE.Mesh(new THREE.SphereGeometry(1.006, 192, 128), cm);
      clouds.rotation.y = 0.4; // bulut yamalarini ana kitalardan biraz kaydir
      inner.add(clouds);
      cm.uniforms.lensC.value = lensFor(clouds);
      disposables.push(clouds.geometry, cm, cloudT);
    }

    // Atmosfer kabugu (bakis uzayinda hesap; kamera donmez, isik vektoru ayni).
    const shell = T.shell;
    const atmo = new THREE.Mesh(
      new THREE.SphereGeometry(shell, 128, 96),
      new THREE.ShaderMaterial({
        uniforms: {
          lightDirView: { value: lightVec },
          rimWarm: { value: theme.rimWarm },
          rimCool: { value: theme.rimCool },
          limbNz: { value: Math.sqrt(1 - 1 / (shell * shell)) },
          ...zoomUni, // D3
        },
        vertexShader: atmoVert,
        fragmentShader: atmoFrag,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
    );
    scene.add(atmo);
    disposables.push(atmo.geometry, atmo.material);

    if (cfg.layers.stars) {
      // Samanyolu bandi: ekranin sol-ustunden isiga dogru inen buyuk cember (hedef 8).
      // Iki yon (bakis uzayi) bantta: A sol-ust, B isiga yakin; normal = A x B.
      const A = new THREE.Vector3(-0.62, 0.72, -1).normalize();
      const B = new THREE.Vector3(-0.38, 0.36, -1).normalize();
      const bandN = new THREE.Vector3().crossVectors(A, B).normalize();
      const bandC = A.clone().lerp(B, 0.35).normalize();
      const sky = new THREE.Mesh(
        new THREE.SphereGeometry(200, 64, 32),
        new THREE.ShaderMaterial({
          uniforms: { bandN: { value: bandN }, bandC: { value: bandC } },
          vertexShader: skyVert,
          fragmentShader: skyFrag,
          side: THREE.BackSide,
          depthWrite: false,
        }),
      );
      skyGroup = new THREE.Group();
      skyGroup.add(sky);
      scene.add(skyGroup);
      disposables.push(sky.geometry, sky.material);

      // Keskin yildizlar: sabit tohumlu sozde-rastgele noktalar (her render ayni).
      let seed = 1337;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const N = 7000;
      const pos = new Float32Array(N * 3);
      const col = new Float32Array(N * 3);
      const size = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        const u = rnd() * 2 - 1, t = rnd() * Math.PI * 2, s = Math.sqrt(1 - u * u);
        pos.set([150 * s * Math.cos(t), 150 * u, 150 * s * Math.sin(t)], i * 3);
        const r = rnd();
        const b = Math.pow(r, 4) * 0.85 + 0.06;
        col.set([b, b * 0.97, b * 0.92], i * 3);
        size[i] = 2.2 + Math.pow(r, 6) * 4.5;
      }
      const sg = new THREE.BufferGeometry();
      sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      sg.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
      sg.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
      const sm = new THREE.ShaderMaterial({
        uniforms: { dpr: { value: renderer.getPixelRatio() } },
        vertexShader: starVert,
        fragmentShader: starFrag,
        depthWrite: false,
        transparent: true,
        blending: THREE.AdditiveBlending,
      });
      skyGroup.add(new THREE.Points(sg, sm));
      disposables.push(sg, sm);
    }

    // Kenar patlamasi (flare): isik azimutundaki limb teget noktasinda.
    const fTex = flareTexture(theme.flareHaze);
    const sTex = starburstTexture(theme.flare);
    // Kamera donmez; XY duzlemindeki kare kameraya bakar (Sprite'in paylasilan geometrisi
    // dispose edilemedigi icin duz Mesh kullanilir).
    const fGeo = new THREE.PlaneGeometry(1, 1);
    const mkFlare = (sx, sy, opacity, map = fTex, night = 0) => {
      const m = new THREE.MeshBasicMaterial({
        map,
        blending: THREE.AdditiveBlending,
        depthTest: false,
        depthWrite: false,
        transparent: true,
        opacity: opacity * zoomUni.uZoomFade.value, // D3: zoom 1.6'ya kadar carpan tam 1
      });
      const s = new THREE.Mesh(fGeo, m);
      s.userData.baseOpacity = opacity;
      s.userData.night = night; // gece ornek: m = 0 iken opaklik payi
      s.position.copy(limbAt(dist));
      s.scale.set(sx, sy, 1);
      s.rotation.z = az + Math.PI / 2; // uzun eksen limb tegeti boyunca
      s.renderOrder = 10;
      s.userData.flare = true;
      flares.push(s);
      scene.add(s);
      disposables.push(m);
      return s;
    };
    // Hedef 8: kucuk cekirdek + ince isinlar; cevresinde genis ama sonuk sicak pus; limb boyunca kisa parlama.
    mkFlare(T.flStar, T.flStar, 1.0, sTex, 0);
    mkFlare(T.flHaze, T.flHaze, T.flHazeOp, fTex, 0.35);
    mkFlare(T.flTan, 0.06, T.flTanOp);
    setCameraZoom(curZoom); // gece ornek: flare gece opakligi + baslangic egimi
    disposables.push(fTex, sTex, fGeo);

    try { daylight?.applyDaylight(scene, FOV); } catch (e) { soft(e); }
    resize();
    skySync();
    renderer.render(scene, camera); // ilk kare
    if (composer) composer.render();
    isReady = true;
    if (softErr) geoReport(softErr); // eksik katmanla acildi: kullaniciya bir kez bildirilir (ready yine cozulur)
    geoInit();
    geoSync();
    patchSync();
    startSpin(); // config.autoRotate.enabled ise dongu ilk kareden sonra baslar
    return api;
  });

  function setupComposer(w, h) {
    if (!cfg.layers.bloom) return;
    if (!composer) {
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.4, 0.35, 0.8); // TUR 3: esik 0.88 -> 0.8 (sehir cekirdegi hafif hale)
      composer.addPass(bloomPass);
      composer.addPass(new OutputPass());
    }
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
  }

  function resize() {
    if (disposed) return;
    const w = el.clientWidth || 1;
    const h = el.clientHeight || 1;
    renderer.setSize(w, h, false);
    renderer.getDrawingBufferSize?.(cloudUni.uScreen.value); // bulut gecisi: ekran merkezi (piksel)
    if (glintLayer) glintLayer.points.material.uniforms.uVH.value = h; // gece ornek: parlama boyu kure ekran yaricapina gore
    camera.aspect = w / h;
    const o = viewOffset(w, h, cfg.offset);
    if (o.x !== 0 || o.y !== 0) camera.setViewOffset(o.fullWidth, o.fullHeight, o.x, o.y, o.width, o.height);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    setupComposer(w, h);
    render();
  }

  // Kalite: kademe pixelRatio'yu ve nokta boyutu (dpr) uniform'larini degistirir, sonra yeniden boyutlandirir.
  // Ornek = ardisik render() arasi sure; kademe degisince ornek tabani sifirlanir (resize icindeki render yeni taban olur).
  // Yalniz rAF kare akisi orneklenir: rAF geri cagrisi frame() icinde cizer; olay kaynakli render() (surukleme, tekerlek) ornek vermez ve zinciri koparir.
  // Kare kimligi = rAF zaman damgasi (ts): ayni ts'deki ikinci cizim ornek vermez; dt ts farkindan hesaplanir (CPU suresi karismaz).
  let lastT = null; // son orneklenen karenin ts'si; olay render'i ve kademe degisimi null yapar
  let inFrame = false;
  let frameTs = null;
  function frame(fn, ts) {
    const prev = inFrame, prevTs = frameTs;
    inFrame = true;
    frameTs = typeof ts === 'number' ? ts : null; // ts yok: ornek yok (taban sifirlanir)
    try { fn(); } finally { inFrame = prev; frameTs = prevTs; }
  }
  function applyTier() {
    const pr = pixelRatioFor(qm.tier(), window.devicePixelRatio);
    renderer.setPixelRatio(pr);
    scene.traverse((o) => { const u = o.material?.uniforms?.dpr; if (u) u.value = pr; });
    lastT = null;
    if (isReady) resize();
  }
  /** Etkin kalite kademesi: 'high' | 'medium' | 'low'. */
  const getQuality = () => qm.tier();
  /** 'auto' (high'a doner, otomatik dusus acik) | 'high' | 'medium' | 'low' (elle; otomatik dusus kapali). Etkin kademeyi doner; gecersiz TypeError. */
  function setQuality(q) {
    const before = qm.tier();
    const t = qm.set(q);
    if (!disposed && t !== before) applyTier();
    return t;
  }

  function render() {
    if (disposed) return;
    const ts = inFrame ? frameTs : null;
    const sameFrame = ts !== null && ts === lastT; // ayni rAF karesinde ikinci cizim: ornek yok, taban kalir
    const next = ts !== null && lastT !== null && !sameFrame ? qm.sample(ts - lastT) : null;
    if (!sameFrame) lastT = ts;
    if (next) { applyTier(); return; }
    skySync();
    overlay.update(); // dilim 3: etiket konumlari
    geo?.update(); // sehir adi: yalniz kamera/olcek degisince hesaplar
    preciseSync(); // once: patchSync uPrecise'i okur
    patchSync(); // gece yamasi: yalniz zoom > minZoom iken (yoksa ucuz ret)
    if (composer) composer.render();
    else renderer.render(scene, camera);
  }

  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null;
  ro?.observe(el);

  /**
   * Kullanicilari ayarlar (atomik: gecersiz girdi atar, onceki durum kalir). Ready oncesi de calisir; dispose sonrasi no-op.
   * Noktalar: [{lat, lon, count, name?}]. Her konum (count > 0) bir isik noktasi; sehir adi etiketi yalniz bu konumlarda
   * (name varsa o, yoksa yakin veri sehri). Bos dizi = isik ve etiket yok.
   */
  function setUsers(points) {
    if (disposed) return;
    // Gece ornek: tek normalize, kesmesiz (maske ve ad katmani tum noktalari kullanir); shader/nokta dizisi maxPoints'e kesilir.
    const all = normalizeUsers(points, { maxPoints: Infinity }); // tum dogrulama uniform'lara dokunmadan once
    const next = { points: all.points.slice(0, uc.maxPoints), total: all.total };
    const packed = packUsers(next.points, uc, toDisplay);
    const mk = buildUserMask(all.points, MASK_W, MASK_H);
    maskTex.image.data.set(mk.data);
    maskTex.needsUpdate = true;
    glintPeaks = mk.peaks;
    litCount = all.points.filter((p) => p.count > 0).length;
    usersAll = all.points;
    const slots = userUni.uUsers.value;
    for (let i = 0; i < slots.length; i++) slots[i].set(packed.data[4 * i], packed.data[4 * i + 1], packed.data[4 * i + 2], packed.data[4 * i + 3]);
    userUni.uUserCount.value = packed.count;
    usersState = next;
    userUni.uCityGain.value = globalGain(usersState.total, uc);
    syncDots();
    geo?.setUsers(usersAll);
    precise?.set(usersAll);
    if (isReady) render();
  }

  // Tam konum katmani (src/precise.js): tembel parca, kayik gecis baslangicindan (PRECISE_ZOOM[0] + pzShift) 0.5 once ve kullanici
  // varken yuklenir; hata -> onerror, katman kapanir. Gecis (uPrecise / preciseFade) katman VAR olana dek 0 / 1: eski noktalar ve maske
  // kalir (yuklenemezse kalici). Her render'da hesaplanir (setCameraZoom degil): katman sonradan gelince de dogru.
  // Tasarim tur 5: shader'da bulanik doku isigi (um0) 1 - 2*uPrecise ile gecisin ilk yarisinda soner; keskin noktalarla ust uste binmez.
  function preciseSync() {
    const k = precise ? sm(PRECISE_ZOOM[0] + pzShift, PRECISE_ZOOM[1] + pzShift, curZoom) : 0;
    preciseUni.uPrecise.value = k;
    preciseFade.value = 1 - k;
    if (disposed || !isReady || preciseDead) return;
    if (precise) { precise.update(k, curZoom); return; }
    if (preciseBusy || !(curZoom >= PRECISE_ZOOM[0] + pzShift - 0.5) || !usersAll.length) return;
    preciseBusy = true;
    import('./precise.js').then((m) => {
      if (disposed) return;
      precise = m.createPreciseLayer({ globe, frame: { c: frameC, k: cfg.geoScale }, dpr: renderer.getPixelRatio(), cityColor: cityU, colors: ms?.lights, zoom: pz });
      disposables.push(precise);
      precise.set(usersAll);
      render();
    }).catch((e) => { preciseDead = true; if (!disposed) geoReport(e); }).finally(() => { preciseBusy = false; });
  }

  // Sehir adi katmani (11-27): ayri parca, ilk acilista import() ile yuklenir. Kutuphane varsayilani KAPALI.
  // resolveConfig'e girmez: ham config.layers.cityNames okunur; config.geo parcada dogrulanir (hata -> onerror).
  let geo = null, geoBusy = false, geoDead = false, geoCfg = null;
  let geoWant = { cityNames: !!config?.layers?.cityNames, dataMap: !!config?.layers?.dataMap };
  const geoReport = (err) => {
    try {
      if (typeof api.onerror === 'function') { api.onerror(err); return; }
    } catch (_) { /* kullanici geri cagrisi atti: konsola dus */ }
    console.warn('[night-globe]', err);
  };
  // config.geo katmanlar KAPALI olsa da hazir olunca dogrulanir (chunk yuklenmez): gecersizse onerror bir kez, katman acilmaz.
  function geoInit() {
    try { geoCfg = resolveGeo(config?.geo, siblingGeoBase(base)); } catch (e) { geoDead = true; geoReport(e); }
  }
  function geoSync() {
    if (disposed || !isReady || geoDead) return;
    if (geo) { geo.set(geoWant); return; }
    if (geoBusy || !(geoWant.cityNames || geoWant.dataMap)) return;
    geoBusy = true;
    import('./geo/layer.js').then((m) => {
      if (disposed) return;
      geo = m.createGeoLayer({
        globe, camera, el, win, frame: { c: frameC, k: cfg.geoScale }, getZoom: () => curZoom, render, onError: geoReport,
        cfg: { ...geoCfg, mapStyle: ms },
      });
      geo.setUsers(usersAll);
      geo.set(geoWant);
    }).catch((e) => { geoDead = true; if (!disposed) geoReport(e); }).finally(() => { geoBusy = false; });
  }

  // Gece yamasi (11-29): tembel parca; hata -> onerror (bir kez, parca icinde), yama kapanir, kure surer.
  let patch = null, patchBusy = false, patchDead = false;
  function patchSync() {
    if (disposed || !isReady || patchDead || !patchWant) return;
    // tam konum katmani tam acik ve cities kapali: maske 0, yama gorunmez -> zoom 0 gibi (istek yok, bekleyenler iptal). Katman yoksa eskisi gibi.
    const v = overlay.view(), z = precise && !cfg.layers.cities && preciseUni.uPrecise.value > 0.999 ? 0 : v.zoom;
    if (patch) { patch.update({ lat: v.lat, lon: v.lon, zoom: z, pitch: pitchRad }); return; }
    if (patchBusy || !(z > patchMinZoom)) return;
    patchBusy = true;
    import('./nightPatch.js').then((m) => {
      if (disposed) return;
      patch = m.createNightPatch({
        cfg: m.resolvePatch(patchRaw), uniforms: patchUni, getHeightPx: () => Math.max(1, cloudUni.uScreen.value.y), onChange: render, onError: geoReport, win,
        anisotropy: Math.max(1, renderer.capabilities.getMaxAnisotropy?.() || 1),
      });
      patchSync();
    }).catch((e) => { patchDead = true; if (!disposed) geoReport(e); }).finally(() => { patchBusy = false; });
  }

  /** Sehir adlari / karanlik veri haritasi ac-kapa, mapStyle canli degistir (verilmeyen alan korunur; bilinmeyen alan yok sayilir). Gecersiz tur TypeError (durum degismez); mapStyle dogrulanip mikro gorev sonra uygulanir, gecersiz -> onerror; dispose sonrasi no-op. */
  function setGeo(w) {
    if (disposed) return;
    if (w === null || typeof w !== 'object') throw new TypeError(`setGeo nesne olmali: ${w}`);
    for (const k of ['cityNames', 'dataMap']) if (w[k] !== undefined && typeof w[k] !== 'boolean') throw new TypeError(`setGeo.${k} boolean olmali: ${w[k]}`);
    geoWant = { cityNames: w.cityNames ?? geoWant.cityNames, dataMap: w.dataMap ?? geoWant.dataMap };
    // mapStyle: canli harita stili (null = varsayilan). Once tam dogrulama (katmanlar yuklu olmasa da; iki tembel parcanin saf
    // dogrulayicisi), sonra uygulama (mikro gorev sonra). Gecersiz -> onerror, hicbir sey degismez.
    const v = w.mapStyle;
    if (v !== undefined) Promise.all([import('./geo/datamap.js'), import('./precise.js')]).then(([d, p]) => {
      if (disposed) return;
      d.resolveMapStyle(v); p.preciseColors(v?.lights, v?.zoom);
      ms = v; msSet(); geo?.setStyle(v); precise?.setStyle(v?.lights, pz); render();
    }).catch(geoReport);
    geoSync();
  }

  const api = {
    config: cfg,
    nightVariant, // '8k' | '2k' (yuklenen gece dokusu)
    ready,
    render,
    resize,
    renderer,
    scene,
    camera,
    ...overlay.api, // dilim 3: addMarker, removeMarker, markerScreen, dragPose
    getQuality,
    setQuality,
    setAutoRotate,
    /** Gecerli ayar (kopya): {enabled, speed, resumeMs}. */
    getAutoRotate: () => ({ ...cfg.autoRotate }),
    setUsers, // dilim 4b
    setGeo, // sehir adlari (11-27)
    /** {cityNames, dataMap} istenen durum (kopya). */
    getGeo: () => ({ ...geoWant }),
    /** Geo hata geri cagrisi: (Error) => void; yoksa console.warn. Yukleme/ayar hatasi cokertmez. */
    onerror: null,
    /** Normalize edilmis kopya: {points: [{lat, lon, count, name?}] (count'a gore azalan, maxPoints'e kesilmis), total (kesilenler dahil toplam), dots (cizilen isik noktasi sayisi = count > 0 olan nokta)}. */
    getUsers: () => ({ points: usersState.points.map((p) => ({ ...p })), total: usersState.total, dots: usersState.points.filter((p) => p.count > 0).length }),
    /** Gece ornek: {lit: isikli konum sayisi (maxPoints kesmesiz), glints: cizilen yildiz parlamasi}. */
    getUserStats: () => ({ lit: litCount, glints: glintCount, precise: precise?.stats() ?? null }),
    /** (11-29): gece yamasi durumu {level, tiles, requests, inflight, queued, failed, shown, limitHit}; yama yuklenmediyse null. */
    getPatchStats: () => patch?.stats() ?? null,
    dispose() {
      if (disposed) return;
      disposed = true;
      stopSpin(); // otomatik donus dongusu
      geo?.dispose(); // cizgi geometri/malzeme + etiket DOM
      geo = null;
      patch?.dispose(); // bekleyen karo istekleri abort, karo bitmap'leri, yama dokusu + canvas
      patch = null;
      overlay.dispose(); // dilim 3: surukleme dinleyicileri, isaretci GPU kaynagi, etiketler
      ro?.disconnect();
      ACTIVE.delete(el);
      disposables.forEach((d) => d.dispose?.());
      disposables.length = 0;
      if (composer) {
        composer.passes.forEach((p) => p.dispose?.()); // bloom hedefleri ve malzemeleri
        composer.dispose();
        composer = null;
      }
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
      vig.remove();
      if (vigPos !== null) el.style.position = vigPos;
    },
  };
  return api;
}

export default createEarth;
