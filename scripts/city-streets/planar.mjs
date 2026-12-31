/**
 * Polygon union on an integer grid. The tile polygons of one city (cut exactly at the tile
 * borders) are merged into whole shapes: a tile border, a river mouth where the river polygon
 * meets the sea polygon, or a bridge gap is then inside the water and gives no false coast.
 *
 * Axes: x right, y as in the tile (down). "Left" is the usual left when y is read as up; an
 * outer ring has a positive shoelace area in the tile, as the vector tile format demands.
 */
const CELL = 128;
const MAX_PASSES = 6;

const orient = (ax, ay, bx, by, cx, cy) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);

export function ringArea(ring) {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    sum += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  }
  return sum / 2;
}

/** Cuts a ring to a box (Sutherland-Hodgman), integer result. Pure. */
export function clipRing(ring, [x0, y0, x1, y1]) {
  const cut = (points, inside, cross) => {
    const out = [];
    for (let i = 0; i < points.length; i += 1) {
      const a = points[(i || points.length) - 1];
      const b = points[i];
      if (inside(b)) {
        if (!inside(a)) out.push(cross(a, b));
        out.push(b);
      } else if (inside(a)) out.push(cross(a, b));
    }
    return out;
  };
  // Always computed from the lower to the higher end, so both tiles round the same way.
  const atX = (x) => (a, b) => {
    const [p, q] = a[0] < b[0] ? [a, b] : [b, a];
    return [x, Math.round(p[1] + ((q[1] - p[1]) * (x - p[0])) / (q[0] - p[0]))];
  };
  const atY = (y) => (a, b) => {
    const [p, q] = a[1] < b[1] ? [a, b] : [b, a];
    return [Math.round(p[0] + ((q[0] - p[0]) * (y - p[1])) / (q[1] - p[1])), y];
  };
  let out = ring;
  out = cut(out, (p) => p[0] >= x0, atX(x0));
  if (out.length) out = cut(out, (p) => p[0] <= x1, atX(x1));
  if (out.length) out = cut(out, (p) => p[1] >= y0, atY(y0));
  if (out.length) out = cut(out, (p) => p[1] <= y1, atY(y1));
  return out;
}

/** Unique undirected edges with their net direction count (`a` before `b` in x, then y). */
function netEdges(segments) {
  const edges = new Map();
  for (const [ax, ay, bx, by, count] of segments) {
    if (ax === bx && ay === by) continue;
    const forward = ax < bx || (ax === bx && ay < by);
    const edge = forward ? [ax, ay, bx, by, count] : [bx, by, ax, ay, -count];
    const key = `${edge[0]},${edge[1]},${edge[2]},${edge[3]}`;
    const known = edges.get(key);
    if (known) known[4] += edge[4];
    else edges.set(key, edge);
  }
  return [...edges.values()].filter((edge) => edge[4] !== 0);
}

