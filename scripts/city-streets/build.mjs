#!/usr/bin/env node
/**
 * Builds the street files of `src/streets`: one small binary file per city plus `index.json`. The
 * middle of a file has coastline, water, main roads, urban area and spots for people; around it
 * there are water and the largest roads only.
 *
 *   node scripts/city-streets/build.mjs --package turkey-shortbread-1.0.mbtiles --only turkey
 *   node scripts/city-streets/fetch.mjs --out world.mbtiles --only world
 *   node scripts/city-streets/build.mjs --package world.mbtiles --only world
 *   node scripts/city-streets/preview.mjs --out <dir> istanbul   PNG for a check by eye
 *
 * `--package` is a file of https://download.geofabrik.de/ ("Shortbread" vector tiles, made from
 * OpenStreetMap, ODbL 1.0) or what `fetch.mjs` wrote; it is not stored in the repository. `--only`
 * takes `turkey`, `world` or names like `paris,tokyo`. Other option: `--out <dir>` (default
 * public/geo/sehir/v1). The dates of the data are in public/geo/sehir/LICENSE.md.
 *
 * The written files are a database derived from OpenStreetMap: they stay under the ODbL.
 */
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { CITIES, pickCities, placeCity } from "./cities.mjs";
import { buildCity } from "./city.mjs";
import { encodeCity } from "./format.mjs";
import { openPackage } from "./tiles.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SOURCE = "© OpenStreetMap contributors, ODbL 1.0";

/**
 * Largest gzip size of a file in bytes. A larger one takes the first step that fits: plainer
 * shapes (`coarse` of `buildCity`) and fewer small roads, which go from the outside in (`reach`):
 * tertiary (4) ones, then secondary (3) ones.
 */
const MAX_GZIP = 70_000;
const STEPS = [1.2, 1, 0.85, 0.7, 0.55, 0.4, 0.25, 0];
const LADDER = [
  { coarse: {}, reaches: [{}] },
  { coarse: { far: 1.5, near: 1.25 }, reaches: [{}, ...STEPS.slice(0, 6).map((reach) => ({ 4: reach }))] },
  { coarse: { far: 2, near: 1.5 }, reaches: STEPS.slice(2).map((reach) => ({ 4: reach })) },
  {
    coarse: { far: 3, near: 1.5 },
    reaches: [...STEPS.slice(4).map((reach) => ({ 4: reach })), ...STEPS.map((reach) => ({ 4: 0, 3: reach }))],
  },
];

function readOptions(args) {
  const options = { only: "", out: "public/geo/sehir/v1", package: "" };
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i].replace(/^--/, "");
    if (!(name in options) || args[i + 1] === undefined) throw new Error(`Unknown option: ${args[i]}`);
    options[name] = args[i + 1];
  }
  if (!options.package || !options.only) throw new Error("Usage: build.mjs --package <file.mbtiles> --only turkey|world|a,b [--out dir]");
  return { ...options, out: path.resolve(repoRoot, options.out), chosen: pickCities(options.only) };
}

function buildFile(city, read) {
  let built;
  let result;
  const fits = (reach) => {
    const bytes = encodeCity(built.lineKinds(reach), built.areaKinds, built.spots);
    result = { reach, bytes, zipped: gzipSync(bytes, { level: 9 }).length };
    return result.zipped <= MAX_GZIP;
  };
  const step = LADDER.find(({ coarse, reaches }) => {
    built = buildCity({ ditches: true, ...city, read, coarse });
    return reaches.some(fits);
  });
  const { reach, bytes, zipped } = result;
  const notes = [...built.notes];
  const { far, near } = (step ?? LADDER.at(-1)).coarse;
  if (far) notes.push(`shapes ${near} times as plain, ${far} times around the middle`);
  for (const [kind, name] of [[4, "tertiary"], [3, "secondary"]]) {
    if (reach[kind] !== undefined) notes.push(reach[kind] ? `${name} up to ${reach[kind]}` : `without ${name}`);
  }
  if (zipped > MAX_GZIP) notes.push(`over ${MAX_GZIP} bytes`);
  if (built.spots.length < city.spotCount) notes.push(`${built.spots.length} of ${city.spotCount} spots`);
  return { bytes, zipped, notes };
}

function main() {
  const options = readOptions(process.argv.slice(2));

  mkdirSync(options.out, { recursive: true });
  const tiles = openPackage(options.package);
  try {
    if (!/open database license|odbl/i.test(tiles.about.license ?? "")) throw new Error(`Unexpected license: ${tiles.about.license}`);
    for (const city of options.chosen.map(placeCity)) {
      const { bytes, zipped, notes } = buildFile(city, tiles.read);
      writeFileSync(path.join(options.out, `${city.slug}.bin`), bytes);
      console.log(`${city.slug}: ${bytes.length} bytes, gzip ${zipped}${notes.length ? `  (${notes.join("; ")})` : ""}`);
    }
  } finally {
    tiles.close();
  }

  // The index names every listed city whose file is there, in the order of the list.
  const rows = CITIES.map(placeCity).flatMap(({ slug, center, box, frame }) => {
    const file = path.join(options.out, `${slug}.bin`);
    return existsSync(file) ? [[slug, ...center, ...box, statSync(file).size, ...frame]] : [];
  });
  const head = { v: 1, source: SOURCE };
  const body = rows.map((row) => JSON.stringify(row)).join(",\n");
  writeFileSync(path.join(options.out, "index.json"), `${JSON.stringify(head).slice(0, -1)},"cities":[\n${body}\n]}\n`);
}

main();