// Ton eslemesi telafisi (tasarim tur 2). Renderer ACESFilmic + sRGB cikis kullanir; duz bir rengi (harita zemini, kisi noktasi)
// shader'a oldugu gibi vermek ekranda baska renk uretir: koyular daha koyu (#1e2636 -> ~#0c1424), doygun turuncu kreme kayar.
// acesInv(hex): ekranda TAM o hex'i verecek lineer girisi bulur (three.js ACESFilmicToneMapping, pozlama 1, tersine yineleme).
// Yalniz tembel parcalarda (datamap, precise) kullanilir; cekirdege girmez.
import * as THREE from 'three';

const IN = [[0.59719, 0.35458, 0.04823], [0.076, 0.90834, 0.01566], [0.0284, 0.13383, 0.83777]];
const OUT = [[1.60475, -0.53108, -0.07367], [-0.10208, 1.10813, -0.00605], [-0.00327, -0.07276, 1.07602]];
const mul = (m, v) => m.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
const fit = (v) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);

/** three.js ACESFilmicToneMapping (pozlama 1): lineer giris -> lineer cikis [0, 1]. Saf. */
export function aces(rgb) {
  return mul(OUT, mul(IN, rgb.map((c) => c / 0.6)).map(fit)).map((c) => Math.min(1, Math.max(0, c)));
}

const err = (x, t) => { const y = aces(x); return Math.max(...t.map((v, k) => Math.abs(v - y[k]))); };
const det3 = (f) => f(0, 0) * (f(1, 1) * f(2, 2) - f(1, 2) * f(2, 1)) - f(0, 1) * (f(1, 0) * f(2, 2) - f(1, 2) * f(2, 0))
  + f(0, 2) * (f(1, 0) * f(2, 1) - f(1, 1) * f(2, 0));

/**
 * sRGB hex -> ACES sonrasinda ayni hex'i veren lineer THREE.Color. Saf. Iki cozucu, hatasi kucuk olan secilir: (1) kanal kanal
 * sabit nokta yinelemesi, (2) Newton (sayisal 3x3 Jacobi, Cramer, sonumlu adim). ACES kanallari birbirine bagli; (1) bazi koyu
 * renklerde yanlis yere takiliyordu (#1c2433 -> ekranda #091623, tasarim tur 4 olcumu), (2) cok koyu renklerde sifir sinirina dayanir.
 */
export function acesInv(hex) {
  const c = new THREE.Color(hex); // lineer hedef
  const t = [c.r, c.g, c.b];
  let x = t.slice();
  for (let i = 0; i < 200; i++) {
    const y = aces(x);
    x = x.map((v, k) => Math.max(1e-6, v + (t[k] - y[k]) * 1.2 * Math.max(v, 0.002) / Math.max(y[k], 0.002)));
  }
  let n = t.slice();
  for (let i = 0; i < 60; i++) {
    const y = aces(n), e = t.map((v, k) => v - y[k]), e0 = err(n, t);
    if (e0 < 1e-9) break;
    const J = [0, 1, 2].map((k) => {
      const h = Math.max(n[k] * 1e-4, 1e-7), xh = n.slice();
      xh[k] += h;
      return aces(xh).map((v, r) => (v - y[r]) / h); // J[k][r] = d y_r / d x_k
    });
    const m = (r, k) => J[k][r], D = det3(m);
    if (!(Math.abs(D) > 1e-30)) break;
    const d = [0, 1, 2].map((k) => det3((r, q) => (q === k ? e[r] : m(r, q))) / D);
    let s = 1, nx;
    do { nx = n.map((v, k) => Math.max(1e-6, v + s * d[k])); s /= 2; } while (err(nx, t) > e0 && s > 1e-4);
    if (err(nx, t) >= e0) break;
    n = nx;
  }
  const r = err(n, t) < err(x, t) ? n : x;
  return new THREE.Color(r[0], r[1], r[2]);
}
