/** The credit and the module that puts the streets on a globe, without a browser. */
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCredit, CREDIT_LEAST_MS, CREDIT_MS, CREDIT_URL } from '../src/streets/credit.js';
import { encodeCity, LINE_KINDS, SCALE } from '../scripts/city-streets/format.mjs';
import { packAreas, triangulateAll } from '../scripts/city-streets/mesh.mjs';
import { createCityStreets } from '../src/streets/index.js';

class FakeElement extends EventTarget {
  style = {};
  children = [];
  parentElement = null;
  constructor(ownerDocument) {
    super();
    this.ownerDocument = ownerDocument;
  }
  append(child) {
    child.parentElement = this;
    this.children.push(child);
  }
  remove() {
    const { parentElement } = this;
    if (parentElement) parentElement.children = parentElement.children.filter((one) => one !== this);
  }
}
/** A page with a globe's element and its canvas; each has its own document, so each may show the credit. */
function page() {
  const doc = { activeElement: null, createElement: () => new FakeElement(doc) };
  doc.defaultView = {
    performance: { now: () => Date.now() },
    setTimeout: (run, ms) => setTimeout(run, ms),
    clearTimeout: (id) => clearTimeout(id),
    requestAnimationFrame: (run) => setTimeout(run, 16),
    cancelAnimationFrame: (id) => clearTimeout(id),
    matchMedia: () => ({ matches: false }),
    innerWidth: 1280,
    innerHeight: 800,
  };
  const host = new FakeElement(doc);
  const surface = new FakeElement(doc);
  host.append(surface);
  return { doc, host, surface, credits: () => host.children.filter(({ className }) => className === 'ng-credit') };
}
const pointer = (type, pointerType = 'mouse') => Object.assign(new Event(type), { pointerType });

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('createCredit', () => {
  it('names OpenStreetMap with a link, and goes by itself', () => {
    const { host, surface, credits } = page();
    createCredit(host, surface).show();
    const [link] = credits();
    expect([link.textContent, link.href, link.rel]).toEqual(['© OpenStreetMap', CREDIT_URL, 'noopener']);
    vi.advanceTimersByTime(CREDIT_MS - 1);
    expect(credits()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(credits()).toHaveLength(0);
  });
  it('comes once per page, also for another globe', () => {
    const { host, surface, credits } = page();
    const credit = createCredit(host, surface);
    credit.show();
    credit.show();
    expect(credits()).toHaveLength(1);
    vi.advanceTimersByTime(CREDIT_MS);
    credit.show();
    createCredit(host, surface).show();
    expect(credits()).toHaveLength(0);
  });
  it.each(['pointerdown', 'wheel'])('goes on %s, but can be read first', (type) => {
    const { host, surface, credits } = page();
    createCredit(host, surface).show();
    vi.advanceTimersByTime(200);
    surface.dispatchEvent(new Event(type));
    vi.advanceTimersByTime(CREDIT_LEAST_MS - 201);
    expect(credits()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(credits()).toHaveLength(0);
  });
  it('stays while the mouse is over it or it has the focus', () => {
    const { doc, host, surface, credits } = page();
    createCredit(host, surface).show();
    const [link] = credits();
    link.dispatchEvent(pointer('pointerenter'));
    vi.advanceTimersByTime(CREDIT_MS * 2);
    expect(credits()).toHaveLength(1);
    doc.activeElement = link;
    link.dispatchEvent(pointer('pointerleave'));
    vi.advanceTimersByTime(CREDIT_LEAST_MS);
    expect(credits()).toHaveLength(1);
    doc.activeElement = null;
    link.dispatchEvent(new Event('blur'));
    vi.advanceTimersByTime(CREDIT_LEAST_MS);
    expect(credits()).toHaveLength(0);
  });
  it('leaves nothing behind', () => {
    const { host, surface, credits } = page();
    const credit = createCredit(host, surface);
    credit.show();
    credit.destroy();
    expect(credits()).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });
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

  it('asks for nothing from far, brings the city and the credit from near, and takes all of it back', async () => {
    const here = page();
    const earth = earthOn(here);
    const before = earth.scene.onBeforeRender;
    const cities = [];
    const streets = createCityStreets(earth, { url: URL_OF_CITIES, onCity: (slug) => cities.push(slug) });
    await wait();
    expect(asked()).toEqual([]);

    earth.look({ zoom: 8 });
    await wait();
    expect(asked()).toEqual(['index.json', 'istanbul.bin'].map((name) => URL_OF_CITIES + name));
    expect(cities).toEqual(['istanbul']);
    expect(streets.stats()).toEqual({ index: 48, cities: { istanbul: 'ok' } });
    expect(earth.globe.children).toHaveLength(2); // areas, lines
    expect(here.credits()).toHaveLength(0); // the streets are not to be seen yet

    earth.look({ zoom: 24 });
    expect(here.credits()).toHaveLength(1);
    expect(earth.camera.near).toBeLessThan(NEAR);
    expect(earth.camera.near).toBeLessThan(earth.camera.position.z - 1);

    // The last picture is one without the streets.
    const drawn = vi.spyOn(earth, 'render').mockImplementation(() => expect(earth.globe.children).toHaveLength(0));
    streets.destroy();
    streets.destroy();
    expect(drawn).toHaveBeenCalledTimes(1);
    expect(earth.globe.children).toHaveLength(0);
    expect(here.credits()).toHaveLength(0);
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
    expect(streets.onLand({ lat: 39.75, lon: 37.02 })).toBeUndefined(); // Sivas has no file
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

  it('shows no credit away from the city, nor when the page has its own', async () => {
    const here = page();
    const earth = earthOn(here);
    const streets = createCityStreets(earth, { url: URL_OF_CITIES });
    earth.look({ zoom: 12 });
    earth.look({ lat: 39.75, lon: 37.02 }); // Sivas has no file
    await wait();
    expect(here.credits()).toHaveLength(0);
    streets.destroy();

    const own = createCityStreets(earth, { url: URL_OF_CITIES, credit: false });
    earth.look({ lat: 41.01, lon: 28.98 });
    await wait();
    earth.render();
    expect(own.stats().cities).toEqual({ istanbul: 'ok' });
    expect(here.credits()).toHaveLength(0);
    own.destroy();
  });

  it('gives up quickly on a file whose water covers a continent, and the globe goes on', async () => {
    const side = 30 * SCALE;
    const water = packAreas(triangulateAll([[[0, 0], [0, side], [side, side], [side, 0]]]).parts);
    const none = packAreas([]);
    const bytes = encodeCity(LINE_KINDS.map(() => []), [none, water, none, none], []);
    fetch.mockImplementation(async (url) => new Response(url.endsWith('.json') ? read('index.json') : bytes));
    const here = page();
    const earth = earthOn(here);
    const errors = [];
    const streets = createCityStreets(earth, { url: URL_OF_CITIES, onError: ({ message }) => errors.push(message) });
    earth.look({ zoom: 12 });
    await wait();
    expect(errors[0]).toContain('too large');
    expect(streets.stats().cities).toEqual({ istanbul: 'fail' });
    expect(streets.onLand({ lat: 41.0369, lon: 28.985 })).toBeUndefined();
    expect(earth.globe.children).toHaveLength(0);
    expect(here.credits()).toHaveLength(0);
    earth.render();
    streets.destroy();
  });

  it('tells about a file that is not there, and shows no credit', async () => {
    fetch.mockImplementation(async (url) =>
      url.endsWith('.json') ? new Response(read('index.json')) : new Response('', { status: 404 }));
    const here = page();
    const earth = earthOn(here);
    const errors = [];
    const streets = createCityStreets(earth, { url: URL_OF_CITIES, onError: ({ message }) => errors.push(message) });
    earth.look({ zoom: 12 });
    await wait();
    expect(errors[0]).toContain('istanbul.bin HTTP 404');
    expect(streets.stats().cities).toEqual({ istanbul: 'fail' });
    expect(here.credits()).toHaveLength(0);
    streets.destroy();
  });
});
