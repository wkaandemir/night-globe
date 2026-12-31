/** Line work for the globe city data: clip, join across tiles, thin out, simplify. All pure. */

/**
 * Douglas-Peucker, tolerance in the units of the points: a number, or a function of the point
 * where it changes over the map. Both ends stay.
 */
export function simplify(points, tolerance) {
  if (points.length < 3) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  const limits = typeof tolerance === "number" ? null : points.map((point) => tolerance(point) ** 2);
  const limit = limits ? 1 : tolerance * tolerance;
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = points[a];
    const dx = points[b][0] - ax;
    const dy = points[b][1] - ay;
    const length = dx * dx + dy * dy;
    let far = -1;
    let at = -1;
    for (let i = a + 1; i < b; i += 1) {
      const px = points[i][0] - ax;
      const py = points[i][1] - ay;
      const t = length ? Math.max(0, Math.min(1, (px * dx + py * dy) / length)) : 0;
      const off = (px - t * dx) ** 2 + (py - t * dy) ** 2;
      const d = limits ? off / limits[i] : off;
      if (d > far) {
        far = d;
        at = i;
      }
    }
    if (far > limit) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

export function lengthOf(points) {
  let sum = 0;
  for (let i = 1; i < points.length; i += 1) {
    sum += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  }
  return sum;
}

/** Cuts a line to a box; returns the pieces inside. */
export function clipLine(points, [x0, y0, x1, y1]) {
  const pieces = [];
  let piece = null;
  for (let i = 1; i < points.length; i += 1) {
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    const dx = bx - ax;
    const dy = by - ay;
    let from = 0;
    let to = 1;
    let visible = true;
    for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]]) {
      if (p === 0) visible &&= q >= 0;
      else if (p < 0) from = Math.max(from, q / p);
      else to = Math.min(to, q / p);
    }
    if (!visible || from > to) {
      piece = null;
      continue;
    }
    const start = from === 0 ? [ax, ay] : [Math.round(ax + dx * from), Math.round(ay + dy * from)];
    const end = to === 1 ? [bx, by] : [Math.round(ax + dx * to), Math.round(ay + dy * to)];
    if (!piece || from > 0) pieces.push((piece = [start]));
    if (end[0] !== start[0] || end[1] !== start[1]) piece.push(end);
    if (to < 1) piece = null;
  }
  return pieces.filter((line) => line.length > 1);
}

/** Direction (unit vector) in which a line leaves its end, looked up `reach` units away. */
function headingAt(points, atEnd, reach) {
  const at = (i) => points[atEnd ? points.length - 1 - i : i];
  const [x, y] = at(0);
  let i = 1;
  while (i < points.length - 1 && Math.hypot(at(i)[0] - x, at(i)[1] - y) < reach) i += 1;
  const dx = at(i)[0] - x;
  const dy = at(i)[1] - y;
  const length = Math.hypot(dx, dy) || 1;
  return [dx / length, dy / length];
}

const nodeKey = ([x, y]) => `${x},${y}`;

/**
 * Moves line ends that lie on a tile border onto their partner in the next tile (rounding
 * differs by a unit or two). Ends elsewhere stay as they are.
 */
export function snapBorderEnds(lines, tileSize, reach) {
  const cells = new Map();
  const find = (point) => {
    const cx = Math.floor(point[0] / 16);
    const cy = Math.floor(point[1] / 16);
    for (let x = cx - 1; x <= cx + 1; x += 1) {
      for (let y = cy - 1; y <= cy + 1; y += 1) {
        for (const other of cells.get(`${x},${y}`) ?? []) {
          if (Math.hypot(other[0] - point[0], other[1] - point[1]) <= reach) return other;
        }
      }
    }
    const key = `${cx},${cy}`;
    if (cells.has(key)) cells.get(key).push(point);
    else cells.set(key, [point]);
    return point;
  };
  for (const { points } of lines) {
    for (const i of [0, points.length - 1]) {
      const [x, y] = points[i];
      if (x % tileSize === 0 || y % tileSize === 0) points[i] = [...find(points[i])];
    }
  }
}

/**
 * Joins lines that meet end to end into long ones. At a crossing the straightest pair of the
 * same kind goes on; a sharp turn (the two carriageways of a road) is never joined.
 */
