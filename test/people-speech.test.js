import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMapBalloons, speakers, wordsOf, wrapText } from '../src/people/speech.js';
const widthOf = (text) => Array.from(text).length * 10;
describe('wrapText', () => {
  it('breaks between words', () => {
    expect(wrapText('bir iki üç dört', widthOf, 70, 3)).toEqual(['bir iki', 'üç dört']);
  });
  it('ends in … when the text needs more lines', () => {
    const lines = wrapText('bir iki üç dört beş altı yedi sekiz', widthOf, 80, 2);
    expect(lines).toEqual(['bir iki', 'üç dört…']);
    expect(lines.every((line) => widthOf(line) <= 80)).toBe(true);
  });
  it('breaks a word that is wider than a line', () => {
    expect(wrapText('abcdefghij kl', widthOf, 40, 5)).toEqual(['abcd', 'efgh', 'ij', 'kl']);
    expect(wrapText('abcdefghij', widthOf, 40, 1)).toEqual(['abc…']);
  });
  it('has no lines for an empty text', () => {
    expect(wrapText('  ', widthOf, 40, 3)).toEqual([]);
  });
});
function sceneOf(people, spread = 1, citySays = null) {
  const city = { city: { key: 'a', says: citySays }, near: true, spread, x: 200, y: 400 };
  const visible = people.map(({ id, x, y, name = id, says = null, me = false, slot, person }) => ({
    city,
    face: { name },
    person: person === null ? null : { id, says, me },
    slot: slot ?? null,
    x,
    y,
    size: 48,
    alpha: 1,
    shown: true,
    rippleAt: -1,
  }));
  return { cities: [city], visible };
}
const frame = (more = {}) => ({
  now: 0,
  zoom: 11,
  size: { width: 390, height: 844 },
  dpr: 2,
  mode: 'city',
  selectedCityKey: 'a',
  selectedPersonId: null,
  fadeTop: [52, 112],
  floor: 640,
  ...more,
});
const ids = (scene, more = {}, recent = []) =>
  speakers(scene, frame(more), 640, [], recent).map(({ id }) => id);
