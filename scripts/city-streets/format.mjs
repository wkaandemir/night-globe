/**
 * Byte format of a city file: `NGS1`, uvarint length and an NGB2 document (lines), uvarint
 * length and an NGP2 document (areas), then the spots: uvarint count and one zigzag varint pair
 * (longitude, latitude) per spot, as steps from the spot before. NGB2 is the line format of
 * night-globe (`harita.bin`); NGP2 belongs to the city files and is read by
 * `src/streets/citydetail.js`. All pure.
 */

/** Grid steps per degree in all parts (about 5 m). */
export const SCALE = 20000;
/** The coast is empty in the file: the globe takes it from the outline of the water. `made`: side streets that follow the blocks, not real ones. */
export const LINE_KINDS = ["coast", "motorway", "primary", "secondary", "side", "made", "rail", "waterway"];
/** A `pond` is water that is too small for a shoreline. */
export const AREA_KINDS = ["land", "water", "urban", "pond"];

const uint = (out, value) => {
  let rest = value;
  while (rest >= 128) {
    out.push((rest % 128) | 128);
    rest = Math.floor(rest / 128);
  }
  out.push(rest);
};
const sint = (out, value) => uint(out, value < 0 ? -2 * value - 1 : 2 * value);

/** `kinds[k]` = lines of kind k, each a list of integer `[lon, lat]` grid points. */
export function encodeLines(kinds) {
  const out = [...Buffer.from("NGB2")];
  uint(out, SCALE);
  uint(out, kinds.length);
  for (const lines of kinds) uint(out, lines.length);
  let [px, py] = [0, 0];
  for (const line of kinds.flat()) {
    uint(out, line.length);
    for (const [x, y] of line) {
      sint(out, x - px);
      sint(out, y - py);
      [px, py] = [x, y];
    }
  }
  return Buffer.from(out);
}

/**
 * `kinds[k]` = `{ points: [[lon, lat]...], walks: [{ corners, turns }...] }` on the integer grid
 * (see mesh.mjs). `NGP2`, uvarint grid steps per degree, uvarint number of kinds, uvarint walks
 * per kind. Then three blocks, each over all walks:
 *   heads   uvarint corners, uvarint repeats, and per repeat (a corner passed before): uvarint
 *           steps from the last repeat, uvarint how many new corners ago it was new
 *   points  per new corner a zigzag pair (longitude, latitude), as steps from the corner before
 *   turns   bits, lowest first. The reader stacks the corners; with three or more on the stack a
 *           1 makes a triangle of the top three and takes the middle one out, a 0 goes on. After
 *           the last corner all that is left becomes triangles without a bit.
 */
export function encodeAreas(kinds) {
  const heads = [...Buffer.from("NGP2")];
  uint(heads, SCALE);
  uint(heads, kinds.length);
  for (const { walks } of kinds) uint(heads, walks.length);
  const steps = [];
  const bits = [];
  let [px, py] = [0, 0];
  for (const { points, walks } of kinds) {
    for (const { corners, turns } of walks) {
      const seen = new Map();
      const repeats = [];
      let last = 0;
      corners.forEach((corner, i) => {
        const [x, y] = points[corner];
        if (seen.has(corner)) {
          repeats.push([i - last, seen.size - 1 - seen.get(corner)]);
          last = i;
        } else {
          seen.set(corner, seen.size);
          sint(steps, x - px);
          sint(steps, y - py);
        }
        [px, py] = [x, y];
      });
      uint(heads, corners.length);
      uint(heads, repeats.length);
      for (const pair of repeats) for (const value of pair) uint(heads, value);
      for (const turn of turns) bits.push(turn);
    }
  }
  const packed = Buffer.alloc(Math.ceil(bits.length / 8));
  bits.forEach((bit, i) => {
    if (bit) packed[i >> 3] |= 1 << (i & 7);
  });
  return Buffer.concat([Buffer.from(heads), Buffer.from(steps), packed]);
}

/** `spots` = integer `[lon, lat]` grid points: a count, the first point, then steps. */
export function encodeSpots(spots) {
  const out = [];
  uint(out, spots.length);
  let [px, py] = [0, 0];
  for (const [x, y] of spots) {
    sint(out, x - px);
    sint(out, y - py);
    [px, py] = [x, y];
  }
  return Buffer.from(out);
}

export function encodeCity(lineKinds, areaKinds, spots) {
  const part = (body) => {
    const length = [];
    uint(length, body.length);
    return [Buffer.from(length), body];
  };
  return Buffer.concat([
    Buffer.from("NGS1"),
    ...part(encodeLines(lineKinds)),
    ...part(encodeAreas(areaKinds)),
    encodeSpots(spots),
  ]);
}
