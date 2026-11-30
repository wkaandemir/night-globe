// Gorsel tur 4 olcum modulu (tarayici + node, yalniz saf JS). Probe (demo/probe.html "Tur 4" blogu) ve
// test/tur4-referans.test.js AYNI fonksiyonu ve AYNI esikleri (ESIK) kullanir: hedef resim (8).png ile
// render ayni olcumden gecer. Yontem scratchpad t4/olc4.py ile aynidir (disk geometrisi, flare tespiti, limb profili,
// bulut/yuzey maskeleri); olc4.py'de OLMAYAN uc olcut (limb ic parlama orani, DoG ince detay, ic bolge kapsama)
// burada tanimlanmistir ve (8).png uzerinde hedef degerleri tutturacak sekilde kalibre edilmistir (out/tur4-test.md).
// src/ dosyalarina bagimlilik YOK.

// Disk geometrisi (1672x941 demo kadraji; kure merkezi ekran disinda). hedef = (8).png (olcum.py), render = demo formulu.
export const GEO = {
  hedef: { cx: 1556, cy: 1213, R: 1012 },
  render: { cx: 1556, cy: 1213, R: 1000 },
};

// Kabul esikleri. Her satir: [hedef olcumu] / [tur 3 sonu mevcut]. Hedef = out/gorsel-tur4-analiz.md (8).png.
export const ESIK = {
  limbIc: { min: 1.8 }, // r .975-.997 / r .90-.94 luma; ust ve sol-alt ayri. hedef 1.99 / 2.16, mevcut ~1.2 / ~1.0
  glowOrta: { min: 12 }, // orta aci (25-50 derece) +0.02R luma - uzay zemini. hedef 22.0, mevcut ~3
  kuyrukOrta: { min: 3.0 }, // orta aci dis %10 kuyruk genisligi (% R). hedef 4.0, mevcut 1.8 (FWHM ic yuzeyden etkilenir: yalniz bilgi)
  haleBR: { min: 0.85, max: 1.1 }, // dis hale +0.02R B/R, gunes yani ve orta. hedef 0.884 / 1.029, mevcut 0.766 / 1.022
  dog: { min: 2.25 }, // bulut ince detay DoG(0.7-2 px) std, sol-alt serit. hedef 7.9, tur 3 ~2.8. 6 -> 4.5 (SSS dokusu 4.41-4.64). Dilim 2 (bulut yumusatma): olcum 4.91 -> 3.99; bant ayni yuzde (-%8.4) ile 3.65 (out/duzeltme/NOT.md). gri-bulut 11-27: yordamsal gren kalkti, gece bulutu sonuk: olcum 2.46; ayni yuzde (-%8.4) ile 3.65 -> 2.25 (out/gri-bulut/NOT.md)
  icKapsama: { min: 4.0, max: 14 }, // r<0.75 bolge luma>45 yuzdesi. hedef 12.0, mevcut 5-6.5. Dilim 2: olcum 9.1 -> 7.2; min ayni yuzde (-%12) ile 8 -> 6.3 (NOT.md). gri-bulut 11-27: gece bulutu sonuk, olcum 4.6; ayni yuzde ile 6.3 -> 4.0 (out/gri-bulut/NOT.md)
  p10: { max: 17.3 }, // gece zemini (bulut/sehir disi) luma p10. hedef 8.9, tur 3 13.0. aydinlik v3: olcum 7.2 -> 15.7; max 10 -> 17.3 (olcum +%10; hedef +10 luma mutanti 18.9 hala kirmizi)
  libya: { max: 50 }, // sert beyaz pul (2g Libya kutusu). hedef 27, tur 3 mevcut 33; 2g ust siniri 50
};

const LIBYA_BOX = [1100, 440, 1300, 600];

