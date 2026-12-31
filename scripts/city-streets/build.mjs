/**
 * Writes the street files of `src/streets`: one small binary file per city plus `index.json`.
 *
 *   node scripts/city-streets/build.mjs --from <folder> [--out <folder>] [--only paris,tokyo | --part 1/4]
 *
 * `--from` holds one JSON file per city, drawn from satellite pictures (see README.md
 * here). Its shapes are in whole units, y down, from the north west corner of the city's box. `--part`
 * takes every fourth city, so that four processes can share the work; the index names all that is there.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { encodeCity, LINE_KINDS, SCALE } from "./format.mjs";
import { orderLines } from "./lines.mjs";
import { packAreas } from "./mesh.mjs";
import { unionRings } from "./planar.mjs";
import { meshOf } from "./shapes.mjs";
import { placeSpots } from "./spots.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/** Largest gzip size of a file in bytes; made-up side streets go first, from the outside in, then the others. */
const MAX_GZIP = 160_000;
const REACH = [Infinity, 1.1, 1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0];
/** Tolerance of outlines in metres; water below `shore` square metres is drawn without a shoreline. */
const TOLERANCE = { water: 11, town: 30 };
const SHORE = 50_000;
/** One place for people per so many square metres of town, within these limits. */
const SPOTS = { area: 1_500_000, least: 40, most: 700 };

function readOptions(args) {
  const options = { from: "", out: "public/geo/sehir/v1", only: "", part: "1/1" };
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i].replace(/^--/, "");
    if (!(name in options) || args[i + 1] === undefined) throw new Error(`Unknown option: ${args[i]}`);
    options[name] = args[i + 1];
  }
  if (!options.from) throw new Error("Usage: build.mjs --from <folder> [--out <folder>] [--only a,b | --part 1/4]");
  return { ...options, from: path.resolve(options.from), out: path.resolve(repoRoot, options.out) };
}

const ringsOf = ({ outer, holes }) => [outer, ...holes];
const dedupe = (points) => points.filter((p, i) => i === 0 || p[0] !== points[i - 1][0] || p[1] !== points[i - 1][1]);

/** One city: `{ bytes, zipped, notes }`. */
export function buildCity({ slug, center, box, size, metre, water, town, main, side, made }) {
  const [south, west, north, east] = box.map((degrees) => Math.round(degrees * SCALE));
  const toGrid = ([x, y]) => [
    Math.round(west + ((east - west) * x) / size),
    Math.round(north - ((north - south) * y) / size),
  ];
  const frame = [0, 0, size, size];
  const square = metre * metre;
  const shapes = (rings, tolerance) =>
    unionRings(rings).polygons.flatMap((polygon) => {
      const mesh = meshOf(polygon, { frame, toGrid, tolerance: tolerance * metre });
      return mesh ? [{ ...mesh, polygon }] : [];
    });
  const wet = shapes(water, TOLERANCE.water);
  const urban = shapes(town, TOLERANCE.town);
  const partsOf = (shore) => wet.filter(({ polygon }) => polygon.area >= SHORE * square === shore).flatMap(({ parts }) => parts);
  const corners = [[west, south], [east, south], [east, north], [west, north]];
  const areaKinds = [
    [{ points: corners, triangles: [[0, 1, 2], [0, 2, 3]] }],
    partsOf(true),
    urban.flatMap(({ parts }) => parts),
    partsOf(false),
  ].map(packAreas);

  const townArea = urban.reduce((sum, { polygon }) => sum + polygon.area, 0) / square;
  const spots = placeSpots({
    count: Math.round(Math.min(SPOTS.most, Math.max(SPOTS.least, townArea / SPOTS.area))),
    seed: slug,
    center: [size / 2, size / 2],
    box: frame,
    metre,
    water: wet.flatMap(({ polygon }) => ringsOf(polygon)),
    urban: urban.flatMap(({ polygon }) => ringsOf(polygon)),
  }).map(toGrid);

  const distance = (line) => Math.hypot(...line[line.length >> 1].map((value) => (2 * value) / size - 1));
  const linesOf = (lines, reach = Infinity) =>
    orderLines(lines.filter((line) => distance(line) <= reach).map((line) => dedupe(line.map(toGrid))).filter((line) => line.length > 1));
  const big = [1, 2, 3].map((kind) => linesOf(main[kind]));
  const steps = [...REACH.map((reach) => [Infinity, reach]), ...REACH.slice(1).map((reach) => [reach, 0])];
  let result;
  for (const [reachSide, reachMade] of steps) {
    const lineKinds = [[], ...big, linesOf(side, reachSide), linesOf(made, reachMade)];
    while (lineKinds.length < LINE_KINDS.length) lineKinds.push([]);
    const bytes = encodeCity(lineKinds, areaKinds, spots);
    result = { bytes, zipped: gzipSync(bytes, { level: 9 }).length, notes: reachMade < Infinity ? [`side streets up to ${reachSide}, made-up ones up to ${reachMade}`] : [] };
    if (result.zipped <= MAX_GZIP) break;
  }
  const worst = Math.max(0, ...wet.map(({ error }) => error));
  if (worst > 4000) result.notes.push(`water mesh error ${worst} cells`);
  if (result.zipped > MAX_GZIP) result.notes.push(`over ${MAX_GZIP} bytes`);
  return result;
}

function main() {
  const { from, out, only, part } = readOptions(process.argv.slice(2));
  const wanted = new Set(only.split(",").filter(Boolean));
  const [turn, parts] = part.split("/").map(Number);
  if (!(turn >= 1 && turn <= parts)) throw new Error(`Not a part: ${part}`);
  mkdirSync(out, { recursive: true });
  const listed = JSON.parse(readFileSync(new URL("cities.json", import.meta.url), "utf8")).map(([slug]) => slug);
  const wrong = listed.find((slug) => !/^[a-z0-9-]+$/.test(slug)); // a name becomes a file name
  if (wrong !== undefined) throw new Error(`Not a city name: ${wrong}`);
  const read = (slug) => JSON.parse(readFileSync(path.join(from, `${slug}.json`), "utf8"));
  const there = listed.filter((slug) => existsSync(path.join(from, `${slug}.json`)));
  // The index is made of the drawings: without them a city that has a file would drop out of it.
  const lost = listed.filter((slug) => !there.includes(slug) && existsSync(path.join(out, `${slug}.bin`)));
  if (!there.length || lost.length) throw new Error(`No drawing in ${from}: ${lost.length ? lost.join(", ") : "folder is empty"}`);
  there.forEach((slug, i) => {
    if (wanted.size ? !wanted.has(slug) : i % parts !== turn - 1) return;
    const { bytes, zipped, notes } = buildCity(read(slug));
    writeFileSync(path.join(out, `${slug}.bin`), bytes);
    console.log(`${slug}: ${bytes.length} bytes, gzip ${zipped}${notes.length ? `  (${notes.join("; ")})` : ""}`);
  });
  const rows = there
    .filter((slug) => existsSync(path.join(out, `${slug}.bin`)))
    .map((slug) => {
      const { center, box } = read(slug);
      return JSON.stringify([slug, ...center, ...box, statSync(path.join(out, `${slug}.bin`)).size]);
    });
  writeFileSync(path.join(out, "index.json"), `{"v":1,"cities":[\n${rows.join(",\n")}\n]}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
