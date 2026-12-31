/**
 * Vector tiles out of an `.mbtiles` package (SQLite), and a small decoder for Mapbox Vector Tiles
 * (protobuf). Only what `build.mjs` needs; no dependency.
 */
import { DatabaseSync } from "node:sqlite";
import { gunzipSync } from "node:zlib";
import { ringArea } from "./planar.mjs";

export const EXTENT = 4096;

/** Opens a package: `{ about, read, close }`; `read(tile, wanted)` gives the decoded layers of a tile. */
export function openPackage(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  const about = Object.fromEntries(db.prepare("SELECT name, value FROM metadata").all().map(({ name, value }) => [name, value]));
  const find = db.prepare("SELECT tile_data FROM tiles WHERE zoom_level = ? AND tile_column = ? AND tile_row = ?");
  return {
    about,
    read({ z, x, y }, wanted) {
      // Rows of a package count from the south.
      const row = find.get(z, x, 2 ** z - 1 - y);
      if (!row) throw new Error(`No tile ${z}/${x}/${y} in the package: the city reaches past its border`);
      return decodeTile(row.tile_data, wanted);
    },
    close: () => db.close(),
  };
}

/** Minimal protobuf reader over a byte range. */
class Reader {
  constructor(bytes, start = 0, end = bytes.length) {
    this.bytes = bytes;
    this.pos = start;
    this.end = end;
  }

  varint() {
    let value = 0;
    let scale = 1;
    let byte;
    do {
      byte = this.bytes[this.pos++];
      value += (byte & 127) * scale;
      scale *= 128;
    } while (byte & 128 && this.pos < this.end);
    return value;
  }

  sub() {
    const length = this.varint();
    const reader = new Reader(this.bytes, this.pos, this.pos + length);
    this.pos += length;
    return reader;
  }

  text() {
    const reader = this.sub();
    return Buffer.from(this.bytes.buffer, this.bytes.byteOffset + reader.pos, reader.end - reader.pos).toString("utf8");
  }

  skip(wire) {
    if (wire === 0) this.varint();
    else if (wire === 1) this.pos += 8;
    else if (wire === 2) this.sub();
    else if (wire === 5) this.pos += 4;
    else throw new Error(`Bad protobuf wire type ${wire}`);
  }

  /** Calls `visit(field, wire)` for each field; the visitor must read or skip the value. */
  fields(visit) {
    while (this.pos < this.end) {
      const key = this.varint();
      visit(Math.floor(key / 8), key & 7);
    }
  }
}

const zigzag = (n) => (n % 2 ? -(n + 1) / 2 : n / 2);

function readValue(reader) {
  let value = null;
  reader.fields((field, wire) => {
    if (field === 1) value = reader.text();
    else if (field === 4 || field === 5 || field === 7) value = reader.varint();
    else if (field === 6) value = zigzag(reader.varint());
    else reader.skip(wire);
  });
  return value;
}

function readGeometry(reader) {
  const parts = [];
  let part = null;
  let x = 0;
  let y = 0;
  while (reader.pos < reader.end) {
    const command = reader.varint();
    const id = command & 7;
    if (id === 7) continue; // close path: rings are closed implicitly
    for (let count = command >> 3; count > 0; count -= 1) {
      x += zigzag(reader.varint());
      y += zigzag(reader.varint());
      if (id === 1) parts.push((part = []));
      part.push([x, y]);
    }
  }
  return parts;
}

/**
 * The first ring of a polygon is an outer one. The format wants a positive area for it, but the
 * packages of Geofabrik have all rings the other way round: outer rings would count as holes.
 */
export function outerPositive(rings) {
  return rings.length && ringArea(rings[0]) < 0 ? rings.map((ring) => [...ring].reverse()) : rings;
}

function readLayer(reader, keep) {
  const keys = [];
  const values = [];
  const raw = [];
  let extent = EXTENT;
  reader.fields((field, wire) => {
    if (field === 2) raw.push(reader.sub());
    else if (field === 3) keys.push(reader.text());
    else if (field === 4) values.push(readValue(reader.sub()));
    else if (field === 5) extent = reader.varint();
    else reader.skip(wire);
  });
  if (extent !== EXTENT) throw new Error(`Unexpected tile extent ${extent}`);
  const features = [];
  for (const feature of raw) {
    const tags = {};
    let type = 0;
    let geometry = null;
    feature.fields((field, wire) => {
      if (field === 2) {
        const packed = feature.sub();
        while (packed.pos < packed.end) {
          const key = keys[packed.varint()];
          tags[key] = values[packed.varint()];
        }
      } else if (field === 3) type = feature.varint();
      else if (field === 4) geometry = feature.sub();
      else feature.skip(wire);
    });
    if (geometry && keep(tags)) {
      const parts = readGeometry(geometry);
      features.push({ tags, type, parts: type === 3 ? outerPositive(parts) : parts });
    }
  }
  return features;
}

/**
 * Decodes the wanted layers of a tile: `{ layer: [{ tags, type, parts }] }` in tile units.
 * `wanted` maps a layer name to a filter over the feature tags. Pure.
 */
export function decodeTile(bytes, wanted) {
  const data = bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes;
  const layers = {};
  const reader = new Reader(data);
  reader.fields((field, wire) => {
    if (field !== 3) {
      reader.skip(wire);
      return;
    }
    const layer = reader.sub();
    let name = "";
    const probe = new Reader(data, layer.pos, layer.end);
    probe.fields((key, type) => {
      if (key === 1) name = probe.text();
      else probe.skip(type);
    });
    if (wanted[name]) layers[name] = readLayer(layer, wanted[name]);
  });
  return layers;
}
