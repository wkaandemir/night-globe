/**
 * One city: decoded vector tiles in, the line and area kinds of the city file out.
 *
 * The middle (the box of the city) has all kinds. Around it, up to the frame, there are only
 * water and the largest roads, from tiles of a lower zoom. All work is done in tile units of the
 * zoom of the middle, counted from its top left tile (whole numbers), and moved to the longitude
 * and latitude grid of the file at the very end.
 */
import { LINE_KINDS, SCALE } from "./format.mjs";
import {
  clipLine,
  dropParallel,
  dropStubs,
  joinLines,
  lengthOf,
  orderLines,
  simplify,
  snapBorderEnds,
} from "./lines.mjs";
import { packAreas, triangulateAll } from "./mesh.mjs";
import { clipRing, insideTester, unionRings } from "./planar.mjs";
import { openWater, urbanAreas } from "./raster.mjs";
import { around, isInside, joinAtBorder } from "./seam.mjs";
import { placeSpots, randomOf } from "./spots.mjs";
import { EXTENT } from "./tiles.mjs";
import {
  falseShore,
  gradedTolerance,
  gridRing,
  joinWater,
  shoreDistance,
  waterMesh,
  wideWater,
} from "./water.mjs";

const EARTH = 40075016.686;
const ROAD_KINDS = { motorway: 1, trunk: 1, primary: 2, secondary: 3, tertiary: 4 };
/** Roads up to this kind go on outside the middle. */
const LAST_FAR_KIND = 2;
const URBAN_KINDS = new Set(["residential", "commercial", "industrial", "retail"]);

/** Tuning, in metres and square metres. `far` counts outside the middle. */
const TUNING = {
  water: 12,
  road: { 1: 16, 2: 18, 3: 22, 4: 25, 6: 22, 7: 20 },
  /** Tolerance of all shapes from `reach` outside the middle on. */
  far: { tolerance: 60, reach: 8_000 },
  minWater: { near: 10_000, far: 120_000 },
  minIsland: { near: 2_000, far: 40_000 },
  /** Water polygons narrower than this on average are left to the river centre line. */
  minWidth: { near: 25, far: 60 },
  /** Smaller lakes are filled without a shoreline. */
  minShore: 50_000,
  /** Steps along the border of the middle, where the two sources differ, are cut up to here. */
  shoreStep: 300,
  roadStep: 60,
  /** A main road without a partner there goes to the nearest one up to here. */
  roadGap: 300,
  /** Distance at which a road counts as running beside a kept one, by kind of the dropped road. */
  beside: { 1: 48, 2: 40, 3: 36, 4: 36, 6: 40, 7: 40 },
  minRun: 160,
  /** Cell size for water without ditches. */
  ditchCell: 11,
  stub: { near: 250, far: 900 },
  link: { near: 60, far: 200 },
  minStream: 600,
  placeGap: 180,
  urbanCell: 110,
  urbanMin: 30,
  urbanTolerance: 0.75,
  /** Road length in metres per square metre, looked at 4 cells around, that makes a place urban. */
  urbanRoads: { reach: 4, density: 0.0035 },
};

const isWater = (tags) => tags.kind !== "glacier";

/**
 * Tags wanted from each tile layer, in the middle and around it. The layers are those of the
 * Shortbread schema (https://shortbread-tiles.org/schema/1.0/). `ocean` has no tags.
 */
export const WANTED = {
  near: {
    ocean: () => true,
    water_polygons: isWater,
    water_lines: (tags) => (tags.kind === "river" || tags.kind === "canal") && !tags.tunnel,
    streets: (tags) => (ROAD_KINDS[tags.kind] !== undefined && !tags.link) || tags.kind === "rail",
    land: (tags) => URBAN_KINDS.has(tags.kind),
  },
  far: {
    ocean: () => true,
    water_polygons: isWater,
    streets: (tags) => ROAD_KINDS[tags.kind] <= LAST_FAR_KIND && !tags.link,
  },
};

/** Tiles of zoom `z` that cover a `[latMin, lonMin, latMax, lonMax]` box. */
export function tilesOf([latMin, lonMin, latMax, lonMax], z) {
  const n = 2 ** z;
  const column = (lon) => Math.floor(((lon + 180) / 360) * n);
  const row = (lat) => Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n);
  const tiles = [];
  for (let y = row(latMax); y <= row(latMin); y += 1) {
    for (let x = column(lonMin); x <= column(lonMax); x += 1) tiles.push({ z, x, y });
  }
  return tiles;
}

