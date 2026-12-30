import { describe, expect, it } from 'vitest';
import { PLACES, REGION, membersAt } from './people-helpers.js';
import { distanceKm, projector, zoomForScale } from '../src/people/geometry.js';
import {
  assignSeats,
  cityScale,
  clusterOf,
  clusterSizes,
  countryCentre,
  countryScale,
  inRegion,
  planSeats,
  seatGap,
  seatStretch,
  spiralSpots,
  spreadClusters,
} from '../src/people/layout.js';
const ISTANBUL = { lat: 41.0082, lon: 28.9784 };
const ANKARA = { lat: 39.9334, lon: 32.8597 };
const KONYA = { lat: 37.8746, lon: 32.4932 };
const TURKISH_CITIES = PLACES.slice(0, 40);
describe('clusters of faces', () => {
  it('a bigger city never gets fewer or smaller faces', () => {
    let last = clusterSizes(1);
    for (let count = 2; count <= 400; count += 1) {
      const sizes = clusterSizes(count);
      expect(sizes.length).toBeGreaterThanOrEqual(last.length);
      expect(sizes[0]).toBeGreaterThanOrEqual(last[0]);
      expect([...sizes].sort((a, b) => b - a)).toEqual(sizes);
      last = sizes;
    }
    expect(last).toHaveLength(5);
  });
  it('holds every face in its box, the largest in the middle, nobody hidden', () => {
    for (const [key] of TURKISH_CITIES)
      for (const count of [1, 12, 25, 60, 120, 230]) {
        const cluster = clusterOf(key, count, 5);
        expect(cluster.slots).toHaveLength(clusterSizes(count).length);
        expect(cluster.slots[0]).toMatchObject({ dx: 0, dy: 0 });
        cluster.slots.forEach((slot, index) => {
          const half = slot.size / 2;
          expect(half - slot.dy).toBeLessThanOrEqual(cluster.up + 1e-9);
          expect(half + slot.dy).toBeLessThanOrEqual(cluster.down + 1e-9);
          expect(half + Math.abs(slot.dx)).toBeLessThanOrEqual(cluster.side + 1e-9);
          expect(half + Math.hypot(slot.dx, slot.dy)).toBeLessThanOrEqual(cluster.radius + 1e-9);
          // Faces touch, but each keeps at least two thirds of its width free of the others.
          for (const other of cluster.slots.slice(index + 1))
            expect(Math.hypot(other.dx - slot.dx, other.dy - slot.dy)).toBeGreaterThan(
              ((other.size + slot.size) / 2) * 0.66,
            );
        });
      }
  });
  it('has no more places than faces and is the same every time', () => {
    expect(clusterOf('istanbul', 230, 2).slots).toHaveLength(2);
    expect(clusterOf('istanbul', 230, 0)).toEqual({
      slots: [],
      radius: 0,
      up: 0,
      down: 0,
      side: 0,
    });
    expect(clusterOf('izmir', 60, 3)).toEqual(clusterOf('izmir', 60, 3));
  });
});
describe('spreadClusters', () => {
  const boxesAt = (width, height) => {
    const perDegree = 86.4 / countryScale(width, height, REGION);
    return TURKISH_CITIES.map(([key, lat, lon], index) => {
      const count = membersAt(index);
      const { up, down, side } = clusterOf(key, count, 5);
      const y = (Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * 180) / Math.PI;
      return {
        x: lon * perDegree,
        y: -y * perDegree,
        up,
        down,
        side,
        weight: count,
      };
    });
  };
  const overlap = (boxes, moves = boxes.map(() => ({ x: 0, y: 0 }))) => {
    let area = 0;
    boxes.forEach((a, i) => {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const b = boxes[j];
        const [ax, ay] = [a.x + moves[i].x, a.y + moves[i].y];
        const [bx, by] = [b.x + moves[j].x, b.y + moves[j].y];
        const w = Math.min(ax + a.side, bx + b.side) - Math.max(ax - a.side, bx - b.side);
        const h = Math.min(ay + a.down, by + b.down) - Math.max(ay - a.up, by - b.up);
        if (w > 0 && h > 0) area += w * h;
      }
    });
    return area;
  };
  it.each([
    [320, 568],
    [390, 844],
    [768, 1024],
    [1440, 900],
    [2560, 1440],
  ])('frees most of the overlap at %i px with moves of 46 px at most', (width, height) => {
    const boxes = boxesAt(width, height);
    const started = performance.now();
    const moves = spreadClusters(boxes);
    expect(performance.now() - started).toBeLessThan(1000);
    for (const { x, y } of moves) expect(Math.hypot(x, y)).toBeLessThanOrEqual(46 + 1e-6);
    expect(overlap(boxes, moves)).toBeLessThan(overlap(boxes) * 0.4);
    expect(spreadClusters(boxes)).toEqual(moves);
  });
  it('the big city moves less than the small one next to it', () => {
    const box = { y: 0, up: 28, down: 28, side: 40 };
    const [big, small] = spreadClusters([
      { ...box, x: 0, weight: 230 },
      { ...box, x: 30, weight: 4 },
    ]);
    expect(Math.hypot(big.x, big.y)).toBeLessThan(3);
    expect(Math.hypot(small.x, small.y)).toBeGreaterThan(10);
  });
  it('leaves cities with room alone, and an empty map empty', () => {
    const box = { y: 0, up: 28, down: 28, side: 40, weight: 9 };
    expect(spreadClusters([])).toEqual([]);
    expect(
      spreadClusters([
        { ...box, x: 0 },
        { ...box, x: 900 },
      ]),
    ).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ]);
  });
  it('gives usable moves for cities without people and for two on one point', () => {
    const box = { up: 18, down: 18, side: 18 };
    for (const weight of [0, 5]) {
      const moves = spreadClusters([
        { ...box, x: 10, y: 10, weight },
        { ...box, x: 10, y: 10, weight },
        { ...box, x: 24, y: 12, weight: 0 },
      ]);
      for (const { x, y } of moves) {
        expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
        expect(Math.hypot(x, y)).toBeLessThanOrEqual(46 + 1e-6);
      }
      expect(Math.hypot(moves[0].x - moves[1].x, moves[0].y - moves[1].y)).toBeGreaterThan(10);
    }
  });
});
describe('planSeats', () => {
  const smallestGap = (seats) => {
    let gap = Infinity;
    seats.forEach((seat, i) => {
      for (let j = i + 1; j < seats.length; j += 1) gap = Math.min(gap, distanceKm(seat, seats[j]));
    });
    return gap;
  };
  it('has a seat of its own for everybody, with the room it promises', () => {
    let last = 0;
    for (const count of [0, 1, 3, 20, 100, 230]) {
      const { seats, radiusKm } = planSeats(KONYA, count);
      expect(seats.length).toBeGreaterThanOrEqual(count);
      expect(smallestGap(seats)).toBeGreaterThanOrEqual(seatGap(count) - 0.01);
      expect(radiusKm).toBeGreaterThanOrEqual(last);
      expect(radiusKm).toBeLessThan(45);
      last = radiusKm;
    }
    expect(last).toBeGreaterThan(10);
  });
  it('seats a crowd in useful time', () => {
    const started = performance.now();
    const { seats, radiusKm } = planSeats(ISTANBUL, 900, { onLand: ({ lat }) => lat > 41 });
    expect(performance.now() - started).toBeLessThan(1000);
    expect(new Set(seats).size).toBeGreaterThanOrEqual(900);
    expect(Number.isFinite(radiusKm)).toBe(true);
  });
  it('keeps everybody out of the sea while the land has room', () => {
    const north = ({ lat }) => lat > ISTANBUL.lat;
    const { seats } = planSeats(ISTANBUL, 60, { onLand: north });
    expect(seats.every(north)).toBe(true);
    // A small island: the first seats are on it, the others still exist.
    const island = (place) => distanceKm(place, ISTANBUL) < 4;
    const all = planSeats(ISTANBUL, 60, { onLand: island }).seats;
    const dry = all.filter(island).length;
    expect(dry).toBeGreaterThan(2);
    expect(all.slice(0, dry).every(island)).toBe(true);
    expect(all.length).toBeGreaterThanOrEqual(60);
  });
  it('pulls the seats apart for a globe that stops early', () => {
    expect(seatStretch(40, 844)).toBe(1);
    const stretch = seatStretch(10, 844);
    expect(stretch).toBeGreaterThan(1.5);
    // The bars of a phone's browser come and go without moving anybody.
    expect(seatStretch(10, 846)).toBe(stretch);
    const near = planSeats(KONYA, 30);
    const far = planSeats(KONYA, 30, { stretch });
    expect(far.radiusKm / near.radiusKm).toBeCloseTo(stretch, 1);
  });
  it('crosses the date line and keeps clear of the poles', () => {
    for (const centre of [
      { lat: 51.9, lon: 179.98 },
      { lat: 88.99, lon: 0 },
    ])
      for (const { lat, lon } of planSeats(centre, 40).seats) {
        expect(Math.abs(lat)).toBeLessThanOrEqual(89);
        expect(Math.abs(lon)).toBeLessThanOrEqual(180);
      }
  });
  it('the spiral starts in the middle and goes outwards', () => {
    const spots = spiralSpots(KONYA, 50, 1.4);
    expect(distanceKm(KONYA, spots[0])).toBeLessThan(0.7);
    const far = spots.map((spot) => distanceKm(KONYA, spot));
    far.slice(1).forEach((km, index) => expect(km).toBeGreaterThan(far[index]));
  });
});
describe('assignSeats', () => {
  const keys = Array.from({ length: 230 }, (_, index) => `member-${index}`);
  it('gives everybody a seat of their own, whatever the order', () => {
    const seats = assignSeats(keys, 265);
    expect(seats.size).toBe(230);
    expect(new Set(seats.values()).size).toBe(230);
    for (const seat of seats.values()) {
      expect(seat).toBeGreaterThanOrEqual(0);
      expect(seat).toBeLessThan(265);
    }
    expect(assignSeats(keys, 265)).toEqual(seats);
  });
  it('fills a full house and leaves out only those without a seat', () => {
    expect(new Set(assignSeats(keys, 230).values()).size).toBe(230);
    expect(assignSeats(keys, 100).size).toBe(100);
    expect(assignSeats(keys, 0).size).toBe(0);
  });
  it('nobody else moves when somebody leaves or joins', () => {
    const before = assignSeats(keys, 265);
    const after = assignSeats([...keys.slice(1), 'new-member'], 265, before);
    for (const key of keys.slice(1)) expect(after.get(key)).toBe(before.get(key));
    expect(after.has(keys[0])).toBe(false);
    expect(new Set(after.values()).size).toBe(230);
  });
  it('ignores a kept seat that is gone or asked for twice', () => {
    const kept = new Map([
      ['a', 3],
      ['b', 3],
      ['c', 99],
    ]);
    const seats = assignSeats(['a', 'b', 'c'], 10, kept);
    expect(seats.get('a')).toBe(3);
    expect(seats.get('b')).not.toBe(3);
    expect(seats.get('c')).toBeLessThan(10);
    expect(new Set(seats.values()).size).toBe(3);
  });
});
describe('scales of the two views', () => {
  const screens = [
    [320, 568],
    [390, 844],
    [768, 1024],
    [1440, 900],
    [2560, 1440],
  ];
  it('a wide screen shows the whole region, a phone a part of it', () => {
    const wide = (index) => countryScale(screens[index][0], screens[index][1], REGION) * screens[index][0];
    expect(wide(0)).toBeGreaterThan(450);
    expect(wide(1)).toBeGreaterThan(550);
    expect(wide(2)).toBeGreaterThan(1200);
    expect(wide(3)).toBeGreaterThanOrEqual(1650 - 1e-6);
    expect(wide(4)).toBeGreaterThanOrEqual(1650 - 1e-6);
  });
  it('a tall screen stays close enough for the faces', () => {
    for (const [width, height] of [...screens, [820, 1180], [1024, 1366], [1080, 1920]])
      expect(zoomForScale(countryScale(width, height, REGION), height)).toBeGreaterThan(3.29);
  });
  it('the people of a city fit across the screen, never closer than a district', () => {
    for (const [width, height] of screens)
      for (const radiusKm of [0, 2, 8, 12, 17.5]) {
        const freeHeight = height * 0.62;
        const scale = cityScale(radiusKm, width, freeHeight);
        expect(scale).toBeGreaterThan(0.03);
        expect(scale).toBeLessThanOrEqual(0.16);
        if (scale < 0.16) expect((radiusKm * 2) / scale).toBeLessThanOrEqual(Math.max(240, width) + 1e-6);
      }
    expect(cityScale(17, 390, 520)).toBeGreaterThan(cityScale(9, 390, 520));
  });
  it('the country view keeps the region in the frame', () => {
    const edges = {
      edirne: [41.68, 26.56],
      canakkale: [40.15, 26.41],
      sinop: [42.03, 35.15],
      igdir: [39.92, 44.04],
      hakkari: [37.57, 43.74],
      hatay: [36.2, 36.16],
    };
    for (const [width, height] of screens) {
      const scale = countryScale(width, height, REGION);
      for (const focus of [null, ISTANBUL, ANKARA, { lat: 38.5, lon: 43.38 }]) {
        const centre = countryCentre(focus, { width: scale * width, height: scale * height }, REGION);
        expect(inRegion(centre, REGION)).toBe(true);
        const project = projector({ ...centre, zoom: zoomForScale(scale, height) }, { width, height }, 5);
        const inside = Object.values(edges).filter(([lat, lon]) => {
          const point = project(lat, lon);
          return point && point.x > 0 && point.x < width && point.y > 0 && point.y < height;
        });
        // A wide screen holds every corner of the country; a phone at least the city in focus.
        if (width >= 1440) expect(inside).toHaveLength(6);
        if (!focus) continue;
        const at = project(focus.lat, focus.lon);
        expect(at.x).toBeGreaterThan(18);
        expect(at.x).toBeLessThan(width - 18);
        expect(at.y).toBeGreaterThan(18);
        expect(at.y).toBeLessThan(height - 18);
      }
    }
  });
  it('leans to the city in focus, and goes abroad for a city abroad', () => {
    const scale = countryScale(390, 844, REGION);
    const phone = { width: scale * 390, height: scale * 844 };
    const west = countryCentre(ISTANBUL, phone, REGION);
    const east = countryCentre({ lat: 38.5, lon: 43.38 }, phone, REGION);
    expect(west.lon).toBeLessThan(east.lon);
    const berlin = { lat: 52.52, lon: 13.4 };
    expect(inRegion(berlin, REGION)).toBe(false);
    expect(countryCentre(berlin, phone, REGION)).toEqual(berlin);
  });
});
