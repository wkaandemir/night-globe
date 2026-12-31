/**
 * The cities that get a street file, by hand. `center` is where the globe puts the city, `box` the
 * middle with all detail as `[latMin, lonMin, latMax, lonMax]`; without a box it is the square
 * `halfKm` around the centre. `spotCount` places for people are chosen on land in every city.
 */
import { tilesOf } from "./city.mjs";

/** From the package of Turkey. */
const TURKEY = [
  // Both shores of the Bosphorus: Büyükçekmece to Tuzla, Princes' Islands to the Black Sea.
  { slug: "istanbul", center: [41.01, 28.98], box: [40.78, 28.5, 41.27, 29.42], spotCount: 700 },
  // 18 km: the ring road and the airport; no main road is cut on the border.
  { slug: "konya", center: [37.87, 32.49], halfKm: 18, spotCount: 300 },
  // The size follows the built-up area. Izmir and Gaziantep are 1 km off 25: there a main road would stop on the border.
  { slug: "ankara", center: [39.93, 32.86], halfKm: 25, spotCount: 400 },
  { slug: "izmir", center: [38.42, 27.14], halfKm: 24, spotCount: 400 },
  { slug: "antalya", center: [36.9, 30.71], halfKm: 25, spotCount: 300 },
  { slug: "bursa", center: [40.19, 29.06], halfKm: 25, spotCount: 300 },
  { slug: "adana", center: [37.0, 35.32], halfKm: 25, spotCount: 300 },
  { slug: "gaziantep", center: [37.07, 37.38], halfKm: 26, spotCount: 300 },
  { slug: "kayseri", center: [38.73, 35.48], halfKm: 25, spotCount: 300 },
  { slug: "samsun", center: [41.29, 36.33], halfKm: 20, spotCount: 200 },
  { slug: "van", center: [38.5, 43.38], halfKm: 20, spotCount: 200 },
  { slug: "trabzon", center: [41.0, 39.72], halfKm: 12, spotCount: 110 },
  { slug: "eskisehir", center: [39.78, 30.52], halfKm: 12, spotCount: 160 },
  { slug: "diyarbakir", center: [37.91, 40.24], halfKm: 12, spotCount: 160 },
  { slug: "erzurum", center: [39.9, 41.27], halfKm: 12, spotCount: 160 },
];

/**
 * From the world file, see `fetch.mjs`. The densest cities are smaller, so that their small roads fit
 * into the file; some others are a kilometre off so that no main road stops on the border.
 */