/** Tile units <-> file grid for one city: `box` is the middle, `frame` the whole. */
function projection({ box, frame, tiles }) {
  const { z } = tiles[0];
  const size = 2 ** z * EXTENT;
  const originX = Math.min(...tiles.map((t) => t.x)) * EXTENT;
  const originY = Math.min(...tiles.map((t) => t.y)) * EXTENT;
  const xOf = (lon) => ((lon + 180) / 360) * size - originX;
  const yOf = (lat) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * size - originY;
  const unitsOf = ([latMin, lonMin, latMax, lonMax]) => [xOf(lonMin), yOf(latMax), xOf(lonMax), yOf(latMin)].map(Math.round);
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const [south, west, north, east] = frame.map((degrees) => Math.round(degrees * SCALE));
  const edge = unitsOf(frame);
  const toGrid = ([x, y]) => {
    const lon = ((x + originX) / size) * 360 - 180;
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + originY)) / size))) * 180) / Math.PI;
    // Points on the frame land exactly on it.
    return [
      x <= edge[0] ? west : x >= edge[2] ? east : clamp(Math.round(lon * SCALE), west, east),
      y <= edge[1] ? north : y >= edge[3] ? south : clamp(Math.round(lat * SCALE), south, north),
    ];
  };
  return {
    z,
    originX,
    originY,
    box: unitsOf(box),
    frame: edge,
    corners: [[west, south], [east, south], [east, north], [west, north]],
    toGrid,
    toTile: ([lat, lon]) => [xOf(lon), yOf(lat)],
    metre: size / (EARTH * Math.cos((((box[0] + box[2]) / 2) * Math.PI) / 180)),
  };
}

const ringsOf = ({ outer, holes }) => [outer, ...holes];
const dedupe = (points) => points.filter((p, i) => i === 0 || p[0] !== points[i - 1][0] || p[1] !== points[i - 1][1]);

/** Moves the tile features into city units, cut at their own tile and at the boxes `parts`. */
function collect(tiles, layersOf, { originX, originY, z }, parts) {
  const water = [];
  const landuse = [];
  const lines = [];
  for (const tile of tiles) {
    // A tile of a lower zoom is larger, and so are its units.
    const scale = 2 ** (z - tile.z);
    const dx = tile.x * EXTENT * scale - originX;
    const dy = tile.y * EXTENT * scale - originY;
    const frames = parts
      .map(([x0, y0, x1, y1]) => [
        Math.max(dx, x0),
        Math.max(dy, y0),
        Math.min(dx + EXTENT * scale, x1),
        Math.min(dy + EXTENT * scale, y1),
      ])
      .filter(([x0, y0, x1, y1]) => x0 < x1 && y0 < y1);
    if (!frames.length) continue;
    const layers = layersOf(tile);
    const move = (part) => part.map(([x, y]) => [x * scale + dx, y * scale + dy]);
    const rings = (feature) =>
      feature.parts.flatMap((ring) => frames.map((frame) => clipRing(move(ring), frame))).filter((r) => r.length > 2);
    for (const feature of [...(layers.ocean ?? []), ...(layers.water_polygons ?? [])]) if (feature.type === 3) water.push(...rings(feature));
    for (const feature of layers.land ?? []) {
      if (feature.type !== 3) continue;
      const cut = rings(feature);
      if (cut.length) landuse.push(cut);
    }
    const addLines = (feature, kind) => {
      if (feature.type !== 2) return;
      for (const part of feature.parts) {
        for (const points of frames.flatMap((frame) => clipLine(move(part), frame))) {
          lines.push({ kind, points, tunnel: Boolean(feature.tags.tunnel) });
        }
      }
    };
    for (const feature of layers.streets ?? []) {
      addLines(feature, ROAD_KINDS[feature.tags.kind] ?? (feature.tags.service ? -1 : 6));
    }
    for (const feature of layers.water_lines ?? []) addLines(feature, 7);
  }
  return { water, landuse, lines };
}

/** The parts of a line where `test(x, y)` holds, looked at every `step` units. */
function keepWhere(points, test, step) {
  const out = [];
  let run = null;
  for (let i = 1; i < points.length; i += 1) {
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    const count = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let s = 0; s < count; s += 1) {
      const at = (t) => [ax + ((bx - ax) * t) / count, ay + ((by - ay) * t) / count];
      const [mx, my] = at(s + 0.5);
      if (!test(mx, my)) {
        run = null;
        continue;
      }
      if (!run) out.push((run = [at(s)]));
      run.push(at(s + 1));
    }
  }
  return out;
}

