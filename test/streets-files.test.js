/** Checks the written city files (`public/geo/sehir`) with the decoders of `src/streets`, and the parts of the generator. */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { assert, test } from 'vitest';
import { boxOf, CITIES, frameOf } from '../scripts/city-streets/cities.mjs';
import { AREA_KINDS, encodeCity, LINE_KINDS, SCALE } from '../scripts/city-streets/format.mjs';
import { packAreas, triangulateAll } from '../scripts/city-streets/mesh.mjs';
import { ringArea, unionRings } from '../scripts/city-streets/planar.mjs';
import { around, closeSteps, joinAtBorder } from '../scripts/city-streets/seam.mjs';
import { placeSpots } from '../scripts/city-streets/spots.mjs';
import { outerPositive } from '../scripts/city-streets/tiles.mjs';
import { decodeMap } from '../src/geo/datamap.js';
import { decodeCity, decodeCityAreas, parseCityIndex } from '../src/streets/citydetail.js';

const folder = new URL('../public/geo/sehir/v1/', import.meta.url);
const index = JSON.parse(readFileSync(new URL('index.json', folder), 'utf8'));
const listed = new Map(CITIES.map((city) => [city.slug, city]));

const MAX_TOTAL = 9_000_000;
const MAX_GZIP = 70_000;
/** Full strength around the centre, north-south and east-west; the globe fades the last 2.8 %. */
const REACH_KM = [45, 50];
const FADE = 0.028;
const WATER = AREA_KINDS.indexOf('water');
const POND = AREA_KINDS.indexOf('pond');
const METRES_PER_DEGREE = 111_320;
const cells = (values) => Array.from(values, (value) => Math.round(value * SCALE));
const cities = index.cities.map(([slug, lat, lon, latMin, lonMin, latMax, lonMax, size, ...frame]) => {
  const bytes = readFileSync(new URL(`${slug}.bin`, folder));
  const { lines, areas, spots } = decodeCity(bytes);
  const { kinds, shores } = decodeCityAreas(areas);
  return {
    slug,
    center: [lat, lon],
    box: [latMin, lonMin, latMax, lonMax],
    frame,
    size,
    bytes,
    map: decodeMap(lines),
    kinds: kinds.map((kind) => ({ lon: cells(kind.lon), lat: cells(kind.lat), idx: kind.idx })),
    shores: shores.map((shore) => shore.map(cells)),
    spots: spots.map(([a, b]) => [b, a]),
  };
});
const cityOf = (slug) => cities.find((city) => city.slug === slug);

/** Corners `[ax, ay, bx, by, cx, cy]` in grid cells of every triangle of an area kind. */
function trianglesOf({ lon, lat, idx }) {
  const out = [];
  for (let i = 0; i < idx.length; i += 3) out.push([0, 1, 2].flatMap((k) => [lon[idx[i + k]], lat[idx[i + k]]]));
  return out;
}

const cross = (ax, ay, bx, by, px, py) => (bx - ax) * (py - ay) - (by - ay) * (px - ax);
const areaOf = ([ax, ay, bx, by, cx, cy]) => Math.abs(cross(ax, ay, bx, by, cx, cy)) / 2;
/** Metres per grid cell, east-west and north-south, in the middle of a box. */
const metreIn = (box) => [
  (METRES_PER_DEGREE * Math.cos(((box[0] + box[2]) / 2) * (Math.PI / 180))) / SCALE,
  METRES_PER_DEGREE / SCALE,
];

const shoreLength = (shore) =>
  shore.slice(1).reduce((sum, [x, y], i) => sum + Math.hypot(x - shore[i][0], y - shore[i][1]), 0);

/** Is the point strictly inside the triangle? */
function covers([ax, ay, bx, by, cx, cy], x, y) {
  const sides = [cross(ax, ay, bx, by, x, y), cross(bx, by, cx, cy, x, y), cross(cx, cy, ax, ay, x, y)];
  return sides.every((side) => side > 0) || sides.every((side) => side < 0);
}

/** Metres from a point to the nearest triangle edge; `[x, y]` and triangles in grid cells. */
function distanceTo(triangles, [x, y], metre) {
  let best = Infinity;
  for (const [ax, ay, bx, by, cx, cy] of triangles) {
    for (const [px, py, qx, qy] of [[ax, ay, bx, by], [bx, by, cx, cy], [cx, cy, ax, ay]]) {
      const [dx, dy] = [(qx - px) * metre[0], (qy - py) * metre[1]];
      const [ox, oy] = [(x - px) * metre[0], (y - py) * metre[1]];
      const t = Math.min(1, Math.max(0, (ox * dx + oy * dy) / (dx * dx + dy * dy)));
      best = Math.min(best, Math.hypot(ox - t * dx, oy - t * dy));
    }
  }
  return best;
}

