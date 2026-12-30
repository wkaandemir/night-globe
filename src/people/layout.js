import { clamp, distanceKm, kmPerPx } from './geometry.js';
/**
 * Where the faces go. A person belongs to a city, never to a place inside it: the seats of a
 * city are the points of a spiral around its centre, and a person gets one by a hash of the id.
 * Nothing here says where somebody lives.
 */
/** Kilometres per CSS px at which the faces of a small city stand well apart. */
const CLOSE_KM = 0.07;
/** Faces of a city seen from far: sizes in CSS px, the first in the middle. */
export function clusterSizes(count) {
  if (count >= 200) return [56, 41, 38, 36, 33];
  if (count >= 90) return [52, 38, 35, 33];
  if (count >= 30) return [46, 34, 32];
  if (count >= 20) return [42, 32];
  if (count >= 10) return [38, 29];
  return [36];
}
/** 32-bit FNV-1a. */
export function hashOf(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}
/** The faces of a city side by side: one in the middle, the rest around it. */
export function clusterOf(key, count, faces) {
  const sizes = clusterSizes(count).slice(0, Math.max(0, faces));
  const first = sizes[0] ?? 0;
  const start = ((hashOf(key) % 360) * Math.PI) / 180;
  const around = sizes.length - 1;
  const slots = sizes.map((size, index) => {
    if (index === 0) return { dx: 0, dy: 0, size };
    const wobble = ((hashOf(`${key}${index}`) % 100) / 100 - 0.5) * 0.35;
    const angle = start + ((index - 1) * Math.PI * 2) / around + wobble;
    const reach = ((first + size) / 2) * 0.9;
    return {
      dx: Math.cos(angle) * reach,
      dy: Math.sin(angle) * reach * 0.94,
      size,
    };
  });
  const most = (of) => slots.reduce((value, slot) => Math.max(value, of(slot)), 0);
  return {
    slots,
    radius: most((slot) => Math.hypot(slot.dx, slot.dy) + slot.size / 2),
    up: most((slot) => slot.size / 2 - slot.dy),
    down: most((slot) => slot.size / 2 + slot.dy),
    side: most((slot) => slot.size / 2 + Math.abs(slot.dx)),
  };
}
const NAME_ROOM = 19;
const PUSH_LIMIT = 46;
/**
 * Small moves (CSS px, 46 at most) that keep neighbouring cities from covering each other in
 * the country view. `gapOf(a, b)` is the way from one box to the other in CSS px at that view.
 */
export function spreadClusters(boxes, gapOf = (a, b) => ({ x: b.x - a.x, y: b.y - a.y })) {
  const moves = boxes.map(() => ({ x: 0, y: 0 }));
  // Only neighbours can ever meet: the reach of both plus both limits.
  const pairs = [];
  const reach = PUSH_LIMIT * 2 + NAME_ROOM;
  boxes.forEach((a, i) => {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const b = boxes[j];
      const gap = gapOf(a, b);
      if (
        Math.abs(gap.x) < a.side + b.side + reach &&
        Math.abs(gap.y) < Math.max(a.down + b.up, a.up + b.down) + reach
      )
        pairs.push([i, j, gap]);
    }
  });
  if (pairs.length === 0) return moves;
  for (let round = 0; round < 400; round += 1) {
    for (const [i, j, gap] of pairs) {
      const a = boxes[i];
      const b = boxes[j];
      const p = moves[i];
      const q = moves[j];
      const dx = gap.x + q.x - p.x;
      const dy = gap.y + q.y - p.y;
      const overX = Math.max(a.side, 34) + Math.max(b.side, 34) + 2 - Math.abs(dx);
      const overY = (dy > 0 ? a.down + b.up : a.up + b.down) + NAME_ROOM + 2 - Math.abs(dy);
      if (overX <= 0 || overY <= 0) continue;
      const share = b.weight / (a.weight + b.weight || 1);
      if (overX < overY) {
        const step = (dx > 0 ? 1 : -1) * overX * 0.35;
        p.x -= step * share;
        q.x += step * (1 - share);
      } else {
        const step = (dy > 0 ? 1 : -1) * overY * 0.35;
        p.y -= step * share;
        q.y += step * (1 - share);
      }
    }
    for (const move of moves) {
      move.x *= 0.97;
      move.y *= 0.97;
      const far = Math.hypot(move.x, move.y);
      if (far <= PUSH_LIMIT) continue;
      move.x *= PUSH_LIMIT / far;
      move.y *= PUSH_LIMIT / far;
    }
  }
  return moves;
}
/** Kilometres between two seats: few people sit wide apart, a crowd sits close. */
export function seatGap(count) {
  if (count <= 3) return 7;
  if (count <= 6) return 6;
  if (count <= 12) return 5.2;
  if (count <= 25) return 3.9;
  if (count <= 50) return 2.8;
  if (count <= 100) return 2;
  if (count <= 170) return 1.4;
  return 1;
}
/** An even spiral around a centre, sorted from the middle outwards; neighbours are about `gapKm` apart. */
export function spiralSpots(centre, count, gapKm) {
  const golden = Math.PI * (3 - Math.sqrt(5));
  const cos = Math.max(0.2, Math.cos((centre.lat * Math.PI) / 180));
  return Array.from({ length: count }, (_, i) => {
    const far = gapKm * 0.65 * Math.sqrt(i + 0.5);
    const lon = centre.lon + (Math.cos(i * golden) * far) / (111.3 * cos);
    return {
      lat: clamp(centre.lat + (Math.sin(i * golden) * far) / 110.9, -89, 89),
      lon: ((((lon + 180) % 360) + 360) % 360) - 180,
    };
  });
}
/**
 * The seats of a city with `count` people. `onLand(place)` keeps them out of the sea: such
 * seats are used only when the land around the city has no room left. `stretch` pulls all of
 * them apart, for a globe that does not come close enough to tell them apart otherwise.
 */
