/**
 * Land or sea? Answers from the land areas of the dark data map (`geo/kara.bin`, Natural Earth),
 * so that nobody of a city on the coast gets a seat in the water.
 */
/**
 * `kind`: triangles {lon, lat, idx} from `decodeAreas`. `CELL`: side of a cell of the index in degrees.
 * `most`: entries of the index; a broken file with more of them would stop the page. Returns `(lat, lon) => boolean`.
 */
export function areaTest({ lon, lat, idx }, CELL = 1, most = Infinity) {
  const COLUMNS = Math.ceil(360 / CELL) + 1;
  const cellOf = (y, x) => Math.floor((y + 90) / CELL) * COLUMNS + Math.floor((x + 180) / CELL);
  const cells = new Map();
  let entries = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]];
    const south = Math.floor((Math.min(lat[a], lat[b], lat[c]) + 90) / CELL);
    const north = Math.floor((Math.max(lat[a], lat[b], lat[c]) + 90) / CELL);
    const west = Math.floor((Math.min(lon[a], lon[b], lon[c]) + 180) / CELL);
    const east = Math.floor((Math.max(lon[a], lon[b], lon[c]) + 180) / CELL);
    entries += (north - south + 1) * (east - west + 1);
    if (entries > most) throw new RangeError('geo: areas too large for the index');
    for (let row = south; row <= north; row += 1)
      for (let column = west; column <= east; column += 1) {
        const cell = row * COLUMNS + column;
        const list = cells.get(cell);
        if (list) list.push(i);
        else cells.set(cell, [i]);
      }
  }
  const side = (x, y, p, q) => (lon[q] - lon[p]) * (y - lat[p]) - (lat[q] - lat[p]) * (x - lon[p]);
  return (y, x) =>
    (cells.get(cellOf(y, x)) ?? []).some((i) => {
      const one = side(x, y, idx[i], idx[i + 1]);
      const two = side(x, y, idx[i + 1], idx[i + 2]);
      const three = side(x, y, idx[i + 2], idx[i]);
      return (one >= 0 && two >= 0 && three >= 0) || (one <= 0 && two <= 0 && three <= 0);
    });
}

/** `kinds` of `decodeAreas`: 0 land, 1 ice, 2 built-up area, 3 large lake, 4 small lake. */
export function landTest(kinds) {
  const land = areaTest(kinds[0]);
  const lakes = kinds.slice(3).map((kind) => areaTest(kind));
  return ({ lat, lon }) => land(lat, lon) && !lakes.some((lake) => lake(lat, lon));
}

/** Loads the areas of the data map and answers with `onLand` for `createPeopleMap`. */
export async function loadLand(url) {
  const [{ decodeAreas }, answer] = await Promise.all([import('../geo/datamap.js'), fetch(url)]);
  if (!answer.ok) throw new Error(`${url}: HTTP ${answer.status}`);
  return landTest(decodeAreas(await answer.arrayBuffer()).kinds);
}