describe('speakers', () => {
  it('prefers the balloon that hides the fewest faces', () => {
    const scene = sceneOf([
      { id: 'crowded', x: 120, y: 300, says: 'Merhaba' },
      { id: 'hidden', x: 120, y: 250 },
      { id: 'free', x: 280, y: 500, says: 'Selam' },
    ]);
    expect(ids(scene)).toEqual(['free']);
  });
  it('leaves out the selected one, the viewer, the silent and the recent', () => {
    const scene = sceneOf([
      { id: 'selected', x: 80, y: 550, says: 'Bir' },
      { id: 'me', x: 300, y: 550, says: 'İki', me: true },
      { id: 'silent', x: 200, y: 450 },
      { id: 'spoke', x: 80, y: 400, says: 'Üç' },
      { id: 'same', x: 300, y: 400, says: 'Dört' },
      { id: 'left', x: 200, y: 300, says: 'Beş' },
    ]);
    const recent = [
      { id: 'spoke', text: 'Üç' },
      { id: 'other', text: 'Dört' },
    ];
    expect(ids(scene, { selectedPersonId: 'selected' }, recent)).toEqual(['left']);
  });
  it('stays inside the screen, below the top bar and above the cards', () => {
    const scene = sceneOf([
      { id: 'left', x: 40, y: 300, says: 'a' },
      { id: 'right', x: 350, y: 300, says: 'b' },
      { id: 'top', x: 200, y: 170, says: 'c' },
      { id: 'cards', x: 200, y: 620, says: 'd' },
    ]);
    expect(ids(scene)).toEqual([]);
  });
  it('does not cover the selected face or sit next to an open balloon', () => {
    const scene = sceneOf([
      { id: 'selected', x: 200, y: 300 },
      { id: 'below', x: 200, y: 360, says: 'Merhaba' },
      { id: 'far', x: 200, y: 560, says: 'Selam' },
    ]);
    expect(ids(scene, { selectedPersonId: 'selected' })).toEqual(['far']);
    const [, , far] = scene.visible;
    expect(speakers(scene, frame({ selectedPersonId: 'selected' }), 640, [far], [])).toEqual([]);
  });
  it('keeps off the box of the page and the whole name under the chosen face', () => {
    const scene = sceneOf([
      { id: 'selected', x: 195, y: 420 },
      { id: 'behind', x: 120, y: 300, says: 'Bir' },
      { id: 'name', x: 275, y: 505, says: 'İki' },
      { id: 'free', x: 195, y: 600, says: 'Üç' },
    ]);
    const callout = { x: 57, y: 220, width: 276, height: 150, name: 164 };
    expect(ids(scene, { selectedPersonId: 'selected', callout })).toEqual(['free']);
    expect(ids(scene, { selectedPersonId: 'selected' })).toHaveLength(3);
  });
  it('counts the name under a face as well', () => {
    // The balloon of "low" ends under the face of "above", over its name.
    const low = { id: 'low', x: 120, y: 360, says: 'Merhaba' };
    const free = { id: 'free', x: 280, y: 500, says: 'Selam' };
    expect(ids(sceneOf([low, free, { id: 'above', x: 120, y: 254 }]))).toEqual(['free']);
    expect(ids(sceneOf([low, free, { id: 'above', x: 120, y: 230 }]))).toEqual(['low', 'free']);
  });
  it('hides nobody beside the box of the page', () => {
    const scene = sceneOf([
      { id: 'selected', x: 195, y: 420 },
      { id: 'crowded', x: 80, y: 560, says: 'Merhaba' },
      { id: 'hidden', x: 80, y: 510 },
    ]);
    const callout = { x: 57, y: 220, width: 276, height: 150 };
    expect(ids(scene, { selectedPersonId: 'selected' })).toEqual(['crowded']);
    expect(ids(scene, { selectedPersonId: 'selected', callout })).toEqual([]);
  });
});
it("lets the middle face of a cluster say the city's words", () => {
  const scene = sceneOf(
    [
      { id: 'middle', x: 200, y: 400, slot: { dx: 0, dy: 0 }, person: null },
      { id: 'up', x: 200, y: 360, slot: { dx: 0, dy: -30 }, says: 'Benim' },
      { id: 'down', x: 200, y: 440, slot: { dx: 0, dy: 30 }, says: 'Saklı' },
    ],
    0,
    ' Kentin ',
  );
  expect(scene.visible.map(wordsOf)).toEqual(['Kentin', 'Benim', null]);
});
describe('createMapBalloons', () => {
  const texts = [];
  const doc = {
    createElement: () => {
      const g = new Proxy(
        {},
        {
          get: (target, key) => {
            if (key === 'measureText') return (text) => ({ width: text.length * 7 });
            if (key === 'fillText') return (text) => void texts.push(text);
            return key in target ? target[key] : () => undefined;
          },
        },
      );
      return { width: 0, height: 0, getContext: () => g };
    },
  };
  const crowd = (count, same = false) =>
    sceneOf(
      Array.from({ length: count }, (_, i) => ({
        id: `p${i}`,
        x: 80 + (i % 2) * 220,
        y: 220 + Math.floor(i / 2) * 90,
        says: same ? 'Aynı' : `Söz ${i}`,
      })),
    );
  const boxes = (balloons) => {
    const drawImage = vi.fn();
    balloons.paint({ drawImage, setTransform: vi.fn() });
    return drawImage.mock.calls.length / 2;
  };
  beforeEach(() => {
    texts.length = 0;
  });
  it('opens one every 1.5 s, two at most, and closes each after 4.7 s', () => {
    const balloons = createMapBalloons({ font: 'Geist', reducedMotion: false, doc });
    const scene = crowd(8);
    const open = [];
    let most = 0;
    let before = 0;
    for (let now = 0; now <= 6600; now += 20) {
      balloons.update(scene, frame({ now }), 640);
      if (texts.length > before) open.push(now);
      before = texts.length;
      most = Math.max(most, boxes(balloons));
    }
    expect(most).toBe(2);
    expect(open.slice(0, 2)).toEqual([1500, 3000]);
    // The third waits for the first to be gone: 1500 + 4700 + 220.
    expect(open[2]).toBe(6420);
    expect(new Set(texts).size).toBe(texts.length);
  });
  it('tells the engine when to draw again', () => {
    const balloons = createMapBalloons({ font: 'Geist', reducedMotion: true, doc });
    expect(balloons.nextIn(0)).toBeNull();
    const scene = crowd(1);
    expect(balloons.update(scene, frame(), 640)).toBe(false);
    expect(balloons.nextIn(1000)).toBe(2000);
    balloons.update(scene, frame({ now: 3000 }), 640);
    expect(boxes(balloons)).toBe(1);
    expect(scene.visible[0].rippleAt).toBe(-1);
  });
  it('closes a balloon that comes to cover the selected face', () => {
    const balloons = createMapBalloons({ font: 'Geist', reducedMotion: true, doc });
    const scene = sceneOf([
      { id: 'speaker', x: 200, y: 400, says: 'Selam' },
      { id: 'above', x: 220, y: 350 },
      { id: 'aside', x: 60, y: 560 },
    ]);
    balloons.update(scene, frame(), 640);
    balloons.update(scene, frame({ now: 3000 }), 640);
    balloons.update(scene, frame({ now: 3100, selectedPersonId: 'aside' }), 640);
    expect(boxes(balloons)).toBe(1);
    balloons.update(scene, frame({ now: 3200, selectedPersonId: 'above' }), 640);
    expect(boxes(balloons)).toBe(0);
  });
  it('closes a balloon that comes to touch the box of the page', () => {
    const balloons = createMapBalloons({ font: 'Geist', reducedMotion: true, doc });
    const scene = sceneOf([{ id: 'speaker', x: 200, y: 400, says: 'Selam' }]);
    const box = (y) => ({ x: 60, y, width: 276, height: 150 });
    balloons.update(scene, frame(), 640);
    balloons.update(scene, frame({ now: 3000 }), 640);
    balloons.update(scene, frame({ now: 3100, callout: box(420) }), 640);
    expect(boxes(balloons)).toBe(1);
    balloons.update(scene, frame({ now: 3200, callout: box(220) }), 640);
    expect(boxes(balloons)).toBe(0);
  });
  it('never says the same words twice in a row', () => {
    const balloons = createMapBalloons({ font: 'Geist', reducedMotion: false, doc });
    const scene = crowd(4, true);
    let opened = 0;
    let shown = 0;
    for (let now = 0; now <= 30000; now += 50) {
      balloons.update(scene, frame({ now }), 640);
      const count = boxes(balloons);
      if (count > shown) opened += 1;
      shown = count;
    }
    expect(opened).toBe(1);
    expect(balloons.nextIn(30000)).toBeNull();
  });
  it('is silent while the map moves, and in the world view', () => {
    const balloons = createMapBalloons({ font: 'Geist', reducedMotion: false, doc });
    const scene = crowd(4);
    for (let now = 0; now <= 4000; now += 20)
      balloons.update(scene, frame({ now, zoom: 11 + now / 4000 }), 640);
    expect(texts).toEqual([]);
    for (let now = 4020; now <= 4700; now += 20) balloons.update(scene, frame({ now, zoom: 12 }), 640);
    expect(boxes(balloons)).toBe(1);
    expect(balloons.update(scene, frame({ now: 4720, mode: 'world' }), 640)).toBe(false);
    expect(boxes(balloons)).toBe(0);
    expect(balloons.nextIn(4720)).toBeNull();
  });
});
