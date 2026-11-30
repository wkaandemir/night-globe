// Dilim 3: surukleme ile donme, birakinca kadraja yumusak donus (easeOutCubic).
// Saf fonksiyonlar (test edilir) + DOM baglantisi (attachDrag). Donme kure cercevesinde degil,
// dunya (bakis) cercevesinde uygulanir: globe.matrix = dragMatrix(yaw, pitch) * R.

const D2R = Math.PI / 180;
export const PITCH_LIMIT = 45;
export const DRAG_DEFAULTS = Object.freeze({ enabled: true, sensitivity: 0.25, returnMs: 900 });

/**
 * config.drag: true/false kisaltmasi ya da {enabled, sensitivity (derece / CSS px), returnMs}.
 * undefined ve NaN alan varsayilana duser; Infinity TypeError, sifir/negatif RangeError.
 */
export function resolveDrag(d) {
  if (d == null || d === true) return { ...DRAG_DEFAULTS };
  if (d === false) return { ...DRAG_DEFAULTS, enabled: false };
  if (typeof d !== 'object' || Array.isArray(d)) throw new TypeError(`config.drag: ${d}`);
  const o = { ...DRAG_DEFAULTS };
  for (const k in o) if (d[k] !== undefined && !Number.isNaN(d[k])) o[k] = d[k];
  if (typeof o.enabled !== 'boolean') throw new TypeError(`drag.enabled: ${o.enabled}`);
  for (const k of ['sensitivity', 'returnMs']) {
    if (!Number.isFinite(o[k])) throw new TypeError(`drag.${k}: ${o[k]}`);
  }
  if (o.sensitivity <= 0 || o.returnMs < 0) throw new RangeError(`drag: ${o.sensitivity} ${o.returnMs}`);
  return o;
}

export function easeOutCubic(t) {
  const u = Math.min(1, Math.max(0, t));
  return 1 - (1 - u) ** 3;
}

export function wrapDeg(a) {
  let w = ((a + 180) % 360 + 360) % 360 - 180;
  if (w === -180) w = 180;
  return w;
}

/** Birakis pozundan (from) t ms sonra kalan sapma; T ms'de sifir. */
export function returnPose(from, t, T) {
  if (T <= 0 || t >= T) return { yaw: 0, pitch: 0, done: true };
  const k = 1 - easeOutCubic(t / T);
  return { yaw: from.yaw * k, pitch: from.pitch * k, done: false };
}

/** Piksel hareketi -> yeni poz. Saga surukleme yuzeyi saga, asagi surukleme asagi tasir. */
export function dragStep(pose, dx, dy, sens) {
  const pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, pose.pitch + dy * sens));
  return { yaw: pose.yaw + dx * sens, pitch };
}

/** Ry(yaw) * Rx(pitch), satir oncelikli 3x3 (math.js rotY/rotX ile ayni isaret). */
export function dragMatrix(yaw, pitch) {
  const a = yaw * D2R, b = pitch * D2R;
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
  // Ry = [ca 0 sa; 0 1 0; -sa 0 ca], Rx = [1 0 0; 0 cb -sb; 0 sb cb]
  return [ca, sa * sb, sa * cb, 0, cb, -sb, -sa, ca * sb, ca * cb];
}

/**
 * DOM baglantisi. onPose(pose) her degisimde cagrilir. runFrame(fn): atalet rAF karesini calistirir (kalite orneklemesi; varsayilan dogrudan). Donus: { detach(), pose() }.
 * Dinleyiciler: canvas pointerdown; window pointermove/pointerup/pointercancel. detach hepsini kaldirir.
 */
export function attachDrag(dom, drag, onPose, runFrame = (f) => f()) {
  let pose = { yaw: 0, pitch: 0 };
  let active = null; // { id, x, y }
  let raf = 0;
  const win = dom.ownerDocument.defaultView;
  const prevTouch = dom.style.touchAction;
  dom.style.touchAction = 'pan-y'; // mobilde dikey kaydirma sayfaya kalir
  const prevCursor = dom.style.cursor;
  dom.style.cursor = 'grab';

  const stopReturn = () => { if (raf) win.cancelAnimationFrame(raf); raf = 0; };
  const down = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    stopReturn();
    active = { id: e.pointerId, x: e.clientX, y: e.clientY };
    dom.style.cursor = 'grabbing';
  };
  const move = (e) => {
    if (!active || e.pointerId !== active.id) return;
    pose = dragStep(pose, e.clientX - active.x, e.clientY - active.y, drag.sensitivity);
    active.x = e.clientX; active.y = e.clientY;
    onPose(pose);
  };
  const up = (e) => {
    if (!active || e.pointerId !== active.id) return;
    active = null;
    dom.style.cursor = 'grab';
    const from = { yaw: wrapDeg(pose.yaw), pitch: pose.pitch };
    const t0 = win.performance.now();
    const step = () => {
      const p = returnPose(from, win.performance.now() - t0, drag.returnMs);
      pose = { yaw: p.yaw, pitch: p.pitch };
      onPose(pose);
      raf = p.done ? 0 : win.requestAnimationFrame((ts) => runFrame(step, ts));
    };
    step();
  };
  dom.addEventListener('pointerdown', down);
  win.addEventListener('pointermove', move);
  win.addEventListener('pointerup', up);
  win.addEventListener('pointercancel', up);
  return {
    pose: () => ({ ...pose }),
    dragging: () => !!active || !!raf,
    detach() {
      stopReturn();
      dom.removeEventListener('pointerdown', down);
      win.removeEventListener('pointermove', move);
      win.removeEventListener('pointerup', up);
      win.removeEventListener('pointercancel', up);
      dom.style.touchAction = prevTouch;
      dom.style.cursor = prevCursor;
    },
  };
}
