/**
 * Outlines of water and towns: simplified, put on the grid of the file and cut into triangles. All
 * pure; boxes are `[x0, y0, x1, y1]`.
 */
import { simplify } from "./lines.mjs";
import { triangulateAll } from "./mesh.mjs";
import { ringArea } from "./planar.mjs";

/** Simplifies a ring but keeps its sides on the frame `box`, which are no shore, as they are. */
function simplifyRing(ring, box, tolerance) {
  const onFrame = ([ax, ay], [bx, by]) =>
    (ax === bx && (ax === box[0] || ax === box[2])) || (ay === by && (ay === box[1] || ay === box[3]));
  const n = ring.length;
  const frameSide = ring.map((point, i) => onFrame(point, ring[(i + 1) % n]));
  const first = frameSide.findIndex((frame, i) => !frame && frameSide[(i + n - 1) % n]);
  if (first < 0) {
    if (frameSide[0]) return ring;
    // A closed shore: fixed points are the start and the point farthest from it.
    let far = 0;
    let best = -1;
    ring.forEach(([x, y], i) => {
      const d = (x - ring[0][0]) ** 2 + (y - ring[0][1]) ** 2;
      if (d > best) [far, best] = [i, d];
    });
    const closed = [...ring, ring[0]];
    return [...simplify(closed.slice(0, far + 1), tolerance).slice(0, -1), ...simplify(closed.slice(far), tolerance).slice(0, -1)];
  }
  const out = [];
  let piece = [];
  const endPiece = (point) => {
    if (piece.length) out.push(...simplify([...piece, point], tolerance).slice(0, -1));
    piece = [];
  };
  for (let k = 0; k < n; k += 1) {
    const i = (first + k) % n;
    if (frameSide[i]) {
      endPiece(ring[i]);
      out.push(ring[i]);
    } else piece.push(ring[i]);
  }
  endPiece(ring[first]);
  return out;
}

/** Whole ring on the file grid, without doubled points. */
function gridRing(points, toGrid) {
  const same = (a, b) => a[0] === b[0] && a[1] === b[1];
  const ring = points.map(toGrid).filter((point, i, all) => i === 0 || !same(point, all[i - 1]));
  while (ring.length > 1 && same(ring[0], ring.at(-1))) ring.pop();
  return ring;
}

/**
 * Triangles of one polygon on the file grid, `{ parts, error }`, or `null` for one that vanishes.
 * Where the simplified rings do not fit together, less is left out.
 */
export function meshOf(polygon, { frame, toGrid, tolerance }) {
  let best = null;
  for (const factor of [1, 0.5, 0.25, 0]) {
    const [outer, ...holes] = [polygon.outer, ...polygon.holes].map((ring) => gridRing(simplifyRing(ring, frame, tolerance * factor), toGrid));
    if (outer.length < 3) break;
    const mesh = triangulateAll([outer, ...holes.filter((ring) => ring.length > 2)]);
    if (!best || mesh.error < best.error) best = { ...mesh, factor };
    // One unit of the file grid is about 5 m: a few cells of error are rounding.
    if (mesh.error < 400 || mesh.error < 0.0005 * Math.abs(ringArea(outer))) break;
  }
  return best;
}
