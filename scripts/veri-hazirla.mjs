// Natural Earth (kamu malisi) -> public/geo/ kompakt dosyalar. Yeniden uretilebilir.
//   node scripts/veri-hazirla.mjs [--lang en|tr] [--ham <klasor>] [--cikti <klasor>]
// Varsayilan --lang en -> public/geo (NAME, Ingilizce); --lang tr -> public/geo/tr (NAME_TR, yoksa NAME). Ikisi de commit'li.
// Ham GeoJSON repoya girmez: varsayilan <os.tmpdir>/night-globe-ne (yoksa indirilir). Surum sabit (NE_TAG).
// Karanlik veri haritasi cizgileri (opt-in layers.dataMap): harita.bin, dil bagimsiz, yalniz --lang en kosusunda public/geo/ altina yazilir.
// Vektor zemin (kara, buzul, sehir alani, gol ucgenleri): kara.bin, ayni kosuda public/geo/ altina (bkz. AYAR.alan, haritaAlan).
// Tum veri Natural Earth (kamu mali); baska kaynak yok. harita.bin tur 3 (ilce) bos.
// Tartismali sinirlar Turkiye bakis acisiyla (NE point-of-view, ne_10m_admin_0_countries_tur): ulke cokgenleri (ulke.json, ulke
// izgarasi, yogunUlkeler alani) ve ulke kara siniri (harita.bin tur 1, bkz. povSinirlar). NE 5.1.2'de TUR icin yalniz ulke cokgeni
// var (sinir cizgisi dosyasi yok); sinir cizgisi cokgen kenarlarindan turetilir.
// Sehir dosyasi (.json): sutunlu {v, step, tc:[uzak, orta, yakin sayisi], n:[ad], la:[], lo:[]};
// siralama = once kademe, sonra oncelik (nufus; baskent x3) azalan.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

export const NE_TAG = 'v5.1.2';
const BASE = `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/${NE_TAG}/geojson`;

// Kademe ayarlari (olcumle secildi).
export const AYAR = {
  sehir: { kaynak: 'ne_10m_populated_places', step: 0.01, minPop: 100000, tier: [3000000, 800000], ilMerkezi: true, ek: true },
  // ulke adi + ulke izgarasi (TUR bakis acisi; yalniz 10m var). birlestir: Kibris'taki Ingiliz usleri (Akrotiri, Dhekelia) ayri ulke adi
  // almaz, hucreleri Kibris'a yazilir (sinir katmanindaki birlestir ile ayni).
  ulke: { kaynak: 'ne_10m_admin_0_countries_tur', step: 0.01, grid: 0.5, birlestir: { WSB: 'CYP', ESB: 'CYP' } },
  // Karanlik veri haritasi cizgileri (harita.bin): ulke kara siniri + il/eyalet (admin-1) + nehir + yol. Hepsi 10m.
  // tol: Douglas-Peucker toleransi (derece; 0.02 ~ 2.2 km, en yakin zoom 4.5'te < 1 px). Su gostergesi (boundary indicator) alinmaz.
  harita: {
    step: 0.01,
    katman: [
      // tur 0 kiyi: bos (kiyi cizgisi istemcide kara.bin kara/gol ucgenlerinin sinir kenarlarindan cikar; ek veri yok)
      { kaynak: null },
      // tur 1 ulke siniri: TUR cokgenlerinin kiyi olmayan kenarlari; kiyi = varsayilan NE cokgen setinde tek ulkeye ait kenar (ref).
      { kaynak: 'ne_10m_admin_0_countries_tur', ref: 'ne_10m_admin_0_countries', tol: 0.02,
        // Kibris: Ingiliz usleri (Akrotiri WSB, Dhekelia ESB, icindeki koy cepleriyle) ve BM ara bolgesi (CNM) ayri ulke gibi
        // cizilince adanin ortasi dugum oluyordu; Kibris'a katilir. KKTC siniri (CYN ile komsu kenarlar) kalir.
        birlestir: { WSB: 'CYP', ESB: 'CYP', CNM: 'CYP' } },
      // seyrek (km): ortalama birim boyu (ulke alani / ic sinir uzunlugu) bundan kucuk ulkelerin ic sinirlari alinmaz. NE bazi
      // ulkelerde il yerine belediye verir (K. Makedonya ~8 km, Slovenya ~5, Letonya ~10, BK ~21): yakinda karmasa yaratir.
      // Turkiye ~48 km, Italya ~24, Fransa ~39 kalir. Bkz. yogunUlkeler.
      // atla: ic sinirlari hic alinmayan ulkeler. CYP: yalniz guneyde il cizgisi var (kuzeyde yok), ada bu olcekte kucuk.
      // 'Unrecognized Admin-1 boundary' (ulkesiz; 4'u Kibris, 2'si Bati Sahra) alinmaz.
      { kaynak: 'ne_10m_admin_1_states_provinces_lines', tol: 0.02, disla: ['Admin-1 boundary indicator', 'Unrecognized Admin-1 boundary'], seyrek: 23, atla: ['CYP'] },
      // tur 3 ilce: bos (ilce cizgileri bu olcekte karmasa yaratiyor; tur yeri korunur, dosya bicimi ayni).
      { kaynak: null },
      // tur 4 ana nehir (scalerank <= 6), 5 otoyol (expressway 1), 6 ana yol (Major/Secondary Highway,
      // expressway 0), 7 ikincil nehir (scalerank > 6). Gol orta cizgisi, Road, Ferry, Unknown, Track alinmaz.
      { kaynak: 'ne_10m_rivers_lake_centerlines', tol: 0.02, filtre: (p) => p.featurecla === 'River' && p.scalerank <= 6 },
      { kaynak: 'ne_10m_roads', tol: 0.02, filtre: (p) => p.expressway === 1 },
      { kaynak: 'ne_10m_roads', tol: 0.03, filtre: (p) => p.expressway !== 1 && ['Major Highway', 'Secondary Highway'].includes(p.type) },
      { kaynak: 'ne_10m_rivers_lake_centerlines', tol: 0.02, filtre: (p) => p.featurecla === 'River' && !(p.scalerank <= 6) },
    ],
  },
  // Vektor zemin (kara.bin, tasarim tur 4): dolgu turleri cizim sirasiyla 0 kara, 1 buzul, 2 sehir alani, 3 buyuk gol
  // (scalerank <= 5), 4 kucuk gol. Kiyi cizgisi istemcide kara/gol ucgenlerinin sinir kenarlarindan cikar (ek veri yok). Olcum (gzip): kara ~286 KB, buzul ~70, sehir ~95, gol ~85.
  alan: {
    step: 0.01,
    katman: [
      { kaynak: ['ne_10m_land', 'ne_10m_minor_islands'], tol: 0.02 },
      { kaynak: ['ne_10m_glaciated_areas'], tol: 0.03, minAlan: 0.02 },
      { kaynak: ['ne_10m_urban_areas'], tol: 0.015, minAlan: 0.004 },
      { kaynak: ['ne_10m_lakes'], tol: 0.02, minAlan: 0.002, filtre: (p) => p.scalerank <= 5 },
      { kaynak: ['ne_10m_lakes'], tol: 0.02, minAlan: 0.002, filtre: (p) => !(p.scalerank <= 5) },
    ],
  },
};

