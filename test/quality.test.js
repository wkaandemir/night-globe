// D2: FPS'e bagli otomatik kalite kademesi (yalniz ASAGI) + config.quality / getQuality / setQuality.
// Beklenen degerler ELLE hesaplandi (her testin yaninda kaynak); koddan turetilmedi.
// Tasarim kaynagi: plan sayfasi DILIM 2 (kart 9504805f) + brif kabul olcutleri (1)-(9):
//   pencere = 30 kare sure ornegi; her pencerenin ILK 3 ornegi atlanir (27 olculur); medyan > 24 ms = yavas pencere;
//   UST USTE iki yavas pencere -> bir kademe asagi (high -> medium -> low); iki ornek arasi > 200 ms ise pencere VE
//   yavas-pencere sayaci sifirlanir (bosluk ornegi sayilmaz); yukari otomatik YOK; en altta (low) daha fazla dusmez.
//   pixelRatio tavani: high min(dpr,2) (bugunku davranis), medium min(dpr,1.5), low min(dpr,1).
// "Ornek" = iki kare arasi gecen sure (ms). createEarth'te ornek = ardisik render() cagrilari arasi sure.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { createQualityMonitor, resolveQuality, pixelRatioFor } from '../src/quality.js';
import { createEarth } from '../src/createEarth.js';

vi.mock('three', async (importOriginal) => {
  const T = await importOriginal();
  class FakeRenderer {
    constructor() {
      this.domElement = globalThis.__mkCanvas();
      this.capabilities = { maxTextureSize: 16384 };
      this.pr = 1;
      globalThis.__rc = (globalThis.__rc || 0) + 1;
    }
    setPixelRatio(v) { this.pr = v; (globalThis.__prs ||= []).push(v); }
    getPixelRatio() { return this.pr; }
    setSize() { globalThis.__sizes = (globalThis.__sizes || 0) + 1; }
    render() {}
    dispose() {}
    forceContextLoss() {}
  }
  class FakeLoader { load(url, onLoad) { queueMicrotask(() => onLoad(new T.Texture())); } }
  return { ...T, WebGLRenderer: FakeRenderer, TextureLoader: FakeLoader };
});

// n adet dt ms orneklik akis; sonuc: her cagrinin dondurdugu deger dizisi.
const feed = (m, n, dt) => Array.from({ length: n }, () => m.sample(dt));
const drops = (arr) => arr.map((v, i) => [i, v]).filter(([, v]) => v !== null);
// Pencere bicimi: 3 atlanan + 27 olculen orneklik pencere (a = ilk 3, b = geri kalan 27 dizisi).
const win30 = (skipped, measured) => [...skipped, ...measured];
const slowWin = (m, w) => w.map((dt) => m.sample(dt));

describe('resolveQuality(q)', () => {
  it('undefined ve null -> "auto"; dort gecerli deger aynen', () => {
    expect(resolveQuality(undefined)).toBe('auto');
    expect(resolveQuality(null)).toBe('auto');
    for (const q of ['auto', 'high', 'medium', 'low']) expect(resolveQuality(q)).toBe(q);
  });
  it('gecersiz deger TypeError (kabul olcutu 9; config dogrulama kalibi: TypeError)', () => {
    for (const v of ['ultra', 'AUTO', 'High', '', 1, 0, true, false, {}, [], () => 0]) {
      expect(() => resolveQuality(v), String(typeof v === 'string' ? `"${v}"` : typeof v)).toThrow(TypeError);
    }
  });
});

describe('pixelRatioFor(tier, dpr): kademe pixelRatio tavani', () => {
  // high min(dpr,2), medium min(dpr,1.5), low min(dpr,1)  (brif; high = bugunku min(dpr, 2))
  it('high: dpr 3 -> 2; 1.5 -> 1.5; 1 -> 1', () => {
    expect(pixelRatioFor('high', 3)).toBe(2);
    expect(pixelRatioFor('high', 1.5)).toBe(1.5);
    expect(pixelRatioFor('high', 1)).toBe(1);
  });
  it('medium: dpr 3 -> 1.5; 2 -> 1.5; 1.25 -> 1.25', () => {
    expect(pixelRatioFor('medium', 3)).toBe(1.5);
    expect(pixelRatioFor('medium', 2)).toBe(1.5);
    expect(pixelRatioFor('medium', 1.25)).toBe(1.25);
  });
  it('low: dpr 3 -> 1; 2 -> 1; 0.75 -> 0.75', () => {
    expect(pixelRatioFor('low', 3)).toBe(1);
    expect(pixelRatioFor('low', 2)).toBe(1);
    expect(pixelRatioFor('low', 0.75)).toBe(0.75);
  });
  it('dpr yok / 0 / NaN -> 1 (bugunku `devicePixelRatio || 1`)', () => {
    for (const v of [undefined, 0, NaN, null]) expect(pixelRatioFor('high', v), String(v)).toBe(1);
  });
});

