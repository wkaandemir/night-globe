#!/usr/bin/env node
/**
 * Draws city files as PNG for a check by eye: once in the colours of the night globe and once
 * with strong colours and the spots (`<slug>-kontrast.png`).
 *
 *   node scripts/city-streets/preview.mjs --out <dir> istanbul
 *   options: --in <dir> (default: the published v1), --width 1600,
 *            --box latMin,lonMin,latMax,lonMax (a part of the city), --tag <text> (file name part)
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { decodeCity, decodeCityAreas, withShores } from "../../src/streets/citydetail.js";
import { decodeMap } from "../../src/geo/datamap.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const THEMES = {
  "": {
    land: "#111215",
    water: "#030304",
    urban: "#17191d",
    lines: ["#2c2f35", "#25282d", "#1c1e22", "#1c1e22", "#1c1e22", "#1c1e22", "#1c1e22", "#2c2f35"],
    widths: [1.4, 1.6, 1, 1, 0.8, 1, 1, 1],
  },
  "-kontrast": {
    land: "#f3efe4",
    water: "#7db4e6",
    urban: "#e0cfc0",
    lines: ["#0b3d91", "#d1242f", "#e8861a", "#7a7a7a", "#b5b5b5", "#000000", "#6f42c1", "#2f7fd6"],
    widths: [1.4, 1.8, 1.2, 0.8, 0.6, 1, 1, 1.2],
    spots: "#0a7d2c",
  },
};

/** Runs in the page: paints one decoded city. */
function paint({ width, height, box, theme, lineKinds, areaKinds, spots }) {
  document.body.style.margin = "0";
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.style.display = "block";
  document.body.replaceChildren(canvas);
  const ctx = canvas.getContext("2d");
  const [latMin, lonMin, latMax, lonMax] = box;
  const px = (lon) => ((lon - lonMin) / (lonMax - lonMin)) * width;
  const py = (lat) => ((latMax - lat) / (latMax - latMin)) * height;
  const fill = ({ points, triangles }, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < triangles.length; i += 3) {
      for (let k = 0; k < 3; k += 1) {
        const at = triangles[i + k] * 2;
        ctx[k ? "lineTo" : "moveTo"](px(points[at]), py(points[at + 1]));
      }
      ctx.closePath();
    }
    ctx.fill();
    // Hides the hairlines that canvas smoothing leaves between triangles.
    ctx.strokeStyle = color;
    ctx.lineWidth = 0.6;
    ctx.stroke();
  };
  ctx.fillStyle = "#ff00ff";
  ctx.fillRect(0, 0, width, height);
  fill(areaKinds[0], theme.land);
  fill(areaKinds[2], theme.urban);
  fill(areaKinds[1], theme.water);
  fill(areaKinds[3], theme.water);
  for (const kind of [7, 6, 4, 3, 2, 1, 0]) {
    ctx.strokeStyle = theme.lines[kind];
    ctx.lineWidth = theme.widths[kind];
    ctx.beginPath();
    for (const line of lineKinds[kind]) {
      line.forEach(([lon, lat], i) => ctx[i ? "lineTo" : "moveTo"](px(lon), py(lat)));
    }
    ctx.stroke();
  }
  if (!theme.spots) return;
  ctx.fillStyle = theme.spots;
  for (const [lat, lon] of spots) {
    ctx.beginPath();
    ctx.arc(px(lon), py(lat), 2.6, 0, 7);
    ctx.fill();
  }
}

/** One city file as plain arrays, read with the decoders of the globe. */
function readCity(file) {
  const { lines, areas, spots } = decodeCity(readFileSync(file));
  const { kinds, shores } = decodeCityAreas(areas);
  const map = withShores(decodeMap(lines), shores);
  let at = 0;
  const lineKinds = map.n.map((count) =>
    Array.from({ length: count }, () => {
      const [from, to] = [map.start[at], map.start[at + 1]];
      at += 1;
      return Array.from({ length: to - from }, (_, i) => [map.lon[from + i], map.lat[from + i]]);
    }),
  );
  const areaKinds = kinds.map(({ lon, lat, idx }) => ({
    points: Array.from({ length: lon.length * 2 }, (_, i) => (i % 2 ? lat[i >> 1] : lon[i >> 1])),
    triangles: [...idx],
  }));
  return { lineKinds, areaKinds, spots };
}

async function main(args) {
  const slugs = [];
  const options = { in: path.join(repoRoot, "public/geo/sehir/v1"), out: "", width: "1600", box: "", tag: "" };
  for (let i = 0; i < args.length; i += 1) {
    if (args[i].startsWith("--")) options[args[i].slice(2)] = args[(i += 1)];
    else slugs.push(args[i]);
  }
  if (!options.out || slugs.length === 0) throw new Error("Usage: preview.mjs --out <dir> <slug>...");
  mkdirSync(options.out, { recursive: true });
  const { chromium } = createRequire(path.join(repoRoot, "package.json"))("playwright");
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage();
    for (const slug of slugs) {
      const city = readCity(path.join(options.in, `${slug}.bin`));
      const [lons, lats] = [0, 1].map((axis) => city.areaKinds[0].points.filter((_, i) => i % 2 === axis));
      const box = options.box
        ? options.box.split(",").map(Number)
        : [Math.min(...lats), Math.min(...lons), Math.max(...lats), Math.max(...lons)];
      const width = Number(options.width);
      const shape = (box[2] - box[0]) / ((box[3] - box[1]) * Math.cos(((box[0] + box[2]) * Math.PI) / 360));
      const height = Math.round(width * shape);
      await page.setViewportSize({ width, height });
      for (const [name, theme] of Object.entries(THEMES)) {
        await page.evaluate(paint, { width, height, box, theme, ...city });
        await page.screenshot({ path: path.join(options.out, `${slug}${options.tag}${name}.png`) });
      }
    }
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
