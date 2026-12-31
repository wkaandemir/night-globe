#!/usr/bin/env node
/**
 * Fetches the tiles of some cities from the OpenStreetMap world file of VersaTiles and writes them
 * as a small package for `build.mjs`. The world file is 62 GB; only the tiles of the cities are
 * read out of it, some megabytes.
 *
 *   node scripts/city-streets/fetch.mjs --out world.mbtiles --only world
 *
 * Other option: `--from <url>`, a file of https://download.versatiles.org/ ("osm-vector", vector
 * tiles in the Shortbread schema, made from OpenStreetMap, ODbL 1.0). Its layout:
 * https://docs.versatiles.org/compendium/specification_container.html
 */
import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { brotliDecompressSync, gunzipSync, gzipSync } from "node:zlib";
import { pickCities, placeCity } from "./cities.mjs";

const FROM = "https://download.versatiles.org/osm-vector/osm-vector.20261027.versatiles";
const HEADER = 66;
const VECTOR_TILES = 0x20;
const UNPACK = [(bytes) => bytes, gunzipSync, brotliDecompressSync];
/** Tiles closer than this in the file are read together. */
const GAP = 65_536;
const AT_ONCE = 4;
const TRIES = 4;

function readOptions(args) {
  const options = { out: "", only: "", from: FROM };
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i].replace(/^--/, "");
    if (!(name in options) || args[i + 1] === undefined) throw new Error(`Unknown option: ${args[i]}`);
    options[name] = args[i + 1];
  }
  if (!options.out || !options.only) throw new Error("Usage: fetch.mjs --out <file.mbtiles> --only world|a,b [--from <url>]");
  if (existsSync(options.out)) throw new Error(`${options.out} is already there`);
  return { ...options, chosen: pickCities(options.only) };
}

/** `read(offset, length)` of a file on a web server. */
function rangeReader(url) {
  let total = 0;
  const once = async (offset, length) => {
    const response = await fetch(url, {
      headers: { range: `bytes=${offset}-${offset + length - 1}` },
      signal: AbortSignal.timeout(60_000),
    });
    // 200 would be the whole file.
    if (response.status !== 206) {
      await response.body?.cancel();
      throw new Error(`${url} HTTP ${response.status}`);
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length !== length) throw new Error(`${bytes.length} bytes instead of ${length}`);
    total += length;
    return bytes;
  };
  const read = async (offset, length) => {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await once(offset, length);
      } catch (error) {
        if (attempt === TRIES) throw error;
        await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
      }
    }
  };
  return { read, total: () => total };
}

async function each(items, work) {
  const queue = [...items];
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (queue.length) await work(queue.shift());
  }));
}

/** Head and list of blocks (up to 256 x 256 tiles of one zoom each) of a `.versatiles` file. */
async function openContainer(read) {
  const head = await read(0, HEADER);
  if (head.toString("latin1", 0, 14) !== "versatiles_v02" || head[14] !== VECTOR_TILES || !UNPACK[head[15]]) {
    throw new Error("Not a file of vector tiles that can be read here");
  }
  const at = (offset) => Number(head.readBigUInt64BE(offset));
  const unpack = UNPACK[head[15]];
  const about = JSON.parse(unpack(await read(at(34), at(42))).toString("utf8"));
  const index = brotliDecompressSync(await read(at(50), at(58)));
  const blocks = new Map();
  for (let i = 0; i < index.length; i += 33) {
    const [z, column, row] = [index[i], index.readUInt32BE(i + 1), index.readUInt32BE(i + 5)];
    blocks.set(`${z}/${column}/${row}`, {
      left: index[i + 9],
      top: index[i + 10],
      right: index[i + 11],
      bottom: index[i + 12],
      offset: Number(index.readBigUInt64BE(i + 13)),
      tiles: Number(index.readBigUInt64BE(i + 21)),
      index: index.readUInt32BE(i + 29),
    });
  }
  return { about, unpack, blocks };
}

/** Where the tiles are in the file: `{ tile, offset, length }`, in the order of the file. */
async function findTiles(tiles, blocks, read) {
  const groups = Map.groupBy(tiles, ({ z, x, y }) => `${z}/${x >> 8}/${y >> 8}`);
  const found = [];
  await each(groups, async ([key, wanted]) => {
    const block = blocks.get(key);
    if (!block) throw new Error(`No block ${key} in the file`);
    const index = brotliDecompressSync(await read(block.offset + block.tiles, block.index));
    for (const tile of wanted) {
      const [column, row] = [(tile.x & 255) - block.left, (tile.y & 255) - block.top];
      const width = block.right - block.left + 1;
      const isInside = column >= 0 && row >= 0 && column < width && row <= block.bottom - block.top;
      const at = 12 * (row * width + column);
      const length = isInside ? index.readUInt32BE(at + 8) : 0;
      if (!length) throw new Error(`No tile ${tile.z}/${tile.x}/${tile.y} in the file`);
      found.push({ tile, offset: block.offset + Number(index.readBigUInt64BE(at)), length });
    }
  });
  return found.sort((a, b) => a.offset - b.offset);
}

async function main() {
  const options = readOptions(process.argv.slice(2));
  const { read, total } = rangeReader(options.from);
  const { about, unpack, blocks } = await openContainer(read);
  if (!/openstreetmap\.org\/copyright/.test(about.attribution ?? "")) throw new Error(`Unexpected credit: ${about.attribution}`);
  const wanted = new Map();
  for (const { tiles, farTiles } of options.chosen.map(placeCity)) {
    for (const tile of [...tiles, ...farTiles]) wanted.set(`${tile.z}/${tile.x}/${tile.y}`, tile);
  }
  const found = await findTiles([...wanted.values()], blocks, read);
  const runs = [];
  for (const one of found) {
    const run = runs.at(-1);
    if (run && one.offset - run.end <= GAP) {
      run.parts.push(one);
      run.end = Math.max(run.end, one.offset + one.length);
    } else runs.push({ start: one.offset, end: one.offset + one.length, parts: [one] });
  }
  const rows = [];
  await each(runs, async ({ start, end, parts }) => {
    const bytes = await read(start, end - start);
    for (const { tile, offset, length } of parts) {
      rows.push([tile, gzipSync(unpack(bytes.subarray(offset - start, offset - start + length)))]);
    }
  });

  const db = new DatabaseSync(options.out);
  db.exec("CREATE TABLE metadata (name TEXT, value TEXT); CREATE TABLE tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB, PRIMARY KEY (zoom_level, tile_column, tile_row)); BEGIN");
  const note = db.prepare("INSERT INTO metadata VALUES (?, ?)");
  for (const [name, value] of Object.entries({ source: options.from, license: "Open Database License (ODbL) 1.0" })) note.run(name, value);
  const put = db.prepare("INSERT INTO tiles VALUES (?, ?, ?, ?)");
  // Rows of a package count from the south.
  for (const [{ z, x, y }, bytes] of rows) put.run(z, x, 2 ** z - 1 - y, bytes);
  db.exec("COMMIT");
  db.close();
  console.log(`${rows.length} tiles of ${options.chosen.length} cities, ${(total() / 1e6).toFixed(1)} MB read`);
}

await main();
