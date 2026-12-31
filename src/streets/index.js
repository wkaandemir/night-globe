/**
 * Streets, shores and water of a city when the globe comes close. Optional: `createEarth` does not load it, and it uses
 * nothing but the public API. One small file per city (`public/geo/sehir/`, our own drawing), written by
 * `scripts/city-streets`. Where there is no file the globe stays as it is.
 */
import { areaTest } from '../people/land.js';
import { createCityDetail } from './citydetail.js';

/** Side of a cell of the water index in degrees. */
const WATER_CELL = 0.05;
/** Entries of the water index of one kind of area. The largest file has 28,000. */
const WATER_MOST = 200_000;
/** The near plane of the globe is at 0.01 and would cut the ground away above zoom 26: at most this share of the height. */
const NEAR_SHARE = 0.5;
const WARM_MAX_MS = 4000;
const DENSITIES = ['dense', 'simple'];

function checkDensity(value) {
  if (!DENSITIES.includes(value)) throw new TypeError(`density must be one of ${DENSITIES.join(', ')}: ${value}`);
}

const within = ([west, south, east, north], { lat, lon }) => lon >= west && lon <= east && lat >= south && lat <= north;

/**
 * @param {object} earth a globe of `createEarth` that is ready
 * @param {object} options
 * @param {string} options.url folder of the city files, with a slash at the end
 * @param {'dense' | 'simple'} [options.density] with side streets, or shores and main roads alone; `setDensity` changes it later
 * @param {(slug: string) => void} [options.onCity] a city file is there; `onLand` knows its water now
 * @param {(error: Error) => void} [options.onError] a file did not load; it is asked for again later
 */
export function createCityStreets(earth, { url, density = 'dense', onCity, onError = (e) => console.warn('[night-globe]', e) } = {}) {
  if (typeof url !== 'string' || !url.endsWith('/')) throw new TypeError(`url must be a folder that ends with /: ${url}`);
  checkDensity(density);
  const { scene, camera, renderer } = earth;
  const globe = scene.children.find((o) => o.isGroup && !o.matrixAutoUpdate);
  if (!globe || earth.config.geoScale !== 1) throw new RangeError('streets need a globe with geoScale 1');
  const win = renderer.domElement.ownerDocument.defaultView;
  const near = camera.near;
  /** Water of the loaded cities: {slug, outer, tests}. */
  const waters = [];
  let gone = false;

  const detail = createCityDetail({
    globe, win, url, onError, warm,
    frame: { c: { x: 0, y: 0, z: 1 }, k: 1 },
    getZoom: () => earth.getView().zoom,
    getCenter: () => earth.getView(),
    simple: density === 'simple',
    render: () => { if (!gone) earth.render(); },
    onCity({ slug, outer, areas }) {
      if (gone || waters.some((w) => w.slug === slug)) return;
      waters.push({ slug, outer, tests: [areas[1], areas[3]].map((kind) => areaTest(kind, WATER_CELL, WATER_MOST)) });
      onCity?.(slug);
    },
  });

  /** Compiles the shaders before the first picture with them, so that the globe does not stop for it. */
  async function warm(objects) {
    try {
      const waiting = new Set();
      for (const o of objects) renderer.compile(o, camera, scene).forEach((m) => waiting.add(m));
      const until = win.performance.now() + WARM_MAX_MS;
      while (waiting.size > 0 && !gone && win.performance.now() < until) {
        await new Promise((done) => { win.setTimeout(done, 16); });
        for (const m of waiting) if (renderer.properties.get(m).currentProgram?.isReady() !== false) waiting.delete(m);
      }
    } catch { /* the first picture compiles them */ }
  }

  function setNear(value) {
    if (camera.near === value) return;
    camera.near = value;
    camera.updateProjectionMatrix();
  }

  // three.js calls it at the start of every picture, before it looks at the camera and at what is visible.
  const before = scene.onBeforeRender;
  function onBeforeRender(...args) {
    before.apply(this, args);
    if (gone) return;
    setNear(Math.min(near, (camera.position.length() - 1) * NEAR_SHARE));
    detail.update();
  }
  scene.onBeforeRender = onBeforeRender;
  earth.render();

  return {
    /** Is there land at `{lat, lon}`? `undefined` where no loaded city file knows. */
    onLand(place) {
      const known = waters.filter((w) => within(w.outer, place));
      return known.length ? !known.some((w) => w.tests.some((wet) => wet(place.lat, place.lon))) : undefined;
    },
    /** @param {'dense' | 'simple'} value seen at once, nothing is loaded for it */
    setDensity(value) {
      checkDensity(value);
      detail.setSimple(value === 'simple');
    },
    /** `{index: cities in the list, cities: {slug: 'load' | 'ok' | 'fail'}}` */
    stats: detail.stats,
    /** Takes everything off the globe. Before `earth.dispose()`. */
    destroy() {
      if (gone) return;
      gone = true;
      if (scene.onBeforeRender === onBeforeRender) scene.onBeforeRender = before;
      detail.dispose();
      setNear(near);
      earth.render();
    },
  };
}