describe('createQualityMonitor: baslangic durumu (kabul 8)', () => {
  it('"auto" ve varsayilan -> kademe high, otomatik acik', () => {
    for (const m of [createQualityMonitor('auto'), createQualityMonitor()]) {
      expect(m.tier()).toBe('high');
      expect(m.auto()).toBe(true);
    }
  });
  it('"high" / "medium" / "low" -> o kademe, otomatik KAPALI', () => {
    for (const q of ['high', 'medium', 'low']) {
      const m = createQualityMonitor(q);
      expect(m.tier(), q).toBe(q);
      expect(m.auto(), q).toBe(false);
    }
  });
  it('gecersiz deger TypeError', () => {
    expect(() => createQualityMonitor('hizli')).toThrow(TypeError);
  });
  it('elle kademede yavas orneklik hicbir sey degistirmez: medium + 300 x 50 ms -> hep null, medium', () => {
    const m = createQualityMonitor('medium');
    expect(drops(feed(m, 300, 50))).toEqual([]);
    expect(m.tier()).toBe('medium');
  });
});

describe('kabul 1: 30 ornek x 25 ms', () => {
  // Elle: pencere = 30 ornek; ilk 3 atlanir, 27 x 25 ms olculur; medyan 25 > 24 -> yavas pencere.
  // Ust uste iki yavas pencere = 60 ornek; dusus TAM 60. cagride (indeks 59) olur.
  it('tek pencere (30 x 25) dusurmez', () => {
    const m = createQualityMonitor('auto');
    expect(drops(feed(m, 30, 25))).toEqual([]);
    expect(m.tier()).toBe('high');
  });
  it('29 ornek bile bir sey yapmaz; ikinci pencerenin 29. orneginde de dusmez (indeks 58)', () => {
    const m = createQualityMonitor('auto');
    expect(drops(feed(m, 59, 25))).toEqual([]);
  });
  it('iki pencere (60 x 25): dusus yalniz 60. cagrida (indeks 59) ve yeni kademe "medium"', () => {
    const m = createQualityMonitor('auto');
    expect(drops(feed(m, 60, 25))).toEqual([[59, 'medium']]);
    expect(m.tier()).toBe('medium');
  });
  it('dususten sonra sayaclar sifirlanir: +30 yavas -> hala medium; +30 daha -> low (120. cagri, indeks 119)', () => {
    const m = createQualityMonitor('auto');
    expect(drops(feed(m, 120, 25))).toEqual([[59, 'medium'], [119, 'low']]);
    expect(m.tier()).toBe('low');
  });
});

describe('kabul 2: 30 ornek x 20 ms', () => {
  it('20 ms (medyan 20 <= 24): 600 ornek bile dusurmez', () => {
    const m = createQualityMonitor('auto');
    expect(drops(feed(m, 600, 20))).toEqual([]);
    expect(m.tier()).toBe('high');
  });
  it('esik KOSEDE: tam 24 ms yavas sayilmaz (medyan > 24 gerekir): 600 x 24 -> dusmez', () => {
    const m = createQualityMonitor('auto');
    expect(drops(feed(m, 600, 24))).toEqual([]);
  });
  it('24.5 ms yavas sayilir (esik 24 ile 25 arasi): 60 ornek -> dusus', () => {
    const m = createQualityMonitor('auto');
    expect(drops(feed(m, 60, 24.5))).toEqual([[59, 'medium']]);
  });
});

describe('kabul 3: ilk 3 ornek atlanir', () => {
  it('ilk 3 ornek 100 ms, kalan 27 ornek 20 ms: iki pencere -> dusmez', () => {
    const m = createQualityMonitor('auto');
    const w = win30([100, 100, 100], Array(27).fill(20));
    expect(slowWin(m, w).concat(slowWin(m, w)).filter((v) => v !== null)).toEqual([]);
    expect(m.tier()).toBe('high');
  });
  it('atlama tam 3: ilk 3 yavas (30 ms) + 12 yavas + 15 hizli (20) -> olculen 27 icin medyan = 14. deger = 20 -> dusmez', () => {
    // Elle: olculen 27 ornekte 12 yavas, 15 hizli; sirali 14. = hizli (20). Atlama 0 olsaydi 30 ornekte 15 yavas / 15 hizli:
    // medyan = (15. + 16.) / 2 = (20 + 30) / 2 = 25 > 24 -> dusecekti.
    const w = win30([30, 30, 30], [...Array(12).fill(30), ...Array(15).fill(20)]);
    const m = createQualityMonitor('auto');
    expect(drops([...slowWin(m, w), ...slowWin(m, w), ...slowWin(m, w)])).toEqual([]);
  });
  it('atlama tam 3 (sinir): 4. ornek (indeks 3) yavas sayilir; 14 yavas (26 ms) + 13 hizli (20) -> medyan 14. = 26 -> dusus', () => {
    // Elle: olculen = indeks 3..29 (27 ornek): indeks 3..16 = 14 x 26, indeks 17..29 = 13 x 20; sirali 14. = 26 > 24 yavas.
    // Cift sayida ornekte medyan = alt orta deger (sirali (n-1)/2. indeks, 0 tabanli); kosede kararsizlik yok:
    // Atlama 4 olsaydi 26 ornek: 13 yavas + 13 hizli, alt medyan 13. = 20 -> yavas degil.
    // Atlama 2 olsaydi 28 ornek (indeks 2 = 20): 14 yavas + 14 hizli, alt medyan 14. = 20 -> yavas degil.
    // Atlama 0 olsaydi 30 ornek: 14 yavas + 16 hizli, medyan 20 -> yavas degil.
    const w = win30([20, 20, 20], [...Array(14).fill(26), ...Array(13).fill(20)]);
    const m = createQualityMonitor('auto');
    const r = [...slowWin(m, w), ...slowWin(m, w)];
    expect(drops(r)).toEqual([[59, 'medium']]);
  });
  it('medyan (ortalama degil): olculen 27 ornekte 13 x 100 ms + 14 x 20 ms -> medyan 20 -> dusmez', () => {
    // Elle: sirali 14. = 20 (13 yavas sonda). Ortalama (13*100 + 14*20)/27 = 58.5 > 24 olurdu.
    const w = win30([20, 20, 20], [...Array(13).fill(100), ...Array(14).fill(20)]);
    const m = createQualityMonitor('auto');
    expect(drops([...slowWin(m, w), ...slowWin(m, w), ...slowWin(m, w)])).toEqual([]);
  });
  it('atlanan 3 ornek 200 ms (bosluk degil: > 200 gerekir) olsa da etkisiz: 14 x 30 + 13 x 20 olculen -> medyan 30 -> dusus', () => {
    const w = win30([200, 200, 200], [...Array(14).fill(30), ...Array(13).fill(20)]);
    const m = createQualityMonitor('auto');
    expect(drops([...slowWin(m, w), ...slowWin(m, w)])).toEqual([[59, 'medium']]);
  });
});