test("the index names every file once, with the boxes and the centre", () => {
  assert.equal(index.v, 1);
  const slugs = index.cities.map(([slug]) => slug);
  assert.deepEqual(slugs, CITIES.map(({ slug }) => slug));
  assert.equal(new Set(slugs).size, slugs.length);
  const files = readdirSync(fileURLToPath(folder)).filter((name) => name.endsWith(".bin"));
  assert.deepEqual(files.sort(), slugs.map((slug) => `${slug}.bin`).sort());
  for (const { slug, center, box, frame, size, bytes } of cities) {
    const city = listed.get(slug);
    assert.deepEqual(center, city.center, slug);
    assert.deepEqual(box, boxOf(city), slug);
    assert.equal(size, bytes.length, slug);
    assert.ok(box[0] < center[0] && center[0] < box[2] && box[1] < center[1] && center[1] < box[3], slug);
    assert.deepEqual(frame, frameOf(box, center), slug);
    // The surroundings reach far enough on every side, without the part that fades.
    const [east, north] = metreIn(frame).map((metre) => (metre * SCALE) / 1000);
    const lost = [(frame[2] - frame[0]) * FADE, (frame[3] - frame[1]) * FADE];
    const reach = [
      Math.min(center[0] - frame[0], frame[2] - center[0]) - lost[0],
      Math.min(center[1] - frame[1], frame[3] - center[1]) - lost[1],
    ];
    assert.ok(reach[0] * north >= REACH_KM[0] && reach[1] * east >= REACH_KM[1], `${slug} is too narrow`);
  }
});

test("sizes stay in the budget", () => {
  assert.ok(cities.reduce((sum, { size }) => sum + size, 0) <= MAX_TOTAL);
  for (const { slug, bytes } of cities) {
    assert.ok(gzipSync(bytes, { level: 9 }).length <= MAX_GZIP, `${slug} is over ${MAX_GZIP} bytes`);
  }
});

test("lines are finite and inside their box: small roads in the middle, large ones to the frame", () => {
  for (const { slug, box, frame, map } of cities) {
    assert.equal(map.n.length, LINE_KINDS.length, slug);
    for (const kind of ["coast", "reserved"]) assert.equal(map.n[LINE_KINDS.indexOf(kind)], 0, slug);
    assert.ok(map.n.slice(1, 5).reduce((sum, count) => sum + count, 0) > 0, `${slug} has no roads`);
    const x = cells(map.lon);
    const y = cells(map.lat);
    let line = 0;
    map.n.forEach((count, kind) => {
      const [south, west, north, east] = cells(kind > 2 ? box : frame);
      const [from, to] = [map.start[line], map.start[line + count]];
      // The cut at the box is made in tile units: rounding moves it by a grid step at most.
      assert.ok(x.slice(from, to).every((value) => value >= west - 1 && value <= east + 1), slug);
      assert.ok(y.slice(from, to).every((value) => value >= south - 1 && value <= north + 1), slug);
      line += count;
    });
  }
});

test("main roads go on over the border of the middle", () => {
  for (const { slug, box, map } of cities) {
    const [mx, my] = metreIn(box).map((metre) => metre * SCALE);
    const [south, west, north, east] = box;
    const lines = [];
    for (let line = 0; line < map.n[0] + map.n[1] + map.n[2]; line += 1) {
      const points = [];
      for (let i = map.start[line]; i < map.start[line + 1]; i += 1) points.push([map.lon[i], map.lat[i]]);
      lines.push(points);
    }
    const near = (a, b) => Math.abs(a - b) < 1.5 / SCALE;
    const onBorder = ([x, y]) =>
      ((near(x, west) || near(x, east)) && y >= south && y <= north) ||
      ((near(y, south) || near(y, north)) && x >= west && x <= east);
    lines.forEach((points, own) => {
      for (const [x, y] of [points[0], points.at(-1)].filter(onBorder)) {
        let least = Infinity;
        lines.forEach((other, number) => {
          if (number === own) return;
          for (let i = 1; i < other.length; i += 1) {
            const [ax, ay] = [(other[i - 1][0] - x) * mx, (other[i - 1][1] - y) * my];
            const [dx, dy] = [(other[i][0] - x) * mx - ax, (other[i][1] - y) * my - ay];
            const t = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
            least = Math.min(least, Math.hypot(ax + t * dx, ay + t * dy));
          }
        });
        assert.ok(least <= 60, `${slug}: a road stops at ${y.toFixed(4)}, ${x.toFixed(4)}, ${Math.round(least)} m from the next`);
      }
    });
  }
});

