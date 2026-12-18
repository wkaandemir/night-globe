// demo kaydiricisi icin nufusa agirlikli rastgele kullanici ureteci.
// TEST VERISI: gercek kullanici degil. Kutuphane cekirdeginde DEGIL (yalniz demo).
// Agirlik: NASA Black Marble gece dokusu (public/textures/earth-night-2k.jpg) parlakligi = nufus vekili;
// okyanus/bos alan ~0 (esik alti 0). Doku yuklenemezse HATA firlatir (duz dagitima dusmez: okyanusa nokta koymaz).
// Sabit tohum: ayni tohumla ilk N nokta her zaman ayni; N artinca yeni noktalar eklenir, azalinca son eklenenler cikar.

export function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const W = 1024, H = 512; // agirlik izgarasi (0.35 derece)
const FLOOR = 0.06; // bu parlakligin alti agirlik 0 (okyanus, golge, gurultu)
const SNAP = 0.0001; // konum 1e-4 dereceye (~11 m) yuvarlanir: yakin zoomda tam konum noktalari 0.1 derecelik izgaraya oturmasin

async function pixels(url, w, h, what) {
  const img = new Image();
  img.src = url;
  try { await img.decode(); } catch (e) { throw new Error(`${what} yuklenemedi: ${url}`); }
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.drawImage(img, 0, 0, w, h);
  return cx.getImageData(0, 0, w, h).data;
}

/** Kara maskesi (gunduz dokusu, earth shader okyanus esigiyle ayni fikir: mavi baskin = deniz). 1 kara, 0 deniz. */
export function landMask(px, w, h) {
  const m = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) m[i] = px[4 * i + 2] - Math.max(px[4 * i], px[4 * i + 1]) > LAND_SEA ? 0 : 1;
  return { m, w, h };
}
const LW = 4096, LH = 2048; // kara maskesi ~0.09 derece (~10 km)
const LAND_SEA = 6; // sRGB birimi: b - max(r, g) bunun ustu deniz

/**
 * Agirlik dokusunu yukler; birikimli dagilim (CDF) dondurur. Hata: Error (sessiz duz dagitim yok).
 * landUrl verilirse cdf.land kara maskesi tasir: hucre icindeki konum karaya dusene dek yeniden cekilir (kiyida denize nokta yok).
 */
export async function loadWeights(url, landUrl) {
  const px = await pixels(url, W, H, 'nufus agirlik dokusu');
  const cdf = new Float64Array(W * H);
  let s = 0;
  for (let i = 0; i < W * H; i++) {
    const v = px[4 * i] / 255;
    s += v > FLOOR ? (v - FLOOR) ** 1.2 : 0;
    cdf[i] = s;
  }
  if (!(s > 0)) throw new Error('nufus agirlik dokusu bos (hic isik yok)');
  if (landUrl) cdf.land = landMask(await pixels(landUrl, LW, LH, 'kara maskesi dokusu'), LW, LH);
  return cdf;
}

const onLand = (land, lat, lon) => {
  if (!land) return true;
  const x = Math.min(land.w - 1, Math.floor(((lon + 180) / 360) * land.w)), y = Math.min(land.h - 1, Math.floor(((90 - lat) / 180) * land.h));
  return land.m[y * land.w + x] === 1;
};

/** Tohumlu, kararli uretec: points(n) ilk n noktayi verir (onbellekli; azalinca kesilir, artinca devam eder). */
export function createRandomUsers(cdf, seed) {
  const rnd = mulberry32(seed);
  const cache = [];
  const total = cdf[cdf.length - 1];
  const one = () => {
    let lat = 0, lon = 0, cx = 0, cy = 0;
    // kara maskesi varsa: once hucre icinde 8 deneme, olmazsa yeni hucre; en cok 64 deneme (sonsuz dongu yok)
    for (let k = 0; k < 64; k++) {
      if (k % 8 === 0) {
        const r = rnd() * total;
        let lo = 0, hi = cdf.length - 1;
        while (lo < hi) { const m = (lo + hi) >> 1; if (cdf[m] < r) lo = m + 1; else hi = m; }
        cx = lo % W; cy = (lo / W) | 0;
      }
      lon = -180 + ((cx + rnd()) / W) * 360; lat = 90 - ((cy + rnd()) / H) * 180;
      if (onLand(cdf.land, lat, lon)) break;
    }
    return { lat: Math.round(lat / SNAP) * SNAP, lon: Math.round(lon / SNAP) * SNAP, count: 1 };
  };
  return {
    points(n) {
      while (cache.length < n) cache.push(one());
      return cache.slice(0, n);
    },
  };
}