describe('kabul 4: > 200 ms bosluk pencereyi sifirlar', () => {
  it('29 yavas + 300 ms bosluk + 31 yavas: dusmez (bosluk sayilmaz, sayac yeniden baslar: pencere 1 biter, pencere 2 yarim)', () => {
    // Elle: bosluktan sonra 30 ornek pencere 1'i kapatir (seri = 1), 31. ornek pencere 2'nin ilkidir -> dusus yok.
    // Bosluk sifirlamasa: 29 + 31 = 60 ornek (bosluk yok sayilsa) ya da 29 + 1 + 30 ... -> 60. orneklikte dusecekti.
    const m = createQualityMonitor('auto');
    expect(drops([...feed(m, 29, 25), m.sample(300), ...feed(m, 31, 25)])).toEqual([]);
  });
  it('bosluktan sonra sayac yeniden baslar: bosluk + 60 yavas ornek -> dusus TAM bosluktan sonraki 60. orneklikte', () => {
    const m = createQualityMonitor('auto');
    feed(m, 17, 25);
    expect(m.sample(300)).toBeNull();
    expect(drops(feed(m, 60, 25))).toEqual([[59, 'medium']]);
  });
  it('bosluk yavas-pencere sayacini da sifirlar: 30 yavas (seri 1) + 300 ms + 30 yavas -> dusmez', () => {
    const m = createQualityMonitor('auto');
    expect(drops([...feed(m, 30, 25), m.sample(300), ...feed(m, 30, 25)])).toEqual([]);
    expect(m.tier()).toBe('high');
  });
  it('sinir: tam 200 ms bosluk DEGIL (> 200 gerekir): 29 x 25 + 200 -> pencere kapanir; iki pencere -> dusus', () => {
    // Elle: her pencere 29 x 25 + 1 x 200: olculen 27 ornekte 26 x 25 + 1 x 200 -> medyan 25 > 24 yavas; iki pencere -> dusus (indeks 59).
    const m = createQualityMonitor('auto');
    const w = [...Array(29).fill(25), 200];
    expect(drops([...slowWin(m, w), ...slowWin(m, w)])).toEqual([[59, 'medium']]);
  });
  it('sinir: 201 ms bosluktur: ayni akis 201 ile dusmez', () => {
    const m = createQualityMonitor('auto');
    const w = [...Array(29).fill(25), 201];
    expect(drops([...slowWin(m, w), ...slowWin(m, w)])).toEqual([]);
  });
  it('ust uste degil: yavas, hizli, yavas pencere -> dusmez (hizli pencere seriyi sifirlar)', () => {
    const m = createQualityMonitor('auto');
    expect(drops([...feed(m, 30, 25), ...feed(m, 30, 20), ...feed(m, 30, 25)])).toEqual([]);
    expect(m.tier()).toBe('high');
  });
  it('yavas, hizli, yavas, yavas -> son iki pencere ust uste: dusus 120. cagrida (indeks 119)', () => {
    const m = createQualityMonitor('auto');
    expect(drops([...feed(m, 30, 25), ...feed(m, 30, 20), ...feed(m, 30, 25), ...feed(m, 30, 25)])).toEqual([[119, 'medium']]);
  });
});

describe('kabul 5 ve 6: en altta dusmez; yukari cikis yok', () => {
  it('low kademesinde 1000 yavas ornek: null, kademe low', () => {
    const m = createQualityMonitor('auto');
    feed(m, 120, 25);
    expect(m.tier()).toBe('low');
    expect(drops(feed(m, 1000, 80))).toEqual([]);
    expect(m.tier()).toBe('low');
  });
  it('medium dususunden sonra 2000 hizli (10 ms) ornek: kademe medium kalir', () => {
    const m = createQualityMonitor('auto');
    feed(m, 60, 25);
    expect(drops(feed(m, 2000, 10))).toEqual([]);
    expect(m.tier()).toBe('medium');
  });
});