/**
 * Ic siniri cok sik ulkeler: ortalama birim boyu ~ ulke alani (km^2) / ic sinir uzunlugu (km) < minKm olan ADM0_A3 kumesi.
 * lines: NE admin-1 sinir cizgileri (ADM0_A3), ulkeler: NE admin-0 cokgenleri (ADM0_A3). Alan: kure uzerinde halka alani (R 6371 km).
 */
export function yogunUlkeler(lines, ulkeler, minKm) {
  const R = Math.PI / 180, alan = new Map(), uz = new Map();
  for (const f of ulkeler.features) {
    const g = f.geometry;
    if (!g) continue;
    let a = 0;
    for (const P of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) {
      const r = P[0];
      for (let i = 0; i < r.length - 1; i++) a += (r[i + 1][0] - r[i][0]) * R * (2 + Math.sin(r[i][1] * R) + Math.sin(r[i + 1][1] * R));
    }
    const k = f.properties.ADM0_A3;
    alan.set(k, (alan.get(k) || 0) + Math.abs(a) * 6371 * 6371 / 2);
  }
  for (const f of lines.features) {
    const g = f.geometry, k = f.properties?.ADM0_A3;
    if (!g || !k || f.properties.FEATURECLA === 'Admin-1 boundary indicator') continue;
    let s = 0;
    for (const l of g.type === 'LineString' ? [g.coordinates] : g.coordinates) {
      for (let i = 1; i < l.length; i++) s += Math.hypot((l[i][0] - l[i - 1][0]) * Math.cos(l[i][1] * R), l[i][1] - l[i - 1][1]) * 111.2;
    }
    uz.set(k, (uz.get(k) || 0) + s);
  }
  return new Set([...uz].filter(([k, s]) => alan.has(k) && alan.get(k) / s < minKm).map(([k]) => k));
}

/**
 * Bakis acisi (POV) ulke cokgenlerinden ulke kara siniri: pov cokgenlerinin kiyi olmayan her kenari, bir kez. Kiyi = ref (varsayilan
 * NE ulke cokgenleri, kara tumuyle bolunmus) icinde yalniz bir kez gecen kenar. Iki ulkenin paylastigi kenar ve pov'un sahipsiz
 * biraktigi tartismali cebin kenari sinir olur (ref'te hic olmayan kenar da: pov'un yeni cizgisi). pov'da birlesen bolgenin eski ic
 * siniri pov'da yoktur. NE 10m'de komsu cokgenler ayni koseleri paylasir (varsayilan cokgenlerden turetilen sinir
 * ne_10m_admin_0_boundary_lines_land ile ayni cikar: 233 009 / 235 198 km).
 * Kenar anahtari 1e-6 derecede yuvarlanir. Donus: LineString FeatureCollection (halka boyunca ardisik kenarlar tek parca).
 * birlestir {ADM0_A3: grup}: ayni gruptaki birimlerin aralarindaki kenar cizilmez (or. Kibris'taki Ingiliz usleri ve BM ara bolgesi
 * Kibris'a katilir). pov'da olmayan ama ref'te olan birim (ara bolge) de bu tabloyla gruba girer; yoksa sahipsiz cep sayilir.
 */
