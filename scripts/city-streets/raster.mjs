/**
 * Shapes made on a coarse grid: the urban area of a city, and water without its ditches. Polygons
 * are painted on cells, the cells are cleaned, and the outline is traced again. Pure.
 */
import { boxOfRing, linkRings, ringArea } from "./planar.mjs";
import { simplify } from "./lines.mjs";

class Grid {
  /** `cell` is about the cell size: whole cells must fill the box. */
  constructor([x0, y0, x1, y1], cell) {
    this.x0 = x0;
    this.y0 = y0;
    this.width = Math.max(1, Math.round((x1 - x0) / cell));
    this.height = Math.max(1, Math.round((y1 - y0) / cell));
    this.cellX = (x1 - x0) / this.width;
    this.cellY = (y1 - y0) / this.height;
    this.data = new Uint8Array(this.width * this.height);
  }

  /** Index of the cell that holds a point of the box. */
  at(x, y) {
    const column = Math.min(this.width - 1, Math.max(0, Math.floor((x - this.x0) / this.cellX)));
    const row = Math.min(this.height - 1, Math.max(0, Math.floor((y - this.y0) / this.cellY)));
    return row * this.width + column;
  }

  /** Sets the cells whose centre is inside the rings (even-odd). */
  paint(rings, value) {
    const { cellX, cellY, width, height, data, x0, y0 } = this;
    const boxes = rings.map(boxOfRing);
    const from = Math.max(0, Math.floor((Math.min(...boxes.map((b) => b[1])) - y0) / cellY));
    const to = Math.min(height - 1, Math.floor((Math.max(...boxes.map((b) => b[3])) - y0) / cellY));
    const rows = Array.from({ length: Math.max(0, to - from + 1) }, () => []);
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
        const [ax, ay] = ring[j];
        const [bx, by] = ring[i];
        if (ay === by) continue;
        const [low, high] = ay < by ? [ay, by] : [by, ay];
        const first = Math.max(from, Math.ceil((low - y0) / cellY - 0.5));
        const last = Math.min(to, Math.ceil((high - y0) / cellY - 0.5) - 1);
        for (let r = first; r <= last; r += 1) {
          const y = y0 + (r + 0.5) * cellY;
          rows[r - from].push(ax + ((bx - ax) * (y - ay)) / (by - ay));
        }
      }
    }
    rows.forEach((crossings, r) => {
      crossings.sort((a, b) => a - b);
      for (let i = 0; i + 1 < crossings.length; i += 2) {
        const first = Math.max(0, Math.ceil((crossings[i] - x0) / cellX - 0.5));
        const last = Math.min(width - 1, Math.ceil((crossings[i + 1] - x0) / cellX - 0.5) - 1);
        for (let c = first; c <= last; c += 1) data[(r + from) * width + c] = value;
      }
    });
  }

  /** Grows (`value` 1) or shrinks (`value` 0) the filled part by one cell. */
  spread(value) {
    const { width, height, data } = this;
    const out = data.slice();
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (data[y * width + x] !== value) continue;
        for (let j = Math.max(0, y - 1); j <= Math.min(height - 1, y + 1); j += 1) {
          for (let i = Math.max(0, x - 1); i <= Math.min(width - 1, x + 1); i += 1) out[j * width + i] = value;
        }
      }
    }
    this.data = out;
  }

  /** Turns connected parts of `value` smaller than `minCells` into the other value. */
  dropSpecks(value, minCells) {
    const { width, height, data } = this;
    const seen = new Uint8Array(data.length);
    for (let start = 0; start < data.length; start += 1) {
      if (seen[start] || data[start] !== value) continue;
      const part = [start];
      seen[start] = 1;
      for (let i = 0; i < part.length; i += 1) {
        const x = part[i] % width;
        const y = (part[i] - x) / width;
        for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
          const next = ny * width + nx;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height || seen[next] || data[next] !== value) continue;
          seen[next] = 1;
          part.push(next);
        }
      }
      if (part.length < minCells) for (const cell of part) data[cell] = 1 - value;
    }
  }

  /** Polygons `{ outer, area, holes }` around the filled part; `tolerance` in cells. */
  polygons(tolerance) {
    const { width, height, data } = this;
    const full = (x, y) => x >= 0 && y >= 0 && x < width && y < height && data[y * width + x] === 1;
    const edges = [];
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (!full(x, y)) continue;
        if (!full(x, y - 1)) edges.push([x, y, x + 1, y]);
        if (!full(x + 1, y)) edges.push([x + 1, y, x + 1, y + 1]);
        if (!full(x, y + 1)) edges.push([x + 1, y + 1, x, y + 1]);
        if (!full(x - 1, y)) edges.push([x, y + 1, x, y]);
      }
    }
    const smooth = (ring) => this.smooth(ring, tolerance);
    return linkRings(edges)
      .polygons.map(({ outer, holes }) => ({ outer: smooth(outer), holes: holes.map(smooth) }))
      .filter(({ outer }) => outer.length > 2)
      .map(({ outer, holes }) => ({ outer, area: ringArea(outer), holes: holes.filter((ring) => ring.length > 2) }));
  }

  /** Cell outline -> points of the box, through the middles of the cell sides: stairs become slopes. */
  smooth(ring, tolerance) {
    const { width, height, cellX, cellY, x0, y0 } = this;
    const points = ring.flatMap(([x, y], i) => {
      const [nx, ny] = ring[(i + 1) % ring.length];
      const middle = [(x + nx) / 2, (y + ny) / 2];
      const corner = (x === 0 || x === width) && (y === 0 || y === height);
      return corner ? [[x, y], middle] : [middle];
    });
    const half = Math.floor(points.length / 2);
    const closed = [...points, points[0]];
    return [
      ...simplify(closed.slice(0, half + 1), tolerance),
      ...simplify(closed.slice(half), tolerance).slice(1, -1),
    ].map(([x, y]) => [Math.round(x0 + x * cellX), Math.round(y0 + y * cellY)]);
  }
}