export function joinLines(lines, { tileSize, snap = 3, reach = 8, maxTurn = 60 }) {
  snapBorderEnds(lines, tileSize, snap);
  const nodes = new Map();
  lines.forEach((line, index) => {
    if (nodeKey(line.points[0]) === nodeKey(line.points.at(-1))) return; // closed: nothing to join
    for (const atEnd of [false, true]) {
      const key = nodeKey(atEnd ? line.points.at(-1) : line.points[0]);
      const end = { index, atEnd, kind: line.kind, heading: headingAt(line.points, atEnd, reach) };
      if (nodes.has(key)) nodes.get(key).push(end);
      else nodes.set(key, [end]);
    }
  });
  const partner = new Map(); // `index:atEnd` -> end
  const id = ({ index, atEnd }) => index * 2 + (atEnd ? 1 : 0);
  const limit = -Math.cos((maxTurn * Math.PI) / 180);
  for (const ends of nodes.values()) {
    const pairs = [];
    for (let i = 0; i < ends.length; i += 1) {
      for (let j = i + 1; j < ends.length; j += 1) {
        const [a, b] = [ends[i], ends[j]];
        if (a.kind !== b.kind || a.index === b.index) continue;
        const dot = a.heading[0] * b.heading[0] + a.heading[1] * b.heading[1];
        if (dot < limit) pairs.push([dot, a, b]);
      }
    }
    pairs.sort((p, q) => p[0] - q[0]);
    for (const [, a, b] of pairs) {
      if (partner.has(id(a)) || partner.has(id(b))) continue;
      partner.set(id(a), b);
      partner.set(id(b), a);
    }
  }
  const used = new Uint8Array(lines.length);
  const out = [];
  const walk = (index, fromEnd) => {
    const points = [];
    let at = index;
    let reversed = fromEnd;
    while (!used[at]) {
      used[at] = 1;
      const part = reversed ? lines[at].points.toReversed() : lines[at].points;
      points.push(...(points.length ? part.slice(1) : part));
      const next = partner.get(at * 2 + (reversed ? 0 : 1));
      if (!next) break;
      at = next.index;
      reversed = next.atEnd;
    }
    out.push({ kind: lines[index].kind, points });
  };
  lines.forEach((_, index) => {
    if (used[index]) return;
    if (!partner.has(index * 2)) walk(index, false);
    else if (!partner.has(index * 2 + 1)) walk(index, true);
  });
  lines.forEach((_, index) => {
    if (!used[index]) walk(index, false); // rings
  });
  return out;
}

/**
 * Drops the parts of a line that run beside a line already kept (the other carriageway of a
 * dual road, a service road along a motorway). `lines` must be sorted: what comes first stays.
 * `widthOf(kind, keptKind)` is the distance that counts as "beside". A cut end is moved onto the
 * kept line, so no gap shows.
 */
export function dropParallel(lines, { widthOf, maxWidth, step, minRun }) {
  const cells = new Map();
  const cellKey = (x, y) => `${Math.floor(x / maxWidth)},${Math.floor(y / maxWidth)}`;
  const register = (kind, points) => {
    for (let i = 1; i < points.length; i += 1) {
      const [ax, ay] = points[i - 1];
      const [bx, by] = points[i];
      const segment = [ax, ay, bx, by, kind];
      const count = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (maxWidth / 2)));
      let last = "";
      for (let s = 0; s <= count; s += 1) {
        const key = cellKey(ax + ((bx - ax) * s) / count, ay + ((by - ay) * s) / count);
        if (key === last) continue;
        last = key;
        if (cells.has(key)) cells.get(key).push(segment);
        else cells.set(key, [segment]);
      }
    }
  };
  const nearest = (x, y, ux, uy, kind) => {
    let best = null;
    let bestDistance = Infinity;
    const cx = Math.floor(x / maxWidth);
    const cy = Math.floor(y / maxWidth);
    for (let i = cx - 1; i <= cx + 1; i += 1) {
      for (let j = cy - 1; j <= cy + 1; j += 1) {
        for (const [ax, ay, bx, by, kept] of cells.get(`${i},${j}`) ?? []) {
          const dx = bx - ax;
          const dy = by - ay;
          const length = dx * dx + dy * dy;
          if (!length) continue;
          if (Math.abs(dx * ux + dy * uy) < 0.87 * Math.sqrt(length)) continue; // over 30 degrees
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length));
          const px = ax + t * dx;
          const py = ay + t * dy;
          const distance = Math.hypot(px - x, py - y);
          if (distance <= widthOf(kind, kept) && distance < bestDistance) {
            best = [px, py];
            bestDistance = distance;
          }
        }
      }
    }
    return best;
  };
  const out = [];
  for (const { kind, points } of lines) {
    // Samples along the line, original corners included.
    const samples = [];
    for (let i = 1; i < points.length; i += 1) {
      const [ax, ay] = points[i - 1];
      const [bx, by] = points[i];
      const length = Math.hypot(bx - ax, by - ay);
      if (!length) continue;
      const count = Math.ceil(length / step);
      for (let s = i === 1 ? 0 : 1; s <= count; s += 1) {
        const x = ax + ((bx - ax) * s) / count;
        const y = ay + ((by - ay) * s) / count;
        samples.push({
          x,
          y,
          corner: s === 0 || s === count,
          near: nearest(x, y, (bx - ax) / length, (by - ay) / length, kind),
        });
      }
    }
    const runs = [];
    samples.forEach((sample, i) => {
      const covered = sample.near !== null;
      const run = runs.at(-1);
      if (run && run.covered === covered) run.to = i;
      else runs.push({ covered, from: i, to: i });
    });
    const runLength = ({ from, to }) =>
      lengthOf(samples.slice(Math.max(0, from - 1), to + 2).map(({ x, y }) => [x, y]));
    // A short covered part (a flat crossing) stays; a short free part between covered ones goes.
    for (const run of runs) if (run.covered && runLength(run) < minRun) run.covered = false;
    const merged = [];
    for (const run of runs) {
      const last = merged.at(-1);
      if (last && last.covered === run.covered) last.to = run.to;
      else merged.push({ ...run });
    }
    const kept = [];
    merged.forEach((run, i) => {
      if (run.covered) return;
      if (merged.length > 1 && runLength(run) < minRun) return;
      const line = [];
      const before = merged[i - 1] && samples[run.from - 1].near;
      const after = merged[i + 1] && samples[run.to + 1].near;
      if (before) line.push(before);
      for (let s = run.from; s <= run.to; s += 1) {
        const { x, y, corner } = samples[s];
        if (corner || s === run.from || s === run.to) line.push([x, y]);
      }
      if (after) line.push(after);
      if (line.length > 1) kept.push(line);
    });
    for (const line of kept) {
      register(kind, line);
      out.push({ kind, points: line });
    }
  }
  return out;
}

