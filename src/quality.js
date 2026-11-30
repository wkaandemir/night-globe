// Kalite kademesi (D2): kare suresi orneklerinden YALNIZ ASAGI otomatik dusus. Saf cekirdek (three.js yok).
// Pencere 30 ornek (ilk 3 atlanir, 27 olculur); medyan > 24 ms yavas pencere; ust uste 2 yavas pencere = bir kademe asagi.
// Iki ornek arasi > 200 ms (rAF yalniz donus/ucus/gecitte calisir; bos aralik yavaslik degil) pencereyi ve seriyi sifirlar.
const TIERS = ['high', 'medium', 'low'];
const CAP = { high: 2, medium: 1.5, low: 1 };
const WIN = 30, SKIP = 3, SLOW = 24, GAP = 200, RUN = 2;

/** config.quality / setQuality girdisi: 'auto' | 'high' | 'medium' | 'low' (undefined/null = 'auto'); baska deger TypeError. */
export function resolveQuality(q) {
  q ??= 'auto';
  if (q !== 'auto' && !TIERS.includes(q)) throw new TypeError(`quality auto|high|medium|low olmali: ${String(q)}`);
  return q;
}

/** Kademenin pixelRatio'su: min(dpr || 1, tavan); tavan high 2, medium 1.5, low 1. */
export const pixelRatioFor = (tier, dpr) => Math.min(dpr || 1, CAP[tier]);

/**
 * Izleyici. sample(dtMs) (iki kare arasi sure): kademe dusunce yeni kademeyi, yoksa null doner.
 * set(q): 'auto' -> high + otomatik acik; high/medium/low -> o kademe + otomatik KAPALI. Pencere temizlenir; etkin kademeyi doner.
 */
export function createQualityMonitor(q) {
  let tier, auto, buf, run;
  const set = (v) => {
    v = resolveQuality(v);
    auto = v === 'auto';
    tier = auto ? 'high' : v;
    buf = [];
    run = 0;
    return tier;
  };
  set(q);
  return {
    tier: () => tier,
    auto: () => auto,
    set,
    sample(dt) {
      if (!auto || tier === 'low' || !(dt >= 0)) return null;
      if (dt > GAP) { buf = []; run = 0; return null; }
      buf.push(dt);
      if (buf.length < WIN) return null;
      const m = buf.slice(SKIP).sort((a, b) => a - b);
      buf = [];
      run = m[(m.length - 1) >> 1] > SLOW ? run + 1 : 0;
      if (run < RUN) return null;
      run = 0;
      return (tier = TIERS[TIERS.indexOf(tier) + 1]);
    },
  };
}
