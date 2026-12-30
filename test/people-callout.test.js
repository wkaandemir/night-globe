import { describe, expect, it } from 'vitest';
import { citiesOf, MapStage, peopleOf, PLACES } from './people-helpers.js';
const BOX = { width: 276, height: 150 };
const GAP = 10;
const FACE = 82;
const ROOM = {
  country: { top: 58, bottom: 70 },
  city: { top: 58, bottom: 96 },
};
const SCREENS = {
  phone: { width: 390, height: 844 },
  small: { width: 320, height: 568 },
  wide: { width: 1440, height: 900 },
};
/** Cities that all have something to say. */
const cities = (count) => citiesOf(PLACES.slice(0, count)).map((city) => ({ ...city, says: 'Words' }));
/** A stage that shows a box and keeps every place it was told. */
function stageOf(options = {}, box = BOX) {
  const places = [];
  const stage = new MapStage({
    cities: cities(12),
    insets: ROOM,
    reducedMotion: true,
    onCallout: (at) => places.push(at),
    ...options,
  });
  if (box) stage.map.setCallout(box);
  return { stage, places };
}
function inCity(options = {}, box = BOX) {
  const it = stageOf(options, box);
  it.stage.map.openCity('istanbul');
  it.stage.map.setPeople('istanbul', peopleOf('istanbul', 60), 60);
  it.stage.settle();
  return it;
}
describe('the box above the chosen face', () => {
  it.each(Object.entries(SCREENS))('is whole on the screen with the face free below it: %s', (_, size) => {
    const { stage, places } = inCity({ size });
    for (const id of ['istanbul-13', 'istanbul-22', 'istanbul-0']) {
      stage.map.selectPerson(id);
      stage.settle();
      const at = places.at(-1);
      expect(at.id).toBe(id);
      expect(at.x).toBeCloseTo(size.width / 2, 0);
      expect(at.left + at.arrow).toBeCloseTo(at.x, 0);
      expect(at.left).toBeGreaterThanOrEqual(GAP);
      expect(at.left + BOX.width).toBeLessThanOrEqual(size.width - GAP);
      expect(at.top).toBeGreaterThanOrEqual(ROOM.city.top);
      expect(at.under - FACE - GAP).toBeCloseTo(at.top + BOX.height, 0);
      expect(at.under + 28).toBeLessThan(size.height - ROOM.city.bottom);
    }
  });
  it('keeps the face free as long as the screen has room for both', () => {
    const size = { width: 844, height: 390 };
    const insets = { country: ROOM.country, city: { top: 52, bottom: 66 } };
    const { places } = inCity({ size, insets }, { width: 340, height: 110 });
    const low = places.at(-1);
    expect(low.top).toBeGreaterThanOrEqual(52);
    expect(low.under - FACE - GAP).toBeCloseTo(low.top + 110, 0);
    const tall = inCity({ size, insets }, { width: 340, height: 170 });
    expect(tall.places.at(-1)?.top).toBe(52);
  });
  it('opens with the box of the first person and moves the map only once', () => {
    const { stage, places } = inCity();
    const { view } = stage.globe;
    expect(places.filter(Boolean)).toHaveLength(1);
    stage.map.setCallout({ ...BOX });
    stage.settle();
    expect(stage.globe.view).toEqual(view);
    expect(places.filter(Boolean)).toHaveLength(1);
  });
  it('goes with the face under a finger, and stops at the sides of the screen', () => {
    const { stage, places } = inCity({ reducedMotion: false });
    stage.map.selectPerson('istanbul-4');
    stage.settle();
    const { view } = stage.globe;
    const first = places.at(-1);
    places.length = 0;
    stage.pointer('down', 195, 700);
    for (let step = 1; step <= 5; step += 1) {
      stage.pointer('move', 195 + step * 10, 700);
      stage.globe.setView({ lon: view.lon - step * 0.002 });
      stage.run(32);
      const at = places.at(-1);
      expect(at.id).toBe('istanbul-4');
      expect(at.x).toBeGreaterThan(first.x + step);
      expect(at.left + at.arrow).toBeCloseTo(at.x, 0);
      expect(at.left + BOX.width).toBeLessThanOrEqual(380);
    }
    expect(places.length).toBeGreaterThanOrEqual(5);
  });
  it('is away while the map goes to another level, and in the world', () => {
    const { stage, places } = inCity({ reducedMotion: false });
    expect(places.at(-1)?.id).toBe('istanbul-4');
    stage.map.openCountry('istanbul');
    expect(places.at(-1)).toBeNull();
    const from = places.length;
    stage.run(300);
    expect(places).toHaveLength(from);
    stage.settle();
    expect(places.at(-1)?.id).toBe('istanbul');
    stage.map.openWorld();
    expect(places.at(-1)).toBeNull();
    stage.settle();
    expect(places.at(-1)).toBeNull();
  });
  it('comes after the flight in, also when the box came while it flew', () => {
    const { stage, places } = stageOf({ reducedMotion: false }, null);
    stage.map.openCity('istanbul');
    stage.map.setPeople('istanbul', peopleOf('istanbul', 60), 60);
    stage.run(120);
    stage.map.setCallout(BOX);
    stage.run(400);
    expect(places).toEqual([]);
    expect(stage.settle()).toBe(true);
    const at = places.at(-1);
    expect(at.top).toBeGreaterThanOrEqual(ROOM.city.top);
    expect(at.under - FACE - GAP).toBeCloseTo(at.top + BOX.height, 0);
  });
  it('goes with the face and leaves the map where it is', () => {
    const { stage, places } = inCity();
    const { view } = stage.globe;
    stage.map.setCallout(null);
    expect(places.at(-1)).toBeNull();
    stage.settle();
    expect(stage.globe.view).toEqual(view);
    stage.map.setCallout(BOX);
    expect(places.at(-1)?.id).toBe('istanbul-4');
  });
  it('belongs to nobody after the person was put away', () => {
    const { stage, places } = inCity();
    stage.map.selectPerson(null);
    stage.settle();
    expect(places.at(-1)).toBeNull();
  });
  it('takes the taps on itself and on the name, not those beside it', () => {
    const { stage, places } = inCity();
    const at = places.at(-1);
    stage.told();
    stage.tap(at.left + 20, at.top + 20);
    stage.tap(at.x, at.under + 14);
    stage.settle();
    expect(stage.told()).toEqual([]);
    stage.tap(12, ROOM.city.top + 60);
    expect(stage.told()).toEqual(['empty']);
  });
  it.each(Object.entries(SCREENS))('is whole on the screen for every city of the country: %s', (_, size) => {
    const box = { width: 236, height: 120 };
    const all = cities(40);
    const { stage, places } = stageOf({ size, cities: all }, box);
    stage.map.openCountry('istanbul');
    stage.settle();
    const wrong = [];
    for (const { key } of all) {
      stage.map.openCountry(key);
      stage.settle();
      const at = places.at(-1);
      const whole =
        at?.id === key &&
        at.left >= GAP &&
        at.left + box.width <= size.width - GAP &&
        at.top >= ROOM.country.top &&
        at.top + box.height < at.under &&
        at.under < size.height - ROOM.country.bottom;
      if (!whole) wrong.push(`${key} ${JSON.stringify(at)}`);
    }
    expect(wrong).toEqual([]);
  });
  it('takes over a push that began on a button of the box', () => {
    const { stage, places } = inCity();
    stage.map.selectPerson('istanbul-22');
    stage.settle();
    const { view } = stage.globe;
    stage.map.selectPerson('istanbul-13');
    stage.settle();
    const { left, top } = places.at(-1);
    // Stands in for the browser's own class, which copies the event it is given.
    class Press {
      type;
      constructor(type, from) {
        this.type = type;
        Object.assign(this, from);
      }
    }
    const start = { clientX: left + 40, clientY: top + 120 };
    const press = new Press('pointerdown', {
      ...start,
      pointerId: 1,
      pointerType: 'touch',
      button: 0,
    });
    stage.map.take(press);
    stage.pointer('move', start.clientX + 40, start.clientY);
    stage.globe.setView(view);
    stage.pointer('up', start.clientX + 40, start.clientY);
    stage.settle();
    expect(stage.globe.view).toEqual(view);
    expect(places.at(-1)?.id).toBe('istanbul-22');
  });
  it('is never told to a page that shows none', () => {
    const { stage, places } = inCity({}, null);
    stage.map.selectPerson('istanbul-13');
    stage.settle();
    stage.map.openCountry('ankara');
    stage.settle();
    expect(places).toEqual([]);
  });
});
