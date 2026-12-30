import { clamp, distanceKm, mix, smooth, zoomForScale } from './geometry.js';
import {
  assignSeats,
  cityScale,
  clusterOf,
  countryScale,
  hashOf,
  planSeats,
  seatStretch,
  spreadClusters,
} from './layout.js';
/** Room (CSS px) below the chosen face for the name that the page writes there. */
export const WHOLE_NAME = 26;
/** Half the ground that a name of this width takes, with a little air. */
export const wholeNameHalf = (width) => width / 2 + 5;
const EDGE = 130;
const PERSON_SIZE = 52;
export const SELECTED_SIZE = 82;
/** The faces of the chosen city are this much larger in the country view. */
export const LEAD = 1.1;
export class MapScene {
  /**
   * `region` {south, north, west, east}: what the country view shows. `maxZoom`: how close the
   * globe comes. `onLand(place)`: tells land from sea, for the seats of the people.
   */
  constructor({ region = null, maxZoom = 40, onLand = null } = {}) {
    this.region = region;
    this.maxZoom = maxZoom;
    this.onLand = onLand;
  }
  /** Seats and distances around a city grow by this when the globe stops early. */
  stretch = 1;
  lands = 0;
  cities = [];
  countryZoom = 4;
  /** Kilometres per CSS px there. */
  countryKm = 1.63;
  /** Faces and lights inside the frame, in drawing order. */
  visible = [];
  size = { width: 390, height: 844 };
  freeHeight = 600;
  /** The screen changed: scales and the room between cities follow. */
  setSize(size, freeHeight) {
    this.size = size;
    this.freeHeight = freeHeight;
    this.stretch = seatStretch(this.maxZoom, size.height);
    this.countryKm = countryScale(size.width, size.height, this.region, this.maxZoom);
    this.countryZoom = zoomForScale(this.countryKm, size.height);
    this.seatAgain();
    this.pushApart();
  }
  /** Land and sea are known now, or no longer. */
  setLand(onLand) {
    this.onLand = onLand;
    this.lands += 1;
    this.seatAgain();
  }
  /** Other seats for the same people: everybody keeps the number of the old one. */
  seatAgain() {
    for (const node of this.cities) {
      const seats = plans.get(node)?.plan.seats ?? [];
      this.scaleCity(node);
      if (node.loaded && this.plan(node).seats !== seats) this.seat(node, seatsOf(node.nodes, seats));
    }
  }
  setCities(cities) {
    const before = new Map(this.cities.map((node) => [node.city.key, node]));
    // Where two clusters touch, the city with more people keeps its place.
    const ranked = [...cities].sort((a, b) => b.count - a.count);
    this.cities = ranked.map((city) => {
      const old = before.get(city.key);
      const cluster = clusterOf(city.key, city.count, city.faces.length);
      if (old) {
        const moved = old.city.lat !== city.lat || old.city.lon !== city.lon;
        old.city = city;
        const slots = old.cluster.slots;
        old.cluster = cluster;
        if (old.loaded) {
          for (const node of old.nodes)
            if (node.slot) node.slot = cluster.slots[slots.indexOf(node.slot)] ?? null;
          old.nodes = old.nodes.filter((node) => !node.stand || node.slot);
          fillSlots(old);
        } else old.nodes = standIns(old, old.nodes);
        if (moved) this.scaleCity(old);
        return old;
      }
      const node = {
        city,
        cluster,
        ox: 0,
        oy: 0,
        zoom: 16,
        opens: 8,
        radiusKm: 0,
        nodes: [],
        /** Members and lights with a seat, once its people are known. */
        total: null,
        loaded: false,
        spread: 0,
        x: 0,
        y: 0,
        near: false,
        shown: false,
        nameAlpha: 0,
        revealAt: 0,
      };
      node.nodes = standIns(node, []);
      this.scaleCity(node);
      return node;
    });
    this.pushApart();
  }
  city(key) {
    return (key !== null && this.cities.find((node) => node.city.key === key)) || null;
  }
  person(cityKey, id) {
    if (id === null) return null;
    return this.city(cityKey)?.nodes.find((node) => node.person?.id === id) ?? null;
  }
  /** Everybody of a city that is known so far; `total` counts the ones still to come. */
  setPeople(key, people, total) {
    const city = this.city(key);
    if (!city) return;
    const rank = (person) => (person.me ? 0 : person.open ? 1 : 2);
    const sorted = people
      .map((person, index) => ({ person, index }))
      .sort((a, b) => rank(a.person) - rank(b.person) || a.index - b.index);
    const old = new Map(city.nodes.map((node) => [node.id, node]));
    const stands = city.nodes.filter((node) => node.stand);
    const nodes = sorted.map(({ person }, order) => {
      let node = old.get(person.id);
      if (!node) {
        const at = stands.findIndex(
          (stand) => stand.face.photo === person.photo && stand.face.name === person.name,
        );
        node = at >= 0 ? stands.splice(at, 1)[0] : emptyNode(person.id, city, person);
      }
      node.id = person.id;
      node.face = person;
      node.person = person;
      node.stand = false;
      node.order = order;
      return node;
    });
    stands.forEach((stand, index) => {
      stand.order = nodes.length + index;
    });
    const all = Math.max(total, people.length);
    const loading = all - people.length;
    const lights = Array.from({ length: loading }, (_, index) => {
      const id = `?${index}`;
      const node = old.get(id) ?? emptyNode(id, city, { name: '', initials: '', photo: null });
      node.nameless = true;
      node.order = nodes.length + stands.length + index;
      return node;
    });
    city.total = all;
    const kept = city.loaded ? seatsOf(nodes, this.plan(city).seats) : new Map();
    city.nodes = [...nodes, ...stands, ...lights];
    city.loaded = people.length > 0;
    fillSlots(city);
    this.seat(city, kept);
    this.scaleCity(city);
  }
  plan(node) {
    const { stretch, onLand } = this;
    const total = node.total ?? node.city.count;
    const { lat, lon } = node.city;
    const key = [total, stretch, lat, lon, this.lands].join();
    const cached = plans.get(node);
    if (cached?.key === key) return cached.plan;
    const plan = planSeats(node.city, total, { stretch, onLand });
    plans.set(node, { key, plan });
    return plan;
  }
  seat(city, kept) {
    const members = city.nodes.filter((node) => node.person);
    const lights = city.nodes.filter((node) => node.nameless);
    const { seats } = this.plan(city);
    const me = members.find((node) => node.person?.me);
    if (me && !kept.has(me.id)) kept.set(me.id, 0);
    const order = me ? [me, ...members.filter((node) => node !== me)] : members;
    const taken = assignSeats(
      order.map((node) => node.id),
      seats.length,
      kept,
    );
    const place = (node, seat) => {
      const first = Number.isNaN(node.lat);
      node.seat = seat;
      if (first) {
        node.lat = seat.lat;
        node.lon = seat.lon;
      }
    };
    const used = new Set(taken.values());
    for (const node of members) place(node, seats[taken.get(node.id) ?? 0] ?? city.city);
    const free = new Set(seats.filter((_, index) => !used.has(index)));
    const homeless = lights.filter((node) => !free.delete(node.seat));
    const left = [...free];
    homeless.forEach((node, index) => place(node, left[index] ?? city.city));
  }
  scaleCity(node) {
    node.radiusKm = this.plan(node).radiusKm;
    const km = cityScale(node.radiusKm, this.size.width, this.freeHeight, this.stretch);
    node.zoom = Math.min(this.maxZoom, zoomForScale(km, this.size.height));
    // The people leave the cluster on the way in, never in the country view itself.
    node.opens = clamp(this.countryZoom * 1.15, node.zoom * 0.5, node.zoom * 0.8);
  }
  pushApart() {
    const perDegree = 111.2 / this.countryKm;
    const boxes = this.cities.map(({ city, cluster }) => ({
      lat: city.lat,
      lon: city.lon,
      up: cluster.up,
      down: cluster.down,
      side: cluster.side,
      weight: city.count,
    }));
    const gapOf = (a, b) => {
      return {
        x: eastOf(a.lon, b.lon) * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180) * perDegree,
        y: (a.lat - b.lat) * perDegree,
      };
    };
    spreadClusters(boxes, gapOf).forEach((move, index) => {
      this.cities[index].ox = move.x;
      this.cities[index].oy = move.y;
    });
  }
  /** One frame: positions, sizes, who is shown. Returns true while something still moves. */
  step(frame) {
    const { now, dt, zoom, size, project, focus, reducedMotion } = frame;
    const ease = reducedMotion ? 1 : 1 - Math.exp(-dt / 95);
    const world = smooth(2.5, 3.3, zoom);
    this.visible = [];
    if (world <= 0) {
      for (const node of this.cities) {
        node.near = node.shown = false;
        node.nameAlpha = 0;
        node.spread = 0;
        for (const person of node.nodes) hide(person);
      }
      return false;
    }
    let moving = false;
    const scale = this.clusterScale(zoom);
    const apart = 1 - smooth(this.countryZoom * 1.6, this.countryZoom * 2.8, zoom);
    const boxes = [];
    const current = this.city(focus.cityKey);
    const ordered = current ? [current, ...this.cities.filter((node) => node !== current)] : this.cities;
    for (const node of ordered) {
      const point = project(node.city.lat, node.city.lon);
      const want = node.loaded ? smooth(node.opens, node.zoom * 0.86, zoom) : 0;
      const before = node.spread;
      node.spread = reducedMotion || want < before ? want : Math.min(want, before + dt / 550);
      if (node.spread < want) moving = true;
      const t = node.spread;
      const reach = 90 + t * 2600;
      if (point) {
        const keep = (1 - t) * Math.min(1, scale) * apart;
        node.x = point.x + node.ox * keep;
        node.y = point.y + node.oy * keep;
      }
      node.near =
        !!point &&
        node.x > -reach &&
        node.x < size.width + reach &&
        node.y > -reach &&
        node.y < size.height + reach;
      if (!node.near) {
        node.shown = false;
        node.nameAlpha = 0;
        for (const person of node.nodes) hide(person);
        continue;
      }
      if (now < node.revealAt + 1700) moving = true;
      const slack = node.shown ? -5 : 3;
      const wide = Math.max(node.cluster.side, 30) * scale;
      const box = [
        node.x - wide - slack,
        node.y - node.cluster.up * scale - slack,
        node.x + wide + slack,
        node.y + (node.cluster.down + 17) * scale + slack,
      ];
      node.shown =
        t > 0.5 ||
        node === current ||
        !boxes.some((b) => b[0] < box[2] && b[2] > box[0] && b[1] < box[3] && b[3] > box[1]);
      if (node.shown && t < 0.5) boxes.push(box);
      const named = node.shown && t < 0.55 && now >= node.revealAt + 150 ? 1 : 0;
      node.nameAlpha += (named - node.nameAlpha) * ease;
      if (Math.abs(named - node.nameAlpha) > 0.01) moving = true;
      else node.nameAlpha = named;
    }
    const placed = [];
    const selected = focus.mode === 'city' ? this.person(focus.cityKey, focus.personId) : null;
    const add = (person) => {
      if (this.place(person, person === selected, frame, scale, ease, placed)) moving = true;
    };
    if (selected?.city.near) add(selected);
    for (const node of ordered)
      if (node.near) for (const person of node.nodes) if (person !== selected) add(person);
    this.visible.sort((a, b) => Number(a === selected) - Number(b === selected) || a.size - b.size);
    return moving;
  }
  /** Clusters are small over the globe and grow a little on the way into a city. */
  clusterScale(zoom) {
    const r = Math.log2(zoom / this.countryZoom);
    return mix(0.6, 1, smooth(-0.5, 0, r)) * (1 + 0.3 * smooth(0.35, 1.1, r));
  }
  place(node, selected, frame, scale, ease, placed) {
    const { now, zoom, size, project, focus } = frame;
    const { city } = node;
    const t = city.spread;
    if (!node.slot && t < 0.02) {
      hide(node);
      return false;
    }
    let moving = false;
    const lead = city.city.key === focus.cityKey && focus.mode === 'country' ? LEAD : 1;
    const slotX = city.x + (node.slot?.dx ?? 0) * scale * lead;
    const slotY = city.y + (node.slot?.dy ?? 0) * scale * lead;
    node.x = slotX;
    node.y = slotY;
    if (t > 0 && !node.stand) {
      const dLat = node.seat.lat - node.lat;
      const dLon = eastOf(node.lon, node.seat.lon);
      if (Math.abs(dLat) + Math.abs(dLon) > 1e-5) {
        node.lat += dLat * ease;
        node.lon += dLon * ease;
        moving = true;
      } else {
        node.lat = node.seat.lat;
        node.lon = node.seat.lon;
      }
      const at = project(node.lat, node.lon);
      if (!at) {
        hide(node);
        return false;
      }
      const go = node.slot ? t : smooth(0, 0.38, t);
      node.x = mix(slotX, at.x, go);
      node.y = mix(slotY, at.y, go);
    }
    if (
      !selected &&
      t > 0.5 &&
      (node.x < -EDGE || node.x > size.width + EDGE || node.y < -EDGE || node.y > size.height + EDGE)
    ) {
      hide(node);
      return false;
    }
    const near = PERSON_SIZE + clamp(Math.log2(zoom / city.zoom), 0, 1.6) * 7;
    node.room = mix((node.slot?.size ?? 30) * scale * lead, selected ? SELECTED_SIZE : near, t);
    const wait = node.order < 12 ? node.order * 70 : 840 + Math.min(700, (node.order - 12) * 8);
    let shown =
      city.shown &&
      !node.nameless &&
      (frame.reducedMotion || now >= city.revealAt + wait) &&
      (node.stand ? t < 0.3 : !!node.slot || selected || t > 0.3);
    if (shown && t > 0.1) {
      const share = mix(0.66, 1.2, t) * (node.shown ? 0.94 : 1);
      shown = !placed.some((other) => {
        const dx = other.x - node.x;
        const dy = other.y - node.y;
        return dx * dx + dy * dy < (((other.room + node.room) / 2) * share) ** 2;
      });
      if (shown && frame.wholeName && focus.mode === 'city') {
        const [chosen] = placed;
        if (chosen?.person && chosen.person.id === focus.personId) {
          const half = node.room / 2 - (node.shown ? 2 : 0);
          const below = chosen.y + chosen.room / 2;
          shown =
            Math.abs(node.x - chosen.x) >= wholeNameHalf(frame.wholeName) + half ||
            node.y + half <= below ||
            node.y - half >= below + WHOLE_NAME;
        }
      }
    }
    node.shown = shown;
    if (shown) placed.push(node);
    const wantSize = shown ? node.room : node.room * 0.2;
    const wantAlpha = shown ? 1 : 0;
    node.size += (wantSize - node.size) * ease;
    node.alpha += (wantAlpha - node.alpha) * ease;
    if (Math.abs(wantSize - node.size) > 0.3 || Math.abs(wantAlpha - node.alpha) > 0.01) moving = true;
    else {
      node.size = wantSize;
      node.alpha = wantAlpha;
    }
    if (node.rippleAt >= 0 && now - node.rippleAt < RIPPLE_MS) moving = true;
    if (node.x > -60 && node.x < size.width + 60 && node.y > -60 && node.y < size.height + 60)
      this.visible.push(node);
    return moving;
  }
  /** The person under a tap: a face first, then the light of somebody without room. */
  personAt(x, y, cityKey) {
    let best = null;
    let nearest = Infinity;
    for (const node of this.visible) {
      if (!node.shown || node.alpha <= 0.4) continue;
      const far = Math.hypot(node.x - x, node.y - y);
      if (far < Math.max(25, node.size / 2 + 7) && far < nearest) {
        nearest = far;
        best = node;
      }
    }
    if (best || cityKey === null) return best;
    nearest = 26;
    for (const node of this.visible) {
      if (node.shown || !node.person || node.city.city.key !== cityKey) continue;
      const far = Math.hypot(node.x - x, node.y - y);
      if (far < nearest) {
        nearest = far;
        best = node;
      }
    }
    return best;
  }
  /** The city whose faces or name are under a tap. */
  cityAt(x, y, zoom) {
    const scale = this.clusterScale(zoom);
    let best = null;
    let nearest = Infinity;
    for (const node of this.cities) {
      if (!node.shown || !node.near || node.spread > 0.5) continue;
      if (
        Math.abs(node.x - x) > Math.max(46, node.cluster.side * scale) ||
        y < node.y - node.cluster.up * scale - 8 ||
        y > node.y + node.cluster.down * scale + 28
      )
        continue;
      const far = Math.hypot(node.x - x, node.y - y);
      if (far < nearest) {
        nearest = far;
        best = node;
      }
    }
    return best;
  }
  /** Closest city to a place on the ground. */
  nearestCity(place) {
    let best = null;
    for (const node of this.cities) {
      const km = distanceKm(place, node.city);
      if (!best || km < best.km) best = { node, km };
    }
    return best;
  }
}
export const RIPPLE_MS = 900;
const plans = new WeakMap();
/** Degrees from one longitude to another, the short way round. */
const eastOf = (from, to) => ((((to - from) % 360) + 540) % 360) - 180;
/** The number of the seat that everybody has now. */
function seatsOf(nodes, seats) {
  const kept = new Map();
  for (const { id, seat } of nodes) {
    const at = seats.findIndex((one) => one.lat === seat.lat && one.lon === seat.lon);
    if (at >= 0) kept.set(id, at);
  }
  return kept;
}
function hide(node) {
  node.shown = false;
  node.alpha = 0;
  node.size = 0;
}
function emptyNode(id, city, face) {
  return {
    id,
    city,
    face,
    person: null,
    slot: null,
    stand: false,
    nameless: false,
    seat: city.city,
    lat: Number.NaN,
    lon: Number.NaN,
    order: 0,
    x: 0,
    y: 0,
    size: 0,
    alpha: 0,
    room: 0,
    shown: false,
    rippleAt: -1,
  };
}
/** Every place of the cluster has a face: the one the city names, else the next member. */
function fillSlots(city) {
  const held = new Set(city.nodes.map((node) => node.slot));
  city.cluster.slots.forEach((slot, index) => {
    if (held.has(slot)) return;
    const face = city.city.faces[index];
    const free = city.nodes.filter((node) => node.person && !node.slot);
    const next =
      free.find((node) => node.face.photo === face.photo && node.face.name === face.name) ?? free[0];
    if (next) next.slot = slot;
  });
  // The viewer's mint disc takes the smallest place: it must not cover the faces.
  const me = city.nodes.find((node) => node.person?.me && node.slot);
  const small = city.cluster.slots[city.cluster.slots.length - 1];
  if (!me || me.slot === small) return;
  const other = city.nodes.find((node) => node.slot === small);
  if (other) other.slot = me.slot;
  me.slot = small;
}
/** The faces of a city before its people are loaded. */
function standIns(city, before) {
  return city.cluster.slots.map((slot, index) => {
    const face = city.city.faces[index];
    const id = `=${index}:${hashOf(`${face.name}|${face.photo ?? ''}`)}`;
    const node = before.find((old) => old.id === id) ?? emptyNode(id, city, face);
    node.face = face;
    node.slot = slot;
    node.stand = true;
    node.order = index;
    return node;
  });
}
