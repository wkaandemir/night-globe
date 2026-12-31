/** The module that puts the streets on a globe, without a browser. */
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeCity, LINE_KINDS, SCALE } from '../scripts/city-streets/format.mjs';
import { packAreas, triangulateAll } from '../scripts/city-streets/mesh.mjs';
import { createCityStreets } from '../src/streets/index.js';

/** The canvas of a globe in a page. */
function page() {
  const defaultView = {
    performance: { now: () => Date.now() },
    setTimeout: (run, ms) => setTimeout(run, ms),
    clearTimeout: (id) => clearTimeout(id),
    requestAnimationFrame: (run) => setTimeout(run, 16),
    cancelAnimationFrame: (id) => clearTimeout(id),
    matchMedia: () => ({ matches: false }),
    innerWidth: 1280,
    innerHeight: 800,
  };
  return { surface: { ownerDocument: { defaultView } } };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const URL_OF_CITIES = '/geo/sehir/v1/';
const NEAR = 0.01;
const read = (name) => readFileSync(new URL(`../public/geo/sehir/v1/${name}`, import.meta.url));

/** What the module uses of `createEarth`; `picture` draws one frame. */
function earthOn({ surface }, geoScale = 1) {
  const scene = new THREE.Scene();
  const globe = new THREE.Group();
  globe.matrixAutoUpdate = false;
  scene.add(globe);
  const camera = new THREE.PerspectiveCamera(35, 1.6, NEAR, 100);
  let view = { lat: 41.01, lon: 28.98, zoom: 5 };
  const earth = {
    scene, camera, globe,
    config: { geoScale },
    renderer: { domElement: surface, compile: () => new Set() },
    getView: () => ({ ...view }),
    render: () => scene.onBeforeRender(),
    look(next) {
      view = { ...view, ...next };
      camera.position.set(0, 0, 1 + 3.5 / view.zoom ** 2);
      earth.render();
    },
  };
  return earth;
}
/** Until the files are read and the city has appeared. */
async function wait(ms = 3000) {
  for (let i = 0; i < ms / 50; i += 1) await vi.advanceTimersByTimeAsync(50);
}

describe('createCityStreets', () => {
  const asked = () => fetch.mock.calls.map(([url]) => url);
  beforeEach(() =>
    vi.stubGlobal('fetch', vi.fn(async (url) => new Response(read(url.slice(URL_OF_CITIES.length))))),
  );

  it('refuses a folder without a slash and a globe with another scale', () => {
    const here = page();
    expect(() => createCityStreets(earthOn(here), { url: '/geo' })).toThrow(TypeError);
    expect(() => createCityStreets(earthOn(here))).toThrow(TypeError);
    expect(() => createCityStreets(earthOn(here, 0.8), { url: URL_OF_CITIES })).toThrow(RangeError);
  });

  it('asks for nothing from far, brings the city from near, and takes all of it back', async () => {
    const earth = earthOn(page());
    const before = earth.scene.onBeforeRender;
    const cities = [];
    const streets = createCityStreets(earth, { url: URL_OF_CITIES, onCity: (slug) => cities.push(slug) });
    await wait();
    expect(asked()).toEqual([]);

    earth.look({ zoom: 8 });
    await wait();
    expect(asked()).toEqual(['index.json', 'istanbul.bin'].map((name) => URL_OF_CITIES + name));
    expect(cities).toEqual(['istanbul']);
    expect(streets.stats()).toEqual({ index: JSON.parse(read('index.json')).cities.length, cities: { istanbul: 'ok' } });
    expect(earth.globe.children).toHaveLength(2); // areas, lines

    earth.look({ zoom: 24 });
    expect(earth.camera.near).toBeLessThan(NEAR);
    expect(earth.camera.near).toBeLessThan(earth.camera.position.z - 1);

    // The last picture is one without the streets.
    const drawn = vi.spyOn(earth, 'render').mockImplementation(() => expect(earth.globe.children).toHaveLength(0));
    streets.destroy();
    streets.destroy();
    expect(drawn).toHaveBeenCalledTimes(1);
    expect(earth.globe.children).toHaveLength(0);
    expect(earth.camera.near).toBe(NEAR);
    expect(earth.scene.onBeforeRender).toBe(before);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('knows the water of a loaded city, and says so where it knows nothing', async () => {
    const earth = earthOn(page());
    const streets = createCityStreets(earth, { url: URL_OF_CITIES });
    const taksim = { lat: 41.0369, lon: 28.985 };
    expect(streets.onLand(taksim)).toBeUndefined();
    earth.look({ zoom: 12 });
    await wait();
    expect(streets.onLand(taksim)).toBe(true);
    expect(streets.onLand({ lat: 41.0455, lon: 29.0285 })).toBe(false); // Bosphorus
    expect(streets.onLand({ lat: 43.3, lon: 34 })).toBeUndefined(); // the Black Sea has no file
    streets.destroy();
  });

  it('draws Konya as well, and hides the city that is far away', async () => {
    const earth = earthOn(page());
    const streets = createCityStreets(earth, { url: URL_OF_CITIES });
    earth.look({ zoom: 12 });
    await wait();
    earth.look({ lat: 37.87, lon: 32.49 });
    await wait();
    expect(streets.stats().cities).toEqual({ istanbul: 'ok', konya: 'ok' });
    earth.render();
    expect(earth.globe.children.map(({ visible }) => visible)).toEqual([true, true, true, true]);
    earth.look({ lat: 37.87, lon: 50 });
    expect(earth.globe.children.map(({ visible }) => visible)).toEqual([false, false, false, false]);
    streets.destroy();
    expect(earth.globe.children).toHaveLength(0);
  });

  it('leaves the side streets out when asked, before and after the city is there, without another request', async () => {
    const earth = earthOn(page());
    expect(() => createCityStreets(earth, { url: URL_OF_CITIES, density: 'full' })).toThrow(TypeError);
    const drawn = () => {
      const { geometry } = earth.globe.children[1];
      return Math.min(geometry.index.count, geometry.drawRange.count);
    };
    const streets = createCityStreets(earth, { url: URL_OF_CITIES, density: 'simple' });
    earth.look({ zoom: 12 });
    await wait();
    const { index, attributes } = earth.globe.children[1].geometry;
    const kindOf = (i) => attributes.aLine.getY(index.getX(i));
    const simple = drawn();
    expect(kindOf(simple - 1)).toBeLessThanOrEqual(3);
    expect(kindOf(simple)).toBeGreaterThan(3);
    const requests = asked().length;
    streets.setDensity('dense');
    expect(drawn()).toBe(index.count);
    streets.setDensity('simple');
    expect(drawn()).toBe(simple);
    expect(() => streets.setDensity('')).toThrow(TypeError);
    expect(asked()).toHaveLength(requests);
    streets.destroy();
    streets.setDensity('dense'); // nothing happens any more
    expect(earth.globe.children).toHaveLength(0);
  });

  it('gives up quickly on a file whose water covers a continent, and the globe goes on', async () => {
    const side = 30 * SCALE;
    const water = packAreas(triangulateAll([[[0, 0], [0, side], [side, side], [side, 0]]]).parts);
    const none = packAreas([]);
    const bytes = encodeCity(LINE_KINDS.map(() => []), [none, water, none, none], []);
    fetch.mockImplementation(async (url) => new Response(url.endsWith('.json') ? read('index.json') : bytes));
    const earth = earthOn(page());
    const errors = [];
    const streets = createCityStreets(earth, { url: URL_OF_CITIES, onError: ({ message }) => errors.push(message) });
    earth.look({ zoom: 12 });
    await wait();
    expect(errors[0]).toContain('too large');
    expect(streets.stats().cities).toEqual({ istanbul: 'fail' });
    expect(streets.onLand({ lat: 41.0369, lon: 28.985 })).toBeUndefined();
    expect(earth.globe.children).toHaveLength(0);
    earth.render();
    streets.destroy();
  });

  it('tells about a file that is not there', async () => {
    fetch.mockImplementation(async (url) =>
      url.endsWith('.json') ? new Response(read('index.json')) : new Response('', { status: 404 }));
    const earth = earthOn(page());
    const errors = [];
    const streets = createCityStreets(earth, { url: URL_OF_CITIES, onError: ({ message }) => errors.push(message) });
    earth.look({ zoom: 12 });
    await wait();
    expect(errors[0]).toContain('istanbul.bin HTTP 404');
    expect(streets.stats().cities).toEqual({ istanbul: 'fail' });
    streets.destroy();
  });
});