describe('kabul 7 ve 8: elle ayar otomatigi kapatir', () => {
  it('set("medium"): kademe medium doner, auto() false, 300 yavas ornek dusurmez', () => {
    const m = createQualityMonitor('auto');
    expect(m.set('medium')).toBe('medium');
    expect(m.tier()).toBe('medium');
    expect(m.auto()).toBe(false);
    expect(drops(feed(m, 300, 50))).toEqual([]);
    expect(m.tier()).toBe('medium');
  });
  it('set("high"): otomatik dusus KAPALI: 300 yavas ornek -> high', () => {
    const m = createQualityMonitor('auto');
    expect(m.set('high')).toBe('high');
    expect(m.auto()).toBe(false);
    expect(drops(feed(m, 300, 50))).toEqual([]);
    expect(m.tier()).toBe('high');
  });
  it('set("low"): low; set("auto"): otomatik acik ve kademe high (baslangic durumu); yavas orneklik yine dusurur', () => {
    const m = createQualityMonitor('auto');
    expect(m.set('low')).toBe('low');
    expect(m.set('auto')).toBe('high');
    expect(m.auto()).toBe(true);
    expect(drops(feed(m, 60, 25))).toEqual([[59, 'medium']]);
  });
  it('gecersiz set TypeError ve durum degismez', () => {
    const m = createQualityMonitor('medium');
    expect(() => m.set('ultra')).toThrow(TypeError);
    expect(m.tier()).toBe('medium');
    expect(m.auto()).toBe(false);
  });
  it('set sonrasi pencere temizdir: 29 yavas + set("auto") + 31 yavas -> dusmez', () => {
    const m = createQualityMonitor('auto');
    feed(m, 29, 25);
    m.set('auto');
    expect(drops(feed(m, 31, 25))).toEqual([]);
  });
});

describe('kabul d: sample(Infinity) bosluktur', () => {
  it('Infinity (> 200): null doner, pencereyi ve seriyi sifirlar: 29 yavas + Infinity + 31 yavas -> dusmez; Infinity + 60 yavas -> dusus bosluktan sonraki 60. orneklikte', () => {
    const m = createQualityMonitor('auto');
    expect(drops([...feed(m, 29, 25), m.sample(Infinity), ...feed(m, 31, 25)])).toEqual([]);
    const k = createQualityMonitor('auto');
    expect(k.sample(Infinity)).toBeNull();
    expect(drops(feed(k, 60, 25))).toEqual([[59, 'medium']]);
  });
});

describe('sample: gecersiz sure yok sayilir', () => {
  it('NaN, negatif: null doner ve sayaci ilerletmez (60 yavas ornek arasina serpistirilse de dusus indeksi 59 + 3)', () => {
    const m = createQualityMonitor('auto');
    const r = [];
    for (let i = 0; i < 60; i++) {
      r.push(m.sample(25));
      if (i === 10) { r.push(m.sample(NaN), m.sample(-5)); }
    }
    expect(drops(r)).toEqual([[61, 'medium']]);
  });
});

// ------------------------------------------------------------------ createEarth (sahte WebGL, sahte saat)
function mkWin(dpr) {
  const L = new Map();
  const q = new Map();
  let id = 0;
  const w = {
    now: 5000,
    q,
    performance: { now: () => w.now },
    addEventListener: (t, f) => { if (!L.has(t)) L.set(t, new Set()); L.get(t).add(f); },
    removeEventListener: (t, f) => L.get(t)?.delete(f),
    fire: (t, ev) => { for (const f of [...(L.get(t) || [])]) f(ev); },
    requestAnimationFrame: (f) => { q.set(++id, f); return id; },
    cancelAnimationFrame: (i) => { q.delete(i); },
    getComputedStyle: () => ({ position: 'relative' }),
    devicePixelRatio: dpr,
    matchMedia: (query) => ({ media: query, matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
  };
  return w;
}
// n kare, her biri step ms (sahte saat); her karede bekleyen rAF geri cagrilari kosar.
function pump(win, n, step) {
  for (let i = 0; i < n; i++) {
    win.now += step;
    const cbs = [...win.q.entries()];
    win.q.clear();
    for (const [, f] of cbs) f(win.now);
  }
}
function mkDom(win) {
  const L = new Map();
  const mkDiv = () => ({ style: {}, dataset: {}, appendChild() {}, remove() {} });
  return {
    style: {},
    ownerDocument: { defaultView: win, createElement: mkDiv },
    addEventListener: (t, f) => { if (!L.has(t)) L.set(t, new Set()); L.get(t).add(f); },
    removeEventListener: (t, f) => L.get(t)?.delete(f),
    fire: (t, ev) => { for (const f of [...(L.get(t) || [])]) f(ev); },
    appendChild() {},
    remove() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    clientWidth: 800,
    clientHeight: 600,
  };
}
function setupFakeBrowser(dpr) {
  const win = mkWin(dpr);
  const gradient = { addColorStop() {} };
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => gradient), set: (o, k, v) => { o[k] = v; return true; } });
  globalThis.__mkCanvas = () => mkDom(win);
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) });
  return { el: mkDom(win), win };
}