test("shores follow the water, off the frame, and no side is missing or drawn twice", () => {
  for (const { slug, frame, kinds, shores } of cities) {
    const [south, west, north, east] = cells(frame);
    const onFrame = ([ax, ay], [bx, by]) =>
      (ax === bx && (ax === west || ax === east)) || (ay === by && (ay === south || ay === north));
    const key = (a, b) => (a[0] - b[0] || a[1] - b[1]) < 0 ? `${a};${b}` : `${b};${a}`;
    const drawn = new Map();
    for (const shore of shores) {
      shore.slice(1).forEach((point, i) => {
        assert.ok(!onFrame(shore[i], point), `${slug} has a shore on the frame`);
        const side = key(shore[i], point);
        drawn.set(side, (drawn.get(side) ?? 0) + 1);
      });
    }
    // Sides of water triangles without a neighbour are the outline.
    const { lon, lat, idx } = kinds[WATER];
    const open = new Map();
    for (let i = 0; i < idx.length; i += 3) {
      for (const [p, q] of [[0, 1], [1, 2], [2, 0]]) {
        const [a, b] = [idx[i + p], idx[i + q]].map((index) => [lon[index], lat[index]]);
        const side = key(a, b);
        if (!onFrame(a, b)) open.set(side, (open.get(side) ?? 0) + 1);
      }
    }
    const outline = new Set([...open].filter(([, count]) => count % 2 === 1).map(([side]) => side));
    const missing = [...outline].filter((side) => !drawn.has(side)).length;
    // Two waters that touch along one side each draw it: a dam, seen a few times in all files.
    const extra = [...drawn].filter(([side, count]) => count !== (outline.has(side) ? 1 : 2) || !open.has(side)).length;
    const dams = [...drawn.values()].filter((count) => count === 2).length;
    assert.deepEqual([missing, extra], [0, 0], slug);
    assert.ok(dams <= 2, `${slug} has ${dams} sides twice`);
  }
});

test("areas are clean: a land rectangle and no overlapping triangles", () => {
  for (const { slug, box, frame, kinds } of cities) {
    assert.equal(kinds.length, AREA_KINDS.length, slug);
    assert.deepEqual([kinds[0].lon.length, kinds[0].idx.length], [4, 6], slug);
    const [bottom, left, top, right] = cells(frame);
    assert.equal(trianglesOf(kinds[0]).reduce((sum, t) => sum + areaOf(t), 0), (right - left) * (top - bottom), slug);
    kinds.forEach((kind, number) => {
      const [south, west, north, east] = cells(AREA_KINDS[number] === "urban" ? box : frame);
      assert.ok(kind.lon.every((value) => value >= west - 1 && value <= east + 1), slug);
      assert.ok(kind.lat.every((value) => value >= south - 1 && value <= north + 1), slug);
      // Points of a grid that never falls on a corner: each lies in one triangle at most.
      let twice = 0;
      const seen = new Set();
      const [stepX, stepY] = [(east - west) / 197.3, (north - south) / 197.7];
      for (const triangle of trianglesOf(kind)) {
        const xs = [triangle[0], triangle[2], triangle[4]];
        const ys = [triangle[1], triangle[3], triangle[5]];
        for (let i = Math.ceil((Math.min(...xs) - west) / stepX); i * stepX + west <= Math.max(...xs); i += 1) {
          for (let j = Math.ceil((Math.min(...ys) - south) / stepY); j * stepY + south <= Math.max(...ys); j += 1) {
            if (!covers(triangle, west + i * stepX, south + j * stepY)) continue;
            const place = i * 1000 + j;
            if (seen.has(place)) twice += 1;
            seen.add(place);
          }
        }
      }
      assert.ok(twice <= 1, `${slug}: ${twice} points under two triangles`);
    });
  }
});