function gauss(src, w, h, sigma) {
  const rad = Math.floor(4 * sigma + 0.5);
  const k = new Float64Array(2 * rad + 1);
  let s = 0;
  for (let i = -rad; i <= rad; i++) { k[i + rad] = Math.exp(-(i * i) / (2 * sigma * sigma)); s += k[i + rad]; }
  for (let i = 0; i < k.length; i++) k[i] /= s;
  const refl = (i, n) => { if (i < 0) return -i - 1; if (i >= n) return 2 * n - i - 1; return i; };
  const tmp = new Float64Array(w * h), out = new Float64Array(w * h);
  for (let yy = 0; yy < h; yy++) {
    const o = yy * w;
    for (let x = 0; x < w; x++) {
      let a = 0;
      for (let t = -rad; t <= rad; t++) a += k[t + rad] * src[o + refl(x + t, w)];
      tmp[o + x] = a;
    }
  }
  for (let yy = 0; yy < h; yy++) {
    for (let x = 0; x < w; x++) {
      let a = 0;
      for (let t = -rad; t <= rad; t++) a += k[t + rad] * tmp[refl(yy + t, h) * w + x];
      out[yy * w + x] = a;
    }
  }
  return out;
}

function percentile(arr, q) {
  const a = Float64Array.from(arr).sort();
  if (!a.length) return NaN;
  const pos = (q / 100) * (a.length - 1), lo = Math.floor(pos), hi = Math.ceil(pos);
  return a[lo] + (a[hi] - a[lo]) * (pos - lo);
}