const made = [];
async function mkEarth(cfg = {}, dpr = 2) {
  const ctx = setupFakeBrowser(dpr);
  const earth = createEarth(ctx.el, {
    layers: { bloom: false, stars: false, clouds: false }, center: { lat: 20, lon: 52 }, autoRotate: { enabled: true, speed: 10 }, ...cfg,
  });
  made.push(earth);
  await earth.ready;
  return { e: earth, win: ctx.win, el: ctx.el };
}
const dprUniforms = (scene) => {
  const out = [];
  scene.traverse((o) => { const u = o.material?.uniforms?.dpr; if (u) out.push(u.value); });
  return out;
};

describe('createEarth: config.quality / getQuality / setQuality', () => {
  afterEach(() => {
    while (made.length) made.pop().dispose();
    vi.unstubAllGlobals();
    delete globalThis.__mkCanvas;
    globalThis.__rc = 0;
    globalThis.__prs = [];
    globalThis.__sizes = 0;
  });

  it('API: getQuality ve setQuality fonksiyon; config verilmezse etkin kademe "high" (bugunku davranis)', async () => {
    const { e } = await mkEarth({}, 3);
    expect(typeof e.getQuality).toBe('function');
    expect(typeof e.setQuality).toBe('function');
    expect(e.getQuality()).toBe('high');
    expect(e.config.quality).toBe('auto');
  });

  it('varsayilan pixelRatio bugunku gibi: dpr 3 -> min(3, 2) = 2; dpr 1 -> 1', async () => {
    const a = await mkEarth({}, 3);
    expect(a.e.renderer.getPixelRatio()).toBe(2);
    a.e.dispose();
    const b = await mkEarth({}, 1);
    expect(b.e.renderer.getPixelRatio()).toBe(1);
  });

  it('config.quality "medium": dpr 3 -> pixelRatio 1.5; "low" -> 1; "high" -> 2', async () => {
    for (const [q, pr] of [['medium', 1.5], ['low', 1], ['high', 2]]) {
      const { e } = await mkEarth({ quality: q }, 3);
      expect(e.getQuality(), q).toBe(q);
      expect(e.renderer.getPixelRatio(), q).toBe(pr);
      e.dispose();
    }
  });

  it('config.quality gecersiz: TypeError, renderer olusmadan ONCE (WebGLRenderer hic kurulmaz)', async () => {
    const ctx = setupFakeBrowser(2);
    globalThis.__rc = 0;
    expect(() => createEarth(ctx.el, { quality: 'ultra' })).toThrow(TypeError);
    expect(() => createEarth(ctx.el, { quality: 3 })).toThrow(TypeError);
    expect(globalThis.__rc).toBe(0);
  });

  it('otomatik: 61 kare x 25 ms (dpr 2) -> medium, pixelRatio 1.5 ve yeniden boyutlandirma; 60 karede henuz high', async () => {
    const { e, win } = await mkEarth({}, 2);
    // Elle: 1. karede spinFrame ikinci render'i yapar (ilk render ready'de, 200 ms icinde) -> kare izleyici o anda baslar (taban);
    // ornekler 2. kareden itibaren: 60 ornek = 61. kare. 60. karede 59 ornek var -> henuz high.
    pump(win, 60, 25);
    expect(e.getQuality()).toBe('high');
    expect(e.renderer.getPixelRatio()).toBe(2);
    const s0 = globalThis.__sizes;
    pump(win, 1, 25);
    expect(e.getQuality()).toBe('medium');
    expect(e.renderer.getPixelRatio()).toBe(1.5);
    expect(globalThis.__sizes).toBeGreaterThan(s0); // kademe degisince setSize yeniden cagrilir (resize)
  });

  it('otomatik: 121 kare x 25 ms -> low, pixelRatio 1; 1000 kare daha -> low kalir', async () => {
    const { e, win } = await mkEarth({}, 2);
    pump(win, 120, 25);
    expect(e.getQuality()).toBe('medium'); // kademe degisiminden sonra sayac sifirdan: 2. dusus tam 121. karede (61 + 60)
    pump(win, 1, 25);
    expect(e.getQuality()).toBe('low');
    expect(e.renderer.getPixelRatio()).toBe(1);
    pump(win, 1000, 25);
    expect(e.getQuality()).toBe('low');
  });

  it('hizli kareler (16 ms): 2000 kare -> high kalir, pixelRatio 2', async () => {
    const { e, win } = await mkEarth({}, 2);
    pump(win, 2000, 16);
    expect(e.getQuality()).toBe('high');
    expect(e.renderer.getPixelRatio()).toBe(2);
  });

  it('config.quality "high": otomatik dusus kapali (yavas 25 ms karelerde 300 kare -> high)', async () => {
    const { e, win } = await mkEarth({ quality: 'high' }, 2);
    pump(win, 300, 25);
    expect(e.getQuality()).toBe('high');
    expect(e.renderer.getPixelRatio()).toBe(2);
  });

  it('config.quality "medium": otomatik kapali; yavas karelerde medium kalir (low olmaz)', async () => {
    const { e, win } = await mkEarth({ quality: 'medium' }, 2);
    pump(win, 300, 50);
    expect(e.getQuality()).toBe('medium');
  });

  it('setQuality("medium"): "medium" doner, pixelRatio 1.5 hemen; otomatik kapanir (300 yavas kare -> medium)', async () => {
    const { e, win } = await mkEarth({}, 2);
    expect(e.setQuality('medium')).toBe('medium');
    expect(e.getQuality()).toBe('medium');
    expect(e.renderer.getPixelRatio()).toBe(1.5);
    pump(win, 300, 50);
    expect(e.getQuality()).toBe('medium');
  });

  it('setQuality("auto"): high kademesine ve dpr tavanina doner, otomatik yeniden acik', async () => {
    const { e, win } = await mkEarth({ quality: 'low' }, 2);
    expect(e.renderer.getPixelRatio()).toBe(1);
    expect(e.setQuality('auto')).toBe('high');
    expect(e.renderer.getPixelRatio()).toBe(2);
    pump(win, 61, 25);
    expect(e.getQuality()).toBe('medium');
  });

  it('setQuality gecersiz deger TypeError, durum degismez', async () => {
    const { e } = await mkEarth({ quality: 'medium' }, 2);
    expect(() => e.setQuality('ultra')).toThrow(TypeError);
    expect(() => e.setQuality(2)).toThrow(TypeError);
    expect(e.getQuality()).toBe('medium');
    expect(e.renderer.getPixelRatio()).toBe(1.5);
  });

  it('nokta boyutu uniform\'u (dpr) kademeyle guncellenir: low -> sahnedeki TUM dpr uniform\'lari 1 (en az bir tane var)', async () => {
    const { e } = await mkEarth({}, 2);
    e.addMarker({ id: 'ist', lat: 41.01, lon: 28.98 });
    const before = dprUniforms(e.scene);
    expect(before.length).toBeGreaterThanOrEqual(2); // isik noktalari + isaretci
    expect(before.every((v) => v === 2)).toBe(true);
    e.setQuality('low');
    const after = dprUniforms(e.scene);
    expect(after.length).toBe(before.length);
    expect(after.every((v) => v === 1)).toBe(true);
  });

  it('bosluk: her render arasi 5 sn (rAF dongusu yok, istege bagli render) -> 100 render sonra dusus yok', async () => {
    const { e, win } = await mkEarth({ autoRotate: { enabled: false } }, 2);
    for (let i = 0; i < 100; i++) { win.now += 5000; e.render(); } // her render arasi 5 sn = bosluk (> 200 ms)
    expect(e.getQuality()).toBe('high');
  });

  // Olay kaynakli render() (surukleme, tekerlek) kare suresi degildir; kare akisi yalniz rAF'tan olculur.
  it('olay kaynakli render orneklenmez: rAF 7 ms (144 Hz), her 4-14 karede (28-98 ms arayla) bir olay renderi, 60 olay -> high', async () => {
    // Elle: kare suresi 7 ms <= 24 -> yavas degil. Olay araligi 28, 49, 98, 35, 70 ms (medyan 49 > 24) kare suresi SAYILSAYDI dusecekti.
    const { e, win } = await mkEarth({ autoRotate: { enabled: false } }, 2);
    const gaps = [4, 7, 14, 5, 10];
    for (let i = 0; i < 60; i++) {
      pump(win, gaps[i % 5], 7);
      e.render();
    }
    expect(e.getQuality()).toBe('high');
    expect(e.renderer.getPixelRatio()).toBe(2);
  });

  it('olaydan sonraki ilk rAF karesi aralik uretmez (lastT sifirlanir): 60 kare (59 ornek) + olay + 1 kare -> high; +1 kare -> medium', async () => {
    // Elle: kare 25 ms. Ilk kare taban (ready render'i olay sayilir), sonraki 59 kare 59 ornek -> henuz high.
    // Olay 5 ms sonra render eder: zincir kopar. Sonraki kare taban olur (ornek yok) -> 59 ornek, high.
    // Zincir kopmasaydi o kare 30 ms'lik (5 + 25) 60. ornek olur ve dusus olurdu. Sonraki kare 60. ornek -> medium.
    const { e, win } = await mkEarth({}, 2);
    pump(win, 60, 25);
    expect(e.getQuality()).toBe('high');
    win.now += 5;
    e.render();
    pump(win, 1, 25);
    expect(e.getQuality()).toBe('high');
    pump(win, 1, 25);
    expect(e.getQuality()).toBe('medium');
  });
});