test("spots stand on land, away from the shore, the frame and each other", () => {
  for (const { slug, box, kinds, spots } of cities) {
    const wanted = listed.get(slug).spotCount;
    assert.ok(spots.length > 0 && spots.length <= wanted, slug);
    const metre = metreIn(box);
    const water = [WATER, POND]
      .flatMap((kind) => trianglesOf(kinds[kind]))
      .map((triangle) => {
        const [ax, ay, bx, by, cx, cy] = triangle;
        return { triangle, west: Math.min(ax, bx, cx), east: Math.max(ax, bx, cx), south: Math.min(ay, by, cy), north: Math.max(ay, by, cy) };
      });
    const reach = metre.map((size) => 200 / size);
    /** Triangles that can be within 200 m of a point. */
    const around = (x, y) =>
      water
        .filter((one) => one.west - reach[0] < x && one.east + reach[0] > x && one.south - reach[1] < y && one.north + reach[1] > y)
        .map(({ triangle }) => triangle);
    const points = spots.map(([lon, lat]) => [Math.round(lon * SCALE), Math.round(lat * SCALE)]);
    points.forEach(([x, y], i) => {
      const near = around(x, y);
      assert.ok(!near.some((triangle) => covers(triangle, x, y)), `${slug}: spot ${i} is in the water`);
      const shore = Math.round(distanceTo(near, [x, y], metre));
      assert.ok(shore >= 145, `${slug}: spot ${i} is ${shore} m from the water`);
      const frame = Math.min(
        (x - box[1] * SCALE) * metre[0],
        (box[3] * SCALE - x) * metre[0],
        (y - box[0] * SCALE) * metre[1],
        (box[2] * SCALE - y) * metre[1],
      );
      assert.ok(frame >= 1_490, `${slug}: spot ${i} is too close to the frame`);
      let gap = Infinity;
      for (let j = 0; j < i; j += 1) {
        gap = Math.min(gap, Math.hypot((x - points[j][0]) * metre[0], (y - points[j][1]) * metre[1]));
      }
      assert.ok(gap >= 1_085, `${slug}: spot ${i} is ${Math.round(gap)} m from another`);
    });
  }
});

test("known places are where they belong", () => {
  const isWater = (slug, lat, lon) =>
    trianglesOf(cityOf(slug).kinds[WATER]).some((triangle) => covers(triangle, lon * SCALE + 0.01, lat * SCALE + 0.02));
  const places = [
    ["istanbul", 41.0195, 28.9905, true, "mouth of the Bosphorus"],
    ["istanbul", 41.0455, 29.0285, true, "Bosphorus at the first bridge"],
    ["istanbul", 41.0912, 29.0615, true, "Bosphorus at the second bridge"],
    ["istanbul", 41.0235, 28.9665, true, "Golden Horn at Unkapanı"],
    ["istanbul", 41.0369, 28.985, false, "Taksim"],
    ["istanbul", 41.0086, 28.9802, false, "Sultanahmet"],
    ["istanbul", 40.858, 29.12, false, "Büyükada"],
    ["istanbul", 40.9, 28.95, true, "Sea of Marmara"],
    ["istanbul", 40.65, 28.7, true, "Sea of Marmara south of the middle"],
    ["istanbul", 40.62, 29.25, false, "hills of Yalova, outside the middle"],
    ["konya", 37.8732, 32.4921, false, "Alaeddin hill"],
    ["konya", 37.89, 32.2946, true, "Altınapa reservoir"],
    ["ankara", 39.9208, 32.8541, false, "Kızılay"],
    ["ankara", 39.77, 32.793, true, "Lake Mogan"],
    ["izmir", 38.4189, 27.1287, false, "Konak"],
    ["izmir", 38.435, 27.1, true, "Gulf of İzmir"],
    ["antalya", 36.8874, 30.7075, false, "Antalya, town"],
    ["antalya", 36.85, 30.72, true, "Gulf of Antalya"],
    ["bursa", 40.1826, 29.0665, false, "Bursa, town"],
    ["bursa", 40.4, 29.05, true, "Gulf of Gemlik"],
    ["adana", 36.9914, 35.3308, false, "Adana, town"],
    ["adana", 37.1, 35.32, true, "Seyhan reservoir"],
    ["samsun", 41.2867, 36.33, false, "Samsun, town"],
    ["samsun", 41.33, 36.42, true, "Black Sea at Samsun"],
    ["trabzon", 41.05, 39.72, true, "Black Sea at Trabzon"],
    ["trabzon", 40.99, 39.72, false, "Trabzon, town"],
    ["van", 38.5, 43.2, true, "Lake Van"],
    ["van", 38.5, 43.38, false, "Van, town"],
    ["london", 51.5055, -0.12, true, "Thames at Hungerford bridge"],
    ["london", 51.508, -0.128, false, "Trafalgar Square"],
    ["paris", 48.8606, 2.3376, false, "Louvre"],
    ["new-york", 40.7829, -73.9654, false, "Central Park"],
    ["new-york", 40.66, -74.04, true, "Upper New York Bay"],
    ["san-francisco", 37.82, -122.36, true, "San Francisco Bay"],
    ["tokyo", 35.6, 139.83, true, "Tokyo Bay"],
    ["sydney", -33.853, 151.24, true, "Sydney Harbour"],
    ["sydney", -33.8688, 151.2093, false, "Sydney, town"],
    ["cape-town", -33.88, 18.42, true, "Table Bay"],
    ["cape-town", -33.9628, 18.4098, false, "Table Mountain"],
    ["singapore", 1.24, 103.87, true, "Singapore Strait"],
    ["buenos-aires", -34.55, -58.3, true, "Río de la Plata"],
    ["toronto", 43.6, -79.38, true, "Lake Ontario"],
  ];
  for (const [slug, lat, lon, wet, name] of places) assert.equal(isWater(slug, lat, lon), wet, name);
});

