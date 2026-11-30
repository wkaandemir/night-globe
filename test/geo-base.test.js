// siblingGeoBase: assetBase (doku klasoru) yanindaki geo/ klasoru. Beklenen degerler elle (yol anlambilimi).
import { describe, it, expect } from 'vitest';
import { siblingGeoBase } from '../src/geo/config.js';

describe('siblingGeoBase', () => {
  it.each([
    ['textures/', 'geo/'],
    ['../textures/', '../geo/'],
    ['/textures/', '/geo/'],
    ['https://cdn.test/x/textures/', 'https://cdn.test/x/geo/'],
    ['textures', 'geo/'],
    ['', 'geo/'],
    ['../', '../geo/'],
    ['./', './geo/'],
  ])('%s -> %s', (a, b) => { expect(siblingGeoBase(a)).toBe(b); });
});