// ------------------------------------------------------------------ ucus ve atalet kareleri (rAF) orneklenir
// Kaynak: quality.js belgesi: 30 ornek penceresi, ilk 3 atlanir, medyan > 24 ms yavas, ust uste iki yavas pencere -> bir kademe.
// Elle: ilk rAF karesi taban (ornek yok); sonraki 60 kare 60 ornek (2 pencere) -> 61. karede medium; 121. karede low.
describe('createEarth: ucus ve atalet rAF kareleri kalite orneklemesine girer', () => {
  afterEach(() => {
    while (made.length) made.pop().dispose();
    vi.unstubAllGlobals();
    delete globalThis.__mkCanvas;
    globalThis.__rc = 0;
    globalThis.__prs = [];
    globalThis.__sizes = 0;
  });
  const ptr = (x, y) => ({ pointerId: 1, button: 0, clientX: x, clientY: y });
  const startInertia = (e, win) => { // surukle + birak: atalet rAF dongusu baslar (returnMs 1e6: dongu test boyunca surer)
    e.renderer.domElement.fire('pointerdown', ptr(100, 100));
    win.fire('pointermove', ptr(130, 120));
    win.fire('pointerup', ptr(130, 120));
  };

  it('ucus: otomatik donus kapali, 61 kare x 25 ms ucus rAF karesi -> medium (60 karede high); 121 karede low', async () => {
    const { e, win } = await mkEarth({ autoRotate: { enabled: false } }, 2);
    e.flyTo({ lat: 40, lon: 30 }, 1e6);
    pump(win, 60, 25);
    expect(e.getQuality()).toBe('high');
    pump(win, 1, 25);
    expect(e.getQuality()).toBe('medium');
    pump(win, 59, 25);
    expect(e.getQuality()).toBe('medium');
    pump(win, 1, 25);
    expect(e.getQuality()).toBe('low');
  });

  it('atalet: surukleme sonrasi 61 kare x 25 ms atalet rAF karesi -> medium (60 karede high); 121 karede low', async () => {
    const { e, win } = await mkEarth({ autoRotate: { enabled: false }, drag: { mode: 'return', returnMs: 1e6 } }, 2);
    startInertia(e, win);
    pump(win, 60, 25);
    expect(e.getQuality()).toBe('high');
    pump(win, 1, 25);
    expect(e.getQuality()).toBe('medium');
    pump(win, 59, 25);
    expect(e.getQuality()).toBe('medium');
    pump(win, 1, 25);
    expect(e.getQuality()).toBe('low');
  });

  it('ucus + olay: her ucus karesinden 5 ms sonra olay renderi (surukleme hareketi) -> zincir kopar, 300 kare sonra high', async () => {
    // Elle: kare 25 ms yavas; ama her karenin ardindan olay render'i taban siler -> hic ornek uretilmez.
    const { e, win } = await mkEarth({ autoRotate: { enabled: false } }, 2);
    e.flyTo({ lat: 40, lon: 30 }, 1e6);
    e.renderer.domElement.fire('pointerdown', ptr(100, 100));
    for (let i = 0; i < 300; i++) {
      pump(win, 1, 25);
      win.now += 5;
      win.fire('pointermove', ptr(100 + (i % 2) * 10, 100));
    }
    expect(e.getQuality()).toBe('high');
  });

  it('atalet + olay: her atalet karesinden 5 ms sonra olay renderi (setView) -> 300 kare sonra high', async () => {
    const { e, win } = await mkEarth({ autoRotate: { enabled: false }, drag: { mode: 'return', returnMs: 1e6 } }, 2);
    startInertia(e, win);
    for (let i = 0; i < 300; i++) {
      pump(win, 1, 25);
      win.now += 5;
      e.setView({ lat: 10 + (i % 2), lon: 20 });
    }
    expect(e.getQuality()).toBe('high');
  });

  it('yalniz olaylar (rAF yok): 300 x setView, 25 ms arayla -> high', async () => {
    const { e, win } = await mkEarth({ autoRotate: { enabled: false } }, 2);
    for (let i = 0; i < 300; i++) { win.now += 25; e.setView({ lat: 10 + (i % 2), lon: 20 }); }
    expect(e.getQuality()).toBe('high');
  });
});