/** Roads, rail and river centre lines, joined over the border of the middle and thinned out. */
function drawLines({ near, far, inWater, view, toleranceOf }) {
  const { box, metre } = view;
  const isDry = (x, y) => !inWater(x, y);
  // Under and in the water nothing is drawn.
  const dry = (lines) =>
    lines
      .filter(({ kind }) => kind > 0)
      .flatMap(({ kind, points, tunnel }) =>
        kind === 7 || tunnel
          ? keepWhere(points, isDry, 40 * metre).map((part) => ({ kind, points: part }))
          : [{ kind, points }],
      );
  const inside = dry(near);
  const outside = dry(far);
  snapBorderEnds(outside, EXTENT, 6);
  const main = inside.filter(({ kind }) => kind <= LAST_FAR_KIND);
  joinAtBorder(main, outside, box, TUNING.roadStep * metre, TUNING.roadGap * metre);
  const joined = joinLines([...inside, ...outside], { tileSize: EXTENT, reach: 10 * metre })
    .map(({ kind, points }) => ({ kind, points: simplify(points, 4 * metre), length: lengthOf(points) }))
    .filter(({ kind, points, length }) => {
      const closed = Math.hypot(points[0][0] - points.at(-1)[0], points[0][1] - points.at(-1)[1]) < 30 * metre;
      if (kind === 7) return length >= TUNING.minStream * metre;
      return !(closed && length < 400 * metre); // roundabouts
    })
    .sort((a, b) => a.kind - b.kind || b.length - a.length);
  const thin = (group) =>
    dropParallel(group, {
      widthOf: (kind, kept) => Math.max(TUNING.beside[kind], kept === 1 ? TUNING.beside[1] : 0) * metre,
      maxWidth: 50 * metre,
      step: 25 * metre,
      minRun: TUNING.minRun * metre,
    });
  const placeOf = ({ points }) => (points.some((point) => isInside(point, box)) ? "near" : "far");
  const roads = dropStubs(thin(joined.filter(({ kind }) => kind < 6)), {
    stub: (line) => TUNING.stub[placeOf(line)] * metre,
    link: (line) => TUNING.link[placeOf(line)] * metre,
    reach: 30 * metre,
  });
  return [
    ...roads,
    ...thin(joined.filter(({ kind }) => kind === 6)),
    ...thin(joined.filter(({ kind }) => kind === 7)),
  ].map(({ kind, points }) => ({ kind, points: simplify(points, toleranceOf(TUNING.road[kind])) }));
}

/**
 * Builds the kinds of one city file. `box` is the middle and `frame` the whole box in degrees,
 * `tiles` and `farTiles` cover them; `read(tile, wanted)` returns the decoded layers of a tile.
 * `ditches` false leaves narrow channels out. `coarse` makes shapes plainer in the middle and
 * around it (`near`, `far`: factors, 1 = as tuned). `lineKinds(reach)` gives the lines:
 * `reach[kind]` is how far from the centre lines of a kind are kept, 1 = up to the sides of the
 * middle.
 */