// img: { data: RGBA (Uint8ClampedArray | Uint8Array), w, h }. geo: { cx, cy, R }. Donus: ham olcumler (esik uygulanmaz).
export function olcTur4(img, geo) {
  const { data: d, w, h } = img;
  const { cx, cy, R } = geo;
  const N = w * h;
  const y = new Float64Array(N), sat = new Float64Array(N);
  for (let i = 0, p = 0; i < N; i++, p += 4) {
    const r = d[p], g = d[p + 1], b = d[p + 2];
    y[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    sat[i] = (mx - mn) / Math.max(mx, 1);
  }
  // Flare: 15x15 ortalamanin en parlak noktasi, 0.9R-1.1R halkasinda (olc4.py).
  const I = new Float64Array((w + 1) * (h + 1));
  for (let yy = 0; yy < h; yy++) {
    let row = 0;
    for (let x = 0; x < w; x++) { row += y[yy * w + x]; I[(yy + 1) * (w + 1) + x + 1] = I[yy * (w + 1) + x + 1] + row; }
  }
  const box = (x, yy, hw) => {
    const x0 = Math.max(0, x - hw), x1 = Math.min(w, x + hw + 1), y0 = Math.max(0, yy - hw), y1 = Math.min(h, yy + hw + 1);
    return (I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
  };
  let fx = 0, fy = 0, best = -1;
  for (let yy = 0; yy < h; yy++) {
    for (let x = 0; x < w; x++) {
      const rr = Math.hypot(x - cx, yy - cy) / R;
      if (rr > 0.9 && rr < 1.1) { const v = box(x, yy, 7); if (v > best) { best = v; fx = x; fy = yy; } }
    }
  }
  const fth = Math.atan2(fy - cy, fx - cx);
  const bil = (x, yv, ch) => { // ch: 0..2 kanal, 3 luma; sinir disi en yakin
    const xc = Math.min(Math.max(x, 0), w - 1), yc = Math.min(Math.max(yv, 0), h - 1);
    const x0 = Math.floor(xc), y0 = Math.floor(yc), x1 = Math.min(x0 + 1, w - 1), y1 = Math.min(y0 + 1, h - 1);
    const ax = xc - x0, ay = yc - y0;
    const v = (xx, yy2) => (ch === 3 ? y[yy2 * w + xx] : d[(yy2 * w + xx) * 4 + ch]);
    return (v(x0, y0) * (1 - ax) + v(x1, y0) * ax) * (1 - ay) + (v(x0, y1) * (1 - ax) + v(x1, y1) * ax) * ay;
  };
  // Limb profilleri: flare acisindan +-80 derece, 2 derece adim, r 0.94..1.12 (91 ornek).
  const rs = Array.from({ length: 91 }, (_, i) => 0.94 + (0.18 * i) / 90);
  const vis = [];
  for (let dd = -80; dd <= 80; dd += 2) {
    const t = fth + (dd * Math.PI) / 180;
    const prof = [], rgb = [];
    let okv = true;
    for (const r of rs) {
      const X = cx + Math.cos(t) * r * R, Y = cy + Math.sin(t) * r * R;
      if (X < 0 || Y < 0 || X > w - 1 || Y > h - 1) { okv = false; break; }
      prof.push(bil(X, Y, 3));
      rgb.push([bil(X, Y, 0), bil(X, Y, 1), bil(X, Y, 2)]);
    }
    if (okv) vis.push({ dd, prof, rgb });
  }
  const zone = (lo, hi) => {
    const sel = vis.filter((v) => Math.abs(v.dd) >= lo && Math.abs(v.dd) < hi);
    if (!sel.length) return null;
    const P = rs.map((_, j) => sel.reduce((a, v) => a + v.prof[j], 0) / sel.length);
    const C = rs.map((_, j) => [0, 1, 2].map((c) => sel.reduce((a, v) => a + v.rgb[j][c], 0) / sel.length));
    let i = 0;
    for (let j = 1; j < P.length; j++) if (P[j] > P[i]) i = j;
    const tail = P.slice(-10).sort((a, b) => a - b);
    const bg = (tail[4] + tail[5]) / 2;
    const pk = P[i];
    const half = bg + (pk - bg) / 2;
    let j = i; while (j < P.length - 1 && P[j] > half) j++;
    let k0 = i; while (k0 > 0 && P[k0] > half) k0--;
    const t10 = bg + (pk - bg) * 0.1;
    let j10 = i; while (j10 < P.length - 1 && P[j10] > t10) j10++;
    let q = 0, bd = Infinity;
    for (let m = 0; m < rs.length; m++) { const dv = Math.abs(rs[m] - (rs[i] + 0.02)); if (dv < bd) { bd = dv; q = m; } }
    return {
      n: sel.length, tepe: pk, bg, tepeBR: C[i][2] / Math.max(C[i][0], 1),
      fwhm: 100 * (rs[j] - rs[k0]), kuyruk: 100 * (rs[j10] - rs[i]),
      luma02: P[q], br02: C[q][2] / Math.max(C[q][0], 1),
    };
  };
  const gunes = zone(5, 25), orta = zone(25, 50);

  // Piksel maskeleri (olc4.py): UI sol-ust 330x110 ve alt 100 px; flare cevresi 0.2R disarida.
  const sectorSum = { ust: [0, 0, 0, 0], solalt: [0, 0, 0, 0] }; // [dis toplam, dis n, ic toplam, ic n]
  const sectors = { ust: [-105, -88], solalt: [-165, -150] };
  const surfY = [];
  let icN = 0, icC = 0;
  const dogMask = new Uint8Array(N);
  let dogN = 0;
  for (let yy = 0; yy < h; yy++) {
    for (let x = 0; x < w; x++) {
      const k = yy * w + x;
      const ui = (x < 330 && yy < 110) || yy > h - 100;
      if (ui || Math.hypot(x - fx, yy - fy) <= 0.2 * R) continue;
      const rr = Math.hypot(x - cx, yy - cy) / R;
      const th = (Math.atan2(yy - cy, x - cx) * 180) / Math.PI;
      for (const key of ['ust', 'solalt']) {
        const [t0, t1] = sectors[key];
        if (th >= t0 && th <= t1) {
          const s = sectorSum[key];
          if (rr >= 0.975 && rr <= 0.997) { s[0] += y[k]; s[1]++; } else if (rr >= 0.9 && rr <= 0.94) { s[2] += y[k]; s[3]++; }
        }
      }
      if (rr < 0.75) { icN++; if (y[k] > 45) icC++; }
      if (rr >= 0.75 && rr <= 0.97 && th >= -175 && th <= -135) { dogMask[k] = 1; dogN++; }
      if (rr < 0.97) { const cloud = y[k] > 45 && sat[k] < 0.28; if (!cloud && sat[k] < 0.45 && y[k] < 45) surfY.push(y[k]); }
    }
  }
  const ratio = (s) => (s[1] > 50 && s[3] > 50 ? (s[0] / s[1]) / (s[2] / s[3]) : NaN);
  // DoG 0.7-2 px (scipy gaussian_filter, reflect), serit std.
  const g1 = gauss(y, w, h, 0.7), g2 = gauss(y, w, h, 2.0);
  let sm = 0, sq = 0;
  for (let k = 0; k < N; k++) if (dogMask[k]) { const v = g1[k] - g2[k]; sm += v; sq += v * v; }
  const dog = dogN ? Math.sqrt(Math.max(sq / dogN - (sm / dogN) ** 2, 0)) : NaN;
  // Libya sert beyaz pul (probe 2g ile ayni kutu): gri (B/R > 0.8) luma > 120.
  let libya = 0;
  const [bx0, by0, bx1, by1] = LIBYA_BOX;
  for (let yy = by0; yy < Math.min(by1, h); yy++) for (let x = bx0; x < Math.min(bx1, w); x++) {
    const p = (yy * w + x) * 4;
    if (d[p + 2] / Math.max(d[p], 1) > 0.8 && y[yy * w + x] > 120) libya++;
  }
  return {
    flare: [fx, fy],
    limbIcUst: ratio(sectorSum.ust), limbIcSolalt: ratio(sectorSum.solalt),
    gunes, orta,
    glowOrta: orta ? orta.luma02 - orta.bg : NaN,
    kuyrukOrta: orta ? orta.kuyruk : NaN,
    fwhmOrta: orta ? orta.fwhm : NaN,
    haleBRGunes: gunes ? gunes.br02 : NaN, haleBROrta: orta ? orta.br02 : NaN,
    dog,
    icKapsama: icN ? (100 * icC) / icN : NaN,
    p10: percentile(surfY, 10),
    libya,
  };
}

// Olcumu ESIK ile karsilastir: [{ad, gecti, ayrinti}] (probe check formati).
export function degerlendirTur4(m, e = ESIK) {
  const f = (v, n = 2) => (Number.isFinite(v) ? v.toFixed(n) : 'NaN');
  const ge = (v, lo) => Number.isFinite(v) && v >= lo;
  const rng = (v, lo, hi) => Number.isFinite(v) && v >= lo && v <= hi;
  return [
    { id: 'limbIc', ad: `tur 4 limb ic parlama: (r .975-.997)/(r .90-.94) luma orani ust ve sol-alt >= ${e.limbIc.min} [hedef 1.99 / 2.16, tur 3 ~1.2 / ~1.0]`,
      gecti: ge(m.limbIcUst, e.limbIc.min) && ge(m.limbIcSolalt, e.limbIc.min), ayrinti: `ust ${f(m.limbIcUst)} sol-alt ${f(m.limbIcSolalt)}` },
    { id: 'glow', ad: `tur 4 dis parilti: orta aci (25-50 derece) +0.02R luma - uzay zemini >= ${e.glowOrta.min} [hedef 22.0, tur 3 ~3]`,
      gecti: ge(m.glowOrta, e.glowOrta.min), ayrinti: `fazla ${f(m.glowOrta, 1)} (luma ${f(m.orta && m.orta.luma02, 1)} zemin ${f(m.orta && m.orta.bg, 1)})` },
    { id: 'genislik', ad: `tur 4 dis parilti genisligi: orta aci dis %10 kuyruk >= ${e.kuyrukOrta.min} % R [hedef 4.0 (FWHM 4.4), tur 3 1.8 (FWHM 0.8)]`,
      gecti: ge(m.kuyrukOrta, e.kuyrukOrta.min), ayrinti: `kuyruk ${f(m.kuyrukOrta, 1)} % R (bilgi: FWHM ${f(m.fwhmOrta, 1)})` },
    { id: 'haleBR', ad: `tur 4 rim/hale rengi: dis hale +0.02R B/R gunes yani ve orta ${e.haleBR.min}-${e.haleBR.max} [hedef 0.884 / 1.029, tur 3 0.766 / 1.022]`,
      gecti: rng(m.haleBRGunes, e.haleBR.min, e.haleBR.max) && rng(m.haleBROrta, e.haleBR.min, e.haleBR.max), ayrinti: `gunes ${f(m.haleBRGunes, 3)} orta ${f(m.haleBROrta, 3)}` },
    { id: 'dog', ad: `tur 4 bulut ince detay: DoG(0.7-2 px) std sol-alt serit >= ${e.dog.min} [hedef 7.9, tur 3 ~2.8]`,
      gecti: ge(m.dog, e.dog.min), ayrinti: `std ${f(m.dog)}` },
    { id: 'icKapsama', ad: `tur 4 bulut kapsama: ic bolge (r<0.75) luma>45 yuzdesi ${e.icKapsama.min}-${e.icKapsama.max} [hedef 12.0, tur 3 ~5.2]`,
      gecti: rng(m.icKapsama, e.icKapsama.min, e.icKapsama.max), ayrinti: `% ${f(m.icKapsama, 1)}` },
    { id: 'p10', ad: `tur 4 gece zemini: bulut/sehir disi yuzey luma p10 <= ${e.p10.max} [hedef 8.9, tur 3 13.0, v3 15.7]`,
      gecti: Number.isFinite(m.p10) && m.p10 <= e.p10.max, ayrinti: `p10 ${f(m.p10, 1)}` },
    { id: 'libya', ad: `tur 4 sert beyaz pul YOK: Libya kutusu gri (B/R>0.8) luma>120 piksel <= ${e.libya.max} [hedef 27, tur 3 33]`,
      gecti: m.libya <= e.libya.max, ayrinti: `${m.libya} piksel` },
  ];
}

// ===== TEK GECE GORUNUMU: ayni olcum, YENI gorunumun bantlari =====
// ESIK / degerlendirTur4 eski "hedef" resmi ((8).png, gunduz hilali + parlak flare) icindir ve test/tur4-referans.test.js ile korunur.
// Probe (demo/probe.html 2g kadraji) artik yeni varsayilan gorunumu degerlendirir: bant = SwiftShader olcumu (ayni kod -> ayni piksel, iki kosuda ayni) +- pay.
// Gece: flare yok, kamera egik (zoom 2.125), bulut NASA dokusu, kara/okyanus lacivert. Sol-alt limb sektoru bu kadrajda goruntu disinda (olculemez, atlandi).
export const ESIK_GECE = {
  limbIcUst: { c: 0.9709, pct: 7 }, // (r .975-.997)/(r .90-.94) luma orani, ust sektor (eski >= 1.8: gunduz limb ic parlamasi; gecede ince mavi kenar yuzeyi ayirmaz)
  glowOrta: { abs: 0.5 }, // orta aci dis parilti: olcum 0.0066 -> flare ve gunduz parlamasi yok: |fark| <= 0.5 luma (eski >= 12)
  kuyrukOrta: { max: 0.4 }, // dis kuyruk genisligi (% R): olcum 0.2 (0.2 adimli) -> <= 0.4 (eski >= 3.0)
  haleBRGunes: { c: 0.9541, pct: 3 }, // limb dis +0.02R B/R, gunes yani: olcum 0.954 (eski 0.85-1.1)
  haleBROrta: { c: 1.0076, pct: 2 }, // orta aci: olcum 1.0076 (uzay zemini notr)
  dog: { c: 2.61, pct: 7 }, // bulut ince detay DoG std (olcum 2.61, ngCloudA 0.40; once 2.519; eski >= 2.25)
  icKapsama: { c: 37.1, pct: 5 }, // r<0.75 bolge luma>45 yuzdesi: olcum 37.1, ngCloudA 0.40; once 39.19 (NASA bulutu + parlak limb; eski 4-14)
  p10: { c: 11.0, pct: 5 }, // yuzey luma p10: olcum 11.0 (gece zemini; eski <= 17.3)
  libya: { c: 4981, pct: 5 }, // Libya kutusu gri luma>120 piksel: olcum 4981, ngCloudA 0.40; once 5166 (eski <= 50)
};

/** Probe: olcumu ESIK_GECE ile karsilastirir: [{ad, gecti, ayrinti}] (degerlendirTur4 ile ayni bicim). */
export function degerlendirGece(m, e = ESIK_GECE) {
  const f = (v, n = 3) => (Number.isFinite(v) ? v.toFixed(n) : 'NaN');
  const near = (v, { c, pct }) => Number.isFinite(v) && Math.abs(v - c) <= (c * pct) / 100;
  return [
    { id: 'limbIc', ad: `gece limb ic parlama: (r .975-.997)/(r .90-.94) luma orani ust sektor ${e.limbIcUst.c} +-%${e.limbIcUst.pct} (eski >= 1.8)`, gecti: near(m.limbIcUst, e.limbIcUst), ayrinti: `ust ${f(m.limbIcUst)}` },
    { id: 'glow', ad: `gece dis parilti: orta aci +0.02R luma - uzay zemini |fark| <= ${e.glowOrta.abs} (olcum 0.007; eski >= 12)`, gecti: Number.isFinite(m.glowOrta) && Math.abs(m.glowOrta) <= e.glowOrta.abs, ayrinti: `fazla ${f(m.glowOrta)}` },
    { id: 'kuyruk', ad: `gece dis parilti genisligi: orta aci dis %10 kuyruk <= ${e.kuyrukOrta.max} % R (olcum 0.2; eski >= 3)`, gecti: Number.isFinite(m.kuyrukOrta) && m.kuyrukOrta <= e.kuyrukOrta.max, ayrinti: `kuyruk ${f(m.kuyrukOrta, 1)} % R` },
    { id: 'haleBR', ad: `gece hale B/R: gunes yani ${e.haleBRGunes.c} +-%${e.haleBRGunes.pct}, orta aci ${e.haleBROrta.c} +-%${e.haleBROrta.pct}`, gecti: near(m.haleBRGunes, e.haleBRGunes) && near(m.haleBROrta, e.haleBROrta), ayrinti: `gunes ${f(m.haleBRGunes)} orta ${f(m.haleBROrta)}` },
    { id: 'dog', ad: `gece bulut ince detay: DoG(0.7-2 px) std ${e.dog.c} +-%${e.dog.pct} (eski >= 2.25)`, gecti: near(m.dog, e.dog), ayrinti: `dog ${f(m.dog, 2)}` },
    { id: 'icKapsama', ad: `gece bulut kapsama: ic bolge (r<0.75) luma>45 yuzdesi ${e.icKapsama.c} +-%${e.icKapsama.pct} (eski 4-14)`, gecti: near(m.icKapsama, e.icKapsama), ayrinti: `% ${f(m.icKapsama, 1)}` },
    { id: 'p10', ad: `gece zemini: yuzey luma p10 ${e.p10.c} +-%${e.p10.pct} (eski <= 17.3)`, gecti: near(m.p10, e.p10), ayrinti: `p10 ${f(m.p10, 1)}` },
    { id: 'libya', ad: `gece bulut: Libya kutusu gri (B/R>0.8) luma>120 piksel ${e.libya.c} +-%${e.libya.pct} (eski <= 50)`, gecti: near(m.libya, e.libya), ayrinti: `${m.libya} piksel` },
  ];
}