// ------------------------------------------------------------------ uzun ucus (eski isik gecisi testlerinin yerine; 11-29 isik modu kaldirildi)
// Kaynak: ayni kural (24 ms esigi, iki pencere): ilk rAF karesi taban, sonraki 60 kare x 25 ms -> 61. karede medium.
describe('createEarth: uzun ucus rAF kareleri kalite orneklemesine girer', () => {
  afterEach(() => {
    while (made.length) made.pop().dispose();
    vi.unstubAllGlobals();
    delete globalThis.__mkCanvas;
    globalThis.__rc = 0;
    globalThis.__prs = [];
    globalThis.__sizes = 0;
  });

  it('uzun ucus: otomatik donus kapali, 61 kare x 25 ms gecis rAF karesi -> medium (60 karede high)', async () => {
    const { e, win } = await mkEarth({ autoRotate: { enabled: false } }, 2);
    e.flyTo({ lat: 40, lon: 30 }, 1e6); // rAF kare surucusu (uzun ucus)
    pump(win, 60, 25);
    expect(e.getQuality()).toBe('high');
    pump(win, 1, 25);
    expect(e.getQuality()).toBe('medium');
  });

  it('uzun ucus + olay: her gecis karesinden 5 ms sonra olay renderi (setView) -> zincir kopar, 300 kare sonra high', async () => {
    const { e, win } = await mkEarth({ autoRotate: { enabled: false } }, 2);
    e.flyTo({ lat: 40, lon: 30 }, 1e6); // rAF kare surucusu (uzun ucus)
    for (let i = 0; i < 300; i++) {
      pump(win, 1, 25);
      win.now += 5;
      e.setView({ lat: 10 + (i % 2), lon: 20 });
    }
    expect(e.getQuality()).toBe('high');
  });

  it('otomatik donus + uzun ucus ayni rAF karesinde: kare basina tek ornek (ikinci render dt~0 ornek vermez) -> 61 kare x 25 ms medium', async () => {
    // Elle: iki geri cagri ayni 25 ms karede cizer. Ikinci render'in 0 ms'lik ornegi sayilsaydi medyan ~12 ms olur, dusus olmazdi.
    const { e, win } = await mkEarth({ autoRotate: { enabled: true, speed: 10 } }, 2);
    e.flyTo({ lat: 40, lon: 30 }, 1e6); // rAF kare surucusu (uzun ucus)
    pump(win, 60, 25);
    expect(e.getQuality()).toBe('high');
    pump(win, 1, 25);
    expect(e.getQuality()).toBe('medium');
  });
});

