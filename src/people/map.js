import { createMapBalloons } from './speech.js';
import {
  clamp,
  distanceKm,
  easeInOut,
  kmPerPx,
  mix,
  placeAt,
  planFlight,
  projector,
  smooth,
  viewWithOffset,
} from './geometry.js';
import { createMapPainter } from './painter.js';
import { LEAD, MapScene, SELECTED_SIZE } from './scene.js';
import { countryCentre } from './layout.js';
/**
 * The people on top of the globe: world, country, city. It moves the globe, listens to taps, and
 * draws the faces on a canvas of its own in the very frame the globe draws. It uses nothing but
 * the public API of the globe.
 */
/** Zooms where the world ends and begins again; the gap keeps the edge calm. */
const COUNTRY_FROM = 2.9;
const WORLD_BELOW = 2.6;
/** Faces are gone below this zoom (`MapScene.step`). */
const FACES_FROM = 2.5;
const TAP_PX = 8;
const TAP_MS = 450;
const DOUBLE_MS = 350;
const DOUBLE_PX = 24;
/** A light on the globe answers a tap this far away. */
const LIGHT_PX = 40;
/**
 * What the chosen face needs around its middle to be drawn whole: the fade under the top
 * bar above it, its name below it, half of itself beside it (`map-painter`).
 */
const FACE_ROOM = { top: 56, bottom: 66, side: 48 };
/** The box of the page: free ground between it and the face, and to the sides of the screen. */
const CALLOUT_GAP = 10;
/** Its arrow stays this far from its corners. */
const CALLOUT_CORNER = 16;
/** What the page writes under the chosen face: a tap there means the face. */
const NAME = { side: 70, height: 28 };
const STEP_MS = 480;
/**
 * Zooming in from the world leans towards people between these zooms, so nobody ends up
 * above an empty sea. A finger this near a city means that city; farther off the most
 * people pull, and nobody pulls from the other side of the globe.
 */
