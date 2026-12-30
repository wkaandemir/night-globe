import { describe, expect, it } from 'vitest';
import { PLACES, REGION, citiesOf, peopleOf } from './people-helpers.js';
import { distanceKm, kmPerPx, projector } from '../src/people/geometry.js';
import { MapScene, WHOLE_NAME, wholeNameHalf } from '../src/people/scene.js';
import { countryCentre, countryScale, planSeats } from '../src/people/layout.js';
const PHONE = { width: 390, height: 844 };
const WIDE = { width: 1440, height: 900 };
const SCREENS = [
  { width: 320, height: 568 },
  PHONE,
  { width: 768, height: 1024 },
  WIDE,
  { width: 2560, height: 1440 },
];
const ISTANBUL = { lat: 41.01, lon: 28.98 };
const COUNTRY = { mode: 'country', cityKey: null, personId: null };
const inCity = (cityKey, personId = null) => ({
  mode: 'city',
  cityKey,
  personId,
});
/** A scene with a clock and a camera, played frame by frame through the real projector. */
class Stage {
  size;
  scene = new MapScene({ region: REGION });
  now = 100_000;
  view;
  focus = COUNTRY;
  reducedMotion = false;
  wholeName = 0;
  constructor(size = PHONE, cities = citiesOf()) {
    this.size = size;
    this.scene.setSize(size, size.height * 0.62);
    this.scene.setCities(cities);
    this.view = this.countryView();
  }
  countryView() {
    const { width, height } = this.size;
    const km = countryScale(width, height, REGION);
    return {
      ...countryCentre(ISTANBUL, { width: km * width, height: km * height }, REGION),
      zoom: this.scene.countryZoom,
    };
  }
  frame(dt = 16) {
    this.now += dt;
    return this.scene.step({
      now: this.now,
      dt,
      zoom: this.view.zoom,
      size: this.size,
      project: projector(this.view, this.size, 5),
      focus: this.focus,
      reducedMotion: this.reducedMotion,
      wholeName: this.wholeName,
    });
  }
  /** Plays until nothing moves; returns how many frames that took. */
  settle(limit = 400) {
    for (let count = 1; count <= limit; count += 1) if (!this.frame()) return count;
    throw new Error(`still moving after ${limit} frames`);
  }
  enter(key, personId = null) {
    const { city, zoom } = this.scene.city(key);
    this.view = { lat: city.lat, lon: city.lon, zoom };
    this.focus = inCity(key, personId);
    this.settle();
    return this;
  }
  faces(key) {
    return this.scene.visible.filter(
      (node) => node.shown && (key === undefined || node.city.city.key === key),
    );
  }
  /** Everybody who has a seat in the city: members and lights. */
  seated(key) {
    return this.scene.city(key).nodes.filter((node) => !node.stand);
  }
}
const seatKey = ({ seat }) => `${seat.lat},${seat.lon}`;
const seatsById = (nodes) => new Map(nodes.map((node) => [node.id, seatKey(node)]));
/** A made-up coast: the city lies on the shore, the sea is south of it. */
const onLand = ({ lat }) => lat > 40.98;
/** The largest city with all of its 230 members. */
function fullIstanbul(size = PHONE, extra = []) {
  const stage = new Stage(size);
  stage.scene.setPeople('istanbul', peopleOf('istanbul', 230, extra), 230);
  return stage;
}
describe('the three levels', () => {
  it('shows nothing over the whole globe, and asks for no more frames', () => {
    const stage = fullIstanbul();
    stage.settle();
    expect(stage.faces().length).toBeGreaterThan(0);
    stage.view = { lat: 25, lon: 20, zoom: 0.7 };
    expect(stage.frame()).toBe(false);
    expect(stage.scene.visible).toEqual([]);
    expect(stage.scene.cities.every((node) => !node.shown && node.nameAlpha === 0)).toBe(true);
  });
  it('shows one cluster per city over the country, with or without loaded people', () => {
    for (const stage of [new Stage(), fullIstanbul()]) {
      stage.settle();
      const { cluster, shown, nameAlpha, spread } = stage.scene.city('istanbul');
      expect({ shown, nameAlpha, spread }).toEqual({ shown: true, nameAlpha: 1, spread: 0 });
      expect(stage.faces('istanbul')).toHaveLength(cluster.slots.length);
      for (const face of stage.faces()) {
        expect(face.slot).not.toBeNull();
        expect(face.alpha).toBe(1);
      }
    }
  });
  it('spreads the people of the city once the camera is in it', () => {
    const stage = fullIstanbul().enter('istanbul');
    expect(stage.scene.city('istanbul').spread).toBe(1);
    expect(stage.scene.city('istanbul').nameAlpha).toBe(0);
    expect(stage.faces('istanbul').length).toBeGreaterThan(10);
    const project = projector(stage.view, stage.size, 5);
    for (const node of stage.scene.visible.filter((one) => one.city.city.key === 'istanbul')) {
      if (node.stand) continue;
      const at = project(node.seat.lat, node.seat.lon);
      expect(Math.hypot(at.x - node.x, at.y - node.y)).toBeLessThan(0.5);
    }
    stage.view = stage.countryView();
    stage.focus = COUNTRY;
    stage.settle();
    expect(stage.scene.city('istanbul').spread).toBe(0);
    expect(stage.faces('istanbul')).toHaveLength(5);
  });
  it('stays a cluster in a city whose people are not loaded', () => {
    const stage = new Stage().enter('ankara');
    expect(stage.scene.city('ankara').spread).toBe(0);
    expect(stage.faces('ankara').length).toBeGreaterThan(1);
  });
  it('comes to rest soon, so the page has no idle loop', () => {
    for (const size of SCREENS) {
      const stage = fullIstanbul(size);
      expect(stage.settle()).toBeLessThan(150);
      stage.enter('istanbul');
      for (let i = 0; i < 3; i += 1) expect(stage.frame()).toBe(false);
    }
  });
  it('is in its final state after one frame with reduced motion', () => {
    const stage = fullIstanbul();
    stage.reducedMotion = true;
    const { zoom } = stage.scene.city('istanbul');
    stage.view = { ...ISTANBUL, zoom };
    stage.focus = inCity('istanbul');
    stage.frame();
    const first = stage.faces().map(({ id, size, x, y }) => ({ id, size, x, y }));
    expect(first.length).toBeGreaterThan(10);
    stage.frame();
    expect(stage.faces().map(({ id, size, x, y }) => ({ id, size, x, y }))).toEqual(first);
  });
});
describe('people page by page', () => {
  it('keeps every known person in place while the rest arrives', () => {
    const stage = new Stage();
    const people = peopleOf('istanbul', 230);
    let before = new Map();
    for (const loaded of [50, 100, 150, 200, 230]) {
      stage.scene.setPeople('istanbul', people.slice(0, loaded), 230);
      const nodes = stage.seated('istanbul');
      expect(nodes).toHaveLength(230);
      expect(nodes.filter((node) => node.person)).toHaveLength(loaded);
      expect(nodes.filter((node) => node.nameless)).toHaveLength(230 - loaded);
      const seats = seatsById(nodes);
      expect(new Set(seats.values()).size).toBe(230);
      for (const [id, seat] of before) if (!id.startsWith('?')) expect(seats.get(id)).toBe(seat);
      before = seats;
    }
  });
  it('most lights stay where they are when a page arrives', () => {
    const stage = new Stage();
    const people = peopleOf('istanbul', 230);
    stage.scene.setPeople('istanbul', people.slice(0, 50), 230);
    const before = seatsById(stage.seated('istanbul'));
    stage.scene.setPeople('istanbul', people.slice(0, 100), 230);
    const lights = stage.seated('istanbul').filter((node) => node.nameless);
    const moved = lights.filter((node) => before.get(node.id) !== seatKey(node));
    expect(lights).toHaveLength(130);
    expect(moved.length).toBeLessThan(65);
  });
  it('the face of the cluster becomes the person: the same node goes on', () => {
    const stage = new Stage();
    stage.settle();
    const stands = [...stage.scene.city('istanbul').nodes];
    expect(stands).toHaveLength(5);
    expect(stands.every((node) => node.stand && !node.person)).toBe(true);
    stage.scene.setPeople('istanbul', peopleOf('istanbul', 50), 230);
    stands.forEach((stand, index) => {
      expect(stage.scene.person('istanbul', `istanbul-${index}`)).toBe(stand);
      expect(stand.stand).toBe(false);
      expect(stand.alpha).toBe(1);
      expect(stand.slot).toBe(stage.scene.city('istanbul').cluster.slots[index]);
    });
    expect(stage.scene.city('istanbul').nodes.some((node) => node.stand)).toBe(false);
  });
  it('a face without a person keeps its place in the cluster until its page arrives', () => {
    const stage = new Stage();
    const people = peopleOf('istanbul', 230);
    stage.scene.setPeople('istanbul', people.slice(5, 55), 230);
    const stands = stage.scene.city('istanbul').nodes.filter((node) => node.stand);
    expect(stands).toHaveLength(5);
    stage.settle();
    expect(stage.faces('istanbul')).toHaveLength(5);
    // It has no seat, so it is gone once people have spread.
    stage.enter('istanbul');
    expect(stage.faces('istanbul').some((node) => node.stand)).toBe(false);
    stage.scene.setPeople('istanbul', people.slice(0, 55), 230);
    expect(stage.scene.person('istanbul', 'istanbul-0')).toBe(stands[0]);
  });
  it('land that is known late moves everybody out of the sea', () => {
    const stage = new Stage();
    stage.scene.setPeople('istanbul', peopleOf('istanbul', 230), 230);
    stage.enter('istanbul');
    expect(stage.seated('istanbul').every(({ seat }) => onLand(seat))).toBe(false);
    stage.scene.setLand(onLand);
    stage.enter('istanbul');
    const nodes = stage.seated('istanbul');
    expect(nodes.every(({ seat }) => onLand(seat))).toBe(true);
    // They walked there, nobody jumped back.
    expect(nodes.every((node) => node.lat === node.seat.lat)).toBe(true);
    expect(new Set(nodes.map(seatKey)).size).toBe(230);
  });
  it('gives the viewer the smallest place in the cluster of the country view', () => {
    const people = peopleOf('istanbul', 230);
    people[0] = { ...people[0], me: true };
    const stage = new Stage();
    stage.scene.setPeople('istanbul', people.slice(0, 50), 230);
    const { nodes, cluster } = stage.scene.city('istanbul');
    const small = cluster.slots[cluster.slots.length - 1];
    expect(stage.scene.person('istanbul', 'istanbul-0').slot).toBe(small);
    // Nobody shares a place and nobody lost one.
    const taken = nodes.map((node) => node.slot).filter(Boolean);
    expect(new Set(taken).size).toBe(cluster.slots.length);
  });
  it('puts the viewer in the middle of the city', () => {
    const people = peopleOf('istanbul', 230);
    people[180] = { ...people[180], me: true };
    const stage = new Stage();
    stage.scene.setPeople('istanbul', people, 230);
    const me = stage.scene.person('istanbul', 'istanbul-180');
    expect(stage.scene.city('istanbul').nodes[0]).toBe(me);
    expect(me.seat).toEqual(planSeats(ISTANBUL, 230).seats[0]);
    expect(distanceKm(me.seat, ISTANBUL)).toBeLessThan(1);
  });
  it("drops a city's people when the city leaves the list", () => {
    const stage = fullIstanbul();
    stage.scene.setCities(citiesOf(PLACES.slice(1)));
    expect(stage.scene.city('istanbul')).toBeNull();
    expect(stage.scene.person('istanbul', 'istanbul-0')).toBeNull();
    stage.scene.setPeople('istanbul', peopleOf('istanbul', 3), 3);
    stage.settle();
    expect(stage.faces('istanbul')).toEqual([]);
  });
});
describe('changes after people are loaded', () => {
  it('a city whose faces arrive after its people still has its cluster', () => {
    const stage = new Stage(
      PHONE,
      citiesOf().map((city) => ({ ...city, faces: [] })),
    );
    stage.scene.setPeople('istanbul', peopleOf('istanbul', 50), 230);
    stage.scene.setCities(citiesOf());
    stage.settle();
    expect(
      stage
        .faces('istanbul')
        .map((node) => node.id)
        .sort(),
    ).toEqual([0, 1, 2, 3, 4].map((index) => `istanbul-${index}`));
  });
  it('the cluster follows a new number of members', () => {
    const stage = fullIstanbul();
    stage.scene.setCities(
      citiesOf().map((city) => (city.key === 'istanbul' ? { ...city, count: 120 } : city)),
    );
    const { cluster, nodes } = stage.scene.city('istanbul');
    const held = nodes.flatMap((node) => (node.slot ? [node.slot] : []));
    expect(cluster.slots).toHaveLength(4);
    expect(new Set(held)).toEqual(new Set(cluster.slots));
    expect(held).toHaveLength(4);
  });
  it('somebody else takes the place of a face that left', () => {
    const stage = fullIstanbul();
    stage.scene.setPeople('istanbul', peopleOf('istanbul', 230).slice(1), 229);
    stage.settle();
    const { cluster } = stage.scene.city('istanbul');
    expect(new Set(stage.faces('istanbul').map((node) => node.slot))).toEqual(new Set(cluster.slots));
  });
  it.each([true, false])('nobody moves when one member joins (sea: %s)', (coast) => {
    const stage = new Stage();
    if (coast) stage.scene.setLand(onLand);
    const people = peopleOf('istanbul', 231);
    stage.scene.setPeople('istanbul', people.slice(0, 230), 230);
    const before = seatsById(stage.seated('istanbul'));
    stage.scene.setPeople('istanbul', people, 231);
    const after = seatsById(stage.seated('istanbul'));
    for (const [id, seat] of before) expect(after.get(id)).toBe(seat);
    expect(new Set(after.values()).size).toBe(231);
  });
  it('everybody has a seat even when the total is too small', () => {
    const stage = new Stage();
    stage.scene.setPeople('konya', peopleOf('konya', 30), 10);
    const nodes = stage.seated('konya');
    expect(nodes).toHaveLength(30);
    expect(new Set(nodes.map(seatKey)).size).toBe(30);
  });
  it('the larger city keeps its place where two clusters touch, whatever the order', () => {
    const hidden = (stage) => {
      stage.settle();
      return stage.scene.cities
        .filter((node) => node.near && !node.shown)
        .map((node) => node.city.key)
        .sort();
    };
    for (const cities of [citiesOf(), citiesOf().reverse()]) {
      const small = hidden(new Stage(PHONE, cities));
      expect(small).toContain('yalova');
      for (const key of ['istanbul', 'ankara', 'izmir', 'bursa']) expect(small).not.toContain(key);
    }
  });
});
describe('who gets room', () => {
  const overlaps = (faces, spare) =>
    faces.flatMap((a, i) =>
      faces
        .slice(i + 1)
        .filter((b) => Math.hypot(a.x - b.x, a.y - b.y) < ((a.size + b.size) / 2) * spare)
        .map((b) => [a.id, b.id]),
    );
  it('faces in a city never cover each other', () => {
    for (const size of SCREENS) {
      const stage = fullIstanbul(size).enter('istanbul', 'istanbul-200');
      expect(stage.faces().length).toBeGreaterThan(5);
      expect(overlaps(stage.faces(), 1)).toEqual([]);
    }
  });
  it("clusters of different cities never cover each other's faces", () => {
    for (const size of SCREENS) {
      const stage = new Stage(size);
      stage.settle();
      const faces = stage.faces();
      const bad = overlaps(faces, 1).filter(([a, b]) => {
        const cityOf = (id) => faces.filter((node) => node.id === id);
        return !cityOf(a).some((x) => cityOf(b).some((y) => x.city === y.city));
      });
      expect(bad).toEqual([]);
    }
  });
  it('the selected person is always there, the largest and on top', () => {
    for (const size of [PHONE, WIDE]) {
      const stage = fullIstanbul(size).enter('istanbul');
      const without = stage.seated('istanbul').filter((node) => !node.shown);
      expect(without.length).toBeGreaterThan(100);
      for (const { id } of without.filter((_, index) => index % 23 === 0)) {
        stage.focus = inCity('istanbul', id);
        stage.settle();
        const node = stage.scene.person('istanbul', id);
        expect(node.shown).toBe(true);
        expect(node.alpha).toBe(1);
        if (!stage.scene.visible.includes(node)) continue;
        expect(stage.scene.visible.at(-1)).toBe(node);
        expect(node.size).toBe(Math.max(...stage.faces().map((face) => face.size)));
      }
    }
  });
  it('no face stands under the whole name that the page writes', () => {
    const stage = fullIstanbul().enter('istanbul');
    const under = (chosen) => {
      const top = chosen.y + chosen.size / 2;
      return stage
        .faces()
        .filter(
          (node) =>
            node !== chosen &&
            Math.abs(node.x - chosen.x) < wholeNameHalf(110) - 2 + node.size / 2 &&
            node.y - 2 + node.size / 2 > top &&
            node.y + 2 - node.size / 2 < top + WHOLE_NAME,
        );
    };
    let before = 0;
    for (const { id } of stage.seated('istanbul').filter((_, index) => index % 23 === 0)) {
      stage.focus = inCity('istanbul', id);
      const chosen = stage.scene.person('istanbul', id);
      stage.wholeName = 0;
      stage.settle();
      before += under(chosen).length;
      stage.wholeName = 110;
      stage.settle();
      expect(under(chosen)).toEqual([]);
      expect(stage.faces().length).toBeGreaterThan(5);
    }
    expect(before).toBeGreaterThan(0);
  });
  it('the viewer comes first, then people with something to say', () => {
    for (const size of [PHONE, WIDE]) {
      const extra = [];
      extra[150] = { me: true };
      const stage = fullIstanbul(size, extra).enter('istanbul');
      const members = stage.seated('istanbul').filter((node) => stage.scene.visible.includes(node));
      expect(stage.scene.person('istanbul', 'istanbul-150').shown).toBe(true);
      const share = (open) => {
        const group = members.filter((node) => node.person.open === open && !node.person.me);
        return group.filter((node) => node.shown).length / group.length;
      };
      expect(share(true)).toBeGreaterThan(share(false) * 1.5);
    }
  });
  it('a face that is hidden for room keeps a light on the map', () => {
    const stage = fullIstanbul().enter('istanbul');
    const lights = stage.scene.visible.filter((node) => !node.shown && node.person);
    expect(lights.length).toBeGreaterThan(20);
  });
});
describe('no flicker', () => {
  const shownIds = (stage) =>
    stage
      .faces()
      .map((node) => node.id)
      .sort();
  it('the same frame again shows the same people', () => {
    for (const size of SCREENS) {
      const stage = fullIstanbul(size);
      stage.settle();
      const country = shownIds(stage);
      for (let i = 0; i < 5; i += 1) stage.frame();
      expect(shownIds(stage)).toEqual(country);
      stage.enter('istanbul');
      const city = shownIds(stage);
      for (let i = 0; i < 5; i += 1) stage.frame();
      expect(shownIds(stage)).toEqual(city);
    }
  });
  it('a hand that trembles by one px makes nobody blink', () => {
    for (const enter of [false, true]) {
      const stage = fullIstanbul();
      if (enter) stage.enter('istanbul');
      stage.settle();
      const rest = { ...stage.view };
      const degree = kmPerPx(rest.zoom, PHONE.height) / 111.2;
      const everybody = stage.scene.cities.flatMap((node) => node.nodes);
      const shown = new Map(everybody.map((node) => [node, node.shown]));
      const changes = new Map();
      for (let i = 0; i < 60; i += 1) {
        const side = i % 2 ? 1 : -1;
        stage.view = {
          lat: rest.lat + side * degree,
          lon: rest.lon - side * degree,
          zoom: rest.zoom * (1 + side * 0.002),
        };
        stage.frame();
        for (const [node, was] of shown) {
          if (node.shown === was) continue;
          shown.set(node, node.shown);
          changes.set(node.id, (changes.get(node.id) ?? 0) + 1);
        }
      }
      // A face at the very limit may give way once; it must not come back and forth.
      expect(changes.size).toBeLessThanOrEqual(2);
      expect([...changes.values()].filter((count) => count > 1)).toEqual([]);
    }
  });
  it('nodes and seats survive a new list of the same cities', () => {
    const stage = fullIstanbul().enter('istanbul');
    const before = shownIds(stage);
    const nodes = [...stage.scene.city('istanbul').nodes];
    stage.scene.setCities(citiesOf());
    expect(stage.scene.city('istanbul').nodes).toEqual(nodes);
    expect(stage.frame()).toBe(false);
    expect(shownIds(stage)).toEqual(before);
  });
});
describe('taps', () => {
  it('finds the face under a finger, and nobody on empty ground', () => {
    const stage = fullIstanbul().enter('istanbul');
    for (const face of stage.faces('istanbul')) {
      expect(stage.scene.personAt(face.x, face.y, 'istanbul')).toBe(face);
      expect(stage.scene.personAt(face.x + 6, face.y - 6, 'istanbul')).toBe(face);
    }
    expect(stage.scene.personAt(-900, -900, 'istanbul')).toBeNull();
  });
  it('finds the light of somebody without room, but only in the open city', () => {
    const stage = fullIstanbul().enter('istanbul');
    const light = stage.scene.visible.find(
      (node) =>
        !node.shown &&
        node.person &&
        stage.faces().every((face) => Math.hypot(face.x - node.x, face.y - node.y) > 45),
    );
    expect(light).toBeDefined();
    expect(stage.scene.personAt(light.x, light.y, 'istanbul')).toBe(light);
    expect(stage.scene.personAt(light.x, light.y, null)).toBeNull();
  });
  it('finds a city by its faces and by its name, and not beside it', () => {
    const stage = new Stage(WIDE);
    stage.settle();
    const { zoom } = stage.view;
    for (const key of ['istanbul', 'ankara', 'konya', 'antalya']) {
      const node = stage.scene.city(key);
      expect(stage.scene.cityAt(node.x, node.y, zoom)).toBe(node);
      expect(stage.scene.cityAt(node.x, node.y + node.cluster.down + 14, zoom)).toBe(node);
    }
    expect(stage.scene.cityAt(-500, -500, zoom)).toBeNull();
  });
  it('no city is under a finger once its people have spread', () => {
    const stage = fullIstanbul().enter('istanbul');
    const { x, y } = stage.scene.city('istanbul');
    expect(stage.scene.cityAt(x, y, stage.view.zoom)?.city.key).not.toBe('istanbul');
  });
  it('knows the closest city to a place', () => {
    const { scene } = new Stage();
    expect(scene.nearestCity({ lat: 41.1, lon: 29.05 }).node.city.key).toBe('istanbul');
    expect(scene.nearestCity({ lat: 40, lon: 32.8 }).node.city.key).toBe('ankara');
    expect(new MapScene().nearestCity(ISTANBUL)).toBeNull();
  });
});
describe('screens', () => {
  it('the whole city fits the free part of every screen', () => {
    for (const size of SCREENS) {
      const stage = fullIstanbul(size).enter('istanbul');
      const inside = stage
        .seated('istanbul')
        .filter((node) => node.x > 0 && node.x < size.width && node.y > 0 && node.y < size.height);
      expect(inside.length).toBeGreaterThan(230 * 0.75);
      expect(stage.scene.city('istanbul').zoom).toBeGreaterThan(stage.scene.countryZoom * 1.5);
    }
  });
  it('a resize gives new scales and keeps the people', () => {
    const stage = fullIstanbul();
    const phone = { country: stage.scene.countryZoom, nodes: stage.scene.city('istanbul').nodes };
    stage.scene.setSize(WIDE, 560);
    expect(stage.scene.countryZoom).not.toBe(phone.country);
    expect(stage.scene.city('istanbul').nodes).toBe(phone.nodes);
  });
  it('a frame with 230 people and 60 cities is cheap', () => {
    const stage = fullIstanbul(WIDE).enter('istanbul');
    const times = Array.from({ length: 60 }, () => {
      const started = performance.now();
      stage.frame();
      return performance.now() - started;
    }).sort((a, b) => a - b);
    // Far below 0.1 ms in a browser; the test sandbox is much slower.
    expect(times[30]).toBeLessThan(16);
  });
});
describe('a globe that stops early', () => {
  it('keeps its cities closed in the country view and opens them on the way in, on every screen', () => {
    const low = [
      { width: 844, height: 390 },
      { width: 667, height: 375 },
    ];
    const cities = citiesOf([['istanbul', 41.01, 28.98]]).map((city) => ({ ...city, count: 24 }));
    for (const maxZoom of [8, 10, 16, 40])
      for (const size of [...SCREENS, ...low]) {
        const stage = new Stage(size, cities);
        stage.scene = new MapScene({ region: REGION, maxZoom });
        stage.scene.setSize(size, Math.max(200, size.height - 140));
        stage.scene.setCities(cities);
        stage.scene.setPeople('istanbul', peopleOf('istanbul', 24), 24);
        stage.view = stage.countryView();
        stage.settle();
        const node = stage.scene.city('istanbul');
        expect(node.spread).toBe(0);
        stage.enter('istanbul');
        expect(node.zoom).toBeLessThanOrEqual(maxZoom);
        expect(node.zoom).toBeGreaterThan(stage.scene.countryZoom * 1.4);
        expect(node.spread).toBe(1);
        // A phone on its side has room for a part of them, not for one alone.
        expect(stage.faces('istanbul').length).toBeGreaterThanOrEqual(8);
      }
  });
  it('still gives the people of a small city room of their own', () => {
    const cities = citiesOf([['istanbul', 41.01, 28.98]]).map((city) => ({ ...city, count: 20 }));
    const shown = (maxZoom) => {
      const stage = new Stage(PHONE, cities);
      stage.scene = new MapScene({ region: REGION, maxZoom });
      stage.scene.setSize(PHONE, 520);
      stage.scene.setCities(cities);
      stage.scene.setPeople('istanbul', peopleOf('istanbul', 20), 20);
      stage.enter('istanbul');
      expect(stage.view.zoom).toBeLessThanOrEqual(maxZoom);
      expect(stage.scene.countryZoom).toBeLessThan(stage.view.zoom / 1.5);
      return stage.faces('istanbul').length;
    };
    expect(shown(10)).toBeGreaterThanOrEqual(shown(40) - 1);
    expect(shown(10)).toBeGreaterThan(12);
  });
  it('keeps the two sides of the date line together', () => {
    const stage = new Stage(
      PHONE,
      citiesOf([
        ['a', 52, 179.9],
        ['b', 52, -179.9],
      ]),
    );
    const [a, b] = stage.scene.cities;
    expect(Math.hypot(a.ox - b.ox, a.oy - b.oy)).toBeGreaterThan(10);
  });
});
