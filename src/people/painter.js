import { clamp, smooth } from './geometry.js';
import { LEAD, RIPPLE_MS, WHOLE_NAME, wholeNameHalf } from './scene.js';
const TAU = Math.PI * 2;
const CREAM = '#f3e9d8';
const MINT = '#8ff5df';
const DISC = '#2a2d35';
const OUTLINE = 'rgba(5,6,10,.86)';
/** Face sprites, rim included (CSS px): for everybody, and for the selected one. */
const FACE = 64;
const FACE_LARGE = 84;
/** Short side of a kept photo: the largest face on a screen with two pixels per CSS px. */
const PHOTO_PX = FACE_LARGE * 2;
const PHOTO_MS = 180;
/** A face and the name under it reach this far below the face (CSS px). */
const UNDER_FACE = 20;
/**
 * A frame makes new sprites until it is this old, but always one: on a slow phone a photo
 * alone costs about 4 ms, because the browser decodes it again for the canvas.
 */
const BUILD_MS = 3;
/** Memory for sprites, counted in small faces. */
const KEPT_FACES = 180;
export function drawSprite(doc, width, height, dpr, draw) {
  const canvas = doc.createElement('canvas');
  canvas.width = Math.ceil(width * dpr);
  canvas.height = Math.ceil(height * dpr);
  const g = canvas.getContext('2d');
  if (g) {
    g.scale(dpr, dpr);
    draw(g);
  }
  return { canvas, width: canvas.width / dpr, height: canvas.height / dpr, used: 0 };
}
/** Sprites by key, up to `limit` device px; the ones unused for longest leave first. */
export class SpriteCache {
  limit;
  sprites = new Map();
  area = 0;
  constructor(limit) {
    this.limit = limit;
  }
  get size() {
    return this.sprites.size;
  }
  get(key) {
    return this.sprites.get(key);
  }
  /** Sprites used in frame `stamp` stay, even above the limit. */
  add(key, sprite, stamp) {
    sprite.used = stamp;
    this.sprites.set(key, sprite);
    this.area += areaOf(sprite);
    if (this.area > this.limit) this.trim(stamp);
    return sprite;
  }
  /** Drops everything, except keys that start with `keep`. */
  clear(keep) {
    for (const [key, sprite] of this.sprites) {
      if (keep !== undefined && key.startsWith(keep)) continue;
      this.area -= areaOf(sprite);
      this.sprites.delete(key);
      drop(sprite);
    }
  }
  trim(stamp) {
    const oldest = [...this.sprites].sort((a, b) => a[1].used - b[1].used);
    for (const [key, sprite] of oldest) {
      if (this.area <= this.limit * 0.85 || sprite.used >= stamp) return;
      this.area -= areaOf(sprite);
      this.sprites.delete(key);
      drop(sprite);
    }
  }
}
const areaOf = ({ canvas }) => (canvas ? canvas.width * canvas.height : 0);
function drop(sprite) {
  // Safari keeps the memory of a canvas until its size is zero.
  if (sprite.canvas) sprite.canvas.width = sprite.canvas.height = 0;
  sprite.canvas = null;
}
export function createPhotoLoader(options) {
  const { doc, onReady, loadPhoto, limit = 8 } = options;
  const photos = new Map();
  let queue = [];
  let loading = 0;
  let from = 0;
  let destroyed = false;
  function finish(photo, state) {
    if (destroyed || photo.state !== 'loading') return;
    photo.state = state;
    if (photo.tag) photo.tag.onload = photo.tag.onerror = null;
    if (state === 'ready') photo.image ??= photo.tag;
    photo.tag = null;
    loading -= 1;
    pump();
    if (state === 'ready') onReady();
  }
  /**
   * Keeps a small copy: a browser forgets the pixels of a large photo it decoded and would
   * decode it again for every new sprite, in the middle of a zoom.
   */
  function shrink(photo, image) {
    const win = doc.defaultView;
    const { width, height } = image;
    const scale = PHOTO_PX / Math.min(width, height);
    if (typeof win?.createImageBitmap !== 'function' || !(scale < 1)) {
      finish(photo, 'ready');
      return;
    }
    const copy = new Promise((resolve) =>
      resolve(
        win.createImageBitmap(image, {
          resizeWidth: Math.round(width * scale),
          resizeHeight: Math.round(height * scale),
          resizeQuality: 'high',
        }),
      ),
    );
    copy.then(
      (bitmap) => {
        if (destroyed || photo.state !== 'loading') {
          bitmap.close();
          return;
        }
        photo.image = bitmap;
        finish(photo, 'ready');
      },
      () => finish(photo, 'ready'),
    );
  }
  function show(photo, src) {
    if (destroyed) return;
    const image = doc.createElement('img');
    photo.tag = image;
    image.decoding = 'async';
    const ready = () => shrink(photo, image);
    // Decoded before it is drawn, so no frame waits for the decoder.
    image.onload = () => {
      if (typeof image.decode === 'function') image.decode().then(ready, ready);
      else ready();
    };
    image.onerror = () => finish(photo, 'failed');
    image.src = src;
  }
  function start(photo) {
    photo.state = 'loading';
    loading += 1;
    if (!loadPhoto) {
      show(photo, photo.url);
      return;
    }
    let answer;
    try {
      answer = Promise.resolve(loadPhoto(photo.url));
    } catch (error) {
      answer = Promise.reject(error);
    }
    answer.then(
      (src) => show(photo, src),
      () => finish(photo, 'failed'),
    );
  }
  function pump() {
    while (loading < limit && queue.length > 0) {
      let best = 0;
      for (let i = 1; i < queue.length; i += 1) if (queue[i].rank > queue[best].rank) best = i;
      if (queue[best].rank < from) return;
      start(queue.splice(best, 1)[0]);
    }
  }
  return {
    want(url, rank) {
      let photo = photos.get(url);
      if (!photo) {
        photo = { url, state: 'queued', tag: null, image: null, rank, shownAt: -1 };
        photos.set(url, photo);
        queue.push(photo);
      } else if (rank > photo.rank) photo.rank = rank;
      return photo;
    },
    pump(rank) {
      from = rank;
      if (!destroyed) pump();
    },
    destroy() {
      destroyed = true;
      queue = [];
      for (const { tag, image } of photos.values()) {
        if (image && 'close' in image) image.close();
        if (!tag) continue;
        tag.onload = tag.onerror = null;
        tag.src = '';
      }
      photos.clear();
    },
  };
}
export function createMapPainter(options) {
  const { font, onPhoto, loadPhoto, you = 'You', locale = 'en-US' } = options;
  const doc = options.doc ?? document;
  const photos = createPhotoLoader({ doc, onReady: onPhoto, loadPhoto });
  const sprites = new SpriteCache(0);
  let looks = new WeakMap();
  let cityLooks = new WeakMap();
  let lights = null;
  let dpr = 0;
  let stamp = 0;
  let startedAt = 0;
  let built = false;
  let waiting = false;
  function reset(keep) {
    sprites.clear(keep);
    looks = new WeakMap();
    cityLooks = new WeakMap();
  }
  // Text drawn before the font came in has the wrong letters; photos ("p…") have none.
  const onFonts = () => {
    reset('p');
    onPhoto();
  };
  const fonts = doc.fonts;
  fonts?.addEventListener?.('loadingdone', onFonts);
  function lookOf(node) {
    const { face, person } = node;
    const old = looks.get(node);
    const sent = person?.sent === true;
    if (old && old.face === face && old.sent === sent) return old;
    const me = person?.me === true;
    const url = me ? null : face.photo;
    if (
      old &&
      old.sent === sent &&
      old.me === me &&
      (old.photo?.url ?? null) === url &&
      old.face.name === face.name &&
      old.face.initials === face.initials
    ) {
      old.face = face;
      return old;
    }
    const look = {
      face,
      me,
      sent,
      photo: url ? photos.want(url, 0) : null,
      plain: [null, null],
      filled: [null, null],
      label: [null, null],
    };
    looks.set(node, look);
    return look;
  }
  function used(sprite) {
    if (!sprite?.canvas) return null;
    sprite.used = stamp;
    return sprite;
  }
  /** A sprite from the cache, or a new one when it must be `now` or this frame has time left. */
  function build(kept, large, key, now, make) {
    const cached = used(sprites.get(key) ?? null);
    if (cached) return (kept[large] = cached);
    if (!now && built && performance.now() - startedAt > BUILD_MS) {
      waiting = true;
      return null;
    }
    built = true;
    return (kept[large] = sprites.add(key, make(), stamp));
  }
  const rimOf = (look, large) => (large ? '#fff' : look.sent ? MINT : CREAM);
  /** The disc with initials; an empty one while the initials wait for their turn. */
  function plainOf(look, large, now) {
    const old = used(look.plain[large]);
    if (old) return old;
    const rim = look.me ? null : rimOf(look, large);
    const disc = (letters, at) =>
      build(look.plain, large, `f${large}${rim}|${letters}`, at, () =>
        faceSprite(doc, dpr, font, large, rim, letters, null),
      );
    const full = disc(look.face.initials, now);
    if (full) return full;
    const empty = disc('', true);
    look.plain[large] = null;
    return empty;
  }
  function filledOf(look, photo, large, now) {
    const old = used(look.filled[large]);
    if (old) return old;
    const rim = rimOf(look, large);
    return build(look.filled, large, `p${large}${rim}|${photo.url}`, now, () =>
      faceSprite(doc, dpr, font, large, rim, '', photo.image),
    );
  }
  function nameOf(look, large) {
    const old = used(look.label[large]);
    if (old) return old;
    const name = look.me ? you : firstName(look.face.name);
    if (!name) return null;
    return build(look.label, large, `n${large}|${name}`, large === 1, () =>
      textSprite(doc, dpr, font, large, name, '#fff', ''),
    );
  }
  function cityNameOf(node, large) {
    const { city } = node;
    let look = cityLooks.get(node);
    if (!look || look.city !== city) {
      look = { city, label: [null, null] };
      cityLooks.set(node, look);
    }
    const old = used(look.label[large]);
    if (old) return old;
    const count = ` ${city.count.toLocaleString(locale)}`;
    return build(look.label, large, `c${large}|${city.name}|${count}`, large === 1, () =>
      textSprite(doc, dpr, font, large, city.name, large ? '#fff' : '#e2e2e5', count),
    );
  }
  return {
    paint(ctx, scene, frame) {
      const { visible, cities } = scene;
      const { now, zoom, mode, selectedCityKey } = frame;
      // A city without faces (not loaded, or failed) still has its light and its name.
      if (mode === 'world' || !cities.some((city) => city.near)) return false;
      // Same range as the scene: faces come in while the globe comes closer.
      const shade = smooth(2.5, 3.3, zoom);
      if (shade <= 0) return false;
      if (frame.dpr !== dpr) {
        dpr = frame.dpr;
        sprites.limit = (FACE * dpr) ** 2 * KEPT_FACES;
        reset();
      }
      lights ??= makeLights(doc);
      const { warm, mint, shadow, warmDot, mintDot } = lights;
      stamp += 1;
      startedAt = performance.now();
      built = false;
      waiting = false;
      let moving = false;
      const [fadeFrom, fadeTo] = frame.fadeTop;
      const { width, height } = frame.size;
      const { floor } = frame;
      /** 0 for what would reach the row; `low` is its lowest drawn line. */
      // A narrow band: a wide one leaves a half-seen face standing at the row.
      const clear = (low) => 1 - smooth(floor - 2, floor + 2, low);
      const scale = scene.clusterScale(zoom);
      const selectedId = mode === 'city' ? frame.selectedPersonId : null;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'medium';
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < cities.length; i += 1) {
        const city = cities[i];
        if (!city.near || city.spread >= 1) continue;
        const s = city.cluster.radius * scale * (city.shown ? 4.1 : 2);
        const x = city.x - s / 2;
        const y = city.y - s / 2;
        if (s <= 0 || x > width || y > height || x + s < 0 || y + s < 0) continue;
        ctx.globalAlpha = 0.62 * (1 - city.spread) * shade;
        ctx.drawImage(warm, x, y, s, s);
      }
      for (let i = 0; i < visible.length; i += 1) {
        const node = visible[i];
        const light = node.person?.me ? mint : warm;
        const u = node.rippleAt < 0 ? 1 : (now - node.rippleAt) / RIPPLE_MS;
        if (u >= 0 && u < 1) {
          moving = true;
          const s = node.size * (1.6 + 3.6 * u);
          ctx.globalAlpha = (1 - u) ** 1.6 * 0.95 * shade;
          ctx.drawImage(light, node.x - s / 2, node.y - s / 2, s, s);
        }
        const { spread } = node.city;
        if (spread > 0.4 && node.alpha > 0.3) {
          const alpha =
            0.42 * spread * smooth(0.3, 0.8, node.alpha) * smooth(fadeFrom, fadeTo, node.y) * clear(node.y);
          if (alpha <= 0) continue;
          const s = node.size * 2.1;
          ctx.globalAlpha = alpha * shade;
          ctx.drawImage(light, node.x - s / 2, node.y - s / 2, s, s);
        }
      }
      ctx.globalCompositeOperation = 'source-over';
      let last = -1;
      for (let i = 0; i < visible.length; i += 1) {
        const node = visible[i];
        const { spread } = node.city;
        if (node.alpha >= 0.6 || spread <= 0.4) continue;
        const { x, y } = node;
        if (x < -8 || y < -8 || x > width + 8 || y > height + 8) continue;
        const alpha = (1 - node.alpha) * smooth(0.4, 0.75, spread) * shade * clear(y);
        if (alpha !== last) ctx.globalAlpha = last = alpha;
        ctx.drawImage(node.person?.me ? mintDot : warmDot, x - 7.5, y - 7.5, 15, 15);
      }
      for (let i = 0; i < visible.length; i += 1) {
        const node = visible[i];
        const { x, y, size } = node;
        if (node.alpha < 0.02 || size < 3) continue;
        // A face goes together with the name under it.
        const low = y + size / 2 + UNDER_FACE;
        const alpha = node.alpha * shade * smooth(fadeFrom, fadeTo, y) * clear(low);
        if (alpha < 0.01) continue;
        const large = selectedId !== null && node.person?.id === selectedId ? 1 : 0;
        const before = looks.get(node);
        const look = lookOf(node);
        const { photo } = look;
        // A face on the screen that changes its rim must not fall back to its initials.
        const force = large === 1 || (before !== undefined && before !== look);
        let filled = null;
        let fade = 0;
        if (photo) {
          photos.want(photo.url, stamp + (large ? 0.9 : Math.min(0.8, size / 100)));
          if (photo.state === 'ready') filled = filledOf(look, photo, large, force);
          if (filled) {
            if (photo.shownAt < 0) photo.shownAt = now;
            fade = clamp((now - photo.shownAt) / PHOTO_MS, 0, 1);
            if (fade < 1) moving = true;
          }
        }
        const s = size * 1.42;
        ctx.globalAlpha = alpha;
        ctx.drawImage(shadow, x - s / 2, y - s / 2 + size * 0.05, s, s);
        const left = x - size / 2;
        const top = y - size / 2;
        if (fade < 1) {
          const plain = plainOf(look, large, force);
          if (plain?.canvas) ctx.drawImage(plain.canvas, left, top, size, size);
        }
        if (filled?.canvas && fade > 0) {
          if (fade < 1) ctx.globalAlpha = alpha * fade;
          ctx.drawImage(filled.canvas, left, top, size, size);
        }
      }
      // No half names around the box of the page and the whole name that it writes.
      // A little below the box a name would stand there without its face.
      const taken = frame.callout ? [{ ...frame.callout, height: frame.callout.height + 18 }] : [];
      const chosen = visible.find(({ person }) => person !== null && person.id === selectedId);
      if (frame.callout?.name && chosen) {
        const half = wholeNameHalf(frame.callout.name);
        const top = chosen.y + chosen.size / 2;
        taken.push({ x: chosen.x - half, y: top, width: half * 2, height: WHOLE_NAME });
      }
      const isTaken = (name, x, baseline) =>
        taken.some(
          (box) =>
            x + name.width / 2 > box.x &&
            x - name.width / 2 < box.x + box.width &&
            baseline + 4 > box.y &&
            baseline - 11 < box.y + box.height,
        );
      for (let i = 0; i < cities.length; i += 1) {
        const city = cities[i];
        if (!city.near || city.nameAlpha <= 0.02 || city.spread >= 0.55) continue;
        const large = city.city.key === selectedCityKey ? 1 : 0;
        const y = city.y + city.cluster.down * scale * (large && mode === 'country' ? LEAD : 1) + 15;
        if (y < -10 || y > height + 20) continue;
        const alpha =
          city.nameAlpha *
          (1 - smooth(0.1, 0.55, city.spread)) *
          shade *
          smooth(fadeFrom, fadeTo, city.y) *
          clear(y + 5);
        if (alpha < 0.01) continue;
        const name = cityNameOf(city, large);
        if (name && !isTaken(name, city.x, y)) drawText(ctx, name, city.x, y, alpha, dpr);
      }
      for (let i = 0; i < visible.length; i += 1) {
        const node = visible[i];
        const { spread } = node.city;
        if (spread <= 0.6 || node.alpha <= 0.3) continue;
        const alpha =
          node.alpha *
          smooth(0.6, 1, spread) *
          shade *
          smooth(fadeFrom, fadeTo, node.y) *
          clear(node.y + node.size / 2 + UNDER_FACE);
        if (alpha < 0.01) continue;
        const look = looks.get(node);
        if (!look) continue;
        const large = selectedId !== null && node.person?.id === selectedId ? 1 : 0;
        if (large && frame.callout) continue;
        const name = nameOf(look, large);
        const y = node.y + node.size / 2 + 15;
        if (name && !isTaken(name, node.x, y)) drawText(ctx, name, node.x, y, alpha, dpr);
      }
      ctx.globalAlpha = 1;
      photos.pump(stamp);
      return moving || waiting;
    },
    destroy() {
      fonts?.removeEventListener?.('loadingdone', onFonts);
      photos.destroy();
      reset();
      lights = null;
    },
  };
}
/** The word that fits under a face. */
export function firstName(name) {
  const word = name.trim().split(/\s+/)[0] ?? '';
  const letters = Array.from(word);
  return letters.length > 14 ? `${letters.slice(0, 13).join('')}…` : word;
}
const TEXT_HEIGHT = 26;
const TEXT_BASE = 18;
function drawText(ctx, text, x, baseline, alpha, dpr) {
  if (!text.canvas) return;
  ctx.globalAlpha = alpha;
  // On whole device px, or the letters blur.
  ctx.drawImage(
    text.canvas,
    Math.round((x - text.width / 2) * dpr) / dpr,
    Math.round((baseline - TEXT_BASE) * dpr) / dpr,
    text.width,
    text.height,
  );
}
function textSprite(doc, dpr, font, large, text, color, more) {
  const type = large ? `700 14.5px ${font}` : `600 12.5px ${font}`;
  const first = measure(doc, type, text);
  const width = Math.ceil(first + (more ? measure(doc, type, more) : 0)) + 8;
  return drawSprite(doc, width, TEXT_HEIGHT, dpr, (g) => {
    g.font = type;
    g.lineJoin = 'round';
    g.lineWidth = 4;
    g.strokeStyle = OUTLINE;
    g.strokeText(text + more, 4, TEXT_BASE);
    g.fillStyle = color;
    g.fillText(text, 4, TEXT_BASE);
    if (!more) return;
    g.fillStyle = '#b9bbc3';
    g.fillText(more, 4 + first, TEXT_BASE);
  });
}
const rulers = new WeakMap();
/** Width of a text in CSS px. */
export function measure(doc, font, text) {
  let ruler = rulers.get(doc);
  if (!ruler) {
    const g = doc.createElement('canvas').getContext('2d');
    if (!g) return text.length * 7;
    rulers.set(doc, (ruler = g));
  }
  ruler.font = font;
  return ruler.measureText(text).width;
}
/** A round face: the photo or the initials inside a rim; no rim is the viewer. */
function faceSprite(doc, dpr, font, large, rim, letters, image) {
  const n = large ? FACE_LARGE : FACE;
  return drawSprite(doc, n, n, dpr, (g) => {
    const middle = n / 2;
    const line = large ? 3.3 : n * 0.042;
    const outer = middle - 0.5 / dpr;
    const disc = rim ? outer - line / 2 : outer;
    g.beginPath();
    g.arc(middle, middle, disc, 0, TAU);
    g.fillStyle = rim ? DISC : MINT;
    g.fill();
    if (image && image.width > 0 && image.height > 0) {
      const side = Math.min(image.width, image.height);
      g.save();
      g.clip();
      g.imageSmoothingQuality = 'high';
      g.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, n, n);
      g.restore();
    } else if (letters) {
      g.fillStyle = rim ? CREAM : '#0b0c0f';
      g.font = rim ? `650 ${n * 0.34}px ${font}` : `750 ${n * 0.36}px ${font}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(letters, middle, n * 0.52);
    }
    if (!rim) return;
    g.beginPath();
    g.arc(middle, middle, outer - line / 2, 0, TAU);
    g.lineWidth = line;
    g.strokeStyle = rim;
    g.stroke();
  });
}
function makeLights(doc) {
  const square = (n, draw) => drawSprite(doc, n, n, 1, draw).canvas;
  const glow = (color, strength) =>
    square(128, (g) => {
      const fill = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      [1, 0.62, 0.34, 0.15, 0.05, 0].forEach((alpha, i) =>
        fill.addColorStop(i / 5, `rgba(${color},${alpha * strength})`),
      );
      g.fillStyle = fill;
      g.fillRect(0, 0, 128, 128);
    });
  const dot = (light, color) =>
    square(48, (g) => {
      g.globalAlpha = 0.9;
      g.drawImage(light, 0, 0, 48, 48);
      g.globalAlpha = 1;
      g.fillStyle = color;
      g.beginPath();
      g.arc(24, 24, (2.8 / 15) * 48, 0, TAU);
      g.fill();
    });
  const warm = glow('255,184,104', 0.8);
  const mint = glow('120,240,215', 0.8);
  return {
    warm,
    mint,
    shadow: glow('3,4,8', 1),
    warmDot: dot(warm, '#fff2dc'),
    mintDot: dot(mint, MINT),
  };
}