const PULL = [1, 2.7];
const PULL_NEAR_KM = 900;
const PULL_FAR_KM = 6700;
/** The way from the country into a city needs a globe that comes at least this close. */
export const LEAST_MAX_ZOOM = 8;
/** Pixels per CSS px of the canvas; more costs time and is not seen on a face. */
const MAX_DPR = 2;
export function createMap(options) {
  const { globe, host } = options;
  const doc = host.ownerDocument;
  const win = doc.defaultView;
  const surface = globe.renderer.domElement;
  const { tilt = 0, zoomRange } = globe.config;
  const maxZoom = zoomRange[1];
  const region = options.region ?? null;
  const reducedMotion = options.reducedMotion ?? false;
  const font = win.getComputedStyle(host).fontFamily || 'sans-serif';
  const canvas = doc.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
  host.append(canvas);
  const ctx = canvas.getContext('2d');
  const scene = new MapScene({ region, maxZoom, onLand: options.onLand });
  const painter = createMapPainter({
    font,
    onPhoto: () => request(),
    loadPhoto: options.loadPhoto,
    you: options.you,
    locale: options.locale,
    doc,
  });
  const balloons = createMapBalloons({ font, reducedMotion, doc });
  let insets = options.insets;
  let size = { width: 0, height: 0 };
  let dpr = 1;
  let mode = 'world';
  let cityKey = null;
  let personId = null;
  /** A person asked for before the people of the city are there. */
  let wanted = null;
  /** The balloon was put away: moving the map does not bring it back. */
  let quiet = false;
  let paused = false;
  let dead = false;
  /** The size of the page's box above the chosen face. */
  let box = null;
  /** On the way to another level: the box waits until the map is there. */
  let entering = false;
  /** Where the page was told to put it. */
  let told = null;
  let move = null;
  /** Where the last flight ended (the globe may stop short of `goal`); while the view stays there, a resize keeps the aim. */
  let rest = null;
  /** The city a zoom from the world leads to, and the zoom it was followed to. */
  let pull = null;
  let raf = 0;
  let timer = 0;
  let drawn = false;
  let drawnAt = 0;
  let empty = true;
  let moving = false;
  // ---------------------------------------------------------------- places
  const inset = () => (mode === 'city' ? insets.city : insets.country);
  const middleOf = ({ top, bottom, left = 0, right = 0 }) => ({
    dx: (left - right) / 2,
    dy: (top - bottom) / 2,
  });
  /** The view that puts a place in the middle of what the bars and the row leave free, or `down` px below it. */
  function framed(place, zoom, room, down = 0) {
    const { dx, dy } = middleOf(room);
    return viewWithOffset(place, zoom, size.height, tilt, dx, dy + down);
  }
  /** The place in the middle of the free part of the screen, where a chosen person stands. */
  function middle(view) {
    const { dx, dy } = middleOf(inset());
    const down = mode === 'city' ? drop() : 0;
    return placeAt(view, size, tilt, size.width / 2 + dx, size.height / 2 + dy + down) ?? view;
  }
  /** What a face of this half size needs above its middle, the box of the page included. */
  const above = (half) => (box ? Math.max(FACE_ROOM.top, half + CALLOUT_GAP + box.height) : FACE_ROOM.top);
  /** The part of the screen for the middle of such a face; `to` is above `from` on a low screen. */
  const span = (room, half) => ({
    from: room.top + above(half),
    to: size.height - room.bottom - FACE_ROOM.bottom,
  });
  /** How far below the middle the chosen person stands, so that the box fits above the face. */
  function drop() {
    if (!box) return 0;
    const { top, bottom } = insets.city;
    const { from, to } = span(insets.city, SELECTED_SIZE / 2);
    return into((top + size.height - bottom) / 2, from, to);
  }
  /** Half of the face in the middle of a cluster: the box of the chosen city stands above it. */
  const clusterHalf = (node, zoom) =>
    ((node.cluster.slots.find(({ dx, dy }) => dx === 0 && dy === 0)?.size ?? 0) / 2) *
    scene.clusterScale(zoom) *
    LEAD;
  /** Where the country view looks for a city: the whole region stays in sight until one comes near. */
  function countryAim(city, zoom) {
    const km = scene.countryKm;
    const lean = countryCentre(city, { width: size.width * km, height: size.height * km }, region);
    if (!city) return lean ?? biggest() ?? globe.getView();
    const near = smooth(scene.countryZoom * 1.05, scene.countryZoom * 1.5, zoom);
    return {
      lat: mix(lean.lat, city.lat, near),
      lon: mix(lean.lon, city.lon, near),
    };
  }
  /** `MapScene` keeps the cities with the most people first. */
  const biggest = () => (scene.cities.find(isOpen) ?? scene.cities[0])?.city ?? null;
  /** The middle of a city's people; its land may lie on one side of the centre. */
  function peopleMiddle(node) {
    const seated = node.nodes.filter((person) => !person.stand && !Number.isNaN(person.seat.lat));
    const places = node.loaded ? seated.map((person) => person.seat) : [];
    if (places.length === 0) return node.city;
    const sum = places.reduce((a, b) => ({
      lat: a.lat + b.lat,
      lon: a.lon + b.lon,
    }));
    return { lat: sum.lat / places.length, lon: sum.lon / places.length };
  }
  /** The way from `at` into the room between two edges; to its middle when they cross. */
  const into = (at, from, to) => (from < to ? clamp(at, from, to) - at : (from + to) / 2 - at);
  /** The view moved just as far as a face at this point needs to be in sight, with the box above it. */
  function inSight(view, at, half, room) {
    const { left = 0, right = 0 } = room;
    const { from, to } = span(room, half);
    const dx = into(at.x, left + FACE_ROOM.side, size.width - right - FACE_ROOM.side);
    const dy = into(at.y, from, to);
    return dx || dy ? viewWithOffset(view, view.zoom, size.height, tilt, dx, dy) : view;
  }
  /** The whole city, with the chosen person in sight. */
  const cityView = (key) => () => {
    const node = scene.city(key);
    if (!node) return globe.getView();
    const view = framed(peopleMiddle(node), node.zoom, insets.city);
    const seat = key === cityKey ? scene.person(key, personId)?.seat : null;
    const at = seat && projector(view, size, tilt)(seat.lat, seat.lon);
    return at ? inSight(view, at, SELECTED_SIZE / 2, insets.city) : view;
  };
  const personView = (key, id, zoom) => () => {
    const person = scene.person(key, id);
    if (!person) return cityView(key)();
    return framed(person.seat, Math.max(zoom, person.city.zoom * 0.95), insets.city, drop());
  };
  const countryView = (key, zoom) => () => {
    // Nobody anywhere and no region: closer to where the globe is. Room for the bars would push it on and on.
    if (!region && scene.cities.length === 0) return { ...globe.getView(), zoom };
    const node = scene.city(key);
    const view = framed(countryAim(node?.city ?? null, zoom), zoom, insets.country);
    const at = box && node && projector(view, size, tilt)(node.city.lat, node.city.lon);
    if (!at) return view;
    const apart = Math.min(1, scene.clusterScale(zoom));
    const face = { x: at.x + node.ox * apart, y: at.y + node.oy * apart };
    return inSight(view, face, clusterHalf(node, zoom), insets.country);
  };
  // ---------------------------------------------------------------- flights
  const same = (a, b) => {
    const px = 1 / kmPerPx(b.zoom, size.height);
    return Math.abs(Math.log(a.zoom / b.zoom)) < 0.004 && distanceKm(a, b) * px < 1.5;
  };
  function fly(target, ms) {
    const from = globe.getView();
    const to = target();
    const flight = planFlight(from, to, size);
    const time = reducedMotion || paused ? 0 : (ms ?? clamp(400 + 600 * flight.length, 500, 2400));
    if (time === 0 || same(from, to)) {
      move = null;
      land(target);
      return 0;
    }
    rest = null;
    move = {
      ...flight,
      target,
      goal: to,
      ms: time,
      startedAt: win.performance.now(),
    };
    request();
    return time;
  }
  function land(target) {
    move = null;
    const goal = target();
    globe.setView(goal);
    rest = { view: globe.getView(), goal, target };
    request();
  }
  function stepFlight(now) {
    if (!move) return;
    const { target, goal, ms, startedAt, at } = move;
    const t = (now - startedAt) / ms;
    if (t < 1) {
      globe.setView(at(easeInOut(t)));
      return;
    }
    globe.setView(at(1));
    move = null;
    rest = { view: globe.getView(), goal, target };
    settle();
    // The last picture was still one of the flight: the box comes with the next.
    if (entering) request();
  }
  /** The aim moved (the city's own map came in, the balloon took room): follow it. */
  function settle() {
    if (!rest || move) return;
    if (!same(globe.getView(), rest.view)) return;
    if (!same(rest.target(), rest.goal)) fly(rest.target, STEP_MS);
  }
  /** A finger or the wheel takes over, maybe down to the country. */
  function interrupt() {
    move = null;
    rest = null;
    request();
  }
  /** The people a zoom at this point of the globe is about. */
  function pullOf(at) {
    const view = globe.getView();
    const place = placeAt(view, size, tilt, at.x, at.y) ?? view;
    let near = null;
    let crowd = null;
    let least = PULL_NEAR_KM;
    let most = 0;
    for (const node of scene.cities) {
      const km = distanceKm(node.city, place);
      if (km < least) {
        least = km;
        near = node;
      }
      const force = km < PULL_FAR_KM ? node.city.count * Math.exp(-km / 2500) : 0;
      if (force > most) {
        most = force;
        crowd = node;
      }
    }
    return (near ?? crowd)?.city.key ?? null;
  }
  function startPull(at) {
    const key = mode === 'world' ? pullOf(at) : null;
    pull = key === null ? null : { key, zoom: globe.getView().zoom };
  }
  /** Takes the share of the way that belongs to the zoom since the last frame. */
  function followPull() {
    if (!pull) return;
    const view = globe.getView();
    const before = 1 - smooth(PULL[0], PULL[1], pull.zoom);
    const after = 1 - smooth(PULL[0], PULL[1], view.zoom);
    pull.zoom = view.zoom;
    if (after >= before) return;
    const to = countryView(pull.key, view.zoom)();
    const part = 1 - after / before;
    const east = ((((to.lon - view.lon) % 360) + 540) % 360) - 180;
    globe.setView({
      lat: mix(view.lat, to.lat, part),
      lon: view.lon + east * part,
      zoom: view.zoom,
    });
  }
  // ---------------------------------------------------------------- the box of the page
  /** Where the box stands now; `null` while its face has no steady place on the free part of the map. */
  function calloutAt() {
    const node = mode === 'world' ? null : scene.city(cityKey);
    if (!box || !node || entering) return null;
    let id = node.city.key;
    let { x, y } = node;
    let half;
    if (mode === 'city') {
      const person = scene.person(cityKey, personId);
      if (!person?.person || !person.shown || person.alpha < 0.9) return null;
      if (node.spread < 0.9) return null;
      id = person.person.id;
      ({ x, y } = person);
      half = person.size / 2;
    } else {
      if (!node.near || node.spread > 0.5 || node.nameAlpha < 0.9) return null;
      half = clusterHalf(node, globe.getView().zoom);
    }
    const room = inset();
    const { top, bottom, left = 0, right = 0 } = room;
    if (x < left || x > size.width - right) return null;
    if (y < top || y > size.height - bottom) return null;
    const high = y - half - CALLOUT_GAP - box.height;
    const { from, to } = span(room, half);
    // It never covers the face, except on a screen that is too low for both.
    if (top - high > CALLOUT_GAP + Math.max(0, from - to)) return null;
    const px = (value) => Math.round(value * dpr) / dpr;
    const first = left + CALLOUT_GAP;
    const last = size.width - right - CALLOUT_GAP - box.width;
    const at = px(clamp(x - box.width / 2, first, Math.max(first, last)));
    return {
      id,
      left: at,
      top: px(Math.max(top, high)),
      arrow: px(clamp(x - at, CALLOUT_CORNER, box.width - CALLOUT_CORNER)),
      x: px(x),
      under: px(y + half),
    };
  }
  function tellCallout() {
    const at = calloutAt();
    const before = told;
    told = at;
    if (
      at === before ||
      (at &&
        before &&
        at.id === before.id &&
        at.left === before.left &&
        at.top === before.top &&
        at.arrow === before.arrow &&
        at.x === before.x &&
        at.under === before.under)
    )
      return;
    options.onCallout?.(at);
  }
  function setCallout(next) {
    if (dead) return;
    if (next?.width === box?.width && next?.height === box?.height) {
      // Another name alone moves nothing but the faces under it.
      if (next?.name !== box?.name) request();
      box = next;
      return;
    }
    box = next;
    tellCallout();
    if (box) {
      // A flight that has just begun can still take the box along; a later one ends first.
      const early = move && win.performance.now() - move.startedAt < move.ms / 4;
      if (move && early && !same(move.target(), move.goal)) move = planAgain(move);
      settle();
    }
    request();
  }
  /** The box or the name under the face: the map behind them does not answer a tap. */
  const covered = (x, y) =>
    told !== null &&
    box !== null &&
    ((x >= told.left && x <= told.left + box.width && y >= told.top && y <= told.top + box.height) ||
      (mode === 'city' &&
        Math.abs(x - told.x) <= NAME.side &&
        y >= told.under &&
        y <= told.under + NAME.height));
  // ---------------------------------------------------------------- levels
  function spin() {
    const wanted = typeof options.spin === 'function' ? options.spin() : !!options.spin;
    globe.setAutoRotate({ enabled: wanted && !reducedMotion && !paused && mode === 'world' });
  }
  const isOpen = (node) => node.city.says !== null;
  function setMode(next, key, ask = null) {
    if (dead) return;
    const changed = next !== mode || (next === 'city' && key !== cityKey);
    const cityWas = mode === 'country' ? cityKey : undefined;
    mode = next;
    cityKey = key;
    if (changed) {
      pull = null;
      entering = true;
      tellCallout();
      const had = personId !== null;
      personId = null;
      wanted = ask;
      quiet = false;
      balloons.clear();
      spin();
      options.onMode?.(mode, cityKey);
      if (had) options.onPerson?.(null);
    }
    if (mode === 'country' && cityKey !== cityWas) options.onCity?.(cityKey);
    request();
  }
  function setPerson(id) {
    if (dead || id === personId) return;
    personId = id;
    options.onPerson?.(id);
    request();
  }
  /** Clusters appear one after another, from the middle outwards. */
  function reveal(from, delay) {
    const now = win.performance.now();
    for (const node of scene.cities) {
      node.revealAt = reducedMotion ? now : now + delay + Math.min(1500, distanceKm(from, node.city) * 1.5);
      if (reducedMotion) continue;
      for (const person of node.nodes)
        if (person.slot && person.order < 2) person.rippleAt = node.revealAt + person.order * 70;
    }
  }
  /** Lights go out from the people with something to say as the city opens. */
  function wake(node, delay) {
    const now = win.performance.now();
    node.revealAt = Math.min(node.revealAt, now + delay);
    if (reducedMotion) return;
    let index = 0;
    for (const person of node.nodes) {
      if (!person.person?.open || index >= 12) continue;
      person.rippleAt = now + delay + index * 110;
      index += 1;
    }
  }
  /** The nearest city with something to say; the chosen one keeps a little weight. */
  function cityInMiddle(view) {
    const place = middle(view);
    let best = null;
    let least = Infinity;
    for (const node of scene.cities) {
      if (!isOpen(node)) continue;
      const aim = countryAim(node.city, view.zoom);
      const km =
        (distanceKm(aim, place) + 0.35 * distanceKm(node.city, place)) *
        (node.city.key === cityKey ? 0.8 : 1);
      if (km < least) {
        least = km;
        best = node.city.key;
      }
    }
    return best;
  }
  /** The nearest person with something to say; the chosen one keeps more weight. */
  function personInMiddle(view) {
    const node = scene.city(cityKey);
    if (!node) return null;
    const place = middle(view);
    let best = null;
    let least = Infinity;
    for (const { person, seat } of node.nodes) {
      if (!person || (!person.open && person.id !== personId)) continue;
      const km = distanceKm(seat, place) * (person.id === personId ? 0.72 : 1);
      if (km < least) {
        least = km;
        best = person.id;
      }
    }
    // Somebody without a balloon gives way as soon as the map moves on.
    const chosen = scene.person(cityKey, best);
    if (chosen && !chosen.person?.open && least > 110 * kmPerPx(view.zoom, size.height)) return null;
    return best;
  }
  /** The user moved the map: which level is this, and who is in the middle? */
  function look() {
    if (move || (rest && same(globe.getView(), rest.view))) return;
    const wasResting = rest;
    rest = null;
    if (mode === 'world') followPull();
    const view = globe.getView();
    if (mode === 'world') {
      // The slow turn of the globe is no move of the user.
      if (view.zoom <= COUNTRY_FROM) {
        if (wasResting && Math.abs(Math.log(view.zoom / wasResting.view.zoom)) < 0.004)
          rest = { ...wasResting, view };
        return;
      }
      reveal(middle(view), 120);
    } else if (view.zoom < WORLD_BELOW) {
      setMode('world', null);
      return;
    }
    const place = middle(view);
    const here = mode === 'city' ? scene.city(cityKey) : null;
    if (here) {
      const away = distanceKm(here.city, place);
      if (view.zoom >= here.opens && away <= Math.max(45 * scene.stretch, here.radiusKm * 2.2)) {
        if (!quiet) setPerson(personInMiddle(view));
        return;
      }
    }
    const close = scene.nearestCity(place);
    if (
      close &&
      close.node !== here &&
      view.zoom > Math.max(close.node.zoom * 0.62, close.node.opens) &&
      close.km < Math.max(24 * scene.stretch, close.node.radiusKm * 1.3)
    ) {
      setMode('city', close.node.city.key);
      wake(close.node, 0);
      if (close.node.loaded) setPerson(personInMiddle(view));
      return;
    }
    setMode('country', cityInMiddle(view));
  }
  // ---------------------------------------------------------------- frames
  function draw() {
    if (dead || !ctx || size.width === 0) return;
    const view = globe.getView();
    drawn = true;
    if (view.zoom <= FACES_FROM && empty) {
      moving = false;
      return;
    }
    const now = win.performance.now();
    const dt = clamp(now - drawnAt, 0, 48);
    drawnAt = now;
    if (!move) entering = false;
    // On the way out to the world the faces fade with the zoom.
    const level = mode === 'world' ? 'country' : mode;
    const { top, bottom } = inset();
    const frame = {
      now,
      zoom: view.zoom,
      size,
      dpr,
      mode: view.zoom <= FACES_FROM ? 'world' : level,
      selectedCityKey: cityKey,
      selectedPersonId: personId,
      fadeTop: [top - 6, top + 54],
      floor: size.height - bottom,
    };
    moving = scene.step({
      now,
      dt,
      zoom: view.zoom,
      size,
      project: projector(view, size, tilt),
      focus: { mode: level, cityKey, personId },
      reducedMotion,
      wholeName: box?.name,
    });
    tellCallout();
    if (told && box)
      frame.callout = {
        x: told.left,
        y: told.top,
        width: box.width,
        height: box.height,
        name: box.name,
      };
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (painter.paint(ctx, scene, frame)) moving = true;
    if (mode === 'world') balloons.clear();
    else {
      if (balloons.update(scene, frame, frame.floor)) moving = true;
      balloons.paint(ctx);
    }
    empty = view.zoom <= FACES_FROM;
  }
  /** Asks for one frame; it asks for the next one only while something moves. */
  function request() {
    if (raf || dead || paused) return;
    win.clearTimeout(timer);
    timer = 0;
    raf = win.requestAnimationFrame(tick);
  }
  function tick() {
    raf = 0;
    if (dead || paused) return;
    if (move) stepFlight(win.performance.now());
    else look();
    // The globe may have drawn since the last tick: then the faces are drawn too.
    if (drawn) drawn = false;
    else {
      draw();
      drawn = false;
    }
    if (move || moving) request();
    else {
      const wait = mode === 'world' ? null : balloons.nextIn(win.performance.now());
      if (wait !== null) timer = win.setTimeout(request, Math.max(0, wait));
    }
  }
  function onGlobeFrame(...rendered) {
    afterRender.apply(globe.scene, rendered);
    draw();
    request();
  }
  // ---------------------------------------------------------------- taps
  const touches = new Map();
  let tap = null;
  let lastTap = null;
  const spot = (event) => {
    const box = host.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  function onDown(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const touch = {
      id: event.pointerId,
      ...spot(event),
      at: win.performance.now(),
    };
    touches.set(touch.id, touch);
    if (touches.size === 1) tap = touch;
    else {
      tap = null;
      interrupt();
      const [a, b] = [...touches.values()];
      startPull({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    }
  }
  function onMove(event) {
    const touch = touches.get(event.pointerId);
    if (!touch) {
      if (event.pointerType === 'mouse' && event.target === surface) hover(spot(event));
      return;
    }
    if (tap !== touch) {
      // A flight that began under the moving finger gives way too.
      if (move) interrupt();
      return;
    }
    const { x, y } = spot(event);
    if (Math.hypot(x - touch.x, y - touch.y) <= TAP_PX) return;
    tap = null;
    interrupt();
  }
  let wheeledAt = -Infinity;
  function onWheel(event) {
    const now = win.performance.now();
    interrupt();
    // One turn of the wheel is many events: the first one says where it goes.
    if (!pull || now - wheeledAt > 400) startPull(spot(event));
    wheeledAt = now;
  }
  function onUp(event) {
    const touch = touches.get(event.pointerId);
    if (!touch) return;
    touches.delete(event.pointerId);
    if (tap !== touch) return;
    tap = null;
    const now = win.performance.now();
    if (event.type !== 'pointerup' || paused || now - touch.at > TAP_MS) return;
    const { x, y } = spot(event);
    const again =
      lastTap !== null &&
      now - lastTap.at < DOUBLE_MS &&
      Math.hypot(x - lastTap.x, y - lastTap.y) < DOUBLE_PX;
    lastTap = again ? null : { id: touch.id, x, y, at: now };
    onTap(x, y, again);
  }
  /** What a tap at this point would open. */
  function hit(x, y) {
    if (mode === 'world') return null;
    const person = scene.personAt(x, y, mode === 'city' ? cityKey : null);
    if (person) return { city: person.city, person };
    const city = scene.cityAt(x, y, globe.getView().zoom);
    return city && { city, person: null };
  }
  function onTap(x, y, again) {
    // The globe flies on a double tap by itself; here a tap already has a meaning.
    if (again) globe.setView({});
    const view = globe.getView();
    if (mode === 'world') {
      if (move || !placeAt(view, size, tilt, x, y)) return;
      const project = projector(view, size, tilt);
      let near = null;
      let least = LIGHT_PX;
      for (const node of scene.cities) {
        const at = project(node.city.lat, node.city.lon);
        const far = at ? Math.hypot(at.x - x, at.y - y) : Infinity;
        if (far < least) {
          least = far;
          near = node;
        }
      }
      openCountry(near?.city.key ?? null);
      return;
    }
    if (covered(x, y)) return;
    const target = hit(x, y);
    if (target) {
      const { city, person } = target;
      const id = person?.person?.id ?? null;
      if (mode !== 'city' || city.city.key !== cityKey) openCity(city.city.key, id);
      else if (id !== null) selectPerson(id);
      return;
    }
    if (again) {
      const place = placeAt(view, size, tilt, x, y);
      if (!place) return;
      // A double tap comes closer: the place under the finger stays under it.
      const zoom = Math.min(maxZoom, view.zoom * 1.9);
      const to = viewWithOffset(place, zoom, size.height, tilt, x - size.width / 2, y - size.height / 2);
      fly(() => to, STEP_MS);
      return;
    }
    if (!move) options.onTapEmpty?.();
  }
  function hover({ x, y }) {
    const cursor = !covered(x, y) && hit(x, y) ? 'pointer' : 'grab';
    if (surface.style.cursor !== cursor) surface.style.cursor = cursor;
  }
  // ---------------------------------------------------------------- the way in and out
  function openWorld() {
    setMode('world', null);
    fly(() => options.home(size));
  }
  function openCountry(key = null) {
    const from = globe.getView();
    const focus = scene.city(key);
    const zoom = scene.countryZoom;
    const target = countryView(focus ? key : null, zoom);
    const fromWorld = mode === 'world';
    const to = target();
    let chosen = focus && isOpen(focus) ? focus : null;
    if (!chosen) {
      const near = focus?.city ?? countryAim(null, zoom);
      let least = Infinity;
      for (const node of scene.cities) {
        const km = isOpen(node) ? distanceKm(node.city, near) : Infinity;
        if (km < least) {
          least = km;
          chosen = node;
        }
      }
    }
    if (fromWorld && from.zoom < COUNTRY_FROM) reveal(focus?.city ?? to, reducedMotion ? 0 : 1100);
    setMode('country', chosen?.city.key ?? null);
    fly(target);
  }
  function openCity(key, id = null) {
    const node = scene.city(key);
    if (!node) return;
    const already = mode === 'city' && cityKey === key;
    if (mode === 'world') reveal(node.city, 1100);
    setMode('city', key, id);
    // Asked after setMode: the page may hand the people over at once.
    const known = scene.person(key, id);
    wanted = known ? null : id;
    quiet = false;
    // Before the flight: the city opens with the chosen person in sight.
    if (known) setPerson(id);
    else if (personId === null) setPerson(firstOpen());
    const time = fly(known && id !== null ? personView(key, id, node.zoom) : cityView(key));
    if (!already) wake(node, time * 0.45);
  }
  const firstOpen = () =>
    scene.city(cityKey)?.nodes.find(({ person }) => person?.open && !person.me)?.person?.id ??
    scene.city(cityKey)?.nodes.find(({ person }) => person?.open)?.person?.id ??
    null;
  function selectPerson(id) {
    if (mode !== 'city' || cityKey === null) return;
    wanted = null;
    if (id === null) {
      quiet = true;
      setPerson(null);
      return;
    }
    if (!scene.person(cityKey, id)) {
      wanted = id;
      return;
    }
    quiet = false;
    setPerson(id);
    fly(personView(cityKey, id, globe.getView().zoom), move ? undefined : STEP_MS);
  }
  function selectCity(key) {
    if (!scene.city(key)) return;
    if (mode !== 'country') {
      openCountry(key);
      return;
    }
    // On the way somewhere (back from a city) the zoom to keep is where the flight ends.
    const from = move ? move.target() : globe.getView();
    // Closer than that the faces of the city are already on the way to their seats.
    const closest = Math.min(scene.countryZoom * 1.6, scene.city(key).opens);
    const zoom = clamp(from.zoom, scene.countryZoom, Math.max(scene.countryZoom, closest));
    setMode('country', key);
    fly(countryView(key, zoom), move ? undefined : STEP_MS);
  }
  // ---------------------------------------------------------------- data
  function measure() {
    const width = host.clientWidth;
    const height = host.clientHeight;
    const ratio = Math.min(MAX_DPR, win.devicePixelRatio || 1);
    if (width === 0 || height === 0) return;
    if (width === size.width && height === size.height && ratio === dpr) return;
    size = { width, height };
    dpr = ratio;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    fit();
    if (rest) land(turned(rest.target));
    else if (move) move = { ...planAgain(move) };
    draw();
    request();
  }
  /** The globe has turned since: after a resize it keeps looking at the same side. */
  function turned(target) {
    if (mode !== 'world') return target;
    const { lon } = globe.getView();
    return () => ({ ...target(), lon });
  }
  function planAgain(old) {
    const now = win.performance.now();
    const left = Math.max(200, old.ms - (now - old.startedAt));
    const goal = old.target();
    return {
      ...planFlight(globe.getView(), goal, size),
      goal,
      target: old.target,
      ms: left,
      startedAt: now,
    };
  }
  function fit() {
    const { top, bottom } = insets.city;
    scene.setSize(size, Math.max(200, size.height - top - bottom));
  }
  const watcher = new win.ResizeObserver(measure);
  watcher.observe(host);
  surface.addEventListener('pointerdown', onDown);
  surface.addEventListener('wheel', onWheel, { passive: true });
  win.addEventListener('pointermove', onMove);
  win.addEventListener('pointerup', onUp);
  win.addEventListener('pointercancel', onUp);
  // three.js calls it at the end of every picture of the globe, in the same tick.
  const afterRender = globe.scene.onAfterRender;
  globe.scene.onAfterRender = onGlobeFrame;
  measure();
  spin();
  return {
    mode: () => mode,
    cityKey: () => cityKey,
    setCities(cities) {
      const known = new Set(scene.cities.map((node) => node.city.key));
      scene.setCities(cities);
      const now = win.performance.now();
      for (const node of scene.cities)
        if (!known.has(node.city.key)) node.revealAt = reducedMotion ? now : now + 120;
      const chosen = scene.city(cityKey);
      if (cityKey !== null && !chosen) {
        if (mode === 'city') openCountry();
        else setMode('country', cityInMiddle(globe.getView()));
      } else if (mode === 'country' && !(chosen && isOpen(chosen))) {
        setMode('country', cityInMiddle(globe.getView()));
      }
      // A view that was kept from the last visit may already be close to the ground.
      if (known.size === 0 && globe.getView().zoom > COUNTRY_FROM) rest = null;
      request();
    },
    setPeople(key, people, total) {
      scene.setPeople(key, people, total);
      if (mode === 'city' && key === cityKey) {
        // Everybody is here and the person asked for is not: they moved away.
        if (wanted !== null && people.length >= total && !scene.person(key, wanted)) wanted = null;
        if (wanted !== null && scene.person(key, wanted)) {
          const id = wanted;
          wanted = null;
          setPerson(id);
          fly(personView(key, id, scene.city(key)?.zoom ?? 0));
        } else if (personId !== null && !scene.person(key, personId)) setPerson(firstOpen());
        else if (personId === null && !quiet && wanted === null) setPerson(firstOpen());
        settle();
      }
      request();
    },
    openWorld,
    openCountry: (key) => openCountry(key ?? null),
    openCity: (key, id) => openCity(key, id ?? null),
    selectPerson,
    selectCity,
    setInsets(next) {
      insets = next;
      fit();
      settle();
      request();
    },
    setLand(onLand) {
      scene.setLand(onLand);
      settle();
      request();
    },
    setCallout,
    take(event) {
      const Same = event.constructor;
      surface.dispatchEvent(new Same(event.type, event));
      // The box can leave under the finger; the map stays.
      if ('pointerId' in event) surface.setPointerCapture?.(event.pointerId);
    },
    setPaused(next) {
      if (paused === next || dead) return;
      if (next && move) land(move.target);
      paused = next;
      spin();
      if (!paused) {
        request();
        return;
      }
      win.cancelAnimationFrame(raf);
      win.clearTimeout(timer);
      raf = timer = 0;
      balloons.clear();
      draw();
    },
    destroy() {
      if (dead) return;
      dead = true;
      win.cancelAnimationFrame(raf);
      win.clearTimeout(timer);
      watcher.disconnect();
      surface.removeEventListener('pointerdown', onDown);
      surface.removeEventListener('wheel', onWheel);
      win.removeEventListener('pointermove', onMove);
      win.removeEventListener('pointerup', onUp);
      win.removeEventListener('pointercancel', onUp);
      if (globe.scene.onAfterRender === onGlobeFrame) globe.scene.onAfterRender = afterRender;
      balloons.clear();
      painter.destroy();
      canvas.remove();
    },
  };
}