/** Drops short pieces that do not link two other lines; `stub` and `link` give the limits for a line. */
export function dropStubs(lines, { stub, link, reach }) {
  const cell = (v) => Math.floor(v / reach);
  const seen = new Map();
  lines.forEach(({ points }, index) => {
    for (const [x, y] of points) {
      const key = `${cell(x)},${cell(y)}`;
      if (seen.has(key)) seen.get(key).add(index);
      else seen.set(key, new Set([index]));
    }
  });
  const touches = ([x, y], index) => {
    for (let i = cell(x) - 1; i <= cell(x) + 1; i += 1) {
      for (let j = cell(y) - 1; j <= cell(y) + 1; j += 1) {
        for (const other of seen.get(`${i},${j}`) ?? []) if (other !== index) return true;
      }
    }
    return false;
  };
  return lines.filter((line, index) => {
    const { points } = line;
    const length = lengthOf(points);
    if (length >= stub(line)) return true;
    return length >= link(line) && touches(points[0], index) && touches(points.at(-1), index);
  });
}

/** Orders lines (and turns them) so that each starts near the end of the one before: small deltas. */
export function orderLines(lines) {
  const left = new Set(lines);
  const cells = new Map();
  const size = 400;
  const cellOf = ([x, y]) => [Math.floor(x / size), Math.floor(y / size)];
  for (const line of lines) {
    for (const end of [line[0], line.at(-1)]) {
      const key = cellOf(end).join(",");
      if (cells.has(key)) cells.get(key).push(line);
      else cells.set(key, [line]);
    }
  }
  const out = [];
  let at = [0, 0];
  const distance = ([x, y]) => Math.abs(x - at[0]) + Math.abs(y - at[1]);
  while (left.size) {
    let best = null;
    let bestDistance = Infinity;
    const [cx, cy] = cellOf(at);
    const consider = (line) => {
      if (!left.has(line)) return;
      const d = Math.min(distance(line[0]), distance(line.at(-1)));
      if (d < bestDistance) {
        best = line;
        bestDistance = d;
      }
    };
    for (let ring = 0; ring <= 6 && (!best || bestDistance > (ring - 1) * size); ring += 1) {
      for (let x = cx - ring; x <= cx + ring; x += 1) {
        for (let y = cy - ring; y <= cy + ring; y += 1) {
          if (Math.max(Math.abs(x - cx), Math.abs(y - cy)) !== ring) continue;
          (cells.get(`${x},${y}`) ?? []).forEach(consider);
        }
      }
    }
    if (!best) left.forEach(consider);
    left.delete(best);
    const line = distance(best[0]) <= distance(best.at(-1)) ? best : best.toReversed();
    out.push(line);
    at = line.at(-1);
  }
  return out;
}
