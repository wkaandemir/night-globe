import { describe, expect, it } from 'vitest';
import { citiesOf, HOME, MapStage, peopleOf, PLACES } from './people-helpers.js';
import { placeAt } from '../src/people/geometry.js';
const OPEN = ['istanbul', 'ankara', 'izmir', 'kocaeli'];
const LIGHT = Object.fromEntries(PLACES.map(([key, lat, lon]) => [key, { lat, lon }]));
/** Twelve cities; the ones in `open` have something to say. */
const cities = (open = OPEN) =>
  citiesOf(PLACES.slice(0, 12)).map((city) => ({
    ...city,
    says: open.includes(city.key) ? `Words from ${city.name}` : null,
  }));
const SINOP = ['sinop', 42.03, 35.15];
const SMALL = { width: 360, height: 640 };
const WIDE = { width: 1440, height: 900 };
const stageOf = (options = {}) => new MapStage({ cities: cities(), ...options });
/** A stage at rest in a city; flights take no time. */
function inCity(key = 'istanbul', people = peopleOf(key, 60), options = {}) {
  const stage = stageOf({ reducedMotion: true, ...options });
  stage.map.openCity(key);
  stage.map.setPeople(key, people, people.length);
  stage.settle();
  return stage;
}
describe('the way in and out', () => {
  it('starts in the world: nothing to tell, nothing drawn, no frames', () => {
    const stage = stageOf();
    expect(stage.settle()).toBe(true);
    expect(stage.map.mode()).toBe('world');
    expect(stage.told()).toEqual([]);
    expect(stage.canvas?.pen.pictures).toBe(0);
    expect(stage.asleep).toBe(true);
  });
  it('opens the country at the light under a tap', () => {
    const stage = stageOf({ view: { ...HOME, zoom: 0.8 } });
    stage.settle();
    const { x, y } = stage.at(LIGHT.izmir);
    stage.tap(x - 8, y + 8);
    expect(stage.told()).toEqual(['country izmir', 'card izmir']);
    expect(stage.settle()).toBe(true);
    expect(stage.canvas?.pen.pictures).toBeGreaterThan(20);
    expect(stage.told()).toEqual([]);
  });
  it('does nothing for a tap beside the globe', () => {
    const stage = stageOf({ view: { ...HOME, zoom: 0.8 } });
    stage.settle();
    stage.tap(6, 6);
    expect(stage.told()).toEqual([]);
    expect(stage.asleep).toBe(true);
  });
  it('opens a city from its faces and tells it as the flight starts', () => {
    const stage = stageOf();
    stage.map.openCountry('istanbul');
    stage.settle();
    stage.told();
    const before = stage.globe.view;
    const { x, y } = stage.at(LIGHT.istanbul);
    stage.tap(x, y);
    expect(stage.told()).toEqual(['city istanbul']);
    expect(stage.globe.view).toEqual(before);
    stage.settle();
    expect(stage.globe.view.zoom).toBeGreaterThan(before.zoom * 3);
  });
  it('keeps the country zoom when another city is chosen on the way back', () => {
    const stage = stageOf();
    stage.map.openCountry('istanbul');
    stage.settle();
    const { zoom } = stage.globe.view;
    stage.map.openCity('istanbul');
    stage.settle();
    stage.map.openCountry('istanbul');
    stage.run(100);
    expect(stage.globe.view.zoom).toBeGreaterThan(zoom * 1.6);
    stage.map.openCountry('ankara');
    stage.settle();
    expect(stage.globe.view.zoom).toBeCloseTo(zoom, 2);
  });
  it('keeps the edge between world and country calm', () => {
    const stage = stageOf({ reducedMotion: true });
    stage.map.openCountry('ankara');
    stage.settle();
    stage.told();
    const steps = [2.7, 2.55, 2.7, 2.85, 2.95, 2.7].map((zoom) => {
      stage.wheel(zoom);
      return stage.told();
    });
    expect(steps).toEqual([[], ['world'], [], [], ['country ankara', 'card ankara'], []]);
  });
  it('keeps the edge between country and city calm', () => {
    const stage = inCity();
    const { zoom } = stage.globe.view;
    stage.told();
    const modes = [0.55, 0.47, 0.55, 0.6, 0.66, 0.55].map((share) => {
      stage.wheel(zoom * share);
      return stage.map.mode();
    });
    expect(modes).toEqual(['city', 'country', 'country', 'country', 'city', 'city']);
  });
  it('changes the city when the map is dragged over to the next one', () => {
    const stage = inCity();
    stage.told();
    stage.drag({ lat: 40.87, lon: 29.5 });
    expect(stage.told()).toEqual(['country istanbul', 'person null', 'card istanbul']);
    stage.drag({ lat: 40.7, lon: 29.9 });
    expect(stage.told()).toEqual(['city kocaeli']);
  });
  it('clears the faces on the way out and sleeps', () => {
    const stage = inCity('istanbul', undefined, { reducedMotion: false });
    expect(stage.canvas?.pen.pictures).toBeGreaterThan(20);
    stage.told();
    stage.map.openWorld();
    expect(stage.told()).toEqual(['world', 'person null']);
    expect(stage.settle()).toBe(true);
    expect(stage.globe.view).toEqual(HOME);
    expect(stage.canvas?.pen.pictures).toBe(0);
    expect(stage.asleep).toBe(true);
  });
  it('goes back to the country when the open city is gone', () => {
    const stage = inCity();
    stage.told();
    stage.map.setCities(cities().filter((city) => city.key !== 'istanbul'));
    expect(stage.told()).toEqual(['country ankara', 'person null', 'card ankara']);
  });
  it('moves the choice on when the chosen city has nothing open any more', () => {
    const stage = stageOf({ reducedMotion: true });
    stage.map.openCountry('ankara');
    stage.settle();
    stage.told();
    stage.map.setCities(cities(['istanbul', 'izmir']));
    expect(stage.told()).toEqual(['card istanbul']);
  });
  it('chooses no city when none has anything open', () => {
    const stage = stageOf({ cities: cities([]), reducedMotion: true });
    stage.map.openCountry();
    stage.drag({ lon: 33 });
    expect(stage.told()).toEqual(['country', 'card null']);
  });
});
describe('a zoom from the world', () => {
  const world = (lat, lon) => stageOf({ cities: citiesOf(PLACES), view: { lat, lon, zoom: 1.1 } });
  const fingers = (stage, x = 195, y = 422) => {
    stage.pointer('down', x - 40, y);
    stage.pointer('down', x + 40, y, { pointerId: 2 });
  };
  const zoomTo = (stage, zoom) => {
    const from = stage.globe.view.zoom;
    for (let i = 1; i <= 12; i += 1) {
      stage.globe.setView({ zoom: from + ((zoom - from) * i) / 12 });
      stage.run(32);
    }
  };
  it.each([
    [
      'two fingers',
      (stage) => {
        fingers(stage);
        zoomTo(stage, 3.2);
      },
    ],
    [
      'the wheel',
      (stage) => {
        for (let zoom = 1.2; zoom < 3.3; zoom += 0.2) stage.wheel(zoom);
      },
    ],
  ])('leads to the people from an empty place, with %s', (_, zoomIn) => {
    const stage = world(0, 37);
    zoomIn(stage);
    expect(stage.map.mode()).toBe('country');
    expect(stage.told().every((line) => !line.startsWith('city'))).toBe(true);
    const { lat, lon } = stage.globe.view;
    expect(lat).toBeGreaterThan(35);
    expect(lat).toBeLessThan(43);
    expect(lon).toBeGreaterThan(25);
    expect(lon).toBeLessThan(45);
  });
  it('goes to the city that was meant, not to the largest', () => {
    const stage = world(50, 12);
    fingers(stage);
    zoomTo(stage, 3.2);
    expect(stage.map.mode()).toBe('country');
    const berlin = stage.at(LIGHT.berlin);
    expect(berlin.x).toBeGreaterThan(0);
    expect(berlin.x).toBeLessThan(390);
    expect(berlin.y).toBeGreaterThan(60);
    expect(berlin.y).toBeLessThan(664);
  });
  it('leaves the globe alone where nobody lives near, and on the way out', () => {
    const pacific = world(-45, -140);
    fingers(pacific);
    zoomTo(pacific, 2.4);
    expect(pacific.globe.view).toEqual({ lat: -45, lon: -140, zoom: 2.4 });
    const out = world(0, 37);
    out.globe.setView({ zoom: 2 });
    out.run(48);
    fingers(out);
    zoomTo(out, 1.1);
    expect(out.globe.view.lat).toBe(0);
    expect(out.globe.view.lon).toBeCloseTo(37, 9);
  });
  it('looks for the people again when the wheel turns somewhere else later', () => {
    const stage = world(0, 37);
    stage.wheel(1.3);
    const first = stage.globe.view;
    expect(first.lat).toBeGreaterThan(0);
    stage.run(600);
    stage.globe.setView({ lat: 40, lon: -76, zoom: 1.3 });
    stage.run(48);
    for (let zoom = 1.4; zoom < 3.3; zoom += 0.2) stage.wheel(zoom);
    expect(stage.globe.view.lon).toBeLessThan(-60);
  });
});
describe('flights', () => {
  const flying = () => {
    const stage = stageOf();
    stage.map.openCountry('istanbul');
    stage.settle();
    stage.map.openCity('istanbul');
    stage.run(450);
    return stage;
  };
  const goal = (() => {
    const stage = flying();
    stage.settle();
    return stage.globe.view;
  })();
  it.each([
    [
      'a finger that moves',
      (stage) => {
        stage.pointer('down', 100, 300);
        stage.pointer('move', 110, 300);
      },
    ],
    [
      'a second finger',
      (stage) => {
        stage.pointer('down', 100, 300);
        stage.pointer('down', 200, 300, { pointerId: 2 });
      },
    ],
    ['the wheel', (stage) => stage.wheel()],
  ])('%s stops a flight', (_, touch) => {
    const stage = flying();
    touch(stage);
    const { view } = stage.globe;
    stage.run(1500);
    expect(stage.globe.view).toEqual(view);
    expect(view.zoom).toBeLessThan(goal.zoom * 0.9);
  });
  it.each([
    [
      'a finger that rests and trembles',
      (stage) => {
        stage.pointer('down', 100, 300);
        stage.pointer('move', 105, 304);
        stage.run(600);
        stage.pointer('up', 105, 304);
      },
    ],
    ['the mouse passing by', (stage) => stage.pointer('move', 200, 300, { pointerType: 'mouse' })],
    [
      'the right mouse button',
      (stage) => {
        stage.pointer('down', 100, 300, { pointerType: 'mouse', button: 2 });
        stage.pointer('move', 200, 300, { pointerType: 'mouse', button: 2 });
      },
    ],
  ])('%s does not stop a flight', (_, touch) => {
    const stage = flying();
    stage.told();
    touch(stage);
    stage.settle();
    expect(stage.globe.view).toEqual(goal);
    expect(stage.told()).toEqual([]);
  });
  it('stops under a finger that was already moving the map', () => {
    const stage = stageOf();
    stage.map.openCity('istanbul', 'istanbul-31');
    stage.settle();
    stage.pointer('down', 100, 300);
    stage.pointer('move', 140, 300);
    stage.map.setPeople('istanbul', peopleOf('istanbul', 60), 60);
    stage.run(100);
    stage.pointer('move', 150, 300);
    const { view } = stage.globe;
    stage.run(600);
    expect(stage.globe.view).toEqual(view);
  });
  it('follows the room the cards leave, but only while nobody moved the map', () => {
    const insets = {
      country: { top: 60, bottom: 180 },
      city: { top: 60, bottom: 320 },
    };
    const stage = inCity('istanbul', undefined, { reducedMotion: false });
    const middle = placeAt(stage.globe.view, stage.size, 5, 195, 342);
    stage.map.setInsets(insets);
    stage.settle();
    const now = stage.at(middle);
    expect(Math.hypot(now.x - 195, now.y - 292)).toBeLessThan(2);
    stage.drag({ lon: stage.globe.view.lon + 0.02 });
    stage.settle();
    const { view } = stage.globe;
    stage.map.setInsets({ ...insets, city: { top: 60, bottom: 220 } });
    stage.settle();
    expect(stage.globe.view).toEqual(view);
  });
  it('follows the people out of the sea when the land is known late', () => {
    const stage = inCity('istanbul', peopleOf('istanbul', 40));
    const before = stage.globe.view;
    const onLand = ({ lat }) => lat > 41;
    stage.map.setLand(onLand);
    stage.settle();
    expect(stage.globe.view.lat).toBeGreaterThan(before.lat);
  });
  it('brings the place under a double tap closer, and rests at the closest zoom', () => {
    const stage = inCity('ankara', []);
    const double = () => {
      for (let i = 0; i < 2; i += 1) {
        stage.pointer('down', 80, 600);
        stage.pointer('up', 80, 600);
      }
      return stage.settle();
    };
    const place = placeAt(stage.globe.view, stage.size, 5, 80, 600);
    for (let i = 0; i < 3; i += 1) {
      expect(double()).toBe(true);
      const now = stage.at(place);
      expect(Math.hypot(now.x - 80, now.y - 600)).toBeLessThan(3);
    }
    expect(stage.globe.view.zoom).toBeCloseTo(40);
  });
  it('comes to rest at the closest zoom when it flies there', () => {
    const stage = stageOf();
    stage.map.openCity('ankara');
    stage.settle();
    for (let i = 0; i < 4; i += 1) {
      stage.pointer('down', 80, 600);
      stage.pointer('up', 80, 600);
      if (i % 2) expect(stage.settle()).toBe(true);
    }
  });
});
describe('who is chosen', () => {
  it('chooses the first open person as people come, and keeps the choice page by page', () => {
    const stage = stageOf({ reducedMotion: true });
    stage.map.openCity('istanbul');
    expect(stage.told()).toEqual(['city istanbul']);
    for (const count of [30, 60, 90]) {
      stage.map.setPeople('istanbul', peopleOf('istanbul', count), 90);
      stage.settle();
    }
    expect(stage.told()).toEqual(['person istanbul-4']);
  });
  it('waits for the person it was asked for', () => {
    const stage = stageOf({ reducedMotion: true });
    stage.map.openCity('istanbul', 'istanbul-50');
    stage.map.setPeople('istanbul', peopleOf('istanbul', 30), 60);
    expect(stage.told()).toEqual(['city istanbul']);
    stage.map.setPeople('istanbul', peopleOf('istanbul', 60), 60);
    expect(stage.told()).toEqual(['person istanbul-50']);
  });
  it('chooses somebody else when everybody is here but the one it was asked for', () => {
    const stage = stageOf({ reducedMotion: true });
    stage.map.openCity('istanbul', 'somebody who left');
    stage.map.setPeople('istanbul', peopleOf('istanbul', 60), 60);
    expect(stage.told()).toEqual(['city istanbul', 'person istanbul-4']);
  });
  it('finds the person when the page answers with people at once', () => {
    const stage = stageOf({
      reducedMotion: true,
      onMode: (mode, key) => {
        if (mode === 'city' && key) stage.map.setPeople(key, peopleOf(key, 60), 60);
      },
    });
    stage.map.openCity('istanbul', 'istanbul-50');
    expect(stage.person).toBe('istanbul-50');
  });
  /** The view that has this person in the middle of the free part. */
  const viewOf = (stage, id) => {
    stage.map.selectPerson(id);
    stage.settle();
    return stage.globe.view;
  };
  it('chooses the open person whom the finger brings to the middle', () => {
    const stage = inCity();
    const views = ['istanbul-22', 'istanbul-13', 'istanbul-4'].map((id) => viewOf(stage, id));
    stage.told();
    stage.drag(views[1]);
    expect(stage.told()).toEqual(['person istanbul-13']);
    stage.drag(views[0]);
    expect(stage.told()).toEqual(['person istanbul-22']);
  });
  it('keeps the chosen person a little longer than halfway to the next one', () => {
    const stage = inCity();
    const [a, b] = ['istanbul-4', 'istanbul-13'].map((id) => viewOf(stage, id));
    const between = (t) => ({
      lat: a.lat + (b.lat - a.lat) * t,
      lon: a.lon + (b.lon - a.lon) * t,
    });
    viewOf(stage, 'istanbul-4');
    stage.told();
    stage.drag(between(0.54));
    expect(stage.told()).toEqual([]);
    stage.drag(between(0.7));
    expect(stage.told()).toEqual(['person istanbul-13']);
  });
  it.each(['istanbul-13', 'istanbul-1'])('chooses %s under a tap, with a card or without', (id) => {
    const stage = inCity();
    const seat = placeAt(viewOf(stage, id), stage.size, 5, 195, 342);
    viewOf(stage, 'istanbul-4');
    stage.told();
    const { x, y } = stage.at(seat);
    stage.tap(x, y);
    stage.settle();
    expect(stage.told()).toEqual([`person ${id}`]);
  });
  it('stays quiet after the cards were put away, until somebody is tapped', () => {
    const stage = inCity();
    const view = viewOf(stage, 'istanbul-13');
    viewOf(stage, 'istanbul-4');
    stage.map.selectPerson(null);
    expect(stage.told().at(-1)).toBe('person null');
    stage.drag(view);
    stage.map.setPeople('istanbul', peopleOf('istanbul', 90), 90);
    stage.settle();
    expect(stage.told()).toEqual([]);
    stage.tap(195, 342);
    expect(stage.told()).toEqual(['person istanbul-13']);
    stage.drag({ lon: view.lon - 0.12 });
    expect(stage.told()).toHaveLength(1);
  });
  it('chooses nobody in a city without anything open', () => {
    const people = peopleOf('bursa', 30).map((person) => ({
      ...person,
      open: false,
    }));
    const stage = inCity('bursa', people);
    stage.drag({ lon: stage.globe.view.lon + 0.03 });
    stage.settle();
    expect(stage.told()).toEqual(['city bursa']);
  });
  it('gives the choice to somebody else when the chosen one leaves', () => {
    const stage = inCity();
    stage.told();
    stage.map.setPeople(
      'istanbul',
      peopleOf('istanbul', 60).filter(({ id }) => id !== 'istanbul-4'),
      59,
    );
    expect(stage.told()).toEqual(['person istanbul-13']);
  });
  it.each([
    ['a small city on a phone', 'sinop', 12, {}, 220],
    ['a full city on a phone', 'istanbul', 230, {}, 300],
    ['a full city on a small phone', 'istanbul', 230, { size: SMALL }, 230],
    ['the same with large letters', 'istanbul', 230, { size: SMALL }, 380],
    ['a full city on a wide page', 'istanbul', 230, { size: WIDE }, 220],
  ])(
    'opens with the chosen face whole, wherever it sits: %s',
    (_, key, count, options, bottom) => {
      const [, lat, lon] = [...PLACES, SINOP].find(([name]) => name === key);
      const city = { ...citiesOf([[key, lat, lon]])[0], count };
      const hidden = [];
      for (let open = 0; open < Math.min(count, 60); open += 1) {
        const id = `${key}-${open}`;
        const people = peopleOf(key, count).map((person) => ({
          ...person,
          open: person.id === id,
        }));
        const stage = stageOf({
          reducedMotion: true,
          ...options,
          cities: [city],
          insets: { country: { top: 60, bottom }, city: { top: 60, bottom } },
        });
        const { width, height } = stage.size;
        // As the people come in, and once more when they are already here.
        const views = ['first', 'again'].map((visit) => {
          stage.map.openCity(key);
          if (visit === 'first') stage.map.setPeople(key, people, count);
          stage.settle();
          expect(stage.person).toBe(id);
          const { view } = stage.globe;
          stage.map.openCountry();
          stage.settle();
          return view;
        });
        stage.map.openCity(key);
        const middle = (60 + height - bottom) / 2;
        const seat = placeAt(viewOf(stage, id), stage.size, 5, width / 2, middle);
        for (const view of views) {
          stage.globe.setView(view);
          const { x, y } = stage.at(seat);
          // Beside the edges, under the fade of the top bar, over the cards with its name.
          const whole = x >= 41 && x <= width - 41 && y >= 114 && y + 61 <= height - bottom - 2;
          if (!whole) hidden.push(`${id} ${Math.round(x)},${Math.round(y)}`);
        }
      }
      expect(hidden).toEqual([]);
    },
    30_000,
  );
  it('leaves the city where it is when the chosen person is in sight', () => {
    const people = peopleOf('istanbul', 60);
    const nobody = people.map((person) => ({ ...person, open: false }));
    const [chosen, none] = [people, nobody].map((list) => inCity('istanbul', list));
    expect(chosen.person).toBe('istanbul-4');
    expect(none.person).toBeUndefined();
    const { lat, lon } = none.globe.view;
    expect(chosen.globe.view.lat).toBeCloseTo(lat, 8);
    expect(chosen.globe.view.lon).toBeCloseTo(lon, 8);
  });
  it('tells a tap on empty ground', () => {
    const stage = inCity('ankara', []);
    stage.told();
    stage.tap(80, 600);
    expect(stage.told()).toEqual(['empty']);
  });
});
describe('the page around it', () => {
  it('does not turn the globe back when data comes while it spins', () => {
    const stage = stageOf({ spin: true });
    stage.map.openWorld();
    stage.settle();
    expect(stage.globe.spinning).toBe(true);
    for (let i = 0; i < 20; i += 1) {
      stage.globe.setView({ lon: stage.globe.view.lon - 1 });
      stage.run(32);
    }
    const { view } = stage.globe;
    stage.map.setCities(cities());
    stage.map.setInsets({
      country: { top: 60, bottom: 90 },
      city: { top: 60, bottom: 90 },
    });
    stage.settle();
    expect(stage.globe.view).toEqual(view);
    stage.map.openCountry();
    expect(stage.globe.spinning).toBe(false);
  });
  it('frames the world again after a turn of the phone, also when the cities came later', () => {
    const stage = new MapStage();
    stage.map.openWorld();
    stage.settle();
    stage.map.setCities(cities());
    stage.settle();
    stage.resize(844, 390);
    stage.settle();
    expect(stage.globe.view).toEqual({ ...HOME, zoom: 1.6 });
  });
  it('keeps the person in the middle when the phone turns, at rest and on the way', () => {
    const fresh = inCity('istanbul', undefined, {
      size: { width: 844, height: 390 },
    });
    const rest = inCity();
    const way = stageOf();
    way.map.openCity('istanbul');
    way.map.setPeople('istanbul', peopleOf('istanbul', 60), 60);
    way.run(500);
    for (const stage of [rest, way]) {
      stage.told();
      stage.resize(844, 390);
      stage.settle();
      expect(stage.told()).toEqual([]);
      expect(stage.globe.view.zoom).toBeCloseTo(fresh.globe.view.zoom, 3);
      expect(stage.globe.view.lat).toBeCloseTo(fresh.globe.view.lat, 4);
      expect(stage.globe.view.lon).toBeCloseTo(fresh.globe.view.lon, 4);
    }
  });
  it('frames the city when its place on the page gets a size later', () => {
    const stage = stageOf({ size: { width: 0, height: 0 } });
    stage.map.openCity('istanbul');
    stage.run(3000);
    stage.resize(390, 844);
    stage.settle();
    const { x, y } = stage.at(LIGHT.istanbul);
    expect(Math.hypot(x - 195, y - 342)).toBeLessThan(2);
    expect(stage.canvas?.pen.pictures).toBeGreaterThan(0);
  });
  it('stays in the country on a tall screen', () => {
    const stage = stageOf({
      size: { width: 1080, height: 1920 },
      reducedMotion: true,
    });
    stage.map.openCountry();
    stage.settle();
    expect(stage.canvas?.pen.pictures).toBeGreaterThan(20);
    stage.drag({ lon: 33 });
    expect(stage.map.mode()).toBe('country');
  });
  it('draws with two pixels per CSS px at most', () => {
    const stage = stageOf();
    stage.page.devicePixelRatio = 3;
    stage.resize(400, 800);
    expect([stage.canvas?.width, stage.canvas?.height]).toEqual([800, 1600]);
  });
  it('finishes a flight and stops everything on pause', () => {
    const stage = stageOf({ spin: true });
    stage.map.openCity('istanbul');
    stage.run(300);
    stage.map.setPaused(true);
    expect(stage.asleep).toBe(true);
    const { view } = stage.globe;
    expect(view.zoom).toBeGreaterThan(10);
    stage.map.setPeople('istanbul', peopleOf('istanbul', 60), 60);
    stage.map.selectPerson('istanbul-13');
    stage.globe.render();
    stage.resize(400, 800);
    expect(stage.asleep).toBe(true);
    stage.told();
    stage.map.setPaused(false);
    expect(stage.settle()).toBe(true);
    expect(stage.told()).toEqual([]);
    expect(stage.canvas?.pen.pictures).toBeGreaterThan(20);
  });
  it('asks for no frames at rest when nobody has anything to say', () => {
    const stage = inCity('bursa', peopleOf('bursa', 30), {
      reducedMotion: false,
    });
    stage.run(4000);
    const { frames } = stage;
    stage.run(10_000, 100);
    expect(stage.frames - frames).toBeLessThan(3);
  });
  it('leaves nothing behind', () => {
    const stage = stageOf();
    stage.map.openCity('istanbul');
    stage.run(300);
    expect(stage.globe.scene.onAfterRender).not.toBe(stage.globe.before);
    stage.map.destroy();
    stage.map.destroy();
    expect(stage.asleep).toBe(true);
    expect(stage.watching).toBe(false);
    expect(stage.surface.listening + stage.page.listening).toBe(0);
    expect(stage.globe.scene.onAfterRender).toBe(stage.globe.before);
    expect(stage.canvas).toBeUndefined();
    const { view } = stage.globe;
    stage.told();
    stage.map.setPeople('istanbul', peopleOf('istanbul', 60), 60);
    stage.map.openCountry();
    expect(stage.asleep).toBe(true);
    stage.run(500);
    expect(stage.told()).toEqual([]);
    expect(stage.globe.view).toEqual(view);
  });
  it('forgets the next balloon when it is thrown away or put on pause', () => {
    for (const stop of ['destroy', 'pause']) {
      const stage = inCity();
      expect([stage.busy, stage.asleep]).toEqual([false, false]);
      if (stop === 'destroy') stage.map.destroy();
      else stage.map.setPaused(true);
      expect(stage.asleep, stop).toBe(true);
    }
  });
});
