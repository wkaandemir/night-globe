/**
 * People on the globe: faces grouped by city, small balloons with what they say, and a large
 * balloon for the chosen city or person. Optional; the globe itself knows nothing about it.
 *
 *   const { createPeopleMap } = await import('night-globe/src/people/index.js');
 *   const people = createPeopleMap(earth, el, { cities, region });
 */
import { createCallout } from './callout.js';
import { createMap, LEAST_MAX_ZOOM } from './map.js';
import { firstName } from './painter.js';
export { loadLand } from './land.js';

/** Faces of a city seen from far; `clusterSizes` has no more places. */
const FACES = 5;
const LABELS = { you: 'You', seePeople: 'See people' };
const INSETS = {
  country: { top: 64, bottom: 56 },
  city: { top: 64, bottom: 56 },
};
const insetsOf = (given) => ({
  country: { ...INSETS.country, ...given?.country },
  city: { ...INSETS.city, ...given?.city },
});
const within = (value, limit) => Number.isFinite(value) && Math.abs(value) <= limit;
const text = (value) => (typeof value === 'string' && value.trim()) || null;

/** "Ada Lovelace" -> "AL". */
export function initialsOf(name) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return letters.map((word) => Array.from(word)[0].toLocaleUpperCase()).join('');
}

/** The cities of the caller in the shape of the engine; wrong input throws here and not in a frame. */
export function readCities(cities) {
  if (!Array.isArray(cities)) throw new TypeError('people: cities must be an array');
  const keys = new Set();
  const ids = new Set();
  return cities.map((city) => {
    const { name, lat, lon, people } = city ?? {};
    if (!text(name)) throw new TypeError('people: a city needs a name');
    if (!within(lat, 90) || !within(lon, 180))
      throw new RangeError(`people: ${name} needs lat -90..90 and lon -180..180`);
    if (!Array.isArray(people)) throw new TypeError(`people: ${name} needs a list of people`);
    const key = String(city.key ?? name);
    if (keys.has(key)) throw new RangeError(`people: two cities with the key ${key}`);
    keys.add(key);
    const members = people.map((person) => {
      const id = String(person?.id ?? '');
      if (!id || ids.has(id)) throw new RangeError(`people: everybody in ${name} needs an id of their own`);
      ids.add(id);
      const says = text(person.says);
      const called = text(person.name) ?? '';
      return {
        id,
        name: called,
        initials: text(person.initials) ?? initialsOf(called),
        photo: text(person.photo),
        me: person.me === true,
        open: says !== null,
        says,
        source: person,
      };
    });
    const others = members.filter(({ me }) => !me);
    // The one who speaks for the city is in the middle of its faces.
    const speaker = others.find(({ open }) => open) ?? null;
    const ranked = [
      ...(speaker ? [speaker] : []),
      ...others.filter((one) => one !== speaker && one.photo),
      ...others.filter((one) => one !== speaker && !one.photo),
    ];
    return {
      key,
      name: name.trim(),
      lat,
      lon,
      count: members.length,
      faces: (ranked.length ? ranked : members).slice(0, FACES),
      says: speaker?.says ?? null,
      speaker,
      members,
      source: city,
    };
  });
}

/**
 * @param {object} earth the globe of `createEarth`, with `drag.mode: 'free'` (the default), `pitchMax: 0`
 *   and a `zoomRange` that goes up to 8 or more (10 is good); `offset` and `geoScale` stay as they are
 * @param {HTMLElement} el the element of that globe
 * @param {object} options
 *   cities   [{key?, name, lat, lon, people: [{id, name, photo?, initials?, about?, says?, me?}]}]
 *   region   {south, north, west, east}: what the middle level shows; without it the chosen city
 *   onLand   ({lat, lon}) => boolean, see `loadLand`: nobody sits in the sea
 *   actions  (person, city) => [{label, main?, onClick}]: buttons of a person's balloon
 *   labels   {you, seePeople}; locale: how the numbers are written
 *   insets   {country, city}: {top, bottom, left, right} px under the bars of the page
 *   home     (size) => {lat, lon, zoom} of the world view; without it the view of the config
 *   spin     true, false or a function that says so: whether the globe turns while the whole world is in
 *            sight; without it the globe does there what its own `autoRotate` says
 *   loadPhoto (url) => Promise<url>, onChange ({level, city, person}), reducedMotion
 */