export function povSinirlar(pov, ref, birlestir = {}) {
  const r = (p) => `${Math.round(p[0] * 1e6)},${Math.round(p[1] * 1e6)}`;
  const ek = (a, b) => { const ka = r(a), kb = r(b); return ka < kb ? `${ka};${kb}` : `${kb};${ka}`; };
  const halkalar = (g) => (!g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []).flat();
  const say = new Map();
  for (const f of ref.features) for (const h of halkalar(f.geometry)) for (let i = 1; i < h.length; i++) {
    const k = ek(h[i - 1], h[i]);
    say.set(k, (say.get(k) || 0) + 1);
  }
  // ic kenar: ayni gruptan iki birimin paylastigi kenar (grup yalniz birlestir'deki birimlere verilir)
  const grp = (p) => birlestir[p?.ADM0_A3] ?? p?.ADM0_A3 ?? null;
  const sahip = new Map(), kez = new Map(), povKod = new Set(pov.features.map((f) => f.properties?.ADM0_A3));
  const ekSay = (f) => { for (const h of halkalar(f.geometry)) for (let i = 1; i < h.length; i++) {
    const k = ek(h[i - 1], h[i]);
    if (!sahip.has(k)) sahip.set(k, new Set());
    sahip.get(k).add(grp(f.properties));
    kez.set(k, (kez.get(k) || 0) + 1);
  } };
  if (Object.keys(birlestir).length) {
    for (const f of pov.features) ekSay(f);
    for (const f of ref.features) if (f.properties?.ADM0_A3 in birlestir && !povKod.has(f.properties.ADM0_A3)) ekSay(f);
  }
  const ic = (k) => { const s = sahip.get(k); return !!s && s.size === 1 && !s.has(null) && kez.get(k) >= 2; };
  const yazildi = new Set(), out = [];
  for (const f of pov.features) for (const h of halkalar(f.geometry)) {
    let run = null;
    for (let i = 1; i < h.length; i++) {
      const k = ek(h[i - 1], h[i]);
      if (say.get(k) === 1 || yazildi.has(k) || ic(k)) { run = null; continue; }
      yazildi.add(k);
      if (!run) { run = [h[i - 1]]; out.push(run); }
      run.push(h[i]);
    }
  }
  return { type: 'FeatureCollection', features: out.map((c) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: c } })) };
}

export async function indir(hamDir, adlar) {
  fs.mkdirSync(hamDir, { recursive: true });
  for (const ad of adlar) {
    const f = path.join(hamDir, `${ad}.geojson`);
    if (fs.existsSync(f) && fs.statSync(f).size > 1000) continue;
    const r = await fetch(`${BASE}/${ad}.geojson`, { signal: AbortSignal.timeout(300000) });
    if (!r.ok) throw new Error(`${ad}: HTTP ${r.status}`);
    fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()));
  }
}

/**
 * Natural Earth ad duzeltmeleri (sehir ve ulke adlari), anahtar `ADM0_A3:NAME`. Eski ya da resmi olmayan adlar (Icel -> Mersin, 2002;
 * Afyon -> Afyonkarahisar, 2004; Elâzığ -> Elazığ, 2018) ve yerlesik Turkce yazimlar. null = kaydi at (cift nokta).
 */
export const AD_DUZELT = {
  'TUR:Icel': { en: 'Mersin' },
  'CYP:Lemosos': { en: 'Limassol' },
  'CYP:Larnaka': { en: 'Larnaca' },
  'LBN:Ṭarābulus': { en: 'Tripoli' }, // Arapca harf cevirisi; NAME_EN ile ayni
  'SDN:Ad Damazīn': { en: 'Ad-Damazin' },
  'YEM:Zabīd': { en: 'Zabid' },
  'TUR:Corum': { en: 'Çorum' },
  'TUR:Afyon': { en: 'Afyonkarahisar', tr: 'Afyonkarahisar' },
  'TUR:Elâzığ': { en: 'Elazığ', tr: 'Elazığ' },
  'TUR:Sakarya': { en: 'Adapazarı', tr: 'Adapazarı' }, // il merkezi kaydi; ayni yerdeki ikinci nokta atilir
  'TUR:Adapazarı': null,
  'SYR:Al Hasakah': { tr: 'Haseke' },
  // ulke adlari (ulke.json): Turkiye'nin resmi kullanimi (TUR bakis acisi); haritada yaygin kisaltma (tam ad 25-29 harf, komsu ulkeye tasiyordu)
  'CYP:Cyprus': { tr: 'GKRY' }, // Guney Kibris Rum Yonetimi
  'CYN:N. Cyprus': { tr: 'KKTC' }, // Kuzey Kibris Turk Cumhuriyeti
  'SYR:Idlib': { tr: 'İdlib' },
  'LBN:Nabatiye et Tahta': { en: 'Nabatieh' }, // Ingilizcede yaygin yazim
  'SYR:Al Qunaytirah': { en: 'Quneitra' },
  'EGY:El Mansura': { en: 'Mansoura' },
};