test("a city file gives back what was written and refuses broken bytes", () => {
  const lines = LINE_KINDS.map((_, kind) => (kind === 1 ? [[[580000, 820000], [580100, 819900]]] : []));
  const outer = [[0, 0], [0, 400], [400, 400], [400, 0]];
  const hole = [[100, 100], [300, 100], [300, 300], [100, 300]];
  const areas = [[outer], [outer, hole], [], []].map((rings) => packAreas(rings.length ? triangulateAll(rings).parts : []));
  const spots = [[580050, 820010], [-3, 7]];
  const bytes = encodeCity(lines, areas, spots);
  const file = decodeCity(bytes);
  assert.deepEqual(file.spots, spots.map(([x, y]) => [y / SCALE, x / SCALE]));
  assert.deepEqual([...decodeMap(file.lines).n], [0, 1, 0, 0, 0, 0, 0, 0]);
  const { kinds, shores } = decodeCityAreas(file.areas);
  const covered = kinds.map((kind) =>
    trianglesOf({ lon: cells(kind.lon), lat: cells(kind.lat), idx: kind.idx }).reduce((sum, t) => sum + areaOf(t), 0),
  );
  assert.deepEqual(covered, [160_000, 120_000, 0, 0]);
  // The shore is the island alone: the outer ring lies on the frame, the cut to the hole is no shore.
  const length = shores.map((shore) => shore.map(cells)).reduce((sum, shore) => sum + shoreLength(shore), 0);
  assert.equal(length, 800);
  for (let end = 0; end < file.areas.length; end += 1) {
    assert.throws(() => decodeCityAreas(file.areas.slice(0, end)), RangeError);
  }
  assert.throws(() => decodeCityAreas(Uint8Array.from([...file.areas, 0])), RangeError);
});

test("areas off the globe and files with other kinds of area are refused", () => {
  const areasOf = (ring, count = 4) => {
    const kinds = Array.from({ length: count }, (_, kind) => packAreas(kind ? [] : triangulateAll([ring]).parts));
    return decodeCity(encodeCity(LINE_KINDS.map(() => []), kinds, [])).areas;
  };
  const [x, y] = [180 * SCALE, 90 * SCALE];
  const square = (east, north) => [[0, 0], [0, north], [east, north], [east, 0]];
  assert.equal(decodeCityAreas(areasOf(square(x, y))).kinds.length, 4);
  assert.throws(() => decodeCityAreas(areasOf(square(x + 1, y))), /koordinat/);
  assert.throws(() => decodeCityAreas(areasOf(square(x, y + 1))), /koordinat/);
  assert.throws(() => decodeCityAreas(areasOf(square(x, y), 3)), /baslik/);
});

test("a list of cities cannot lead to another address", () => {
  const list = (slug) => ({ v: 1, cities: [[slug, 41, 29, 40, 28, 42, 30, 1]] });
  assert.equal(parseCityIndex(list("sao-paulo"))[0].slug, "sao-paulo");
  for (const slug of ["/other.host/x", "../x", "a.b", ""]) assert.throws(() => parseCityIndex(list(slug)), RangeError);
});

