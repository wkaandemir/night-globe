// ?perf=1 gostergesi icin saf ozet (DOM yok, kutuphane degil: demo yardimcisi).
// Girdi: kare araliklari (ms). Kurallar: ham girdinin ilk 3 ogesi atilir (isinma);
// kalanlardan 200 ms USTU aralik (duraklama) sayilmaz. Ortanca: cift n'de iki orta degerin ortalamasi.
// p95: en yakin sira, siralanmis dizide ceil(0.95 * n). deger. fps = 1000 / ortanca. Yavas pay: >24 ms orani.
export const WARMUP = 3;
export const PAUSE_MS = 200;
export const SLOW_MS = 24;

export function summarize(frameDeltasMs) {
  const xs = Array.from(frameDeltasMs).slice(WARMUP).filter((d) => d <= PAUSE_MS).sort((a, b) => a - b);
  const n = xs.length;
  if (n === 0) return { n: 0, medianMs: null, p95Ms: null, fps: null, slowShare: 0 };
  const medianMs = n % 2 ? xs[(n - 1) / 2] : (xs[n / 2 - 1] + xs[n / 2]) / 2;
  const p95Ms = xs[Math.ceil((n * 95) / 100) - 1];
  let slow = 0;
  for (const d of xs) if (d > SLOW_MS) slow++;
  return { n, medianMs, p95Ms, fps: 1000 / medianMs, slowShare: slow / n };
}