/** One pass that splits edges where they cross or touch. Returns `null` when nothing was split. */
function splitPass(edges) {
  const grid = new Map();
  edges.forEach(([ax, ay, bx, by], index) => {
    const x1 = Math.floor(Math.max(ax, bx) / CELL);
    const y1 = Math.floor(Math.max(ay, by) / CELL);
    for (let x = Math.floor(Math.min(ax, bx) / CELL); x <= x1; x += 1) {
      for (let y = Math.floor(Math.min(ay, by) / CELL); y <= y1; y += 1) {
        const key = x * 65536 + y;
        const cell = grid.get(key);
        if (cell) cell.push(index);
        else grid.set(key, [index]);
      }
    }
  });
  const cuts = new Map();
  const addCut = (index, x, y) => {
    const [ax, ay, bx, by] = edges[index];
    if ((x === ax && y === ay) || (x === bx && y === by)) return;
    const list = cuts.get(index);
    if (list) list.push([x, y]);
    else cuts.set(index, [[x, y]]);
  };
  const within = ([ax, ay, bx, by], x, y) =>
    x >= Math.min(ax, bx) && x <= Math.max(ax, bx) && y >= Math.min(ay, by) && y <= Math.max(ay, by);
  for (const cell of grid.values()) {
    for (let i = 0; i < cell.length; i += 1) {
      const e = edges[cell[i]];
      const [ax, ay, bx, by] = e;
      for (let j = i + 1; j < cell.length; j += 1) {
        const f = edges[cell[j]];
        const [cx, cy, dx, dy] = f;
        // Edges are ordered in x, so only y needs min and max.
        if (cx > bx || ax > dx) continue;
        if (Math.min(cy, dy) > Math.max(ay, by) || Math.min(ay, by) > Math.max(cy, dy)) continue;
        const o1 = orient(ax, ay, bx, by, cx, cy);
        const o2 = orient(ax, ay, bx, by, dx, dy);
        const o3 = orient(cx, cy, dx, dy, ax, ay);
        const o4 = orient(cx, cy, dx, dy, bx, by);
        if (o1 === 0 && within(e, cx, cy)) addCut(cell[i], cx, cy);
        if (o2 === 0 && within(e, dx, dy)) addCut(cell[i], dx, dy);
        if (o3 === 0 && within(f, ax, ay)) addCut(cell[j], ax, ay);
        if (o4 === 0 && within(f, bx, by)) addCut(cell[j], bx, by);
        if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) {
          const t = o3 / (o3 - o4);
          const x = Math.round(ax + (bx - ax) * t);
          const y = Math.round(ay + (by - ay) * t);
          addCut(cell[i], x, y);
          addCut(cell[j], x, y);
        }
      }
    }
  }
  if (!cuts.size) return null;
  const out = [];
  edges.forEach((edge, index) => {
    const list = cuts.get(index);
    if (!list) {
      out.push(edge);
      return;
    }
    const [ax, ay, bx, by, count] = edge;
    const along = ([x, y]) => (x - ax) * (bx - ax) + (y - ay) * (by - ay);
    list.sort((p, q) => along(p) - along(q));
    let [px, py] = [ax, ay];
    for (const [x, y] of [...list, [bx, by]]) {
      if (x !== px || y !== py) out.push([px, py, x, y, count]);
      [px, py] = [x, y];
    }
  });
  return out;
}

/** Answers "how many outer rings cover the point just beside this edge?" for all edges. */
function windingIndex(edges) {
  const rows = new Map();
  const columns = new Map();
  const add = (map, from, to, edge) => {
    for (let i = Math.floor(from / CELL); i <= Math.floor(to / CELL); i += 1) {
      const list = map.get(i);
      if (list) list.push(edge);
      else map.set(i, [edge]);
    }
  };
  for (const edge of edges) {
    const [ax, ay, bx, by] = edge;
    if (ay !== by) add(rows, Math.min(ay, by), Math.max(ay, by), edge);
    if (ax !== bx) add(columns, ax, bx, edge);
  }
  /** Winding at the +x side of a point (`skip`: the edge the point lies on). */
  const right = (px, py, skip) => {
    let sum = 0;
    for (const edge of rows.get(Math.floor(py / CELL)) ?? []) {
      if (edge === skip) continue;
      const [ax, ay, bx, by, count] = edge;
      const up = ay <= py && py < by;
      if (!up && !(by <= py && py < ay)) continue;
      if (ax + ((bx - ax) * (py - ay)) / (by - ay) > px) sum += up ? count : -count;
    }
    return sum;
  };
  /** Winding at the +y side of a point. */
  const above = (px, py, skip) => {
    let sum = 0;
    for (const edge of columns.get(Math.floor(px / CELL)) ?? []) {
      if (edge === skip) continue;
      const [ax, ay, bx, by, count] = edge;
      if (!(ax <= px && px < bx)) continue;
      if (ay + ((by - ay) * (px - ax)) / (bx - ax) > py) sum -= count;
    }
    return sum;
  };
  return { right, above };
}

/**
 * Union of polygons given as rings (outer rings positive, holes negative). Returns polygons
 * `{ outer, holes }` with simple rings, integer points, inside on the left.
 */
