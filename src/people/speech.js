import { clamp } from './geometry.js';
import { drawSprite, measure, SpriteCache } from './painter.js';
import { WHOLE_NAME, wholeNameHalf } from './scene.js';
const SHOW_MS = 4700;
const EVERY_MS = 1500;
const EVERY_CALM_MS = 3000;
const OPEN_MS = 260;
const CLOSE_MS = 220;
/** The map must rest this long before somebody speaks. */
const REST_MS = 300;
const KEPT = 9;
const LINE = 14.5 * 1.25;
const PAD_X = 12;
const PAD_TOP = 8;
const PAD_BOTTOM = 9;
const LONG = 28;
const WRAP_WIDTH = 205;
const MAX_LINES = 3;
/** Room for the shadow around the balloon. */
const HALO = 28;
const EDGE = 8;
/** Breaks a text into lines of at most `width`; what does not fit in `most` lines ends in "…". */
export function wrapText(text, widthOf, width, most) {
  const lines = [];
  let line = '';
  const words = text.trim().split(/\s+/);
  while (words.length > 0) {
    const word = words[0];
    const next = line ? `${line} ${word}` : word;
    if (widthOf(next) <= width) {
      line = next;
      words.shift();
      continue;
    }
    if (!line) {
      // One word wider than the balloon: as many letters as fit.
      const letters = Array.from(word);
      let count = 1;
      while (count < letters.length && widthOf(letters.slice(0, count + 1).join('')) <= width) count += 1;
      line = letters.slice(0, count).join('');
      if (count < letters.length) words[0] = letters.slice(count).join('');
      else words.shift();
    }
    if (lines.length === most - 1 && words.length > 0) return [...lines, cut(line, widthOf, width)];
    lines.push(line);
    line = '';
  }
  if (line) lines.push(line);
  return lines;
}
function cut(line, widthOf, width) {
  const letters = Array.from(line);
  while (letters.length > 1 && widthOf(`${letters.join('').trimEnd()}…`) > width) letters.pop();
  return `${letters.join('').trimEnd()}…`;
}
/** What a face can say now: its own words, or in a cluster the city's words from the middle. */
export function wordsOf(node) {
  if (node.person?.me) return null;
  const own = node.person?.says?.trim() || null;
  if (node.city.spread > 0.6) return own;
  const { slot } = node;
  if (!slot) return null;
  const middle = slot.dx === 0 && slot.dy === 0;
  if (own && (middle || slot.dy < 0)) return own;
  return middle ? node.city.city.says?.trim() || null : null;
}
const idOf = (node) => node.person?.id ?? `city:${node.city.city.key}`;
function isSelected(node, frame) {
  return (
    frame.mode === 'city' && frame.selectedPersonId !== null && node.person?.id === frame.selectedPersonId
  );
}
/** Free ground around the box of the page. */
const CLEAR = 8;
/** True when a balloon of this place and size would touch the box of the page. */
function meetsCallout({ callout }, left, top, right, bottom) {
  return (
    !!callout &&
    right > callout.x - CLEAR &&
    left < callout.x + callout.width + CLEAR &&
    bottom > callout.y - CLEAR &&
    top < callout.y + callout.height + CLEAR
  );
}
/** Half the width and the height of the name under the chosen face. */
function nameUnder({ callout }) {
  // Under the box of the page it is the whole name, else the first one.
  return callout?.name ? [wholeNameHalf(callout.name), WHOLE_NAME] : [30, 20];
}
/** The size of a balloon before it is drawn: about 7.4px for a letter. */
function sizeOf(text) {
  const letters = text.length * 7.4;
  const inner = WRAP_WIDTH - PAD_X * 2;
  const lines = text.length > LONG ? Math.min(MAX_LINES, Math.ceil(letters / inner)) : 1;
  return [lines > 1 ? WRAP_WIDTH : letters + PAD_X * 2, lines * LINE + PAD_TOP + PAD_BOTTOM];
}
/**
 * The faces that may speak now and hide the fewest others, with their names; empty when there
 * is nobody. Beside the box of the page a balloon hides nobody.
 */
