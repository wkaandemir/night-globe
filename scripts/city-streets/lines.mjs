/** Line work for the globe city data: simplify and order. All pure. */

/**
 * Douglas-Peucker, tolerance in the units of the points. Both ends stay.
 */
export function simplify(points, tolerance) {
  if (points.length < 3) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  const limit = tolerance * tolerance;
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
      const d = (px - t * dx) ** 2 + (py - t * dy) ** 2;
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
