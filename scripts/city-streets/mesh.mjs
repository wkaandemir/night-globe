/**
 * Triangles of the areas, and the walk that stores them in few bytes. All pure.
 *
 * A walk is the outline of a polygon as one closed line: around the outer ring and, over a cut
 * that is passed twice, around each hole. With the walk known, two bits a corner are enough for
 * all triangles, and every side that is passed once is a shore: neither the indices nor the
 * shorelines need bytes of their own.
 */
import { ShapeUtils, Vector2 } from "three";
import { ringArea, unionRings } from "./planar.mjs";

/** `a -> b` as one number. */
const sideKey = (a, b) => a * 0x4000000 + b;

/** Sides of the triangles that no other triangle has the other way round. */
function openSides(triangles) {
  const sides = new Set();
  for (const [a, b, c] of triangles) {
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      if (!sides.delete(sideKey(v, u))) sides.add(sideKey(u, v));
    }
  }
  return [...sides].map((key) => [Math.floor(key / 0x4000000), key % 0x4000000]);
}

/**
 * Earcut skips corners on a straight line. Where such a corner lies inside the polygon, one long
 * side faces two short ones and would look like a shore. Flat triangles close these places.
 */
function closeFlatGaps(points, triangles) {
  const open = openSides(triangles);
  const next = new Map();
  for (const [u, v] of open) {
    if (next.has(u)) next.get(u).add(v);
    else next.set(u, new Set([v]));
  }
  const flat = [];
  const lengthOf = ([u, v]) => Math.hypot(points[u][0] - points[v][0], points[u][1] - points[v][1]);
  for (const [a, c] of open.sort((p, q) => lengthOf(q) - lengthOf(p))) {
    if (!next.get(a)?.has(c)) continue;
    const [ax, ay] = points[a];
    const chain = [c];
    while (chain.at(-1) !== a) {
      const [px, py] = points[chain.at(-1)];
      const step = [...(next.get(chain.at(-1)) ?? [])].find((q) => {
        if (q === a) return chain.length > 1;
        const [x, y] = points[q];
        const [dx, dy] = [ax - px, ay - py];
        const along = (x - px) * dx + (y - py) * dy;
        return (x - px) * dy === (y - py) * dx && along > 0 && along < dx * dx + dy * dy;
      });
      if (step === undefined) break;
      chain.push(step);
    }
    if (chain.at(-1) !== a || chain.length < 3) continue;
    next.get(a).delete(c);
    for (let i = 1; i < chain.length; i += 1) next.get(chain[i - 1]).delete(chain[i]);
    for (let i = chain.length - 1; i > 1; i -= 1) flat.push([c, chain[i], chain[i - 1]]);
  }
  return [...triangles, ...flat];
}

/** Points and triangles of one polygon; `error` = area wrongly covered or missed. */
function triangulate(outer, holes) {
  const points = [outer, ...holes].flat();
  const vectors = (ring) => ring.map(([x, y]) => new Vector2(x, y));
  let triangles = ShapeUtils.triangulateShape(vectors(outer), holes.map(vectors));
  let covered = 0;
  let turned = 0;
  for (const [a, b, c] of triangles) {
    const area = ringArea([points[a], points[b], points[c]]);
    covered += Math.abs(area);
    turned += area;
  }
  if (turned < 0) triangles = triangles.map(([a, b, c]) => [a, c, b]);
  const wanted = Math.abs(ringArea(outer)) - holes.reduce((sum, ring) => sum + Math.abs(ringArea(ring)), 0);
  return { points, triangles: closeFlatGaps(points, triangles), error: Math.abs(covered - wanted) };
}

/**
 * One polygon on the file grid as triangles. Simplified and rounded rings can touch or cross: the
 * union makes them clean first (it wants outer rings positive, and north is up here but down in
 * planar.mjs).
 */
