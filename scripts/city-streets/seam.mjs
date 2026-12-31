/**
 * Where the detailed middle of a city file meets its plain surroundings. The two come from tiles
 * of different zoom, so a shore or a road reaches the border at two places a few metres apart.
 * All pure; boxes are `[x0, y0, x1, y1]`.
 */

/** The four boxes around `inner` that fill `outer`. */
export function around([x0, y0, x1, y1], [ox0, oy0, ox1, oy1]) {
  return [
    [ox0, oy0, x0, oy1],
    [x1, oy0, ox1, oy1],
    [x0, oy0, x1, y0],
    [x0, y1, x1, oy1],
  ];
}

/** Distance from a point to the box; 0 inside. */
export function distanceOutside([x, y], [x0, y0, x1, y1]) {
  return Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1));
}

const within = ([x, y], [x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1;

export const isInside = ([x, y], [x0, y0, x1, y1]) => x > x0 && x < x1 && y > y0 && y < y1;

export const onBorder = (point, box) => within(point, box) && !isInside(point, box);

/**
 * Takes the small steps along the border out of a ring. A ring that comes from inside, runs along
 * the border for at most `reach` and goes on outside keeps only the point where it came out: the
 * detailed shore stays as it is and the plain one starts there.
 */
export function closeSteps(ring, box, reach) {
  const n = ring.length;
  const border = ring.map((point) => onBorder(point, box));
  const start = border.indexOf(false);
  if (start < 0) return ring;
  const out = [];
  for (let k = 0; k < n; k += 1) {
    const i = (start + k) % n;
    if (!border[i]) {
      out.push(ring[i]);
      continue;
    }
    const run = [];
    let j = i;
    let length = 0;
    while (border[j]) {
      if (run.length) length += Math.hypot(ring[j][0] - run.at(-1)[0], ring[j][1] - run.at(-1)[1]);
      run.push(ring[j]);
      j = (j + 1) % n;
    }
    const before = within(ring[(i + n - 1) % n], box);
    const after = within(ring[j], box);
    if (before !== after && length <= reach) out.push(before ? run[0] : run.at(-1));
    else out.push(...run);
    k += run.length - 1;
  }
  return out;
}

/**
 * Moves the ends of the `outer` lines that lie on the border onto the ends of the `inner` lines
 * there, nearest pair first, so that both sides can be joined into one line. Two lines of the
 * same kind are paired within `reach`, each end once. An end that found no partner (a short piece
 * took it, the other side has another kind, or it is one carriageway of two) then goes to the
 * nearest end of the other side within `gap`, so that no road stops at the border.
 */
export function joinAtBorder(inner, outer, box, reach, gap = 0) {
  const endsOf = (lines) =>
    lines.flatMap(({ kind, points }) =>
      [0, points.length - 1].filter((i) => onBorder(points[i], box)).map((i) => ({ kind, points, i, taken: false })),
    );
  const targets = endsOf(inner);
  const ends = endsOf(outer);
  const pairs = [];
  for (const end of ends) {
    const [x, y] = end.points[end.i];
    for (const target of targets) {
      if (target.kind !== end.kind) continue;
      const [tx, ty] = target.points[target.i];
      const distance = Math.hypot(tx - x, ty - y);
      if (distance <= reach) pairs.push({ end, target, distance });
    }
  }
  pairs.sort((a, b) => a.distance - b.distance);
  for (const { end, target } of pairs) {
    if (end.taken || target.taken) continue;
    end.taken = target.taken = true;
    end.points[end.i] = [...target.points[target.i]];
  }
  for (const [mine, others] of [[ends, targets], [targets, ends]]) {
    for (const { points, i } of mine.filter(({ taken }) => !taken)) {
      const [x, y] = points[i];
      let best = null;
      let least = gap;
      for (const other of others) {
        const [ox, oy] = other.points[other.i];
        const distance = Math.hypot(ox - x, oy - y);
        if (distance <= least) [best, least] = [[ox, oy], distance];
      }
      if (best) points[i] = best;
    }
  }
}

/** Length of the ring sides that lie on a line `test(axis, value)` says yes to (0 = x, 1 = y). */
export function lengthAlong(ring, test) {
  let sum = 0;
  ring.forEach(([ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length];
    if ((ax === bx && test(0, ax, ay, by)) || (ay === by && test(1, ay, ax, bx))) sum += Math.abs(bx - ax) + Math.abs(by - ay);
  });
  return sum;
}