export function buildCity({ slug, center, spotCount, box: degrees, frame: whole, tiles, farTiles, read, ditches, coarse }) {
  const view = projection({ box: degrees, frame: whole, tiles });
  const { box, frame, toGrid, metre } = view;
  const square = metre * metre;
  const near = collect(tiles, (tile) => read(tile, WANTED.near), view, [box]);
  const far = collect(farTiles, (tile) => read(tile, WANTED.far), view, around(box, frame));
  const middle = view.toTile(center);
  const notes = [];
  const more = { near: 1, far: 1, ...coarse };
  // What people and the urban area rest on stays the same for every `coarse`.
  const limitsOf = (place, factor = 1) => ({
    minArea: TUNING.minWater[place] * factor ** 2 * square,
    minWidth: TUNING.minWidth[place] * metre,
    minIsland: TUNING.minIsland[place] * factor ** 2 * square,
  });
  const toleranceOf = (own) =>
    gradedTolerance({
      near: own * more.near * metre,
      far: TUNING.far.tolerance * more.far * metre,
      reach: TUNING.far.reach * metre,
      inner: box,
    });

  // The middle on its own decides where people and the urban area are; the drawing uses the whole.
  const merged = unionRings(near.water);
  const all = ditches ? merged.polygons : openWater({ water: merged.polygons, box, cell: TUNING.ditchCell * metre });
  // Without its water a city looks almost right, but people would sit in the sea.
  if (near.water.length && !all.length) throw new Error(`${slug}: the water of the tiles got lost`);
  const wide = wideWater(all, limitsOf("near"));
  // Road length decides what is urban: pieces of one road meet at the tile borders first.
  snapBorderEnds(near.lines.filter(({ kind }) => kind > 0), EXTENT, 3);
  const town = urbanAreas({
    landuse: near.landuse,
    roads: near.lines.filter(({ kind, tunnel }) => kind > 1 && kind < 5 && !tunnel).map(({ points }) => points),
    water: wide,
    box,
    cell: TUNING.urbanCell * metre,
    minArea: TUNING.urbanMin,
    tolerance: TUNING.urbanTolerance,
    dense: { reach: TUNING.urbanRoads.reach, density: TUNING.urbanRoads.density / metre },
  });
  const places = placeSpots({
    count: spotCount,
    seed: slug,
    center: middle,
    box,
    metre,
    water: wide.flatMap(ringsOf),
    urban: town.flatMap(ringsOf),
  });

  const water = joinWater({
    all,
    wide,
    outer: far.water,
    inner: box,
    near: limitsOf("near"),
    far: limitsOf("far", more.far),
    reach: TUNING.shoreStep * metre,
    // The places keep their distance to the water they were chosen with; no other comes near them.
    isFree: (polygon) => {
      const isWet = insideTester(ringsOf(polygon));
      return places.every((place) => !isWet(...place) && shoreDistance(polygon, place) > TUNING.placeGap * metre);
    },
  });
  if (merged.open + water.open) notes.push(`${merged.open + water.open} open rings`);
  const meshes = water.polygons.flatMap((polygon) => {
    const mesh = waterMesh(polygon, { frame, toGrid, tolerance: toleranceOf(TUNING.water) });
    return mesh ? [{ ...mesh, shore: polygon.area >= TUNING.minShore * square }] : [];
  });
  const worst = Math.max(0, ...meshes.map(({ error }) => error));
  if (worst > 4000) notes.push(`water mesh error ${worst} cells`);
  const strict = meshes.filter(({ factor }) => factor < 1).length;
  if (strict) notes.push(`${strict} water shapes with less simplification`);
  const seams = falseShore(water.polygons, { frame, inner: box, tile: EXTENT });
  if (seams.tiles > 60 * metre) notes.push(`${Math.round(seams.tiles / metre)} m of shore on tile borders`);
  if (seams.inner > 500 * metre) notes.push(`${Math.round(seams.inner / metre)} m of shore on the inner border`);

  const lines = drawLines({
    near: near.lines,
    far: far.lines,
    inWater: insideTester(water.polygons.flatMap(ringsOf)),
    view,
    toleranceOf,
  });
  const half = [Math.max(middle[0] - box[0], box[2] - middle[0]), Math.max(middle[1] - box[1], box[3] - middle[1])];
  const random = randomOf(slug);
  const placed = lines.map(({ kind, points }) => {
    const line = dedupe(points.map(toGrid));
    const [x, y] = points[points.length >> 1];
    // The random part keeps the edge of what is left from looking like a circle.
    const distance = Math.hypot((x - middle[0]) / half[0], (y - middle[1]) / half[1]) * (0.85 + 0.3 * random());
    return { kind, line, distance };
  });
  const lineKinds = (reach = {}) =>
    LINE_KINDS.map((_, wanted) =>
      orderLines(
        placed
          .filter(({ kind, line, distance }) => kind === wanted && line.length > 1 && distance <= (reach[kind] ?? Infinity))
          .map(({ line }) => line),
      ),
    );

  const urban = town.flatMap(({ outer, holes }) => {
    const rings = [outer, ...holes].map((ring) => gridRing(ring, toGrid));
    return triangulateAll(rings.filter((ring) => ring.length > 2)).parts;
  });
  const land = [{ points: view.corners, triangles: [[0, 1, 2], [0, 2, 3]] }];
  const partsOf = (shore) => meshes.filter((mesh) => mesh.shore === shore).flatMap(({ parts }) => parts);
  return {
    lineKinds,
    areaKinds: [land, partsOf(true), urban, partsOf(false)].map(packAreas),
    spots: places.map(toGrid),
    notes,
  };
}
