// ?perf=1 gostergesi: demo index.html yalniz ?perf=1 iken dinamik import eder (lazy parca; cekirdek gzip'e girmez).
// Kendi rAF dongusu: performance.now farklari son 10 sn penceresinde toplanir; saniyede bir yazilir.
import { summarize } from './perfStats.js';

const WINDOW_MS = 10000;
const f1 = (v) => (v === null ? '-' : v.toFixed(1));

export function mountPerfBox(earth) {
  const box = document.createElement('div');
  box.id = 'perfbox';
  box.style.cssText = 'box-sizing:border-box;width:100%;padding:6px 10px;background:rgba(0,0,0,0.55);'
    + 'border:1px solid rgba(255,240,220,0.35);border-radius:6px;pointer-events:none;white-space:pre;overflow:hidden;'
    + 'font:11px/1.35 ui-monospace,Menlo,Consolas,monospace;color:rgba(255,240,220,0.9);';
  box.textContent = 'perf: measuring...';
  (document.getElementById('panels') || document.body).appendChild(box); // sol-ust panel yiginin sonu: ustteki kutulari itmez
  const samples = []; // [zaman, aralik]
  let last = performance.now();
  let lastShown = last;
  const frame = (now) => {
    samples.push([now, now - last]);
    last = now;
    while (samples.length && now - samples[0][0] > WINDOW_MS) samples.shift();
    if (now - lastShown >= 1000) {
      lastShown = now;
      const s = summarize(samples.map((x) => x[1]));
      let tier = '-';
      try { if (typeof earth.getQuality === 'function') tier = String(earth.getQuality()); } catch { /* okunamazsa '-' */ }
      box.textContent = `ms ${f1(s.medianMs)}  p95 ${f1(s.p95Ms)}\nfps ${f1(s.fps)}  slow ${Math.round(s.slowShare * 100)}%\n`
        + `tier ${tier}  dpr ${window.devicePixelRatio}  n ${s.n}`;
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return box;
}
