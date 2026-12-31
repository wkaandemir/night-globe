/**
 * Water of one city: the detailed polygons of the middle and the plain ones around it become
 * whole shapes with one shore, simplified more the farther they are from the middle. All pure,
 * in tile units (see city.mjs); boxes are `[x0, y0, x1, y1]`.
 */
import { lengthOf, simplify } from "./lines.mjs";
import { triangulateAll } from "./mesh.mjs";
import { ringArea, unionRings } from "./planar.mjs";
import { closeSteps, distanceOutside, isInside, lengthAlong, onBorder } from "./seam.mjs";

const ringsOf = ({ outer, holes }) => [outer, ...holes];
const nodeKey = ([x, y]) => `${x},${y}`;

/** Mean width of a polygon with its islands. */
function widthOf(polygon) {
  const rings = ringsOf(polygon);
  const net = rings.reduce((sum, ring) => sum + ringArea(ring), 0);
  const edge = rings.reduce((sum, ring) => sum + lengthOf([...ring, ring[0]]), 0);
  return (2 * net) / edge;
}

/** Distance from a point to the nearest side of a polygon with its islands. */
export function shoreDistance(polygon, [x, y]) {
  let best = Infinity;
  for (const ring of ringsOf(polygon)) {
    ring.forEach(([ax, ay], i) => {
      const [bx, by] = ring[(i + 1) % ring.length];
      const [dx, dy] = [bx - ax, by - ay];
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      best = Math.min(best, Math.hypot(ax + t * dx - x, ay + t * dy - y));
    });
  }
  return best;
}

/** Polygons that are large and wide enough, without their small islands. `limits` in tile units. */
export function wideWater(polygons, { minArea, minWidth, minIsland }) {
  return polygons
    .filter((polygon) => polygon.area >= minArea && widthOf(polygon) > minWidth)
    .map(({ outer, area, holes }) => ({ outer, area, holes: holes.filter((ring) => -ringArea(ring) >= minIsland) }));
}

/**
 * Joins the middle with its surroundings.
 * @param {object} input `all` and `wide`: polygons of the middle before and after `wideWater`;
 *   `outer`: rings around it; the box `inner`; `near` and `far`: limits for `wideWater` in and
 *   outside the middle; `reach`: longest step to take out along the border; `isFree(polygon)`: may
 *   water that the middle alone leaves out be drawn there?
 * @returns polygons `{ outer, area, holes }` and `open`, the number of rings that did not close.
 */
export function joinWater({ all, wide, outer, inner, near, far, reach, isFree }) {
  // A polygon cut by the border may be small only because of the cut: it stays until it is whole.
  const kept = new Set(wide.map((polygon) => polygon.outer));
  const cut = all.filter(
    (polygon) => !kept.has(polygon.outer) && polygon.outer.some((p) => onBorder(p, inner)) && isFree(polygon),
  );
  const { polygons, open } = unionRings([...wide, ...cut].flatMap(ringsOf).concat(outer));
  // What the middle shows alone is shown here too.
  const known = new Set(wide.flatMap((polygon) => polygon.outer.filter((p) => isInside(p, inner))).map(nodeKey));
  const touches = (ring) => ring.some((p) => isInside(p, inner));
  const joined = polygons
    .filter((polygon) => {
      if (ringsOf(polygon).some((ring) => ring.some((p) => known.has(nodeKey(p))))) return true;
      const { minArea, minWidth } = touches(polygon.outer) ? near : far;
      return polygon.area >= minArea && widthOf(polygon) > minWidth;
    })
    .map((polygon) => ({
      ...polygon,
      holes: polygon.holes.filter((ring) => -ringArea(ring) >= (touches(ring) ? near : far).minIsland),
    }))
    .map((polygon) => ({
      area: polygon.area,
      outer: closeSteps(polygon.outer, inner, reach),
      holes: polygon.holes.map((ring) => closeSteps(ring, inner, reach)),
    }));
  return { polygons: joined, open };
}

/** Simplifies a ring but keeps its sides on the frame `box`, which are no shore, as they are. */
export function simplifyRing(ring, box, tolerance) {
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
export function gridRing(points, toGrid) {
  const same = (a, b) => a[0] === b[0] && a[1] === b[1];
  const ring = points.map(toGrid).filter((point, i, all) => i === 0 || !same(point, all[i - 1]));
  while (ring.length > 1 && same(ring[0], ring.at(-1))) ring.pop();
  return ring;
}

/**
 * Triangles of one polygon on the file grid, `{ parts, error }`, or `null` for one that vanishes.
 * Where the simplified rings do not fit together, less is left out.
 */
export function waterMesh(polygon, { frame, toGrid, tolerance }) {
  let best = null;
  for (const factor of [1, 0.5, 0.25, 0]) {
    const [outer, ...holes] = ringsOf(polygon).map((ring) =>
      gridRing(simplifyRing(ring, frame, (point) => tolerance(point) * factor), toGrid),
    );
    if (outer.length < 3) break;
    const mesh = triangulateAll([outer, ...holes.filter((ring) => ring.length > 2)]);
    if (!best || mesh.error < best.error) best = { ...mesh, factor };
    // One unit of the file grid is about 5 m: a few cells of error are rounding.
    if (mesh.error < 400 || mesh.error < 0.0005 * Math.abs(ringArea(outer))) break;
  }
  return best;
}

/** Shore that runs exactly on a tile border or on the border of the middle: missing data shows here. */
export function falseShore(polygons, { frame, inner, tile }) {
  const sum = (test) =>
    polygons.flatMap(ringsOf).reduce(
      (total, ring) =>
        total + lengthAlong(ring, (axis, value, from, to) => value !== frame[axis] && value !== frame[axis + 2] && test(axis, value, from, to)),
      0,
    );
  const atInner = (axis, value, from, to) =>
    (value === inner[axis] || value === inner[axis + 2]) &&
    Math.min(from, to) >= inner[1 - axis] &&
    Math.max(from, to) <= inner[3 - axis];
  return {
    tiles: sum((axis, value, from, to) => value % tile === 0 && !atInner(axis, value, from, to)),
    inner: sum(atInner),
  };
}

/** The tolerance at a point: `near` in the middle, rising to `far` at `reach` outside of it. */
export const gradedTolerance = ({ near, far, reach, inner }) => (point) =>
  near + (far - near) * Math.min(1, distanceOutside(point, inner) / reach);