const WORLD = [
  { slug: "athens", center: [37.98, 23.73], halfKm: 20, spotCount: 200 },
  { slug: "rome", center: [41.9, 12.5], halfKm: 20, spotCount: 200 },
  { slug: "paris", center: [48.86, 2.35], halfKm: 20, spotCount: 300 },
  { slug: "berlin", center: [52.52, 13.4], halfKm: 25, spotCount: 300 },
  { slug: "madrid", center: [40.42, -3.7], halfKm: 19, spotCount: 200 },
  { slug: "lisbon", center: [38.72, -9.14], halfKm: 20, spotCount: 200 },
  { slug: "amsterdam", center: [52.37, 4.9], halfKm: 14, spotCount: 160 },
  { slug: "stockholm", center: [59.33, 18.07], halfKm: 15, spotCount: 160 },
  { slug: "warsaw", center: [52.23, 21.01], halfKm: 20, spotCount: 200 },
  { slug: "bucharest", center: [44.43, 26.1], halfKm: 15, spotCount: 160 },
  { slug: "tbilisi", center: [41.72, 44.79], halfKm: 15, spotCount: 160 },
  { slug: "london", center: [51.51, -0.13], halfKm: 16, spotCount: 250 },
  { slug: "dublin", center: [53.35, -6.26], halfKm: 20, spotCount: 200 },
  { slug: "new-york", center: [40.71, -74.01], halfKm: 20, spotCount: 300 },
  { slug: "toronto", center: [43.65, -79.38], halfKm: 25, spotCount: 300 },
  { slug: "san-francisco", center: [37.77, -122.42], halfKm: 25, spotCount: 300 },
  { slug: "sydney", center: [-33.87, 151.21], halfKm: 24, spotCount: 300 },
  { slug: "cairo", center: [30.04, 31.24], halfKm: 20, spotCount: 200 },
  { slug: "beirut", center: [33.89, 35.5], halfKm: 15, spotCount: 120 },
  { slug: "dubai", center: [25.2, 55.27], halfKm: 25, spotCount: 300 },
  { slug: "casablanca", center: [33.57, -7.59], halfKm: 15, spotCount: 160 },
  { slug: "nairobi", center: [-1.29, 36.82], halfKm: 14, spotCount: 160 },
  { slug: "lagos", center: [6.52, 3.38], halfKm: 19, spotCount: 200 },
  { slug: "cape-town", center: [-33.92, 18.42], halfKm: 19, spotCount: 200 },
  { slug: "addis-ababa", center: [9.03, 38.74], halfKm: 15, spotCount: 160 },
  { slug: "mumbai", center: [19.08, 72.88], halfKm: 24, spotCount: 300 },
  { slug: "delhi", center: [28.61, 77.21], halfKm: 25, spotCount: 300 },
  { slug: "singapore", center: [1.35, 103.82], halfKm: 20, spotCount: 200 },
  { slug: "tokyo", center: [35.68, 139.65], halfKm: 16, spotCount: 250 },
  { slug: "seoul", center: [37.57, 126.98], halfKm: 20, spotCount: 300 },
  { slug: "mexico-city", center: [19.43, -99.13], halfKm: 25, spotCount: 300 },
  { slug: "sao-paulo", center: [-23.55, -46.63], halfKm: 18, spotCount: 250 },
  { slug: "buenos-aires", center: [-34.6, -58.38], halfKm: 24, spotCount: 300 },
];

export const CITIES = [...TURKEY, ...WORLD];

/** The cities of a list like `turkey`, `world` or `paris,tokyo`, in the order of the list above. */
export function pickCities(names) {
  const groups = { turkey: TURKEY, world: WORLD };
  const wanted = names.split(",").filter(Boolean).flatMap((name) => {
    const found = groups[name] ?? CITIES.filter(({ slug }) => slug === name);
    if (!found.length) throw new Error(`Unknown city: ${name}`);
    return found;
  });
  return CITIES.filter((city) => wanted.includes(city));
}

/**
 * Tiles of zoom 11 hold the layers with steps of about 3.6 m, enough for this scale. Around the
 * middle zoom 9 is enough.
 */
const ZOOM = 11;
const FAR_ZOOM = 9;

/** How far a file goes from the centre at least, north to south and west to east (water and large roads only). */
const FRAME_KM = [48, 53];
/** The globe shows a larger city from further away: a tall phone reaches 2.8 times its half height. */
const FRAME_REACH = [2.8, 2.2];

/** 4 decimals: whole steps of the file grid. */
const round = (value) => Math.round(value * 1e4) / 1e4;

const boxAround = ([lat, lon], halfLatKm, halfLonKm) => {
  const dLat = halfLatKm / 111.32;
  const dLon = halfLonKm / 111.32 / Math.cos((lat * Math.PI) / 180);
  return [lat - dLat, lon - dLon, lat + dLat, lon + dLon].map(round);
};

/** The middle of a city, with all detail. Pure. */
export const boxOf = ({ box, halfKm, center }) => (box ? box.map(round) : boxAround(center, halfKm, halfKm));

/** The whole box of a city file: what the globe shows around the middle, and all of the middle. Pure. */
export function frameOf(box, center) {
  const half = ((box[2] - box[0]) / 2) * 111.32;
  const least = boxAround(center, ...FRAME_KM.map((km, i) => Math.max(km, FRAME_REACH[i] * half)));
  return least.map((value, i) => (i < 2 ? Math.min : Math.max)(value, box[i]));
}

/** A city with its boxes and the tiles that cover them. */
export function placeCity(city) {
  const box = boxOf(city);
  const frame = frameOf(box, city.center);
  return { ...city, box, frame, tiles: tilesOf(box, ZOOM), farTiles: tilesOf(frame, FAR_ZOOM) };
}