// tr: Rumence virgullu s/t (U+0219/U+021B) Turkce yazimda cengelli s/t (U+015F/U+0163) olur (Bukres, Temesvar, Yas).
// Turk alfabesinde t-cedilla ve a-breve yok: t ve a yazilir (Galati, Braila)
const trHarf = (s) => s.replace(/[șş]/g, 'ş').replace(/[ȘŞ]/g, 'Ş').replace(/[țţ]/g, 't').replace(/[ȚŢ]/g, 'T').replace(/ă/g, 'a').replace(/Ă/g, 'A');

/**
 * Natural Earth'te hic olmayan il merkezleri (Turkiye'nin 1989-1999 arasi kurulan 9 ili). Kaynak: Wikidata (CC0), il ogesinin
 * baskenti (P36) olan sehrin koordinati (P625) ve nufusu (P1082, sorguda donen en buyuk deger; yalniz sira icin). Sorgu:
 * ?il wdt:P31 wd:Q48336; wdt:P36 ?sehir. ?sehir wdt:P625 ?k; wdt:P1082 ?n. Alanlar NE populated_places adlariyla ayni.
 */
export const EK_SEHIR = [
  ['Aksaray', 'Aksaray', 38.3686, 34.0297, 253113, 'Q182025'],
  ['Osmaniye', 'Osmaniye', 37.075, 36.25, 252186, 'Q181379'],
  ['Düzce', 'Düzce', 40.841667, 31.158333, 240633, 'Q206885'],
  ['Iğdır', 'Iğdır', 39.92371, 44.045, 137613, 'Q483331'],
  ['Yalova', 'Yalova', 40.655556, 29.275, 133109, 'Q205942'],
  ['Şırnak', 'Şırnak', 37.516389, 42.461111, 93431, 'Q131495'],
  ['Bartın', 'Bartın', 41.634444, 32.3375, 84626, 'Q211805'],
  ['Bayburt', 'Bayburt', 40.254639, 40.226, 45081, 'Q211828'],
  ['Ardahan', 'Ardahan', 41.116667, 42.7, 23295, 'Q202188'],
].map(([NAME, NAME_TR, LATITUDE, LONGITUDE, POP_MAX, wikidata]) => ({
  properties: { ADM0_A3: 'TUR', NAME, NAME_TR, LATITUDE, LONGITUDE, POP_MAX, ADM0CAP: 0, FEATURECLA: 'Admin-1 capital', wikidata },
}));

/** Ad secimi: en = NAME; tr = NAME_TR (yoksa NAME; Rumence harfler Turkce yazima, trHarf); AD_DUZELT once gelir. null = kaydi at. */
export const adSec = (p, lang) => {
  const d = AD_DUZELT[`${p.ADM0_A3}:${p.NAME}`];
  if (d === null) return null;
  if (d?.[lang]) return d[lang];
  return lang === 'tr' ? trHarf((p.NAME_TR || '').trim() || p.NAME) : p.NAME;
};

/** Sehirleri kademeye ayirir; sirali sutunlu nesne dondurur. */
export function sehirler(geo, { step, minPop, tier, ilMerkezi = false, ek = false }, lang = 'en') {
  const S = 1 / step;
  const L = [...geo.features, ...(ek ? EK_SEHIR : [])] // ek: EK_SEHIR (NE'de olmayan il merkezleri)
    .map((f) => {
      const p = f.properties, pop = p.POP_MAX || 0, cap = p.ADM0CAP === 1, il = p.FEATURECLA === 'Admin-1 capital';
      return { ad: adSec(p, lang), la: Math.round(p.LATITUDE * S), lo: Math.round(p.LONGITUDE * S), pop, cap, il, skor: pop * (cap ? 3 : 1) };
    })
    // il (admin-1) merkezi nufustan bagimsiz alinir: Girne, Gazimagusa, Canakkale, Mardin gibi < minPop merkezler eksik kaliyordu
    // ve oradaki kullanici noktasi en yakin buyuk sehrin adini aliyordu. Kademe yine nufustan (kucuk merkez kademe 2: yalniz yakinda).
    .filter((s) => s.ad && (s.pop >= minPop || s.cap || (ilMerkezi && s.il)));
  const t = (s) => (s.skor >= tier[0] ? 0 : s.skor >= tier[1] ? 1 : 2);
  L.sort((a, b) => t(a) - t(b) || b.skor - a.skor || (a.ad < b.ad ? -1 : 1));
  const tc = [0, 0, 0];
  for (const s of L) tc[t(s)]++;
  return { v: 1, lang, step, tc, n: L.map((s) => s.ad), la: L.map((s) => s.la), lo: L.map((s) => s.lo) };
}

/**
 * Ulkeler. Ad = NAME_TR (yoksa NAME), etiket noktasi LABEL_Y/LABEL_X, oncelik MIN_LABEL (kucuk = buyuk ulke).
 * Izgara: grid derecelik esdikdortgen (satir 0 = kuzey 90), hucre merkezi cokgen icindeyse ulke no + 1 (cift-tek kurali, satir taramasi).
 * Merkezi bos kalan kiyi hucresi yarim izgaradaki ceyrek noktalarin cogunlugunu alir.
 * Hucresi kalmayan kucuk ulke (nufus >= 1 milyon) etiket noktasinin bos hucresine yazilir. RLE: [deger, uzunluk, ...] satir satir birlesik.
 */
