// City streets of the demo, with People or without. Lazy chunk: settingsPanel.js and people.js load it, index.html does not.
import { createCityStreets } from '../src/streets/index.js';

const density = () => (new URLSearchParams(location.search).get('streets') === 'simple' ? 'simple' : 'dense');
let globe = null, streets = null;

/** Puts the streets on this globe and takes them off the one before. The globe has to be ready, the one before not yet disposed. */
export function showStreets(earth) {
  if (earth === globe) return;
  streets?.destroy();
  globe = earth;
  window.__streets = streets = null; // hook for tests and measurements
  if (earth.config.geoScale !== 1) return; // ?geo=0.6, the old picture of the globe
  try {
    window.__streets = streets = createCityStreets(earth, { url: '../geo/sehir/v1/', density: density(), onCity: () => dispatchEvent(new Event('ng-city')) });
  } catch (e) { console.error(e); } // the globe works without streets
}
/** Land at `{lat, lon}`, as far as a loaded city file knows. Sends `ng-city` when there is another file. */
export const streetsOnLand = (place) => streets?.onLand(place);

addEventListener('ng-streets', () => streets?.setDensity(density())); // the sidebar has written it to the address
