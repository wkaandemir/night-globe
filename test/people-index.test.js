import { afterEach, describe, expect, it, vi } from 'vitest';
import { MapStage, REGION } from './people-helpers.js';

/** The balloon is real DOM and is checked in a browser; here only what it is told. */
const balloon = vi.hoisted(() => ({ content: null, at: null, gone: false }));
vi.mock('../src/people/callout.js', () => ({
  createCallout: ({ map }) => ({
    show(content) {
      balloon.content = content;
      map.setCallout(content && { width: 240, height: 120, name: 60 });
    },
    place: (at) => (balloon.at = at),
    destroy: () => (balloon.gone = true),
  }),
}));
const { createPeopleMap, initialsOf, readCities } = await import('../src/people/index.js');

const person = (id, more) => ({ id, name: `Person ${id}`, ...more });
const CITIES = [
  {
    name: 'Ankara',
    lat: 39.93,
    lon: 32.86,
    people: [
      person('a1', { me: true, says: 'My own words' }),
      person('a2', { photo: 'a2.webp' }),
      person('a3', { says: 'Who plays chess?', about: 'Chess club' }),
      person('a4'),
    ],
  },
  { key: 'izm', name: 'İzmir', lat: 38.42, lon: 27.14, people: [person('i1'), person('i2')] },
  { name: 'Berlin', lat: 52.52, lon: 13.4, people: [person('b1', { says: 'Coffee on Sunday' })] },
];
function open(options, stage) {
  Object.assign(balloon, { content: null, at: null, gone: false });
  return new MapStage({
    maxZoom: 10,
    ...stage,
    open: ({ globe, host }) => {
      Object.assign(globe.config, stage?.config);
      return createPeopleMap(globe, host, { cities: CITIES, region: REGION, ...options });
    },
  });
}

describe('initialsOf', () => {
  it('takes the first and the last word', () => {
    expect(initialsOf('Ada Lovelace')).toBe('AL');
    expect(initialsOf('  Maria del Carmen Ruiz ')).toBe('MR');
    expect(initialsOf('Çağla')).toBe('Ç');
    expect(initialsOf('')).toBe('');
  });
});

describe('readCities', () => {
  it('puts the one who speaks for the city first, then the photos', () => {
    const [ankara, izmir] = readCities(CITIES);
    expect(ankara).toMatchObject({ key: 'Ankara', count: 4, says: 'Who plays chess?' });
    expect(ankara.faces.map(({ id }) => id)).toEqual(['a3', 'a2', 'a4']);
    expect(ankara.members.map(({ id, open, me }) => [id, open, me])).toEqual([
      ['a1', true, true],
      ['a2', false, false],
      ['a3', true, false],
      ['a4', false, false],
    ]);
    expect(izmir).toMatchObject({ key: 'izm', name: 'İzmir', says: null, speaker: null });
  });

  it('shows my own face in a city where nobody else is', () => {
    const [city] = readCities([{ ...CITIES[1], people: [person('me', { me: true, says: 'Hello' })] }]);
    expect(city).toMatchObject({ says: null, faces: [{ id: 'me' }] });
  });

  it.each([
    ['no list', {}, 'must be an array'],
    ['no name', [{ lat: 0, lon: 0, people: [] }], 'needs a name'],
    ['a place that is not on earth', [{ name: 'X', lat: 91, lon: 0, people: [] }], 'X needs lat'],
    ['no place', [{ name: 'X', people: [] }], 'X needs lat'],
    ['a place in words', [{ name: 'X', lat: '39.93', lon: '32.86', people: [] }], 'X needs lat'],
    ['a place that is null', [{ name: 'X', lat: null, lon: null, people: [] }], 'X needs lat'],
    ['no people', [{ name: 'X', lat: 0, lon: 0 }], 'X needs a list'],
    [
      'a person without an id',
      [{ name: 'X', lat: 0, lon: 0, people: [{ name: 'A' }] }],
      'an id of their own',
    ],
    [
      'the same person twice',
      [{ name: 'X', lat: 0, lon: 0, people: [person(1), person(1)] }],
      'an id of their own',
    ],
    ['the same person in two cities', [CITIES[0], { ...CITIES[0], key: 'other' }], 'an id of their own'],
    ['the same city twice', [CITIES[0], CITIES[0]], 'two cities with the key Ankara'],
  ])('refuses %s', (_, cities, message) => {
    expect(() => readCities(cities)).toThrow(message);
  });
});