export function ulkeler(geo, { step, grid, birlestir = {} }, lang = 'en') {
  const S = 1 / step, W = Math.round(360 / grid), H = Math.round(180 / grid);
  const T = geo.features
    .map((f) => ({ p: f.properties, g: f.geometry }))
    .filter((u) => u.g && Number.isFinite(u.p.LABEL_X) && Number.isFinite(u.p.LABEL_Y))
    .sort((a, b) => (a.p.MIN_LABEL ?? 9) - (b.p.MIN_LABEL ?? 9) || (b.p.POP_EST || 0) - (a.p.POP_EST || 0));
  // birlestir {ADM0_A3: hedef}: birim listeye girmez, hucreleri hedefin numarasini alir (hedef yoksa kendisi kalir)
  const L = T.filter((u) => !(u.p.ADM0_A3 in birlestir && T.some((h) => h.p.ADM0_A3 === birlestir[u.p.ADM0_A3])));
  const no = (u) => { const h = L.findIndex((x) => x.p.ADM0_A3 === birlestir[u.p.ADM0_A3]); return u.p.ADM0_A3 in birlestir && h >= 0 ? h : L.indexOf(u); };
  const cells = new Uint16Array(W * H), ince = new Uint16Array(4 * W * H);
  // Tarama: g derece izgarada hucre merkezi cokgen icindeyse no + 1 yaz; yazilan hucre sayisini dondurur.
  const tara = (u, i, arr, g, w, h) => {
    const polys = u.g.type === 'Polygon' ? [u.g.coordinates] : u.g.type === 'MultiPolygon' ? u.g.coordinates : [];
    let n = 0;
    for (const rings of polys) {
      for (let y = 0; y < h; y++) {
        const lat = 90 - (y + 0.5) * g, xs = [];
        for (const ring of rings) {
          for (let k = 0, j = ring.length - 1; k < ring.length; j = k++) {
            const [x1, y1] = ring[j], [x2, y2] = ring[k];
            if ((y1 > lat) !== (y2 > lat)) xs.push(x1 + ((lat - y1) / (y2 - y1)) * (x2 - x1));
          }
        }
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          for (let x = Math.ceil((xs[k] + 180) / g - 0.5); x + 0.5 <= (xs[k + 1] + 180) / g; x++) {
            if (x >= 0 && x < w) { arr[y * w + x] = i + 1; n++; }
          }
        }
      }
    }
    return n;
  };
  T.forEach((u) => {
    const i = no(u);
    const n = tara(u, i, cells, grid, W, H);
    tara(u, i, ince, grid / 2, 2 * W, 2 * H);
    if (n === 0 && (u.p.POP_EST || 0) >= 1e6) { // cok kucuk ulke (Vatikan, Monako) kiyi hucresini kapmasin
      const x = Math.min(W - 1, Math.floor((u.p.LABEL_X + 180) / grid)), y = Math.min(H - 1, Math.floor((90 - u.p.LABEL_Y) / grid));
      if (!cells[y * W + x]) cells[y * W + x] = i + 1;
    }
  });
  // Kiyi hucresi: merkezi denizde kalan hucre, ceyrek noktalarinin (yarim izgara) cogunlugundaki ulkeyi alir
  // (esitlikte ilk bulunan). Larnaka gibi kiyi sehri komsu ulkenin hucresine dusmesin.
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (cells[y * W + x]) continue;
    const say = new Map();
    for (const [dy, dx] of [[0, 0], [0, 1], [1, 0], [1, 1]]) { const v = ince[(2 * y + dy) * 2 * W + 2 * x + dx]; if (v) say.set(v, (say.get(v) || 0) + 1); }
    let en = 0, ec = 0;
    for (const [v, c] of say) if (c > ec) { en = v; ec = c; }
    if (en) cells[y * W + x] = en;
  }
  const rle = [];
  for (let i = 0; i < cells.length;) {
    let j = i;
    while (j < cells.length && cells[j] === cells[i]) j++;
    rle.push(cells[i], j - i);
    i = j;
  }
  return {
    v: 1, step, grid, w: W, h: H,
    n: L.map((u) => adSec(u.p, lang)),
    la: L.map((u) => Math.round(u.p.LABEL_Y * S)), lo: L.map((u) => Math.round(u.p.LABEL_X * S)),
    rle,
  };
}