export function unionRings(rings) {
  let edges = netEdges(
    rings.flatMap((ring) => ring.map(([x, y], i) => {
      const [px, py] = ring[(i || ring.length) - 1];
      return [px, py, x, y, 1];
    })),
  );
  for (let pass = 0; pass < MAX_PASSES; pass += 1) {
    const split = splitPass(edges);
    if (!split) break;
    edges = netEdges(split);
  }
  const { right, above } = windingIndex(edges);
  const boundary = [];
  for (const edge of edges) {
    const [ax, ay, bx, by, count] = edge;
    const mx = (ax + bx) / 2;
    const my = (ay + by) / 2;
    let left;
    if (ay === by) left = above(mx, my, edge);
    else left = right(mx, my, edge) + (by > ay ? count : 0);
    const insideLeft = left > 0;
    const insideRight = left - count > 0;
    if (insideLeft !== insideRight) boundary.push(insideLeft ? [ax, ay, bx, by] : [bx, by, ax, ay]);
  }
  return linkRings(boundary);
}

/** Directed edges (inside on the left) -> polygons `{ outer, area, box, holes }`. */
export function linkRings(boundary) {
  const outgoing = new Map();
  for (const edge of boundary) {
    const key = `${edge[0]},${edge[1]}`;
    const list = outgoing.get(key);
    if (list) list.push(edge);
    else outgoing.set(key, [edge]);
  }
  const used = new Set();
  const outers = [];
  const holes = [];
  let open = 0;
  for (const start of boundary) {
    if (used.has(start)) continue;
    const ring = [];
    let edge = start;
    while (edge && !used.has(edge)) {
      used.add(edge);
      ring.push([edge[0], edge[1]]);
      edge = nextEdge(edge, outgoing.get(`${edge[2]},${edge[3]}`), used, start);
    }
    // A lost edge (rounding) would leave the ring open; it is closed straight and counted.
    if (edge !== start) open += 1;
    if (ring.length < 3) continue;
    const area = ringArea(ring);
    if (area > 0) outers.push({ outer: ring, area, box: boxOfRing(ring), holes: [] });
    else if (area < 0) holes.push(ring);
  }
  outers.sort((a, b) => a.area - b.area);
  for (const hole of holes) {
    const x = (hole[0][0] + hole[1][0]) / 2;
    const y = (hole[0][1] + hole[1][1]) / 2;
    const owner = outers.find(
      ({ outer, box }) => x >= box[0] && y >= box[1] && x <= box[2] && y <= box[3] && pointInRing(outer, x, y),
    );
    if (owner) owner.holes.push(hole);
  }
  return { polygons: outers, open };
}

/** The next boundary edge: the first one clockwise from the way back, so rings do not cross. */
function nextEdge([ax, ay, bx, by], candidates = [], used, start) {
  const back = Math.atan2(ay - by, ax - bx);
  let best = null;
  let bestTurn = Infinity;
  for (const edge of candidates) {
    if (used.has(edge) && edge !== start) continue;
    let turn = back - Math.atan2(edge[3] - by, edge[2] - bx);
    if (turn <= 1e-12) turn += 2 * Math.PI;
    if (turn < bestTurn) {
      best = edge;
      bestTurn = turn;
    }
  }
  return best;
}

export function boxOfRing(ring) {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of ring) {
    if (x < box[0]) box[0] = x;
    if (y < box[1]) box[1] = y;
    if (x > box[2]) box[2] = x;
    if (y > box[3]) box[3] = y;
  }
  return box;
}

export function pointInRing(ring, px, py) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [ax, ay] = ring[j];
    const [bx, by] = ring[i];
    if (ay > py !== by > py && px < ax + ((bx - ax) * (py - ay)) / (by - ay)) inside = !inside;
  }
  return inside;
}

/** Fast "is this point in the water?" for many points: rings bucketed by rows. */
export function insideTester(rings) {
  const rows = new Map();
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const [ax, ay] = ring[j];
      const [bx, by] = ring[i];
      if (ay === by) continue;
      const edge = [ax, ay, bx, by];
      for (let r = Math.floor(Math.min(ay, by) / CELL); r <= Math.floor(Math.max(ay, by) / CELL); r += 1) {
        const list = rows.get(r);
        if (list) list.push(edge);
        else rows.set(r, [edge]);
      }
    }
  }
  return (px, py) => {
    let inside = false;
    for (const [ax, ay, bx, by] of rows.get(Math.floor(py / CELL)) ?? []) {
      if (ay > py !== by > py && px < ax + ((bx - ax) * (py - ay)) / (by - ay)) inside = !inside;
    }
    return inside;
  };
}
