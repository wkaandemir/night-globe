import { createMap } from '../src/people/map.js';
import { clamp, projector } from '../src/people/geometry.js';
import { clusterSizes } from '../src/people/layout.js';
/** The region of the middle level in these tests. */
export const REGION = { south: 35.8, north: 42.2, west: 25.6, east: 45 };
/** Forty cities of Türkiye and twenty abroad: key, latitude, longitude; the largest first. */
export const PLACES = [
  ['istanbul', 41.01, 28.98],
  ['ankara', 39.93, 32.86],
  ['izmir', 38.42, 27.14],
  ['bursa', 40.19, 29.06],
  ['antalya', 36.9, 30.71],
  ['kocaeli', 40.77, 29.92],
  ['konya', 37.87, 32.49],
  ['adana', 37.0, 35.32],
  ['eskisehir', 39.78, 30.52],
  ['gaziantep', 37.07, 37.38],
  ['mersin', 36.81, 34.64],
  ['kayseri', 38.73, 35.48],
  ['samsun', 41.29, 36.33],
  ['trabzon', 41.0, 39.72],
  ['sakarya', 40.76, 30.4],
  ['mugla', 37.22, 28.36],
  ['balikesir', 39.65, 27.88],
  ['denizli', 37.77, 29.09],
  ['aydin', 37.85, 27.85],
  ['tekirdag', 40.98, 27.51],
  ['manisa', 38.61, 27.43],
  ['diyarbakir', 37.91, 40.24],
  ['hatay', 36.2, 36.16],
  ['sanliurfa', 37.16, 38.79],
  ['malatya', 38.35, 38.31],
  ['erzurum', 39.9, 41.27],
  ['van', 38.5, 43.38],
  ['kahramanmaras', 37.58, 36.93],
  ['yalova', 40.65, 29.27],
  ['duzce', 40.84, 31.16],
  ['bolu', 40.74, 31.61],
  ['canakkale', 40.15, 26.41],
  ['edirne', 41.68, 26.56],
  ['kirklareli', 41.73, 27.22],
  ['kutahya', 39.42, 29.98],
  ['usak', 38.68, 29.41],
  ['afyonkarahisar', 38.76, 30.54],
  ['isparta', 37.76, 30.56],
  ['zonguldak', 41.45, 31.79],
  ['ordu', 40.98, 37.88],
  ['berlin', 52.52, 13.4],
  ['london', 51.51, -0.13],
  ['amsterdam', 52.37, 4.9],
  ['paris', 48.86, 2.35],
  ['new-york', 40.71, -74.01],
  ['tokyo', 35.68, 139.65],
  ['munich', 48.14, 11.58],
  ['vienna', 48.21, 16.37],
  ['baku', 40.41, 49.87],
  ['dubai', 25.2, 55.27],
  ['toronto', 43.65, -79.38],
  ['madrid', 40.42, -3.7],
  ['rome', 41.9, 12.5],
  ['boston', 42.36, -71.06],
  ['chicago', 41.88, -87.63],
  ['cologne', 50.94, 6.96],
  ['hamburg', 53.55, 9.99],
  ['brussels', 50.85, 4.35],
  ['dublin', 53.35, -6.26],
  ['zurich', 47.38, 8.54],
];
/** Members of the city at `index` of `PLACES`: 230 in the first, fewer down the list. */
export const membersAt = (index) => (index === 0 ? 230 : Math.max(1, Math.round(100 / (index + 0.5))));
const face = (key, index) => ({
  name: `${key} ${index}`,
  initials: key.slice(0, 1).toUpperCase(),
  photo: index % 2 ? null : `/photo/${key}-${index}.webp`,
});
/** A city names its first faces; the same people come first in `peopleOf`. */
export function citiesOf(places = PLACES) {
  return places.map(([key, lat, lon], index) => {
    const count = membersAt(index);
    const faces = Math.min(count, clusterSizes(count).length);
    return {
      key,
      name: key,
      lat,
      lon,
      count,
      says: null,
      faces: Array.from({ length: faces }, (_, i) => face(key, i)),
    };
  });
}
/** The world view of these tests. */
export const HOME = { lat: 30, lon: 32, zoom: 1.1 };
/** Made-up members of a city; every ninth has something to say. */
export function peopleOf(key, count, extra = []) {
  return Array.from({ length: count }, (_, index) => ({
    id: `${key}-${index}`,
    ...face(key, index),
    open: index % 9 === 4,
    ...extra[index],
  }));
}
/** Only what the engine, the painter and the balloons touch of an element. */
class FakeElement {
  ownerDocument;
  style = {};
  width = 0;
  height = 0;
  clientWidth = 0;
  clientHeight = 0;
  children = [];
  parent = null;
  listeners = new Map();
  pen = new FakePen();
  constructor(ownerDocument) {
    this.ownerDocument = ownerDocument;
  }
  setAttribute() {}
  getContext() {
    return this.pen;
  }
  append(child) {
    child.parent = this;
    this.children.push(child);
  }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter((one) => one !== this);
  }
  getBoundingClientRect() {
    return {
      left: 0,
      top: 0,
      width: this.clientWidth,
      height: this.clientHeight,
    };
  }
  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)?.add(listener);
  }
  removeEventListener(type, listener) {
    this.listeners.get(type)?.delete(listener);
  }
  emit(type, event = {}) {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener({ type, target: this, ...event });
  }
  dispatchEvent(event) {
    const { type, clientX, clientY, pointerId, pointerType, button } = event;
    this.emit(type, { clientX, clientY, pointerId, pointerType, button });
  }
  get listening() {
    return [...this.listeners.values()].reduce((sum, set) => sum + set.size, 0);
  }
}
/** A 2D context that draws nothing and counts the pictures since the last clear. */
class FakePen {
  pictures = 0;
  clears = 0;
  clearRect() {
    this.pictures = 0;
    this.clears += 1;
  }
  drawImage() {
    this.pictures += 1;
  }
  measureText(text) {
    return { width: text.length * 7 };
  }
  createRadialGradient() {
    return { addColorStop() {} };
  }
  setTransform() {}
  scale() {}
  translate() {}
  rotate() {}
  save() {}
  restore() {}
  clip() {}
  beginPath() {}
  closePath() {}
  moveTo() {}
  arc() {}
  arcTo() {}
  fill() {}
  fillRect() {}
  fillText() {}
  stroke() {}
  strokeText() {}
}
/** The globe as the library behaves: it clamps the view and draws inside `setView`. */
class FakeGlobe {
  config = {
    tilt: 5,
    zoomRange: [0.5, 40],
    center: { lat: HOME.lat, lon: HOME.lon },
    zoom: HOME.zoom,
    geoScale: 1,
    offset: { x: 0, y: 0 },
  };
  /** What somebody else hung on the scene: the map has to leave it there. */
  before = () => {};
  scene = { onAfterRender: this.before };
  spinning = false;
  view;
  renderer;
  constructor(view, surface) {
    this.view = view;
    this.renderer = { domElement: surface };
  }
  getView() {
    return { ...this.view };
  }
  setView(next) {
    const { lat, lon, zoom } = { ...this.view, ...next };
    if (![lat, lon, zoom].every(Number.isFinite)) throw new TypeError('not a view');
    this.view = {
      lat: clamp(lat, -85, 85),
      lon: ((((lon + 180) % 360) + 360) % 360) - 180,
      zoom: clamp(zoom, ...this.config.zoomRange),
    };
    this.render();
  }
  setAutoRotate({ enabled }) {
    if (typeof enabled !== 'boolean') throw new TypeError('not a boolean');
    this.spinning = enabled;
  }
  getAutoRotate() {
    return { enabled: this.spinning };
  }
  render() {
    this.scene.onAfterRender();
  }
}
/** One engine on a made-up page: the test owns the clock, the frames, the fingers and the globe. */
export class MapStage {
  now = 10_000;
  /** Frames the engine asked for and got. */
  frames = 0;
  log = [];
  host;
  surface;
  page;
  globe;
  map;
  nextId = 1;
  waiting = new Map();
  timers = new Map();
  resized = () => {};
  watching = false;
  constructor({
    size = { width: 390, height: 844 },
    cities,
    view = HOME,
    maxZoom = 40,
    open = createMap,
    ...options
  } = {}) {
    const doc = {
      createElement: () => new FakeElement(doc),
    };
    const stage = this;
    this.page = Object.assign(new FakeElement(doc), {
      devicePixelRatio: 1,
      matchMedia: () => ({ matches: false }),
      performance: { now: () => this.now },
      getComputedStyle: () => ({ fontFamily: 'sans-serif' }),
      requestAnimationFrame: (run) => {
        this.waiting.set(this.nextId, run);
        return this.nextId++;
      },
      cancelAnimationFrame: (id) => this.waiting.delete(id),
      setTimeout: (run, ms) => {
        this.timers.set(this.nextId, { at: this.now + ms, run });
        return this.nextId++;
      },
      clearTimeout: (id) => this.timers.delete(id),
      ResizeObserver: class {
        constructor(run) {
          stage.resized = run;
        }
        observe() {
          stage.watching = true;
        }
        disconnect() {
          stage.watching = false;
        }
      },
    });
    doc.defaultView = this.page;
    this.host = new FakeElement(doc);
    this.host.clientWidth = size.width;
    this.host.clientHeight = size.height;
    this.surface = new FakeElement(doc);
    this.globe = new FakeGlobe({ ...view }, this.surface);
    this.globe.config.zoomRange = [0.5, maxZoom];
    this.map = open({
      globe: this.globe,
      host: this.host,
      region: REGION,
      insets: {
        country: { top: 60, bottom: 180 },
        city: { top: 60, bottom: 220 },
      },
      home: ({ width, height }) => ({
        ...HOME,
        zoom: width < height ? HOME.zoom : 1.6,
      }),
      onCity: (key) => this.log.push(`card ${key}`),
      onPerson: (id) => this.log.push(`person ${id}`),
      onTapEmpty: () => this.log.push('empty'),
      ...options,
      onMode: (mode, key) => {
        this.log.push(key === null ? mode : `${mode} ${key}`);
        options.onMode?.(mode, key);
      },
    });
    if (cities) this.map.setCities(cities);
  }
  /** What the engine told the page since the last call: modes, `card` (onCity), `person`, `empty`. */
  told() {
    return this.log.splice(0);
  }
  /** The last person it told the page. */
  get person() {
    const last = this.log.findLast((line) => line.startsWith('person '))?.slice(7);
    return last === 'null' ? null : last;
  }
  /** The canvas with the faces. */
  get canvas() {
    return this.host.children[0];
  }
  /** Something is planned: a frame or a timer. */
  get busy() {
    return this.waiting.size > 0;
  }
  get asleep() {
    return this.waiting.size === 0 && this.timers.size === 0;
  }
  /** Lets time pass in frames. */
  run(ms, step = 32) {
    const end = this.now + ms;
    while (this.now < end) {
      this.now = Math.min(end, this.now + step);
      for (const [id, timer] of [...this.timers])
        if (timer.at <= this.now && this.timers.delete(id)) timer.run();
      const due = [...this.waiting.values()];
      this.waiting.clear();
      for (const frame of due) {
        this.frames += 1;
        frame();
      }
    }
  }
  /** Runs until no frame is asked for; false when that never happens. */
  settle(limit = 6000) {
    const end = this.now + limit;
    while (this.busy && this.now < end) this.run(32);
    return !this.busy;
  }
  pointer(type, x, y, more = {}) {
    const event = {
      pointerId: 1,
      pointerType: 'touch',
      button: 0,
      clientX: x,
      clientY: y,
      ...more,
    };
    if (type === 'down') this.surface.emit('pointerdown', event);
    else this.page.emit(`pointer${type}`, { ...event, target: this.surface });
  }
  tap(x, y) {
    this.pointer('down', x, y);
    this.run(48);
    this.pointer('up', x, y);
  }
  /** A finger moves the map until `view` is on the screen. */
  drag(view) {
    const { width, height } = this.size;
    this.pointer('down', width / 2, height / 2);
    this.pointer('move', width / 2 + 40, height / 2);
    this.globe.setView(view);
    this.pointer('up', width / 2 + 40, height / 2);
    this.run(48);
  }
  /** The wheel turns in the middle of the screen: the globe goes to `zoom`. */
  wheel(zoom = this.globe.view.zoom) {
    const { width, height } = this.size;
    this.surface.emit('wheel', { clientX: width / 2, clientY: height / 2 });
    this.globe.setView({ zoom });
    this.run(48);
  }
  get size() {
    return { width: this.host.clientWidth, height: this.host.clientHeight };
  }
  resize(width, height) {
    this.host.clientWidth = width;
    this.host.clientHeight = height;
    this.resized();
  }
  /** Where a place is on the screen now. */
  at(place) {
    const point = projector(this.globe.view, this.size, 5)(place.lat, place.lon);
    if (!point) throw new Error('behind the globe');
    return point;
  }
}