test("the surroundings fill the frame around the middle", () => {
  const boxes = around([40, 40, 60, 70], [0, 0, 100, 100]);
  const area = ([x0, y0, x1, y1]) => (x1 - x0) * (y1 - y0);
  assert.equal(boxes.reduce((sum, box) => sum + area(box), 0), 100 * 100 - 20 * 30);
});

test("a small step on the border of the middle goes, a long one stays", () => {
  const box = [0, 0, 100, 100];
  // The shore comes from inside at y = 50 and goes on outside at y = 53.
  const ring = (y) => [[20, 50], [100, 50], [100, y], [180, y], [180, 160], [20, 160]];
  assert.deepEqual(closeSteps(ring(53), box, 10), [[20, 50], [100, 50], [180, 53], [180, 160], [20, 160]]);
  assert.deepEqual(closeSteps(ring(90), box, 10), ring(90));
});

test("roads meet on the border of the middle, each end once and only with its own kind", () => {
  const box = [0, 0, 100, 100];
  const inner = [{ kind: 1, points: [[50, 50], [100, 50]] }, { kind: 2, points: [[50, 54], [100, 54]] }];
  const outer = [
    { kind: 1, points: [[100, 53], [150, 53]] },
    { kind: 1, points: [[100, 58], [150, 58]] },
    { kind: 2, points: [[100, 80], [150, 80]] },
  ];
  joinAtBorder(inner, outer, box, 10);
  assert.deepEqual(outer.map(({ points }) => points[0]), [[100, 50], [100, 58], [100, 80]]);
});

test("a road without a partner on the border goes to the nearest one, up to the gap", () => {
  const box = [0, 0, 100, 100];
  const inner = [{ kind: 1, points: [[50, 50], [100, 50]] }, { kind: 2, points: [[50, 10], [100, 10]] }];
  const outer = [
    { kind: 1, points: [[100, 51], [104, 51]] }, // a short piece takes the partner
    { kind: 1, points: [[100, 70], [190, 70]] },
    { kind: 1, points: [[100, 14], [190, 14]] }, // another kind on the other side
    { kind: 1, points: [[100, 99], [190, 99]] },
  ];
  joinAtBorder(inner, outer, box, 5, 25);
  assert.deepEqual(outer.map(({ points }) => points[0]), [[100, 50], [100, 50], [100, 10], [100, 99]]);
  assert.deepEqual(inner.map(({ points }) => points[1]), [[100, 50], [100, 10]]);
});

test("rings that are wound the other way round are turned, all together", () => {
  const outer = [[0, 0], [10, 0], [10, 10], [0, 10]];
  const hole = [[2, 2], [2, 4], [4, 4], [4, 2]];
  assert.ok(ringArea(outer) > 0 && ringArea(hole) < 0);
  assert.deepEqual(outerPositive([outer, hole]), [outer, hole]);
  const turned = outerPositive([outer, hole].map((ring) => [...ring].reverse()));
  assert.deepEqual(turned.map(ringArea), [ringArea(outer), ringArea(hole)]);
  assert.deepEqual(outerPositive([]), []);
});

test("water of two tiles becomes one shape and keeps its island", () => {
  const left = [[0, 0], [100, 0], [100, 100], [0, 100]];
  const right = [[100, 0], [200, 0], [200, 100], [100, 100]];
  const island = [[90, 40], [90, 60], [110, 60], [110, 40]];
  const halves = [[[90, 40], [90, 60], [100, 60], [100, 40]], [[100, 40], [100, 60], [110, 60], [110, 40]]];
  const { polygons, open } = unionRings([left, right, ...halves]);
  assert.equal(open, 0);
  assert.equal(polygons.length, 1);
  assert.equal(ringArea(polygons[0].outer), 20_000);
  assert.deepEqual(polygons[0].holes.map(ringArea), [ringArea(island)]);
});

test("spots are the same for the same seed and stop when the land is full", () => {
  const input = { count: 500, seed: "deneme", center: [5000, 5000], box: [0, 0, 10_000, 10_000], metre: 1, urban: [] };
  const water = [[[0, 0], [5000, 0], [5000, 10_000], [0, 10_000]]];
  const spots = placeSpots({ ...input, water });
  assert.deepEqual(placeSpots({ ...input, water }), spots);
  assert.notDeepEqual(placeSpots({ ...input, water, seed: "başka" }), spots);
  assert.ok(spots.length > 5 && spots.length < 40);
  assert.ok(spots.every(([x]) => x >= 5170));
});