export function planSeats(centre, count, { stretch = 1, onLand = null } = {}) {
  // Some seats stay empty, so a new person rarely moves another one.
  const wanted = Math.max(1, count + Math.ceil(count * 0.15));
  const gap = Math.max(seatGap(count), 1.6) * stretch;
  let seats = spiralSpots(centre, onLand ? wanted * 4 : wanted, gap);
  if (onLand) {
    const dry = [];
    const wet = [];
    for (const seat of seats) (onLand(seat) ? dry : wet).push(seat);
    seats = [...dry, ...wet].slice(0, wanted);
  }
  const far = seats.map((seat) => distanceKm(centre, seat)).sort((a, b) => a - b);
  return { seats, radiusKm: far[Math.floor((far.length - 1) * 0.9)] ?? 0 };
}
/** Gives every key a seat: its own hash first, then the next free one. Kept seats stay. */
export function assignSeats(keys, seatCount, kept = new Map()) {
  const out = new Map();
  const taken = new Set();
  for (const key of keys) {
    const seat = kept.get(key);
    if (seat === undefined || seat >= seatCount || taken.has(seat)) continue;
    out.set(key, seat);
    taken.add(seat);
  }
  for (const key of keys) {
    if (out.has(key) || taken.size >= seatCount) continue;
    let seat = hashOf(key) % seatCount;
    while (taken.has(seat)) seat = (seat + 1) % seatCount;
    out.set(key, seat);
    taken.add(seat);
  }
  return out;
}
/** How much farther apart the seats lie on a globe that stops at `maxZoom`. */
export function seatStretch(maxZoom, height) {
  // In steps, so that the bars of a phone's browser do not move everybody around.
  return Math.ceil(Math.max(1, kmPerPx(maxZoom, height) / CLOSE_KM) * 4) / 4;
}
/**
 * Kilometres per CSS px of the country view: the whole region on a wide screen, a part of it on
 * a phone. A tall screen stays close enough for the faces, which fade below zoom 3.3. A low
 * screen and a small region leave room for the way into the cities.
 */
export function countryScale(width, height, region = null, maxZoom = 40) {
  const nearest = kmPerPx(maxZoom * 0.45, height);
  const widest = Math.min(Math.max(1.63, nearest), kmPerPx(3.3, height));
  if (!region) return widest;
  const tall = (region.north - region.south) * 111.2 * 1.07;
  const wide = (region.east - region.west) * lonKm((region.north + region.south) / 2);
  const whole = Math.max(wide / width, tall / Math.max(240, height - 180));
  return clamp(whole, Math.min(widest, nearest), widest);
}
/** Kilometres per CSS px of a city: its people fill the free part of the screen. */
export function cityScale(radiusKm, width, freeHeight, stretch = 1) {
  const nearest = CLOSE_KM * (stretch > 1 ? stretch : (390 / Math.max(320, width)) ** 0.35);
  // A face and its name reach past the outermost seat, above and below.
  // On its side a phone has no height for that: there the outer people wait past the edge.
  const least = clamp(width * 0.42, 180, 350);
  const room = Math.max(least, Math.min(width, (freeHeight - 80) * 1.05));
  return clamp((2.1 * radiusKm) / room, nearest, 0.16 * stretch);
}
const lonKm = (lat) => 111.3 * Math.max(0.2, Math.cos((lat * Math.PI) / 180));
export function inRegion(place, region) {
  return (
    place.lat > region.south && place.lat < region.north && place.lon > region.west && place.lon < region.east
  );
}
/**
 * The middle of the country view. Without a region it is the place itself; with one it leans
 * to the place but keeps the region in the frame. `frame` is the size of the view in km.
 */
export function countryCentre(focus, frame, region = null) {
  if (!region || (focus && !inRegion(focus, region))) return focus;
  const lean = (low, high, half, at) => {
    const middle = (low + high) / 2;
    if (half * 2 >= high - low) return middle;
    const wish = at === undefined ? middle : middle + (at - middle) * 0.62;
    // On a phone a place near the edge would lean out of the frame: it stays inside.
    const near = at === undefined ? wish : clamp(wish, at - half * 0.6, at + half * 0.6);
    return clamp(near, low + half, high - half);
  };
  const { south, north, west, east } = region;
  return {
    lat: lean(south, north, frame.height / 2 / 111.2, focus?.lat),
    lon: lean(west - 0.6, east + 0.6, frame.width / 2 / lonKm((south + north) / 2), focus?.lon),
  };
}
