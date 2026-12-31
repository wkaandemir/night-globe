/**
 * Spots of a city: places on dry land, ordered from the centre outwards, where the globe can
 * put made-up people. Seeded, so the same data gives the same spots. Pure.
 */
import { insideTester } from "./planar.mjs";

/** All in metres, except `rural`. */
const RULES = {
  /** Distance to the nearest water polygon; 150 m plus room for shore simplification. */
  shore: 170,
  frame: 1_510,
  /** The gap to the other spots is drawn between these two, anew for each spot. */
  gap: [1_110, 1_700],
  candidates: 200,
  /** Land outside the urban area counts as this many times farther from the centre. */
  rural: 3,
};

/** Small seeded random numbers from 0 to 1 (mulberry32), seeded with a text. */
export function randomOf(seed) {
  let state = 2166136261;
  for (const char of seed) state = Math.imul(state ^ char.codePointAt(0), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** "Is an edge of these rings closer than `reach`?" */
function nearTester(rings, reach) {
  const cells = new Map();
  const cellOf = (value) => Math.floor(value / reach);
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const [ax, ay] = ring[j];
      const [bx, by] = ring[i];
      // Long edges are cut, so that each piece is filed under the few cells it touches.
      const count = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / reach));
      for (let s = 0; s < count; s += 1) {
        const piece = [
          ax + ((bx - ax) * s) / count,
          ay + ((by - ay) * s) / count,
          ax + ((bx - ax) * (s + 1)) / count,
          ay + ((by - ay) * (s + 1)) / count,
        ];
        for (let x = cellOf(Math.min(piece[0], piece[2])); x <= cellOf(Math.max(piece[0], piece[2])); x += 1) {
          for (let y = cellOf(Math.min(piece[1], piece[3])); y <= cellOf(Math.max(piece[1], piece[3])); y += 1) {
            const key = `${x},${y}`;
            const list = cells.get(key);
            if (list) list.push(piece);
            else cells.set(key, [piece]);
          }
        }
      }
    }
  }
  return (px, py) => {
    for (let x = cellOf(px) - 1; x <= cellOf(px) + 1; x += 1) {
      for (let y = cellOf(py) - 1; y <= cellOf(py) + 1; y += 1) {
        for (const [ax, ay, bx, by] of cells.get(`${x},${y}`) ?? []) {
          const [dx, dy] = [bx - ax, by - ay];
          const square = dx * dx + dy * dy;
          const t = square ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / square)) : 0;
          if (Math.hypot(px - ax - t * dx, py - ay - t * dy) < reach) return true;
        }
      }
    }
    return false;
  };
}

/**
 * @param {object} input `count`, `seed`, `center` `[x, y]` and `box` in tile units, `metre` (tile
 *   units per metre), `water` and `urban` as ring lists in tile units.
 * @returns up to `count` points `[x, y]` in tile units.
 */
export function placeSpots({ count, seed, center, box, metre, water, urban }) {
  const random = randomOf(seed);
  const inWater = insideTester(water);
  const nearWater = nearTester(water, RULES.shore * metre);
  const inUrban = insideTester(urban);
  const step = RULES.candidates * metre;
  const frame = RULES.frame * metre;
  const candidates = [];
  for (let gy = box[1] + frame; gy <= box[3] - frame; gy += step) {
    for (let gx = box[0] + frame; gx <= box[2] - frame; gx += step) {
      const x = gx + (random() - 0.5) * step;
      const y = gy + (random() - 0.5) * step;
      if (x < box[0] + frame || x > box[2] - frame || y < box[1] + frame || y > box[3] - frame) continue;
      if (inWater(x, y) || nearWater(x, y)) continue;
      const far = Math.hypot(x - center[0], y - center[1]);
      candidates.push({ x, y, cost: far * (inUrban(x, y) ? 1 : RULES.rural), free: Infinity });
    }
  }
  candidates.sort((a, b) => a.cost - b.cost);
  const spots = [];
  while (spots.length < count) {
    const gap = (RULES.gap[0] + random() * (RULES.gap[1] - RULES.gap[0])) * metre;
    // `free` = distance to the nearest spot so far.
    const next = candidates.find(({ free }) => free >= gap);
    if (!next) break;
    spots.push([next.x, next.y]);
    for (const other of candidates) {
      other.free = Math.min(other.free, Math.hypot(other.x - next.x, other.y - next.y));
    }
  }
  return spots;
}