/** Douglas-Peucker (duzlem, derece). pts: [[lon, lat]]; uclar korunur. */
export function sadelestir(pts, tol) {
  if (pts.length < 3 || !(tol > 0)) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop();
    const [ax, ay] = pts[a], [bx, by] = pts[b], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    let md = -1, mi = -1;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = pts[i];
      const t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
      const ex = ax + t * dx - px, ey = ay + t * dy - py, d = ex * ex + ey * ey;
      if (d > md) { md = d; mi = i; }
    }
    if (md > tol * tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Uc uca degen parcalari zincirler (yon gerekirse cevrilir): daha az parca, daha iyi sadelestirme. Sirasi belirleyici. */
export function zincirle(parts) {
  const key = (p) => `${p[0]},${p[1]}`;
  const ends = new Map();
  const add = (k, i) => (ends.get(k) || ends.set(k, []).get(k)).push(i);
  parts.forEach((l, i) => { add(key(l[0]), i); add(key(l[l.length - 1]), i); });
  const used = new Uint8Array(parts.length), out = [];
  const next = (k) => (ends.get(k) || []).find((j) => !used[j]);
  for (let i = 0; i < parts.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    let c = parts[i].slice();
    for (let dir = 0; dir < 2; dir++) {
      for (;;) {
        const k = key(c[c.length - 1]), j = next(k);
        if (j === undefined) break;
        used[j] = 1;
        const l = parts[j];
        c = c.concat((key(l[0]) === k ? l : l.slice().reverse()).slice(1));
      }
      c.reverse();
    }
    out.push(c);
  }
  return out;
}

const uint = (out, v) => { while (v >= 128) { out.push((v % 128) | 128); v = Math.floor(v / 128); } out.push(v); }; // LEB128
const vint = (out, v) => uint(out, v < 0 ? -2 * v - 1 : 2 * v); // zigzag

/**
 * Harita cizgileri -> harita.bin (NGB2). katmanlar: [{geo, tol, disla?, minSpan?}] (sira = tur: 0 kiyi, 1 ulke, 2 il).
 * Bicim: 'NGB2', uvarint S (1/step), uvarint K (tur sayisi), K x uvarint n_t (turun cizgi sayisi), sonra tur sirasiyla tum cizgiler:
 * uvarint k (>= 2), k x (zigzag varint dlon, dlat). varint = LEB128 (7 bit, dusuk once), S biriminde; fark akistaki bir onceki
 * noktaya gore (ilk nokta 0,0'a). Parcalar uc uca zincirlenir, Douglas-Peucker (tol derece), kuantize; ardisik ayni nokta atilir,
 * 2 noktadan kisa cizgi ve kapsama kutusu minSpan dereceden kucuk cizgi (kiyi: minik adacik) yazilmaz.
 * disla: FEATURECLA degeri bu listede olan oge alinmaz. filtre(properties): false donen oge alinmaz.
 */
export function haritaCizgi(katmanlar, { step }) {
  const parcala = (g, disla = [], filtre = null) => g.features.flatMap((f) => {
    if (!f.geometry || disla.includes(f.properties?.FEATURECLA) || (filtre && !filtre(f.properties || {}))) return [];
    return f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [];
  });
  const S = Math.round(1 / step);
  const span = (l) => {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of l) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    return Math.max(x1 - x0, y1 - y0);
  };
  const L = katmanlar.map(({ geo, tol, disla, filtre, minSpan = 0 }) => zincirle(parcala(geo, disla, filtre))
    .filter((l) => !(minSpan > 0) || span(l) >= minSpan)
    .map((l) => {
      const q = sadelestir(l, tol).map(([x, y]) => [Math.round(x * S), Math.round(y * S)]);
      return q.filter((p, i) => i === 0 || p[0] !== q[i - 1][0] || p[1] !== q[i - 1][1]);
    }).filter((l) => l.length >= 2));
  const out = [78, 71, 66, 50]; // 'NGB2'
  uint(out, S); uint(out, L.length);
  for (const t of L) uint(out, t.length);
  let px = 0, py = 0, np = 0;
  for (const l of L.flat()) {
    uint(out, l.length);
    for (const [x, y] of l) { vint(out, x - px); vint(out, y - py); px = x; py = y; }
    np += l.length;
  }
  return { buf: Buffer.from(out), n: L.map((t) => t.length), np };
}

/**
 * Kara testi: cokgen katmanlarindan (lon, lat) -> karada mi (cift-tek kurali, tum halkalar). Halkalar haritaAlan ile ayni sadelestirme
 * ve kuantizasyondan gecer (cizgiler gorunen kiyiya gore kirpilir). Hiz: 0.1 derecelik enlem bantlarina dagitilmis kenarlar.
 */
export function karaTesti(geos, { tol, step }) {
  const S = Math.round(1 / step), B = 10, bands = new Map();
  for (const geo of geos) for (const f of geo.features) {
    const g = f.geometry;
    const P = !g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    for (const poly of P) for (const r0 of poly) {
      const r = sadelestir(r0, tol).map(([x, y]) => [Math.round(x * S) / S, Math.round(y * S) / S]);
      for (let i = 1; i < r.length; i++) {
        const [x1, y1] = r[i - 1], [x2, y2] = r[i];
        if (y1 === y2) continue;
        const e = [x1, y1, x2, y2];
        for (let b = Math.floor(Math.min(y1, y2) * B); b <= Math.floor(Math.max(y1, y2) * B); b++) {
          (bands.get(b) || bands.set(b, []).get(b)).push(e);
        }
      }
    }
  }
  return (x, y) => {
    let inside = false;
    for (const [x1, y1, x2, y2] of bands.get(Math.floor(y * B)) || []) {
      if ((y1 > y) !== (y2 > y) && x < x1 + ((y - y1) / (y2 - y1)) * (x2 - x1)) inside = !inside;
    }
    return inside;
  };
}

