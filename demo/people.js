// "People" mode of the demo: made-up people on the globe with src/people. Lazy chunk: index.html loads it for the
// People button or ?people=1, so neither this file nor src/people is part of the core.
import { createPeopleMap, loadLand } from '../src/people/index.js';
import { LEAST_MAX_ZOOM } from '../src/people/map.js';
import { makeCities } from './peopleData.js';

/** The middle level shows this part of the map. */
const REGION = { south: 35.8, north: 42.2, west: 25.6, east: 45 };
const START = 'İstanbul';
/** Streets are seen from about zoom 8. While People is open the globe may come this close, whatever the slider says. */
const STREETS_MAX_ZOOM = 24;
const HINTS = {
  world: ['click the globe to see who is there', 'tap the globe to see who is there'],
  country: ['click a city or a balloon', 'tap a city or a balloon'],
  city: ['click a face, scroll out to leave', 'tap a face, pinch out to leave'],
};
const param = (name) => new URLSearchParams(location.search).get(name);
const density = () => (param('streets') === 'simple' ? 'simple' : 'dense');

/**
 * @param {() => object} getEarth the globe of now; the settings sidebar may put another one in its place
 * @param {() => void} restoreUsers brings back the random test users
 */
export function createPeopleDemo(getEarth, restoreUsers) {
  const button = document.getElementById('pb');
  const hint = document.getElementById('hint');
  const reset = document.getElementById('reset');
  const testUsers = ['ucount', 'reseed'].map((id) => document.getElementById(id));
  const hintBefore = hint.innerHTML;
  const cities = makeCities();
  const land = loadLand('../geo/kara.bin').catch((e) => console.error(e)); // without it somebody may sit in the sea
  let map = null, earth = null, names = false, streets = null, maxZoom = 0, onLand = null;

  /** What the faces need from the globe; the sidebar and the address can take it away. */
  const able = ({ config }) => config.zoomRange[1] >= LEAST_MAX_ZOOM && config.geoScale === 1 && !config.offset.x && !config.offset.y && !(Number(param('pitch')) > 0);

  function say(level) {
    const [mouse, touch] = HINTS[level];
    hint.querySelector('.m').textContent = mouse;
    hint.querySelector('.t').textContent = touch;
  }
  /** From one person with something to say to the next. */
  function actions(person, city) {
    const open = city.people.filter(({ says, id }) => says || id === person.id);
    if (open.length < 2) return [];
    const next = open[(open.indexOf(person) + 1) % open.length];
    return [{ label: 'Next person', main: true, onClick: () => map.selectPerson(next.id) }];
  }
  /** The city files know the shore to some metres, the map of the world to some kilometres. */
  function seat() {
    if (onLand || streets) map?.setLand((place) => streets?.onLand(place) ?? onLand?.(place) ?? true);
  }
  async function openStreets() {
    const globe = earth, mine = map;
    try {
      const { createCityStreets } = await import('../src/streets/index.js');
      if (map !== mine) return; // closed in the meantime
      window.__streets = streets = createCityStreets(globe, { url: '../geo/sehir/v1/', density: density(), onCity: seat });
    } catch (e) { console.error(e); } // the people work without streets
  }
  function open() {
    earth = getEarth();
    maxZoom = earth.config.zoomRange[1];
    earth.config.zoomRange[1] = Math.max(maxZoom, STREETS_MAX_ZOOM); // before the people layer reads it
    names = earth.getGeo().cityNames;
    if (names) earth.setGeo({ cityNames: false }); // the people layer writes the names of its own cities
    earth.setUsers(cities.map(({ lat, lon, people }) => ({ lat, lon, count: people.length })));
    for (const control of testUsers) control.disabled = true; // the lights are the people now
    const bottom = matchMedia('(pointer: coarse)').matches ? 76 : 56;
    map = createPeopleMap(earth, earth.renderer.domElement.parentElement, {
      cities, region: REGION, actions,
      insets: { country: { top: 64, bottom }, city: { top: 64, bottom } },
      spin: () => param('rotate') !== '0',
      onChange: ({ level }) => say(level),
    });
    window.__people = map; // hook for tests and measurements
    land.then((test) => { onLand = test; seat(); });
    openStreets();
    say(map.level());
  }
  function close() {
    map.destroy();
    window.__people = map = null;
    streets?.destroy();
    window.__streets = streets = null;
    earth.config.zoomRange[1] = maxZoom;
    if (earth.getView().zoom > maxZoom) earth.setView({ zoom: maxZoom });
    for (const control of testUsers) control.disabled = Boolean(window.__usersError);
    if (names) earth.setGeo({ cityNames: true });
    earth.setAutoRotate({ enabled: param('rotate') !== '0' });
    hint.innerHTML = hintBefore;
  }
  function show(on) {
    button.setAttribute('aria-pressed', String(on));
    const p = new URLSearchParams(location.search);
    if (on) p.set('people', '1');
    else p.delete('people');
    const qs = p.toString();
    history.replaceState(null, '', qs ? `?${qs}` : location.pathname);
  }
  function check() {
    const ok = able(getEarth());
    button.disabled = !ok;
    button.title = ok ? '' : `Needs a max zoom of ${LEAST_MAX_ZOOM} or more and no tilt`;
    return ok;
  }
  addEventListener('ng-streets', () => streets?.setDensity(density())); // the sidebar has written it to the address
  // Reset means the whole world here; the globe's own flight home knows nothing of the levels.
  reset.addEventListener('click', (e) => { if (map) { e.stopImmediatePropagation(); map.openWorld(); } }, true);

  return {
    toggle() {
      if (map) {
        close();
        restoreUsers();
      } else if (check()) {
        open();
        map.openCountry(START);
      }
      show(map !== null);
    },
    /** Another globe is in the place of the old one. */
    swap() {
      const was = map !== null;
      if (was) close();
      const ok = check();
      if (was && ok) open(); // the view stays, and the view says which level it is
      show(map !== null);
    },
  };
}
