import { describe, expect, it } from 'vitest';
import { drawFace, makeCities } from '../demo/peopleData.js';
import { mulberry32 } from '../demo/randomUsers.js';
import { readCities } from '../src/people/index.js';

const cities = makeCities();
const everybody = cities.flatMap(({ people }) => people);

describe('the made-up people of the demo', () => {
  it('fit the shape of createPeopleMap', () => {
    const read = readCities(cities);
    expect(read).toHaveLength(cities.length);
    expect(new Set(read.map(({ key }) => key)).size).toBe(cities.length);
    expect(new Set(everybody.map(({ id }) => id)).size).toBe(everybody.length);
  });
  it('are the same people every time, and others with another seed', () => {
    expect(makeCities()).toEqual(cities);
    expect(makeCities(8)).not.toEqual(cities);
  });
  it('have something to say in every city, and nobody shares a name inside one', () => {
    for (const { people } of cities) {
      expect(people.some(({ says }) => says)).toBe(true);
      expect(new Set(people.map(({ name }) => name)).size).toBe(people.length);
    }
  });
  it('have drawn faces that load nothing from outside, or initials', () => {
    const drawn = everybody.filter(({ photo }) => photo);
    expect(drawn.length).toBeGreaterThan(everybody.length / 2);
    expect(drawn.length).toBeLessThan(everybody.length);
    for (const { photo } of drawn) {
      expect(photo.startsWith('data:image/svg+xml,')).toBe(true);
      const svg = decodeURIComponent(photo.slice('data:image/svg+xml,'.length));
      expect(svg).not.toMatch(/undefined|NaN|href/);
    }
  });
  it('a beard only comes with a name for it', () => {
    const beards = (bearded) =>
      Array.from({ length: 40 }, (_, seed) =>
        decodeURIComponent(drawFace(mulberry32(seed), undefined, bearded)),
      ).filter((svg) => svg.includes('M31 46')).length;
    expect(beards(false)).toBe(0);
    expect(beards(true)).toBeGreaterThan(5);
  });
});