/** Halka alani (duzlem, derece^2; isaretli). */
const halkaAlan = (r) => {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]);
  return a / 2;
};

/**
 * Ucgen agi kenar bolme: maxEdge dereceden (boylam cos(enlem) ile olceklenir) uzun HER kenar ortasindan bolunur. Olcut kenara bagli
 * (iki komsu ucgen ayni kenari ayni orta noktayla boler): T-kavsak ve kure uzerinde catlak olmaz. Kure kabuguna oturan ucgenler kirisle
 * yuzeyin altina cokmez (2 derecede sarkma 1.5e-4 R). V: [[x, y]] (yerinde buyur), T: [a, b, c, ...] -> yeni T.
 */
export function kenarBol(V, T, maxEdge) {
  const uzun = (a, b) => {
    const [x1, y1] = V[a], [x2, y2] = V[b];
    return Math.max(Math.abs(x2 - x1) * Math.cos(((y1 + y2) / 2) * Math.PI / 180), Math.abs(y2 - y1)) > maxEdge;
  };
  const orta = new Map();
  const mid = (a, b) => {
    const k = a < b ? `${a},${b}` : `${b},${a}`;
    let m = orta.get(k);
    if (m === undefined) { m = V.length; V.push([(V[a][0] + V[b][0]) / 2, (V[a][1] + V[b][1]) / 2]); orta.set(k, m); }
    return m;
  };
  for (let tur = 0; tur < 24; tur++) {
    const N = [];
    let bol = false;
    for (let i = 0; i < T.length; i += 3) {
      const a = T[i], b = T[i + 1], c = T[i + 2];
      const ab = uzun(a, b), bc = uzun(b, c), ca = uzun(c, a);
      if (!ab && !bc && !ca) { N.push(a, b, c); continue; }
      bol = true;
      if (ab && bc && ca) {
        const x = mid(a, b), y = mid(b, c), z = mid(c, a);
        N.push(a, x, z, x, b, y, z, y, c, x, y, z);
      } else if (ab && bc) { const x = mid(a, b), y = mid(b, c); N.push(a, x, c, x, y, c, x, b, y); }
      else if (bc && ca) { const y = mid(b, c), z = mid(c, a); N.push(b, y, a, y, z, a, y, c, z); }
      else if (ca && ab) { const z = mid(c, a), x = mid(a, b); N.push(c, z, b, z, x, b, z, a, x); }
      else if (ab) { const x = mid(a, b); N.push(a, x, c, x, b, c); }
      else if (bc) { const y = mid(b, c); N.push(b, y, a, y, c, a); }
      else { const z = mid(c, a); N.push(c, z, b, z, a, b); }
    }
    T = N;
    if (!bol) break;
  }
  return T;
}

/**
 * Alan katmanlari -> kara.bin (NGP1): sirayla cizilen dolgu turleri (0 kara, 1 buzul, 2 sehir alani, 3 gol). katmanlar:
 * [{geos: [geo], tol, minAlan?, filtre?(properties)}]. Her cokgen halkasi Douglas-Peucker (tol), S biriminde kuantize, minAlan (derece^2) alti halka atilir;
 * earcut (three ShapeUtils; yalniz bu betikte, istemci paketine girmez). Kenar bolme varsayilan istemcide (maxEdge 0; dosyada bolmek
 * gzip'i ~%60 buyutur). Bicim: 'NGP1', uvarint S, uvarint K, K x (uvarint nv, uvarint nt), sonra turlerin tum koseleri (zigzag
 * varint dlon, dlat; akista bir oncekine gore, ilki 0,0'a), sonra turlerin ucgen indisleri (tur ici yerel, zigzag varint, bir
 * onceki indise gore).
 */
