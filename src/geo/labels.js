// Etiket secimi (saf, DOM yok): adaylar + gorunum -> en cok `max` etiket.
// Aday: {name, t (kademe 0..2), p (oncelik: buyuk once), lat, lon, ...}. project(aday) -> {x, y (CSS px), f}:
// f = yuzey normali ile kamera yonu kosinusu (f <= minF: arka yuz/ufuk, elenir; ufuk yakininda alfa duser).
// lod: nameLod() ciktisi (kademe agirligi 0 ise elenir; alfa = agirlik). Kutu: noktanin 6 px sagi (kind 'country': noktaya ortali), h yuksek,
// ad.length*charW genis. Oncelik sirasiyla acgozlu yerlesim: cakisan dusuk oncelik elenir. Belirleyici (kararli siralama: esitlikte girdi sirasi).
// Histerezis: prev (onceki karede gorunen aday indeksleri) uyelerine siralamada +hold puan; yeni aday ancak eski oncelik + hold'u asinca onu
// yerinden eder (yanip sonme/sinir degisimi azalir). prev yok ya da hold 0 -> eski davranis. Gorunmeyen (elenen) aday bonusla geri gelmez.
export function pickLabels(cands, { project, lod, max = 40, vw = Infinity, vh = Infinity, minF = 0.12, charW = 7, h = 14, prev = null, hold = 0 }) {
  const c = [];
  cands.forEach((s, i) => {
    const w = lod[s.t], q = w > 0 && s.name ? project(s) : null;
    if (q && q.f > minF && Number.isFinite(q.x + q.y) && q.x >= 0 && q.x <= vw && q.y >= 0 && q.y <= vh)
      c.push({ name: s.name, mid: s.kind === 'country', cw: s.cw || charW, h: s.h || h, x: q.x, y: q.y, a: w * Math.min(1, (q.f - minF) * 8), i, p: s.p || 0, r: (s.p || 0) + (hold > 0 && prev && prev.has(i) ? hold : 0) });
  });
  c.sort((a, b) => b.r - a.r);
  const out = [], box = [];
  for (const e of c) {
    if (out.length >= max) break;
    const L = e.name.length * e.cw, x0 = e.mid ? e.x - L / 2 : e.x + 6; // ulke adi ulkenin ortasina (sola dayali uzun ad komsuya tasiyordu)
    const b = [x0, x0 + L, e.y - e.h / 2, e.y + e.h / 2];
    if (b[0] < 0 || b[1] > vw || b[2] < 0 || b[3] > vh) continue; // ekran kenarinda kesilen ad gosterilmez
    if (box.some((o) => b[0] < o[1] && o[0] < b[1] && b[2] < o[3] && o[2] < b[3])) continue;
    box.push(b);
    out.push({ name: e.name, x: e.x, y: e.y, a: e.a, i: e.i });
  }
  return out;
}

export const USER_MATCH_DEG = 2; // adsiz kullanici noktasina bu aciya kadar yakin veri sehri eslenir (buyuk daire, derece)

const D2R = Math.PI / 180;
const unit = (lat, lon) => {
  const c = Math.cos(lat * D2R);
  return [c * Math.sin(lon * D2R), Math.sin(lat * D2R), c * Math.cos(lon * D2R)];
};

/**
 * Kullanici noktalarindan etiket adaylari (saf). Yalniz count > 0 noktalar.
 * name verilmisse o (kademe: siraya gore 0/1/2); yoksa USER_MATCH_DEG icindeki EN YAKIN veri sehri (ad ve kademe sehirden);
 * eslesme yoksa etiket yok. Ayni veri sehrine dusen noktalar birlesir (count toplanir). Oncelik p = -ln(1 + sira) - TIER_W * veri kademesi
 * (sira count'a gore azalan; ad verilmis noktada kademe cezasi yok): sayilar yakinken buyuk sehir once (Istanbul kucuk komsusuna yenilmesin).
 * @param {{lat, lon, count, name?}[]} users
 * @param {{name, t, lat, lon}[]} cities veri sehirleri (derece)
 * @returns {{name, t, p, lat, lon, count}[]} p'ye gore azalan
 */
// Gece-ornek (11-28): 10.000 kullanicida tam tarama (10k x 3k sehir) yerine radiusDeg'lik hucre izgarasi (ayni sonuc; esitlikte kucuk indeks).
const INDEX = new WeakMap();
function cityIndex(cities, g) {
  let ix = INDEX.get(cities);
  if (ix && ix.g === g) return ix;
  const cv = cities.map((c) => unit(c.lat, c.lon)), cells = new Map(), nx = Math.ceil(360 / g);
  cities.forEach((c, i) => {
    const k = Math.floor((c.lat + 90) / g) * nx + (Math.floor((c.lon + 180) / g) % nx);
    (cells.get(k) || cells.set(k, []).get(k)).push(i);
  });
  ix = { g, cv, cells, nx };
  INDEX.set(cities, ix);
  return ix;
}

export const TIER_W = 3; // veri kademesi basina oncelik cezasi (ln sira birimi): kademe 2 sehir ~e^6 kat once siralanmali