describe('createPeopleMap', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ['a globe that stops too far away', { zoomRange: [0.5, 4.5] }, 'zoomRange'],
    ['a scaled globe', { geoScale: 0.8 }, 'geoScale'],
    ['a globe beside the middle', { offset: { x: 0.2, y: 0 } }, 'offset'],
  ])('refuses %s', (_, config, message) => {
    expect(() => open({}, { config })).toThrow(message);
  });

  it.each([
    ['a city without a place', { cities: [{ name: 'X', lat: '39.93', lon: 32.86, people: [] }] }, 'X needs'],
    ['half a region', { region: { south: 35, north: 42 } }, 'region needs'],
  ])('leaves nothing on the page after %s', (_, options, message) => {
    let left;
    const wrong = () =>
      new MapStage({
        maxZoom: 10,
        open: ({ globe, host }) => {
          globe.spinning = true;
          left = { globe, host, surface: globe.renderer.domElement, page: host.ownerDocument.defaultView };
          return createPeopleMap(globe, host, { cities: CITIES, region: REGION, ...options });
        },
      });
    expect(wrong).toThrow(message);
    expect(left.host.children).toEqual([]);
    expect(left.surface.listening + left.page.listening).toBe(0);
    expect(left.globe.scene.onAfterRender).toBe(left.globe.before);
    expect(left.globe.spinning).toBe(true);
  });

  it('is quiet until the caller has it in hand', () => {
    const onChange = vi.fn();
    const stage = open({ onChange });
    expect(onChange).not.toHaveBeenCalled();
    stage.map.openCountry('Ankara');
    expect(onChange).toHaveBeenLastCalledWith({ level: 'country', city: CITIES[0], person: null });
  });

  it('keeps the usual room under the bars that the caller does not name', () => {
    const usual = open();
    const stage = open({ insets: { city: { top: 64 } } });
    for (const { map } of [usual, stage]) map.openCity('Ankara', 'a3');
    expect(usual.settle() && stage.settle()).toBe(true);
    expect(stage.globe.view).toEqual(usual.globe.view);
    stage.map.setInsets({ country: { top: 64 } });
    for (const { map } of [usual, stage]) map.openCountry('Ankara');
    expect(usual.settle() && stage.settle()).toBe(true);
    expect(stage.globe.view).toEqual(usual.globe.view);
  });

  it.each([
    ['as the globe was', undefined, true, true],
    ['as the globe was, standing still', undefined, false, false],
    ['when asked to', true, false, true],
    ['not when told not to', () => false, true, false],
  ])('turns the world %s, and gives the globe back as it was', (_, spin, was, turns) => {
    const stage = new MapStage({
      maxZoom: 10,
      open: ({ globe, host }) => {
        globe.spinning = was;
        return createPeopleMap(globe, host, { cities: CITIES, region: REGION, spin });
      },
    });
    expect(stage.globe.spinning).toBe(turns);
    stage.map.openCity('Ankara');
    stage.settle();
    expect(stage.globe.spinning).toBe(false);
    stage.map.destroy();
    expect(stage.globe.spinning).toBe(was);
  });

  it('goes from the world to a city and to a person, and says so', () => {
    const onChange = vi.fn();
    const stage = open({ onChange });
    expect(stage.map.level()).toBe('world');
    expect(balloon.content).toBeNull();

    stage.map.openCountry('Ankara');
    expect(stage.settle()).toBe(true);
    expect(balloon.content).toMatchObject({
      id: 'Ankara',
      level: 'country',
      speaker: 'Person',
      words: 'Who plays chess?',
      actions: [{ label: 'See people', main: true }],
    });
    expect(balloon.at).toMatchObject({ id: 'Ankara' });

    balloon.content.actions[0].onClick();
    expect(stage.settle()).toBe(true);
    expect(stage.map.level()).toBe('city');
    // The first with something to say who is not me.
    expect(balloon.content).toMatchObject({ id: 'a3', name: 'Person a3', about: 'Chess club' });
    expect(balloon.at).toMatchObject({ id: 'a3' });
    expect(onChange).toHaveBeenLastCalledWith({
      level: 'city',
      city: CITIES[0],
      person: CITIES[0].people[2],
    });

    stage.map.openWorld();
    expect(stage.settle()).toBe(true);
    expect(balloon.content).toBeNull();
    expect(stage.globe.view).toMatchObject({ lat: 30, lon: 32, zoom: 1.1 });
    expect(onChange).toHaveBeenLastCalledWith({ level: 'world', city: null, person: null });
  });

  it('gives a person the buttons of the caller, and my own balloon my name', () => {
    const actions = vi.fn((one) => [{ label: `Write to ${one.id}`, onClick() {} }]);
    const stage = open({ actions, labels: { you: 'Me' } });
    stage.map.openCity('Ankara', 'a4');
    expect(balloon.content).toMatchObject({ id: 'a4', actions: [{ label: 'Write to a4' }] });
    expect(actions).toHaveBeenLastCalledWith(CITIES[0].people[3], CITIES[0]);
    stage.map.selectPerson('a1');
    expect(balloon.content).toMatchObject({ id: 'a1', name: 'Me', words: 'My own words' });
  });

  it('has no balloon for somebody without words, a line or buttons', () => {
    const stage = open();
    stage.map.openCity('Ankara', 'a4');
    expect(stage.settle()).toBe(true);
    expect(balloon.content).toBeNull();
  });

  it('puts the balloon away with a tap beside everybody', () => {
    const stage = open();
    stage.map.openCity('Ankara', 'a3');
    stage.settle();
    expect(balloon.content).not.toBeNull();
    stage.tap(6, 70);
    expect(balloon.content).toBeNull();
  });

  it('takes other cities while it is open', () => {
    const stage = open();
    stage.map.openCity('Ankara', 'a3');
    stage.settle();
    const people = CITIES[0].people.map((one) => (one.id === 'a3' ? { ...one, says: 'And go?' } : one));
    stage.map.setCities([{ ...CITIES[0], people }, CITIES[2]]);
    expect(balloon.content).toMatchObject({ id: 'a3', words: 'And go?' });
    stage.map.setCities([CITIES[2]]);
    stage.settle();
    expect(balloon.content?.id).not.toBe('a3');
  });

  it('works without a region, and with nobody at all', () => {
    const stage = open({ region: undefined });
    stage.map.openCountry('Berlin');
    expect(stage.settle()).toBe(true);
    expect(balloon.content).toMatchObject({ id: 'Berlin' });
    const nobody = open({ cities: [], region: undefined });
    nobody.map.openCountry();
    expect(nobody.settle()).toBe(true);
    expect(balloon.content).toBeNull();
  });

  it('leaves nothing behind', () => {
    const stage = open();
    stage.map.openCity('Ankara');
    stage.surface.style.cursor = 'pointer';
    stage.map.destroy();
    expect(balloon.gone).toBe(true);
    expect(stage.host.children).toEqual([]);
    expect(stage.surface.listening + stage.page.listening).toBe(0);
    expect(stage.globe.scene.onAfterRender).toBe(stage.globe.before);
    expect(stage.surface.style.cursor).not.toBe('pointer');
  });

  it('does nothing any more after it is gone', () => {
    const onChange = vi.fn();
    const stage = open({ onChange });
    stage.map.openCity('Ankara', 'a3');
    stage.settle();
    stage.map.destroy();
    onChange.mockClear();
    const { view } = stage.globe;
    const { content } = balloon;
    stage.map.setCities([CITIES[2]]);
    stage.map.openCity('Berlin');
    stage.map.openCountry();
    stage.map.selectPerson('b1');
    stage.map.setInsets({});
    stage.map.setLand(() => true);
    stage.map.setPaused(true);
    stage.map.openWorld();
    stage.map.destroy();
    expect(stage.settle()).toBe(true);
    expect(stage.globe.view).toEqual(view);
    expect(balloon.content).toBe(content);
    expect(onChange).not.toHaveBeenCalled();
    expect(stage.host.children).toEqual([]);
  });
});