/** Sums over a window of `reach` cells to each side, along rows and then along columns. */
function blur(values, width, height, reach) {
  const pass = (from, count, stride, lines, lineStride) => {
    const to = new Float64Array(from.length);
    for (let line = 0; line < lines; line += 1) {
      const start = line * lineStride;
      let sum = 0;
      for (let i = -reach; i < count; i += 1) {
        if (i + reach < count) sum += from[start + (i + reach) * stride];
        if (i - reach > 0) sum -= from[start + (i - reach - 1) * stride];
        if (i >= 0) to[start + i * stride] = sum;
      }
    }
    return to;
  };
  return pass(pass(values, width, 1, height, width), height, width, width, 1);
}

/**
 * Many towns have no landuse polygons in OpenStreetMap, but their roads are there: cells with
 * more than `density` road length per area around them count as urban.
 */
function addDenseRoads(grid, roads, { reach, density }) {
  const { cellX, cellY, width, height } = grid;
  const length = new Float64Array(width * height);
  for (const points of roads) {
    for (let i = 1; i < points.length; i += 1) {
      const [[ax, ay], [bx, by]] = [points[i - 1], points[i]];
      const total = Math.hypot(bx - ax, by - ay);
      const count = Math.ceil(total / (cellX / 2));
      for (let s = 0; s < count; s += 1) {
        const t = (s + 0.5) / count;
        length[grid.at(ax + (bx - ax) * t, ay + (by - ay) * t)] += total / count;
      }
    }
  }
  const limit = density * (2 * reach + 1) ** 2 * cellX * cellY;
  blur(length, width, height, reach).forEach((sum, i) => {
    if (sum > limit) grid.data[i] = 1;
  });
}

/**
 * Urban area: landuse polygons and dense roads, dissolved into a few soft shapes.
 * @param {object} input `landuse` (features as ring lists), `roads` (point lists), `water`
 *   (polygons of the union), the city `box`, all in tile units; `cell`, `minArea` (cells),
 *   `tolerance` (cells) and `dense` (`reach` in cells, `density` in road length per area).
 * @returns polygons `{ outer, area, holes }` in tile units.
 */
export function urbanAreas({ landuse, roads, water, box, cell, minArea, tolerance, dense }) {
  const grid = new Grid(box, cell);
  for (const rings of landuse) grid.paint(rings, 1);
  addDenseRoads(grid, roads, dense);
  grid.spread(1);
  grid.spread(0);
  // Water plus one cell of shore stays free, so this layer never covers water.
  const wet = new Grid(box, cell);
  for (const { outer, holes } of water) wet.paint([outer, ...holes], 1);
  for (const [x, y] of water.flatMap(({ outer, holes }) => [outer, ...holes]).flat()) wet.data[wet.at(x, y)] = 1;
  wet.data.forEach((value, i) => {
    if (value) grid.data[i] = 0;
  });
  grid.dropSpecks(1, minArea);
  grid.dropSpecks(0, minArea);
  wet.data.forEach((value, i) => {
    if (value) grid.data[i] = 0;
  });
  return grid.polygons(tolerance);
}

/**
 * Water without channels narrower than about three cells: ditch nets of polders vanish, wide
 * water keeps its shore to about half a cell.
 * @returns polygons `{ outer, area, holes }` in tile units.
 */
export function openWater({ water, box, cell }) {
  const grid = new Grid(box, cell);
  for (const { outer, holes } of water) grid.paint([outer, ...holes], 1);
  grid.spread(0);
  grid.spread(1);
  return grid.polygons(0.5);
}