export function userLabelCands(users, cities, radiusDeg = USER_MATCH_DEG) {
  const cosR = Math.cos(radiusDeg * D2R);
  const { cv, cells, nx, g } = cityIndex(cities, Math.max(radiusDeg, 0.5));
  const byCity = new Map();
  const list = [];
  for (const u of users) {
    if (!(u.count > 0)) continue;
    if (typeof u.name === 'string' && u.name !== '') { list.push({ name: u.name, lat: u.lat, lon: u.lon, count: u.count, t: -1 }); continue; }
    const v = unit(u.lat, u.lon);
    let best = -1, bd = cosR;
    const cy = Math.floor((u.lat + 90) / g), cx = Math.floor((u.lon + 180) / g);
    const kx = Math.min(Math.ceil(nx / 2), Math.ceil(1 / Math.max(Math.cos(Math.min(90, Math.abs(u.lat) + g) * D2R), 1e-3)));
    for (let y = cy - 1; y <= cy + 1; y++) {
      for (let x = cx - kx; x <= cx + kx; x++) {
        const ids = cells.get(y * nx + (((x % nx) + nx) % nx));
        if (!ids) continue;
        for (const i of ids) {
          const d = v[0] * cv[i][0] + v[1] * cv[i][1] + v[2] * cv[i][2];
          if (d > bd || (d === bd && best >= 0 && i < best)) { bd = d; best = i; }
        }
      }
    }
    if (best < 0) continue;
    const old = byCity.get(best);
    if (old) old.count += u.count;
    else {
      const c = cities[best];
      const e = { name: c.name, lat: c.lat, lon: c.lon, count: u.count, t: c.t };
      byCity.set(best, e);
      list.push(e);
    }
  }
  list.sort((a, b) => b.count - a.count);
  return list.map((e, i) => ({ ...e, t: e.t >= 0 ? e.t : i < 10 ? 0 : i < 25 ? 1 : 2, p: -Math.log1p(i) - TIER_W * Math.max(0, e.t) })).sort((a, b) => b.p - a.p);
}

/**
 * Gece-ornek: ulke adi adaylari YALNIZ kullanicisi olan ulkelerde. countries: {n, la, lo (derece), w, h, grid, idx (Uint16Array, 0 = yok)}.
 * Kullanici hucresi bossa (kiyi/izgara) 2 hucre cevresinde kullaniciya EN YAKIN dolu hucre (hucre merkezi; ilk bulunan degil:
 * kuzeyden tarama Larnaka/Baf kullanicisini KKTC'ye yaziyordu). Oncelik p = -ln(1 + sira) - 3 (sira count azalan; ayni anda gorunurken sehir adlari once yerlesir).
 * @returns {{name, t: 3, p, lat, lon, count, kind: 'country'}[]}
 */
export function userCountryCands(users, countries) {
  const { w, h, grid, idx } = countries, by = new Map();
  for (const u of users) {
    if (!(u.count > 0)) continue;
    const cy = Math.min(h - 1, Math.max(0, Math.floor((90 - u.lat) / grid))), cx = Math.floor((u.lon + 180) / grid);
    let id = idx[cy * w + (((cx % w) + w) % w)];
    if (!id) {
      const k = Math.cos(u.lat * D2R);
      let bd = Infinity;
      for (let y = cy - 2; y <= cy + 2; y++) {
        if (y < 0 || y >= h) continue;
        for (let x = cx - 2; x <= cx + 2; x++) {
          const v = idx[y * w + (((x % w) + w) % w)];
          if (!v) continue;
          const dy = 90 - (y + 0.5) * grid - u.lat, dx = ((x + 0.5) * grid - 180 - u.lon) * k, d = dx * dx + dy * dy;
          if (d < bd) { bd = d; id = v; }
        }
      }
    }
    if (id) by.set(id - 1, (by.get(id - 1) || 0) + u.count);
  }
  return [...by].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([i, count], r) => ({
    name: countries.n[i], t: 3, p: -Math.log1p(r) - 3, lat: countries.la[i], lon: countries.lo[i], count, kind: 'country',
  }));
}

const MAX_GRID = 4147200; // en cok 2880 x 1440 hucre (gercek veri 720 x 360)

/** ulke.json -> {n, la, lo (derece), w, h, grid, idx}. Bozuksa RangeError. */
export function parseCountries(j) {
  const ok = j && j.v === 1 && Array.isArray(j.n) && Array.isArray(j.la) && Array.isArray(j.lo) && Array.isArray(j.rle)
    && j.la.length === j.n.length && j.lo.length === j.n.length && Number.isInteger(j.w) && Number.isInteger(j.h) && j.w > 0 && j.h > 0 && j.w * j.h <= MAX_GRID;
  if (!ok) throw new RangeError('geo: bozuk ulke dosyasi');
  const idx = new Uint16Array(j.w * j.h), s = j.step || 0.01;
  let o = 0;
  for (let k = 0; k + 1 < j.rle.length; k += 2) { idx.fill(j.rle[k], o, Math.min(idx.length, o + j.rle[k + 1])); o += j.rle[k + 1]; }
  if (o !== idx.length) throw new RangeError('geo: bozuk ulke izgarasi');
  return { n: j.n, la: j.la.map((v) => v * s), lo: j.lo.map((v) => v * s), w: j.w, h: j.h, grid: j.grid, idx };
}