export async function haritaAlan(katmanlar, { step, maxEdge = 0 }) {
  const { ShapeUtils, Vector2 } = await import('three');
  const S = Math.round(1 / step);
  const turler = katmanlar.map(({ geos, tol, minAlan = 0, filtre = null }) => {
    const V = [], T = [], vk = new Map();
    const vid = (p) => {
      const k = `${p[0]},${p[1]}`;
      let i = vk.get(k);
      if (i === undefined) { i = V.length; V.push([p[0] / S, p[1] / S]); vk.set(k, i); }
      return i;
    };
    const halka = (r) => {
      const q = sadelestir(r, tol).map(([x, y]) => [Math.round(x * S), Math.round(y * S)])
        .filter((p, i, a) => i === 0 || p[0] !== a[i - 1][0] || p[1] !== a[i - 1][1]);
      if (q.length > 1 && q[0][0] === q[q.length - 1][0] && q[0][1] === q[q.length - 1][1]) q.pop();
      return q.length >= 3 && Math.abs(halkaAlan(q)) / (S * S) >= minAlan ? q : null;
    };
    for (const geo of geos) for (const f of geo.features) {
      if (filtre && !filtre(f.properties || {})) continue;
      const g = f.geometry;
      const P = !g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
      for (const poly of P) {
        const dis = halka(poly[0]);
        if (!dis) continue;
        const del = poly.slice(1).map(halka).filter(Boolean);
        const v2 = (r) => r.map(([x, y]) => new Vector2(x, y));
        const tum = [dis, ...del].flat();
        for (const [a, b, c] of ShapeUtils.triangulateShape(v2(dis), del.map(v2))) {
          const ia = vid(tum[a]), ib = vid(tum[b]), ic = vid(tum[c]);
          if (ia !== ib && ib !== ic && ic !== ia) T.push(ia, ib, ic);
        }
      }
    }
    const Tb = maxEdge > 0 ? kenarBol(V, T, maxEdge) : T;
    // koseler halka sirasinda kalir (kose farklari kucuk); ilk kullanim sirasina dizmek olculdu: kara +%24 gzip
    return { V: V.map(([x, y]) => [Math.round(x * S), Math.round(y * S)]), T: Tb };
  });
  const out = [78, 71, 80, 49]; // 'NGP1'
  uint(out, S); uint(out, turler.length);
  for (const t of turler) { uint(out, t.V.length); uint(out, t.T.length / 3); }
  let px = 0, py = 0;
  for (const t of turler) for (const [x, y] of t.V) { vint(out, x - px); vint(out, y - py); px = x; py = y; }
  for (const t of turler) { let p = 0; for (const i of t.T) { vint(out, i - p); p = i; } }
  return { buf: Buffer.from(out), nv: turler.map((t) => t.V.length), nt: turler.map((t) => t.T.length / 3) };
}

const gz = (b) => zlib.gzipSync(b, { level: 9 }).length;

export async function calistir({ ham, cikti, lang = 'en' }) {
  const neKat = [...new Set([...AYAR.harita.katman.flatMap((k) => [k.kaynak, k.ref]).filter(Boolean),
    ...AYAR.alan.katman.flatMap((k) => k.kaynak)])];
  await indir(ham, [AYAR.sehir.kaynak, AYAR.ulke.kaynak, ...(lang === 'en' ? neKat : [])]);
  fs.mkdirSync(cikti, { recursive: true });
  const rapor = [];
  const yaz = (ad, buf, ek) => {
    fs.writeFileSync(path.join(cikti, ad), buf);
    rapor.push({ dosya: ad, ham: buf.length, gzip: gz(buf), ...ek });
  };
  const a = AYAR.sehir;
  const s = sehirler(JSON.parse(fs.readFileSync(path.join(ham, `${a.kaynak}.geojson`), 'utf8')), a, lang);
  yaz('sehir.json', Buffer.from(JSON.stringify(s)), { sehir: s.n.length, tc: s.tc.join('/') });
  const u = AYAR.ulke;
  const k = ulkeler(JSON.parse(fs.readFileSync(path.join(ham, `${u.kaynak}.geojson`), 'utf8')), u, lang);
  yaz('ulke.json', Buffer.from(JSON.stringify(k)), { ulke: k.n.length, rle: k.rle.length / 2 });
  if (lang === 'en') { // harita.bin dil bagimsiz: yalniz kok geo/ klasorune
    const h = AYAR.harita, rd = (n) => JSON.parse(fs.readFileSync(path.join(ham, `${n}.geojson`), 'utf8'));
    const geoOf = (k) => (!k.kaynak ? { features: [] } : k.ref ? povSinirlar(rd(k.kaynak), rd(k.ref), k.birlestir) : rd(k.kaynak));
    const ulkeGeo = rd(AYAR.ulke.kaynak);
    const r = haritaCizgi(h.katman.map((k) => {
      const geo = geoOf(k);
      if (!k.seyrek) return { ...k, geo };
      const yogun = new Set([...yogunUlkeler(geo, ulkeGeo, k.seyrek), ...(k.atla || [])]);
      console.log(`  il cizgisi alinmayan ulkeler (birim < ${k.seyrek} km): ${[...yogun].sort().join(' ')}`);
      return { ...k, geo, filtre: (p) => !yogun.has(p.ADM0_A3) };
    }), h);
    yaz('harita.bin', r.buf, { kiyi: r.n[0], ulke: r.n[1], il: r.n[2], ilce: r.n[3], nehir: `${r.n[4]}/${r.n[7]}`, yol: `${r.n[5]}/${r.n[6]}`, nokta: r.np });
    const A = AYAR.alan;
    const ka = await haritaAlan(A.katman.map((k) => ({ ...k, geos: k.kaynak.map(rd) })), A);
    yaz('kara.bin', ka.buf, { kose: ka.nv.join('/'), ucgen: ka.nt.join('/') });
  }
  return rapor;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2);
  const arg = (k, d) => (a.includes(k) ? a[a.indexOf(k) + 1] : d);
  const ham = arg('--ham', path.join(os.tmpdir(), 'night-globe-ne'));
  const lang = arg('--lang', 'en');
  if (lang !== 'en' && lang !== 'tr') throw new Error(`--lang en|tr bekleniyor: ${lang}`);
  const geoDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'geo');
  const cikti = arg('--cikti', lang === 'tr' ? path.join(geoDir, 'tr') : geoDir);
  console.table(await calistir({ ham, cikti, lang }));
}
