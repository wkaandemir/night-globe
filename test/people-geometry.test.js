import { describe, expect, it } from 'vitest';
import {
  EARTH_KM,
  cameraDistance,
  distanceKm,
  easeInOut,
  kmPerPx,
  placeAt,
  planFlight,
  projector,
  viewWithOffset,
  zoomForScale,
} from '../src/people/geometry.js';
const TILT = 5;
const FOV = 30;
const HALF = Math.tan((FOV / 2) * (Math.PI / 180));
const PHONE = { width: 390, height: 844 };
const WIDE = { width: 1440, height: 900 };
const ISTANBUL = { lat: 41.0082, lon: 28.9784 };
const ANKARA = { lat: 39.9334, lon: 32.8597 };
const NEW_YORK = { lat: 40.7128, lon: -74.006 };
const TOKYO = { lat: 35.6762, lon: 139.6503 };
const LOS_ANGELES = { lat: 34.0522, lon: -118.2437 };
const libraryMath = async () => await import('../src/math.js');
const libraryNavigation = async () => await import('../src/navigation.js');
/** Degrees between two longitudes, the short way round. */
const turn = (a, b) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);
describe('scale of the map', () => {
  it('puts the camera where the library puts it', async () => {
    const { cameraDistanceForZoom } = await libraryMath();
    for (const zoom of [0.5, 0.9, 1.3, 3.8, 13, 20, 90])
      expect(cameraDistance(zoom)).toBeCloseTo(cameraDistanceForZoom(zoom, FOV), 10);
  });
  it('zoomForScale undoes kmPerPx', () => {
    for (const height of [568, 844, 1440])
      for (const zoom of [0.55, 1, 3.8, 13, 21, 90])
        expect(zoomForScale(kmPerPx(zoom, height), height) / zoom).toBeCloseTo(1, 7);
  });
  it('kmPerPx is what one px on the screen really covers', () => {
    for (const zoom of [3.8, 13, 20]) {
      const project = projector({ ...ISTANBUL, zoom }, PHONE, 0);
      const north = { lat: ISTANBUL.lat + 0.01, lon: ISTANBUL.lon };
      const px = PHONE.height / 2 - project(north.lat, north.lon).y;
      expect(distanceKm(ISTANBUL, north) / px / kmPerPx(zoom, PHONE.height)).toBeCloseTo(1, 3);
    }
  });
});
describe('distanceKm', () => {
  it('measures known distances', () => {
    expect(distanceKm(ISTANBUL, ISTANBUL)).toBe(0);
    expect(distanceKm({ lat: 0, lon: 0 }, { lat: 0, lon: 90 })).toBeCloseTo((EARTH_KM * Math.PI) / 2, 6);
    expect(distanceKm(ISTANBUL, ANKARA)).toBeGreaterThan(345);
    expect(distanceKm(ISTANBUL, ANKARA)).toBeLessThan(355);
    expect(distanceKm(ANKARA, ISTANBUL)).toBeCloseTo(distanceKm(ISTANBUL, ANKARA), 9);
  });
  it('goes the short way over the 180th meridian', () => {
    expect(distanceKm({ lat: 0, lon: 179.5 }, { lat: 0, lon: -179.5 })).toBeCloseTo(
      distanceKm({ lat: 0, lon: 0 }, { lat: 0, lon: 1 }),
      6,
    );
  });
});
describe('projector', () => {
  const views = [
    { lat: 39.15, lon: 30.55, zoom: 3.8 },
    { ...ISTANBUL, zoom: 20 },
    { ...NEW_YORK, zoom: 9 },
    { lat: -33.87, lon: 151.21, zoom: 13 },
    { lat: 10, lon: 179.7, zoom: 5 },
    { lat: 20, lon: 10, zoom: 0.7 },
  ];
  const offsets = [
    [0, 0],
    [0.05, -0.08],
    [-1.5, 2],
    [6, -7],
    [-20, 35],
    [0, 130],
  ];
  it('the library picks the same place under the projected point', async () => {
    const { centerRotation } = await libraryMath();
    const { pickLatLon } = await libraryNavigation();
    let checked = 0;
    for (const view of views) {
      const project = projector(view, WIDE, TILT);
      const rotation = centerRotation(view.lat, view.lon, TILT);
      for (const [dLat, dLon] of offsets) {
        const point = project(view.lat + dLat, view.lon + dLon);
        if (!point) continue;
        const x = ((point.x / WIDE.width) * 2 - 1) * HALF * (WIDE.width / WIDE.height);
        const y = (1 - (point.y / WIDE.height) * 2) * HALF;
        const length = Math.hypot(x, y, 1);
        const found = pickLatLon(
          { x: 0, y: 0, z: cameraDistance(view.zoom) },
          { x: x / length, y: y / length, z: -1 / length },
          rotation,
        );
        expect(found).not.toBeNull();
        expect(found.lat).toBeCloseTo(view.lat + dLat, 5);
        expect(turn(found.lon, view.lon + dLon)).toBeLessThan(1e-5);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(20);
  });
  it('puts the view in the middle and the far side nowhere', () => {
    const project = projector({ ...ISTANBUL, zoom: 3.8 }, PHONE, TILT);
    const middle = project(ISTANBUL.lat, ISTANBUL.lon);
    expect(middle.x).toBeCloseTo(195, 9);
    expect(middle.y).toBeCloseTo(422, 9);
    expect(project(-ISTANBUL.lat, ISTANBUL.lon - 180)).toBeNull();
    expect(project(NEW_YORK.lat, NEW_YORK.lon)).toBeNull();
  });
});
describe('placeAt', () => {
  const views = [
    { lat: 39.15, lon: 30.55, zoom: 3.8 },
    { ...ISTANBUL, zoom: 20 },
    { ...ISTANBUL, zoom: 0.7 },
    { lat: -33.87, lon: 151.21, zoom: 13 },
    { lat: 70, lon: 179.9, zoom: 4 },
    { lat: 10, lon: -179.9, zoom: 1.5 },
  ];
  const corners = (size) => [
    [size.width / 2, size.height / 2],
    [0, 0],
    [size.width, 0],
    [0, size.height],
    [size.width, size.height],
    [size.width * 0.3, size.height * 0.8],
  ];
  it('undoes the projector, from the screen and from the ground', () => {
    let hits = 0;
    for (const view of views)
      for (const size of [PHONE, WIDE]) {
        const project = projector(view, size, TILT);
        for (const [x, y] of corners(size)) {
          const place = placeAt(view, size, TILT, x, y);
          if (!place) continue;
          expect(place.lon).toBeGreaterThanOrEqual(-180);
          expect(place.lon).toBeLessThan(180);
          const back = project(place.lat, place.lon);
          expect(back.x).toBeCloseTo(x, 3);
          expect(back.y).toBeCloseTo(y, 3);
          hits += 1;
        }
        const point = project(view.lat + 0.3, view.lon - 0.4);
        const place = placeAt(view, size, TILT, point.x, point.y);
        expect(place.lat).toBeCloseTo(view.lat + 0.3, 6);
        expect(turn(place.lon, view.lon - 0.4)).toBeLessThan(1e-6);
      }
    expect(hits).toBeGreaterThan(40);
  });
  it('is null beside the globe', () => {
    const view = { ...ISTANBUL, zoom: 0.7 };
    for (const [x, y] of corners(WIDE).slice(1, 5)) expect(placeAt(view, WIDE, TILT, x, y)).toBeNull();
    expect(placeAt(view, WIDE, TILT, WIDE.width / 2, WIDE.height / 2)).not.toBeNull();
  });
});
describe('viewWithOffset', () => {
  const miss = (place, zoom, size, dx, dy) => {
    const view = viewWithOffset(place, zoom, size.height, TILT, dx, dy);
    const point = projector(view, size, TILT)(place.lat, place.lon);
    return Math.hypot(point.x - size.width / 2 - dx, point.y - size.height / 2 - dy);
  };
  it('shows the place that many px away from the middle in a city', () => {
    for (const size of [PHONE, WIDE])
      for (const zoom of [13, 17, 20, 40])
        for (const [dx, dy] of [
          [0, 0],
          [0, -210],
          [0, 180],
          [120, 60],
          [-180, 0],
        ])
          expect(miss(ISTANBUL, zoom, size, dx, dy)).toBeLessThanOrEqual(1);
  });
  it('stays exact for an upward move over the whole country', () => {
    for (const dy of [-200, -90, 120]) expect(miss(ANKARA, 3.8, PHONE, 0, dy)).toBeLessThanOrEqual(1);
  });
  it("is the same step as the library's own drag", async () => {
    const { panView } = await libraryNavigation();
    const zoom = 17;
    const degrees = (kmPerPx(zoom, PHONE.height) / EARTH_KM) * (180 / Math.PI);
    for (const [dx, dy] of [
      [40, -25],
      [-200, 160],
    ]) {
      const mine = viewWithOffset(ISTANBUL, zoom, PHONE.height, TILT, dx, dy);
      const theirs = panView({ ...ISTANBUL, zoom }, dx, dy, degrees, TILT);
      expect(mine.lat).toBeCloseTo(theirs.lat, 9);
      expect(mine.lon).toBeCloseTo(theirs.lon, 9);
      expect(mine.zoom).toBe(zoom);
    }
  });
});
describe('planFlight', () => {
  const flights = [
    ['world to city', { lat: 25, lon: 20, zoom: 0.7 }, { ...ISTANBUL, zoom: 20 }],
    ['city to world', { ...ISTANBUL, zoom: 90 }, { lat: 25, lon: 20, zoom: 0.55 }],
    ['city to city', { ...ISTANBUL, zoom: 20 }, { ...ANKARA, zoom: 17 }],
    ['over the ocean', { ...ISTANBUL, zoom: 20 }, { ...NEW_YORK, zoom: 16 }],
    ['over the 180th meridian', { ...TOKYO, zoom: 12 }, { ...LOS_ANGELES, zoom: 12 }],
    ['same view', { ...ISTANBUL, zoom: 20 }, { ...ISTANBUL, zoom: 20 }],
    ['zoom in only', { ...ISTANBUL, zoom: 4 }, { ...ISTANBUL, zoom: 20 }],
    ['zoom out only', { ...ISTANBUL, zoom: 20 }, { ...ISTANBUL, zoom: 4 }],
    [
      'a few metres',
      { ...ISTANBUL, zoom: 20 },
      { lat: ISTANBUL.lat + 1e-5, lon: ISTANBUL.lon - 1e-5, zoom: 20 },
    ],
    [
      'a few metres and far out',
      { ...ISTANBUL, zoom: 60 },
      { lat: ISTANBUL.lat + 1e-5, lon: ISTANBUL.lon, zoom: 1 },
    ],
  ];
  it.each(flights)('%s: exact ends, no jump at them, only usable views', (_name, from, to) => {
    for (const size of [PHONE, WIDE]) {
      const flight = planFlight(from, to, size);
      expect(Number.isFinite(flight.length)).toBe(true);
      expect(flight.length).toBeGreaterThanOrEqual(0);
      expect(flight.at(0)).toEqual(from);
      expect(flight.at(1)).toEqual(to);
      expect(flight.at(-0.2)).toEqual(from);
      expect(flight.at(1.4)).toEqual(to);
      for (const [t, end] of [
        [1e-9, from],
        [1 - 1e-9, to],
      ]) {
        const view = flight.at(t);
        expect(view.lat).toBeCloseTo(end.lat, 4);
        expect(turn(view.lon, end.lon)).toBeLessThan(1e-4);
        expect(view.zoom / end.zoom).toBeCloseTo(1, 3);
      }
      for (let i = 0; i <= 200; i += 1) {
        const { lat, lon, zoom } = flight.at(i / 200);
        expect(Number.isFinite(lat) && Number.isFinite(lon)).toBe(true);
        expect(lat).toBeGreaterThanOrEqual(Math.min(from.lat, to.lat) - 1e-6);
        expect(lat).toBeLessThanOrEqual(Math.max(from.lat, to.lat) + 1e-6);
        expect(zoom).toBeGreaterThan(0.4);
        expect(zoom).toBeLessThanOrEqual(Math.max(from.zoom, to.zoom) * 1.001);
      }
    }
  });
  const lowest = (from, to) => {
    const flight = planFlight(from, to, PHONE);
    return Math.min(...Array.from({ length: 101 }, (_, i) => flight.at(i / 100).zoom));
  };
  it('rises first for a far target, and the higher the farther', () => {
    const near = lowest({ ...ISTANBUL, zoom: 20 }, { lat: 41.02, lon: 29.02, zoom: 20 });
    const ankara = lowest({ ...ISTANBUL, zoom: 20 }, { ...ANKARA, zoom: 20 });
    const america = lowest({ ...ISTANBUL, zoom: 20 }, { ...NEW_YORK, zoom: 20 });
    expect(near).toBeGreaterThan(15);
    expect(ankara).toBeLessThan(10);
    expect(america).toBeLessThan(1.5);
    expect(america).toBeLessThan(ankara);
  });
  it('only zooms when the place stays', () => {
    const flight = planFlight({ ...ISTANBUL, zoom: 4 }, { ...ISTANBUL, zoom: 20 }, PHONE);
    let last = 0;
    for (let i = 0; i <= 50; i += 1) {
      const view = flight.at(i / 50);
      expect(view.lat).toBeCloseTo(ISTANBUL.lat, 9);
      expect(view.lon).toBeCloseTo(ISTANBUL.lon, 9);
      expect(view.zoom).toBeGreaterThan(last);
      last = view.zoom;
    }
  });
  it('takes the short way over the 180th meridian', () => {
    const flight = planFlight({ ...TOKYO, zoom: 12 }, { ...LOS_ANGELES, zoom: 12 }, WIDE);
    let travelled = 0;
    let last = TOKYO.lon;
    for (let i = 1; i <= 100; i += 1) {
      const { lon } = flight.at(i / 100);
      travelled += turn(lon, last);
      last = lon;
      // Never over Europe.
      expect(turn(lon, 10)).toBeGreaterThan(100);
    }
    expect(travelled).toBeCloseTo(turn(TOKYO.lon, LOS_ANGELES.lon), 3);
  });
  it('a longer way takes a longer path', () => {
    const from = { ...ISTANBUL, zoom: 20 };
    const short = planFlight(from, { ...ANKARA, zoom: 20 }, PHONE).length;
    const long = planFlight(from, { ...NEW_YORK, zoom: 20 }, PHONE).length;
    expect(short).toBeGreaterThan(0);
    expect(long).toBeGreaterThan(short);
  });
});
describe('easeInOut', () => {
  it('runs from 0 to 1 without going back', () => {
    expect(easeInOut(-1)).toBe(0);
    expect(easeInOut(0)).toBe(0);
    expect(easeInOut(0.5)).toBe(0.5);
    expect(easeInOut(1)).toBe(1);
    expect(easeInOut(2)).toBe(1);
    for (let i = 1; i <= 100; i += 1) expect(easeInOut(i / 100)).toBeGreaterThan(easeInOut((i - 1) / 100));
  });
});