export function speakers(scene, frame, bottom, open, recent) {
  const { width } = frame.size;
  const top = frame.fadeTop[1];
  const chosen = scene.visible.find((node) => isSelected(node, frame)) ?? null;
  let best = [];
  const [nameHalf, nameHeight] = chosen ? nameUnder(frame) : [0, 0];
  let fewest = frame.callout && frame.mode === 'city' ? 0 : 8;
  for (const node of scene.visible) {
    if (!node.shown || node.alpha <= 0.95 || node === chosen) continue;
    const text = wordsOf(node);
    if (!text) continue;
    const long = text.length > LONG;
    if (
      node.x <= 50 ||
      node.x >= width - 50 ||
      node.y - node.size / 2 - (long ? 60 : 42) <= top ||
      node.y >= bottom - 30
    )
      continue;
    const id = idOf(node);
    if (recent.some((said) => said.id === id || said.text === text)) continue;
    if (open.some((other) => Math.abs(other.y - node.y) <= 86 && Math.abs(other.x - node.x) <= 260)) continue;
    const [wide, height] = sizeOf(text);
    const half = wide / 2;
    const x = clamp(node.x, EDGE + half, width - EDGE - half);
    const y = node.y - node.size / 2 - 9;
    const hides = (other, share) =>
      Math.abs(other.x - x) < half + other.size * share &&
      other.y > y - height - other.size * share &&
      other.y < y + other.size * share;
    if (
      chosen &&
      (hides(chosen, 0.5) ||
        (Math.abs(chosen.x - x) < half + nameHalf &&
          chosen.y + chosen.size / 2 + nameHeight > y - height &&
          chosen.y < y))
    )
      continue;
    // From the top of the balloon to the middle of the face that says it.
    if (meetsCallout(frame, x - half, y - height, x + half, node.y)) continue;
    // The first name of a neighbour stands under the face, once the city is spread.
    const hidesName = (other) =>
      other.city.spread > 0.6 &&
      Math.abs(other.x - x) < half + 24 &&
      other.y + other.size / 2 + 18 > y - height &&
      other.y < y;
    let count = 0;
    for (const other of scene.visible)
      if (other !== node && other.shown && other.alpha > 0.5 && (hides(other, 0.45) || hidesName(other)))
        count += 1;
    if (count < fewest) {
      fewest = count;
      best = [];
    }
    if (count === fewest) best.push({ node, id, text });
  }
  return best;
}
const emptyBalloon = () => ({
  node: null,
  text: '',
  mode: 'world',
  sprite: null,
  width: 0,
  height: 0,
  openedAt: 0,
  until: 0,
  closedAt: -1,
  alpha: 0,
  peak: 0,
  x: 0,
  y: 0,
  arrow: 0,
});
export function createMapBalloons(options) {
  const { reducedMotion } = options;
  const doc = options.doc ?? document;
  const font = `550 14.5px ${options.font}`;
  const every = reducedMotion ? EVERY_CALM_MS : EVERY_MS;
  const balloons = [emptyBalloon(), emptyBalloon()];
  const sprites = new SpriteCache(0);
  let arrow = null;
  let recent = [];
  let dueAt = null;
  let movedAt = 0;
  let trace = Number.NaN;
  let dpr = 1;
  let halo = HALO;
  let stamp = 0;
  /** To whole device px. */
  const snap = (value) => Math.round(value * dpr) / dpr;
  function clear() {
    for (const balloon of balloons) {
      balloon.node = null;
      balloon.sprite = null;
    }
    recent = [];
    dueAt = null;
  }
  function spriteOf(text) {
    const cached = sprites.get(text);
    if (cached) {
      cached.used = stamp;
      return cached;
    }
    const widthOf = (part) => measure(doc, font, part);
    const inner = WRAP_WIDTH - PAD_X * 2;
    const lines =
      text.length <= LONG && widthOf(text) <= 220 ? [text] : wrapText(text, widthOf, inner, MAX_LINES);
    const width = snap(Math.ceil(Math.max(...lines.map(widthOf))) + PAD_X * 2);
    const height = snap(lines.length * LINE + PAD_TOP + PAD_BOTTOM);
    const sprite = drawSprite(doc, width + halo * 2, height + halo * 2, dpr, (g) => {
      g.shadowColor = 'rgba(0,0,0,.6)';
      g.shadowBlur = 22 * dpr;
      g.shadowOffsetY = 6 * dpr;
      g.fillStyle = '#f4f3f0';
      roundRect(g, halo, halo, width, height, 9);
      g.fill();
      g.shadowColor = 'transparent';
      g.fillStyle = '#111216';
      g.font = font;
      const size = g.measureText(text);
      const up = size.fontBoundingBoxAscent || 14;
      const down = size.fontBoundingBoxDescent || 4;
      lines.forEach((line, index) =>
        g.fillText(line, halo + PAD_X, halo + PAD_TOP + index * LINE + (LINE + up - down) / 2),
      );
    });
    // Without the font the letters are wrong: keep it for this one time only.
    const fonts = doc.fonts;
    if (fonts?.check && !fonts.check(font)) return sprite;
    return sprites.add(text, sprite, stamp);
  }
  function open(balloon, speaker, frame) {
    const { now } = frame;
    const text = speaker.text.replace(/\s+/g, ' ').trim();
    const sprite = spriteOf(text);
    Object.assign(balloon, {
      node: speaker.node,
      text: speaker.text,
      mode: frame.mode,
      sprite,
      width: snap(sprite.width - halo * 2),
      height: snap(sprite.height - halo * 2),
      openedAt: now,
      until: now + SHOW_MS,
      closedAt: -1,
      alpha: reducedMotion ? 1 : 0,
    });
    place(balloon, speaker.node, frame);
    if (!reducedMotion) speaker.node.rippleAt = now;
    recent = [...recent, { id: speaker.id, text: speaker.text }].slice(-KEPT);
  }
  function place(balloon, node, frame) {
    const { width } = balloon;
    balloon.x = clamp(node.x - width / 2, EDGE, Math.max(EDGE, frame.size.width - width - EDGE));
    balloon.y = node.y - node.size / 2 - balloon.height - 9;
    balloon.arrow = clamp(node.x - balloon.x, 16, width - 16);
  }
  /** An open balloon must not stay on the selected face or on the name below it. */
  function covers(balloon, chosen, frame) {
    const half = chosen.size / 2;
    const [nameHalf, nameHeight] = nameUnder(frame);
    const meets = (side, top, bottom) =>
      chosen.x + side > balloon.x &&
      chosen.x - side < balloon.x + balloon.width &&
      bottom > balloon.y &&
      top < balloon.y + balloon.height;
    const under = chosen.y + half;
    return meets(half, chosen.y - half, under) || meets(nameHalf, under, under + nameHeight);
  }
  /** One open balloon: follows its face, closes when it should. Returns true while it fades. */
  function follow(balloon, node, chosen, scene, frame, bottom) {
    const { now } = frame;
    const here = node.shown && scene.visible.includes(node);
    if (here) place(balloon, node, frame);
    if (
      balloon.closedAt < 0 &&
      (now >= balloon.until ||
        !here ||
        frame.mode !== balloon.mode ||
        node.alpha < 0.4 ||
        node.x < EDGE ||
        node.x > frame.size.width - EDGE ||
        balloon.y + 9 < frame.fadeTop[1] - 8 ||
        node.y > bottom ||
        node === chosen ||
        (chosen !== null && covers(balloon, chosen, frame)) ||
        meetsCallout(frame, balloon.x, balloon.y, balloon.x + balloon.width, balloon.y + balloon.height))
    ) {
      balloon.closedAt = now;
      balloon.peak = balloon.alpha;
    }
    if (balloon.closedAt >= 0) {
      const t = reducedMotion ? 1 : (now - balloon.closedAt) / CLOSE_MS;
      balloon.alpha = balloon.peak * (1 - t);
      if (t < 1) return true;
      balloon.node = null;
      balloon.sprite = null;
      return false;
    }
    balloon.alpha = reducedMotion ? 1 : clamp((now - balloon.openedAt) / OPEN_MS, 0, 1);
    return balloon.alpha < 1;
  }
  /** Somebody on the screen has words that were not the last ones. */
  function canSpeak(scene, frame) {
    const last = recent.length > 0 ? recent[recent.length - 1].text : null;
    for (const node of scene.visible) {
      if (!node.shown) continue;
      const text = wordsOf(node);
      if (text && text !== last && !isSelected(node, frame)) return true;
    }
    return false;
  }
  return {
    update(scene, frame, bottom) {
      const { now } = frame;
      if (frame.mode === 'world' || scene.visible.length === 0) {
        clear();
        return false;
      }
      if (frame.dpr !== dpr || !arrow) {
        clear();
        dpr = frame.dpr;
        sprites.limit = 300 * 120 * dpr * dpr * 12;
        sprites.clear();
        halo = snap(HALO);
        // Only the part below the balloon: an overlap would show while it fades.
        arrow = drawSprite(doc, 20, 10, dpr, (g) => {
          g.fillStyle = '#f4f3f0';
          g.translate(10, -1);
          g.rotate(Math.PI / 4);
          roundRect(g, -6, -6, 12, 12, 2);
          g.fill();
        });
      }
      stamp += 1;
      let at = frame.zoom * 1000;
      for (const city of scene.cities) if (city.near) at += city.x + city.y * 1.618;
      if (!(Math.abs(at - trace) < 0.2)) movedAt = now;
      trace = at;
      let fading = false;
      const chosen = scene.visible.find((node) => isSelected(node, frame)) ?? null;
      for (const balloon of balloons)
        if (balloon.node && follow(balloon, balloon.node, chosen, scene, frame, bottom)) fading = true;
      if (dueAt === null && canSpeak(scene, frame)) dueAt = now + every;
      const free = balloons.find((balloon) => !balloon.node);
      if (dueAt === null || now < dueAt || !free) return fading;
      if (now - movedAt < REST_MS) {
        dueAt = movedAt + REST_MS;
        return fading;
      }
      const others = balloons.flatMap((balloon) => (balloon.node ? [balloon.node] : []));
      const able = speakers(scene, frame, bottom, others, recent);
      if (able.length > 0) {
        open(free, able[Math.floor(Math.random() * able.length)], frame);
        dueAt = now + every;
        return true;
      }
      // Everybody spoke: the oldest may again, but never the same words twice in a row.
      if (recent.length > 1) {
        recent = recent.slice(Math.min(3, recent.length - 1));
        dueAt = now + every;
      } else dueAt = null;
      return fading;
    },
    paint(ctx) {
      let any = false;
      for (const { node, sprite, alpha, x, y, height, arrow: at } of balloons) {
        if (!node || !sprite?.canvas || !arrow?.canvas || alpha <= 0.01) continue;
        if (!any) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        any = true;
        const left = snap(x);
        const top = snap(y);
        ctx.globalAlpha = alpha;
        ctx.drawImage(sprite.canvas, left - halo, top - halo, sprite.width, sprite.height);
        ctx.drawImage(arrow.canvas, snap(left + at - 10), top + height, arrow.width, arrow.height);
      }
      if (any) ctx.globalAlpha = 1;
    },
    nextIn(now) {
      let at = Infinity;
      let free = false;
      for (const balloon of balloons) {
        if (!balloon.node) free = true;
        else if (balloon.closedAt < 0) at = Math.min(at, balloon.until);
      }
      if (free && dueAt !== null) at = Math.min(at, dueAt);
      return at === Infinity ? null : Math.max(0, at - now);
    },
    clear,
  };
}
function roundRect(g, x, y, width, height, radius) {
  g.beginPath();
  g.moveTo(x + radius, y);
  g.arcTo(x + width, y, x + width, y + height, radius);
  g.arcTo(x + width, y + height, x, y + height, radius);
  g.arcTo(x, y + height, x, y, radius);
  g.arcTo(x, y, x + width, y, radius);
  g.closePath();
}