export function createPeopleMap(earth, el, options = {}) {
  const { config } = earth;
  if (!(config.zoomRange?.[1] >= LEAST_MAX_ZOOM))
    throw new RangeError(`people: the globe needs zoomRange up to ${LEAST_MAX_ZOOM} or more`);
  if (config.geoScale !== 1 || config.offset.x !== 0 || config.offset.y !== 0)
    throw new RangeError('people: the globe needs geoScale 1 and no offset');
  const { region } = options;
  if (region && ![region.south, region.north, region.west, region.east].every(Number.isFinite))
    throw new TypeError('people: region needs south, north, west and east');
  // Before anything is on the page: wrong input must not leave half a map behind.
  let cities = readCities(options.cities ?? []);
  const labels = { ...LABELS, ...options.labels };
  const win = el.ownerDocument.defaultView;
  let personId = null;
  let callout = null;
  let ready = false;
  let dead = false;
  const home = { lat: config.center.lat, lon: config.center.lon, zoom: config.zoom };
  const cityOf = (key) => cities.find((city) => city.key === key) ?? null;

  const map = createMap({
    globe: earth,
    host: el,
    region,
    onLand: options.onLand,
    insets: insetsOf(options.insets),
    home: options.home ?? (() => home),
    spin: options.spin,
    reducedMotion: options.reducedMotion ?? win.matchMedia('(prefers-reduced-motion: reduce)').matches,
    loadPhoto: options.loadPhoto,
    you: labels.you,
    locale: options.locale,
    onMode: changed,
    onCity: changed,
    onPerson(id) {
      personId = id;
      changed();
    },
    onTapEmpty: () => map.selectPerson(null),
    onCallout: (at) => callout?.place(at),
  });
  callout = createCallout({ host: el, map });

  function contentOf(city, person) {
    if (person) {
      const actions = options.actions?.(person.source, city.source) ?? [];
      const about = text(person.source.about);
      if (!about && !person.says && actions.length === 0) return null;
      const name = person.me ? labels.you : person.name;
      return { id: person.id, level: 'city', label: name, name, about, words: person.says, actions };
    }
    if (map.mode() !== 'country' || !city?.speaker) return null;
    const { key, name, speaker } = city;
    const open = { label: labels.seePeople, main: true, onClick: () => map.openCity(key) };
    return {
      id: key,
      level: 'country',
      label: name,
      speaker: firstName(speaker.name),
      words: speaker.says,
      actions: [open],
    };
  }
  /** Another level, city or person: the balloon says something else. */
  function changed() {
    if (!ready) return;
    const city = cityOf(map.cityKey());
    const person = (map.mode() === 'city' && city?.members.find(({ id }) => id === personId)) || null;
    callout.show(contentOf(city, person));
    options.onChange?.({
      level: map.mode(),
      city: city?.source ?? null,
      person: person?.source ?? null,
    });
  }
  function fill() {
    map.setCities(cities);
    for (const { key, members } of cities) map.setPeople(key, members, members.length);
  }
  /** After `destroy` the globe is the caller's again: a late answer of the page changes nothing. */
  const alive =
    (run) =>
    (...given) => {
      if (!dead) run(...given);
    };

  fill();
  ready = true;
  return {
    /** 'world', 'country' or 'city'. */
    level: map.mode,
    setCities: alive((next) => {
      cities = readCities(next);
      fill();
      changed();
    }),
    openWorld: alive(map.openWorld),
    /** The region with this city chosen; without a key the city nearest to its middle. */
    openCountry: alive(map.openCountry),
    openCity: alive(map.openCity),
    selectPerson: alive(map.selectPerson),
    setInsets: alive((insets) => map.setInsets(insetsOf(insets))),
    setLand: alive(map.setLand),
    /** Stops drawing and turning, for a page that covers the globe. */
    setPaused: map.setPaused,
    destroy() {
      dead = true;
      callout.destroy();
      map.destroy();
    },
  };
}