export function triangulateAll(rings) {
  const parts = unionRings(rings.map((ring) => [...ring].reverse())).polygons.map(({ outer, holes }) =>
    triangulate(outer, holes),
  );
  return { parts, error: parts.reduce((sum, part) => sum + part.error, 0) };
}

/** The triangles as walks, one for each connected part: `{ corners: [point index], turns: [0 | 1] }`. */
export function walksOf({ points, triangles }) {
  const third = new Map(); // side -> [triangle, corner across]
  triangles.forEach(([a, b, c], index) => {
    third.set(sideKey(a, b), [index, c]);
    third.set(sideKey(b, c), [index, a]);
    third.set(sideKey(c, a), [index, b]);
  });
  // Triangles hang together over their longest common sides; the short ones left over are the cuts.
  const inner = [];
  for (const [key, [index]] of third) {
    const [u, v] = [Math.floor(key / 0x4000000), key % 0x4000000];
    const other = third.get(sideKey(v, u));
    if (u < v && other) {
      inner.push([(points[u][0] - points[v][0]) ** 2 + (points[u][1] - points[v][1]) ** 2, u, v, index, other[0]]);
    }
  }
  inner.sort((p, q) => q[0] - p[0]);
  const parent = triangles.map((_, index) => index);
  const rootOf = (index) => {
    let root = index;
    while (parent[root] !== root) root = parent[root] = parent[parent[root]];
    return root;
  };
  const crossed = new Set();
  for (const [, u, v, a, b] of inner) {
    const [p, q] = [rootOf(a), rootOf(b)];
    if (p === q) continue;
    parent[p] = q;
    crossed.add(sideKey(u, v)).add(sideKey(v, u));
  }
  const starts = new Map(); // part -> sides on its outline
  for (const [key, [index]] of third) {
    if (crossed.has(key)) continue;
    const part = rootOf(index);
    if (starts.has(part)) starts.get(part).push(key);
    else starts.set(part, [key]);
  }

  const walk = (first) => {
    const [z, x] = [Math.floor(first / 0x4000000), first % 0x4000000];
    const y = third.get(first)[1];
    const corners = [x];
    const steps = [0]; // 0 = a corner, 1 = a triangle over the last three corners left
    const todo = [null, [y, z], [x, y]];
    while (todo.length) {
      const side = todo.pop();
      if (!side) {
        steps.push(1);
        continue;
      }
      const [u, v] = side;
      if (crossed.has(sideKey(u, v))) {
        const w = third.get(sideKey(v, u))[1];
        todo.push(null, [w, v], [u, w]);
      } else {
        corners.push(v);
        steps.push(0);
      }
    }
    // Written only where the reader has a choice: three corners or more, and not after the last one.
    const turns = [];
    let waiting = 0;
    const last = steps.lastIndexOf(0);
    steps.forEach((step, i) => {
      if (i <= last && waiting > 2) turns.push(step);
      waiting += step ? -1 : 1;
    });
    return { corners, turns };
  };

  const out = [];
  let [atX, atY] = [0, 0];
  const distance = (key) => {
    const [x, y] = points[key % 0x4000000];
    return Math.abs(x - atX) + Math.abs(y - atY);
  };
  const left = [...starts.values()];
  while (left.length) {
    let best = 0;
    for (let i = 1; i < left.length; i += 1) if (distance(left[i][0]) < distance(left[best][0])) best = i;
    const [sides] = left.splice(best, 1);
    const found = walk(sides.reduce((a, b) => (distance(b) < distance(a) ? b : a)));
    out.push(found);
    [atX, atY] = points[found.corners.at(-1)];
  }
  return out;
}

/** Puts the polygons of one kind into a list of walks with their corners as grid points. */
export function packAreas(parts) {
  const points = [];
  const triangles = [];
  for (const part of parts) {
    const base = points.length;
    points.push(...part.points);
    triangles.push(...part.triangles.map((triangle) => triangle.map((index) => index + base)));
  }
  return { points, walks: walksOf({ points, triangles }) };
}