// ------------------------------------------------------------------ gercekci CPU gecikmesi: kare kimligi = rAF zaman damgasi
// n kare, her biri step ms (rAF zaman damgasi ts kare basina tek); her geri cagri ayni ts ile calisir, ardindan cpu ms CPU suresi
// gecer (win.now ilerler, ts ilerlemez). Boylece ikinci geri cagri ilkinden cpu ms sonra cizer.
function pumpCpu(win, n, step, cpu, lead = () => 0) {
  if (win.tsBase === undefined) win.tsBase = win.now;
  for (let i = 0; i < n; i++) {
    win.tsBase += step;
    const ts = win.tsBase;
    win.now = ts + lead(win.frameNo = (win.frameNo ?? -1) + 1); // lead: ilk geri cagrinin kare basindan gecikmesi (jank)
    const cbs = [...win.q.values()];
    win.q.clear();
    for (const f of cbs) { f(ts); win.now += cpu; }
  }
}

describe('createEarth: ayni rAF karesinde iki cizim = tek ornek (kare kimligi rAF zaman damgasi, CPU suresi dt icine karismaz)', () => {
  afterEach(() => {
    while (made.length) made.pop().dispose();
    vi.unstubAllGlobals();
    delete globalThis.__mkCanvas;
    globalThis.__rc = 0;
    globalThis.__prs = [];
    globalThis.__sizes = 0;
  });

  // Elle: rAF ts araligi 25 ms (> 24 ms esigi); ilk kare taban, sonraki 60 kare 60 ornek (2 pencere) -> 61. karede medium.
  // Ikinci cizim ayni ts'de: ornek vermez. Zaman damgasi yerine performance.now farki kullanilsaydi cpu 2-4 ms'lik sahte ornekler
  // medyani 24 ms altina indirirdi.
  it('geri cagri gecikmesi (jank) dt degerini bozmaz: ts araligi hep 25 ms, ilk geri cagri 20 ms gecikmeyle baslayip her karede 1 ms azalir -> 61 karede medium', async () => {
    // Elle: ts farki hep 25 ms (> 24) -> medium. performance.now farki kullanilsaydi ilk 20 karede 24 ms (esik: > 24 yavas) olur,
    // ilk pencerenin medyani 24 -> yavas sayilmaz, sayac sifirlanir -> 61. karede dusus olmazdi.
    const { e, win } = await mkEarth({ autoRotate: { enabled: false } }, 2);
    e.flyTo({ lat: 40, lon: 30 }, 1e6); // rAF kare surucusu (uzun ucus)
    pumpCpu(win, 60, 25, 0, (i) => Math.max(0, 20 - i));
    expect(e.getQuality()).toBe('high');
    pumpCpu(win, 1, 25, 0, () => 0);
    expect(e.getQuality()).toBe('medium');
  });

  for (const cpu of [0, 2, 4]) {
    it(`otomatik donus + uzun ucus, ayni karede ikinci cizim ${cpu} ms sonra: 61 kare x 25 ms -> medium (60 karede high)`, async () => {
      const { e, win } = await mkEarth({ autoRotate: { enabled: true, speed: 10 } }, 2);
      e.flyTo({ lat: 40, lon: 30 }, 1e6); // rAF kare surucusu (uzun ucus)
      pumpCpu(win, 60, 25, cpu);
      expect(e.getQuality()).toBe('high');
      pumpCpu(win, 1, 25, cpu);
      expect(e.getQuality()).toBe('medium');
    });

    it(`ucus (tek surucu), ayni karede ikinci cizim ${cpu} ms sonra: 61 kare x 25 ms -> medium (60 karede high)`, async () => {
      const { e, win } = await mkEarth({ autoRotate: { enabled: false } }, 2);
      e.flyTo({ lat: 40, lon: 30 }, 1e6);
      pumpCpu(win, 60, 25, cpu);
      expect(e.getQuality()).toBe('high');
      pumpCpu(win, 1, 25, cpu);
      expect(e.getQuality()).toBe('medium');
    });
  }
});
