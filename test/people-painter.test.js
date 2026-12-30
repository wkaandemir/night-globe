import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMapPainter, createPhotoLoader, firstName, SpriteCache } from '../src/people/painter.js';
class FakeImage {
  width = 512;
  height = 512;
  decoding = '';
  src = '';
  onload = null;
  onerror = null;
}
/** A document whose canvases record what is drawn on them. */
function fakeDoc() {
  const images = [];
  const makeCanvas = () => {
    const calls = [];
    const known = {
      measureText: (text) => ({ width: text.length * 7 }),
      createRadialGradient: () => ({ addColorStop: () => undefined }),
    };
    const g = new Proxy(known, {
      get: (target, key) => (key in target ? target[key] : (...args) => void calls.push(`${key} ${args[0]}`)),
      set: (target, key, value) => {
        target[key] = value;
        return true;
      },
    });
    return { width: 0, height: 0, calls, getContext: () => g };
  };
  const doc = {
    createElement(tag) {
      if (tag === 'canvas') return makeCanvas();
      const image = new FakeImage();
      images.push(image);
      return image;
    },
  };
  return { doc, images };
}
/** The visible canvas: keeps the sprites drawn on it. */
function fakeContext() {
  const drawn = [];
  const ctx = {
    setTransform: vi.fn(),
    drawImage: vi.fn((image) => void drawn.push(image)),
  };
  return { ctx: ctx, drawn, setTransform: ctx.setTransform };
}
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const face = (id, photo = null) => ({
  name: `Kişi${id} Soyad`,
  initials: `K${id}`,
  photo,
});
function sceneOf(people) {
  const city = {
    city: { key: 'a', name: 'Ankara', count: 1200 },
    near: true,
    shown: true,
    spread: 1,
    nameAlpha: 0,
    x: 200,
    y: 400,
    cluster: { radius: 40, down: 40 },
  };
  const visible = people.map((person, i) => ({
    city,
    face: person,
    person: { id: `p${i}`, says: null, ...person },
    slot: null,
    x: 60 + i * 60,
    y: 400,
    size: 48,
    alpha: 1,
    shown: true,
    rippleAt: -1,
  }));
  return { cities: [city], visible, clusterScale: () => 1 };
}
const frame = (more = {}) => ({
  now: 1000,
  zoom: 11,
  size: { width: 390, height: 844 },
  dpr: 2,
  mode: 'city',
  selectedCityKey: 'a',
  selectedPersonId: null,
  fadeTop: [52, 112],
  floor: 844,
  ...more,
});
const wrote = (drawn, text) => drawn.some(({ calls }) => calls.includes(`fillText ${text}`));
describe('photo loader', () => {
  it('loads the highest rank first, at most 8 at once, and every address once', async () => {
    const { doc, images } = fakeDoc();
    const onReady = vi.fn();
    const loader = createPhotoLoader({ doc, onReady });
    for (let i = 0; i < 12; i += 1) loader.want(`u${i}`, 1 + i / 100);
    loader.want('u0', 1.9);
    loader.pump(1);
    expect(images.map(({ src }) => src)).toEqual(['u0', 'u11', 'u10', 'u9', 'u8', 'u7', 'u6', 'u5']);
    images[0].onload?.();
    expect(images.map(({ src }) => src).slice(8)).toEqual(['u4']);
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(loader.want('u0', 2).state).toBe('ready');
    loader.pump(1);
    expect(images).toHaveLength(9);
  });
  it('leaves a face that is no longer on the screen waiting', () => {
    const { doc, images } = fakeDoc();
    const loader = createPhotoLoader({ doc, onReady: vi.fn() });
    loader.want('gone', 1.5);
    loader.want('here', 2.5);
    loader.pump(2);
    expect(images.map(({ src }) => src)).toEqual(['here']);
  });
  it('asks a failed photo only once and gives its place to the next', () => {
    const { doc, images } = fakeDoc();
    const onReady = vi.fn();
    const loader = createPhotoLoader({ doc, onReady, limit: 1 });
    loader.want('bad', 1.9);
    loader.want('good', 1.1);
    loader.pump(1);
    images[0].onerror?.();
    expect(images.map(({ src }) => src)).toEqual(['bad', 'good']);
    expect(loader.want('bad', 2).state).toBe('failed');
    loader.pump(1);
    expect(images).toHaveLength(2);
    expect(onReady).not.toHaveBeenCalled();
  });
  it('shows the address that loadPhoto gives, and keeps the limit while it is asked', async () => {
    const { doc, images } = fakeDoc();
    const loadPhoto = vi.fn((url) =>
      url === 'u1' ? Promise.reject(new Error('no')) : Promise.resolve(`data:${url}`),
    );
    const loader = createPhotoLoader({ doc, onReady: vi.fn(), loadPhoto, limit: 2 });
    for (let i = 0; i < 3; i += 1) loader.want(`u${i}`, 1.9 - i / 10);
    loader.pump(1);
    expect(loadPhoto.mock.calls).toEqual([['u0'], ['u1']]);
    await flush();
    expect(loadPhoto.mock.calls).toEqual([['u0'], ['u1'], ['u2']]);
    expect(images.map(({ src }) => src)).toEqual(['data:u0', 'data:u2']);
    expect(loader.want('u1', 2).state).toBe('failed');
  });
  it('ignores everything after destroy', async () => {
    const { doc, images } = fakeDoc();
    const onReady = vi.fn();
    const plain = createPhotoLoader({ doc, onReady, limit: 1 });
    plain.want('a', 1);
    plain.want('b', 1);
    plain.pump(1);
    const { onload } = images[0];
    plain.destroy();
    onload?.();
    expect(images).toHaveLength(1);
    expect(images[0]).toMatchObject({ src: '', onload: null, onerror: null });
    const asked = createPhotoLoader({ doc, onReady, loadPhoto: async (url) => url });
    asked.want('c', 1);
    asked.pump(1);
    asked.destroy();
    await flush();
    expect(images).toHaveLength(1);
    expect(onReady).not.toHaveBeenCalled();
  });
});
describe('the small copy of a photo', () => {
  const withCopies = (make) => {
    const { doc, images } = fakeDoc();
    const createImageBitmap = vi.fn(make);
    Object.assign(doc, { defaultView: { createImageBitmap } });
    return { doc, images, createImageBitmap };
  };
  const bitmap = () => ({ width: 252, height: 168, close: vi.fn() });
  it('keeps the shape of the photo, and is what the faces are drawn from', async () => {
    const copy = bitmap();
    const { doc, images, createImageBitmap } = withCopies(async () => copy);
    const onReady = vi.fn();
    const loader = createPhotoLoader({ doc, onReady });
    const photo = loader.want('wide', 1);
    loader.pump(1);
    Object.assign(images[0], { width: 900, height: 600 });
    images[0].onload?.();
    expect(photo.state).toBe('loading');
    await flush();
    expect(createImageBitmap.mock.calls).toEqual([
      [images[0], { resizeWidth: 252, resizeHeight: 168, resizeQuality: 'high' }],
    ]);
    expect(photo).toMatchObject({ state: 'ready', image: copy, tag: null });
    expect(onReady).toHaveBeenCalledTimes(1);
    loader.destroy();
    expect(copy.close).toHaveBeenCalledTimes(1);
  });
  it('is not made of a photo that is small already', () => {
    const { doc, images, createImageBitmap } = withCopies(async () => bitmap());
    const loader = createPhotoLoader({ doc, onReady: vi.fn() });
    const photo = loader.want('small', 1);
    loader.pump(1);
    Object.assign(images[0], { width: 168, height: 200 });
    images[0].onload?.();
    expect(photo).toMatchObject({ state: 'ready', image: images[0] });
    expect(createImageBitmap).not.toHaveBeenCalled();
  });
  it.each([
    ['refuses', () => Promise.reject(new Error('no'))],
    [
      'throws',
      () => {
        throw new TypeError('no options');
      },
    ],
  ])('falls back to the photo itself when the browser %s', async (_, make) => {
    const { doc, images } = withCopies(make);
    const loader = createPhotoLoader({ doc, onReady: vi.fn() });
    const photo = loader.want('a', 1);
    loader.pump(1);
    images[0].onload?.();
    await flush();
    expect(photo).toMatchObject({ state: 'ready', image: images[0] });
  });
  it('is thrown away when it comes after destroy', async () => {
    const copy = bitmap();
    const { doc, images } = withCopies(async () => copy);
    const onReady = vi.fn();
    const loader = createPhotoLoader({ doc, onReady });
    loader.want('late', 1);
    loader.pump(1);
    images[0].onload?.();
    loader.destroy();
    await flush();
    expect(copy.close).toHaveBeenCalledTimes(1);
    expect(onReady).not.toHaveBeenCalled();
  });
});
describe('SpriteCache', () => {
  const sprite = () => ({
    canvas: { width: 10, height: 10 },
    width: 10,
    height: 10,
    used: 0,
  });
  it('drops the ones unused for longest, never those of the current frame', () => {
    const cache = new SpriteCache(300);
    const first = cache.add('a', sprite(), 1);
    cache.add('b', sprite(), 2);
    cache.add('c', sprite(), 3);
    first.used = 4;
    const { canvas } = cache.get('b');
    cache.add('d', sprite(), 4);
    expect(['a', 'b', 'c', 'd'].filter((key) => cache.get(key))).toEqual(['a', 'd']);
    expect(canvas).toMatchObject({ width: 0, height: 0 });
    const many = ['e', 'f', 'g', 'h', 'i'];
    for (const key of many) cache.add(key, sprite(), 5);
    expect(many.every((key) => cache.get(key))).toBe(true);
    expect(cache.size).toBe(5);
  });
  it('can keep a group while it is cleared', () => {
    const cache = new SpriteCache(1000);
    cache.add('p1', sprite(), 1);
    cache.add('n1', sprite(), 1);
    cache.clear('p');
    expect(cache.get('p1')).toBeDefined();
    expect(cache.size).toBe(1);
    cache.clear();
    expect(cache.size).toBe(0);
  });
});
describe('createMapPainter', () => {
  // A frame has a time budget: a busy computer must not decide what is drawn.
  beforeEach(() => vi.stubGlobal('performance', { now: () => 0 }));
  afterEach(() => vi.unstubAllGlobals());
  it('draws nothing in the world view or with no city near', () => {
    const { doc } = fakeDoc();
    const painter = createMapPainter({ font: 'Geist', onPhoto: vi.fn(), doc });
    const { ctx, drawn, setTransform } = fakeContext();
    expect(painter.paint(ctx, sceneOf([face('1')]), frame({ mode: 'world' }))).toBe(false);
    const away = sceneOf([]);
    away.cities[0].near = false;
    expect(painter.paint(ctx, away, frame())).toBe(false);
    expect(drawn).toHaveLength(0);
    expect(setTransform).not.toHaveBeenCalled();
  });
  it('draws no face, name or light that would reach the cards', () => {
    const { doc } = fakeDoc();
    const painter = createMapPainter({ font: 'Geist', onPhoto: vi.fn(), doc });
    const { ctx, drawn } = fakeContext();
    // The face stands at y 400; its name ends a little below 440.
    painter.paint(ctx, sceneOf([face('1')]), frame({ floor: 500 }));
    expect(wrote(drawn, 'K1')).toBe(true);
    drawn.length = 0;
    painter.paint(ctx, sceneOf([face('1')]), frame({ floor: 420 }));
    expect(wrote(drawn, 'K1')).toBe(false);
    expect(wrote(drawn, 'Kişi1')).toBe(false);
  });
  it('writes no half names around the box of the page and the whole name', () => {
    const { doc } = fakeDoc();
    const painter = createMapPainter({ font: 'Geist', onPhoto: vi.fn(), doc });
    const { ctx, drawn } = fakeContext();
    const scene = sceneOf([face('1'), face('2'), face('3'), face('4')]);
    // The box stands over the name of 4; the whole name of 1 reaches the name of 2.
    const callout = { x: 230, y: 425, width: 40, height: 60, name: 92 };
    painter.paint(ctx, scene, frame({ selectedPersonId: 'p0', callout }));
    expect(['K2', 'K3', 'K4'].every((initials) => wrote(drawn, initials))).toBe(true);
    expect(['Kişi2', 'Kişi3', 'Kişi4'].map((name) => wrote(drawn, name))).toEqual([false, true, false]);
  });
  it('writes the name of a city whose faces are not there', () => {
    const { doc } = fakeDoc();
    const painter = createMapPainter({ font: 'Geist', onPhoto: vi.fn(), doc });
    const { ctx, drawn } = fakeContext();
    const scene = sceneOf([]);
    Object.assign(scene.cities[0], { spread: 0, nameAlpha: 1 });
    painter.paint(ctx, scene, frame({ mode: 'country', zoom: 4 }));
    expect(wrote(drawn, 'Ankara')).toBe(true);
    expect(wrote(drawn, ' 1,200')).toBe(true);
  });
  it('shows the initials until the photo is in, then fades it in and rests', () => {
    const { doc, images } = fakeDoc();
    const onPhoto = vi.fn();
    const painter = createMapPainter({ font: 'Geist', onPhoto, doc });
    const scene = sceneOf([face('1', 'https://foto/1')]);
    const first = fakeContext();
    painter.paint(first.ctx, scene, frame());
    expect(wrote(first.drawn, 'K1')).toBe(true);
    expect(images[0]).toMatchObject({ src: 'https://foto/1', decoding: 'async' });
    expect(images[0]).not.toHaveProperty('crossOrigin');
    images[0].onload?.();
    expect(onPhoto).toHaveBeenCalledTimes(1);
    expect(painter.paint(fakeContext().ctx, scene, frame({ now: 2000 }))).toBe(true);
    expect(painter.paint(fakeContext().ctx, scene, frame({ now: 2090 }))).toBe(true);
    const last = fakeContext();
    expect(painter.paint(last.ctx, scene, frame({ now: 2180 }))).toBe(false);
    expect(wrote(last.drawn, 'K1')).toBe(false);
    expect(last.drawn.some(({ calls }) => calls.includes(`drawImage ${images[0]}`))).toBe(true);
    expect(images).toHaveLength(1);
  });
  it('keeps the photos of visible faces when their invitations are sent', () => {
    const { doc, images } = fakeDoc();
    const painter = createMapPainter({ font: 'Geist', onPhoto: vi.fn(), doc });
    const scene = sceneOf([face('1', 'u1'), face('2', 'u2')]);
    painter.paint(fakeContext().ctx, scene, frame());
    for (const image of images) image.onload?.();
    painter.paint(fakeContext().ctx, scene, frame({ now: 2000 }));
    painter.paint(fakeContext().ctx, scene, frame({ now: 2200 }));
    for (const node of scene.visible) node.person = { ...node.person, sent: true };
    const after = fakeContext();
    // A slow frame: the new rims must come anyway.
    let clock = 0;
    vi.stubGlobal('performance', { now: () => (clock += 10) });
    expect(painter.paint(after.ctx, scene, frame({ now: 2216 }))).toBe(false);
    expect(wrote(after.drawn, 'K1') || wrote(after.drawn, 'K2')).toBe(false);
    expect(images).toHaveLength(2);
  });
  it('spreads new sprites over the frames of a slow phone', () => {
    const { doc } = fakeDoc();
    const painter = createMapPainter({ font: 'Geist', onPhoto: vi.fn(), doc });
    const scene = sceneOf([face('1'), face('2'), face('3')]);
    let clock = 0;
    vi.stubGlobal('performance', { now: () => (clock += 10) });
    const first = fakeContext();
    expect(painter.paint(first.ctx, scene, frame())).toBe(true);
    expect(['K1', 'K2', 'K3'].map((text) => wrote(first.drawn, text))).toEqual([true, false, false]);
    let frames = 1;
    while (painter.paint(fakeContext().ctx, scene, frame()) && frames < 20) frames += 1;
    expect(frames).toBeLessThan(8);
    const last = fakeContext();
    painter.paint(last.ctx, scene, frame());
    expect(['K1', 'K2', 'K3', 'Kişi1', 'Kişi3'].every((text) => wrote(last.drawn, text))).toBe(true);
  });
  it("never asks for the viewer's own photo and writes You below", () => {
    const { doc, images } = fakeDoc();
    const painter = createMapPainter({ font: 'Geist', onPhoto: vi.fn(), doc });
    const { ctx, drawn } = fakeContext();
    painter.paint(ctx, sceneOf([{ ...face('1', 'u'), me: true }]), frame());
    expect(images).toHaveLength(0);
    expect(wrote(drawn, 'K1') && wrote(drawn, 'You')).toBe(true);
  });
});
it('firstName keeps the first word and shortens a very long one', () => {
  expect(firstName('  Ayşe Nur Kaya ')).toBe('Ayşe');
  expect(firstName('Abcdefghijklmnopq')).toBe('Abcdefghijklm…');
  expect(firstName('')).toBe('');
});
