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
const SNAP = 0.1; // konum 0.1 dereceye yuvarlanir: ayni kareye dusenler setUsers'ta birlesir

/** Agirlik dokusunu yukler; birikimli dagilim (CDF) dondurur. Hata: Error (sessiz duz dagitim yok). */
export async function loadWeights(url) {
  const img = new Image();
  img.src = url;
  try { await img.decode(); } catch (e) { throw new Error(`nufus agirlik dokusu yuklenemedi: ${url}`); }
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.drawImage(img, 0, 0, W, H);
  const px = cx.getImageData(0, 0, W, H).data;
  const cdf = new Float64Array(W * H);
  let s = 0;
  for (let i = 0; i < W * H; i++) {
    const v = px[4 * i] / 255;
    s += v > FLOOR ? (v - FLOOR) ** 1.2 : 0;
    cdf[i] = s;
  }
  if (!(s > 0)) throw new Error('nufus agirlik dokusu bos (hic isik yok)');
  return cdf;
}

/** Tohumlu, kararli uretec: points(n) ilk n noktayi verir (onbellekli; azalinca kesilir, artinca devam eder). */
export function createRandomUsers(cdf, seed) {
  const rnd = mulberry32(seed);
  const cache = [];
  const total = cdf[cdf.length - 1];
  const one = () => {
    const r = rnd() * total;
    let lo = 0, hi = cdf.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (cdf[m] < r) lo = m + 1; else hi = m; }
    const x = lo % W, y = (lo / W) | 0;
    const lon = -180 + ((x + rnd()) / W) * 360, lat = 90 - ((y + rnd()) / H) * 180;
    return { lat: Math.round(lat / SNAP) * SNAP, lon: Math.round(lon / SNAP) * SNAP, count: 1 };
  };
  return {
    points(n) {
      while (cache.length < n) cache.push(one());
      return cache.slice(0, n);
    },
  };
}
