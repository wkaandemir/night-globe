import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadLand } from '../src/people/land.js';

const bytes = readFileSync(new URL('../public/geo/kara.bin', import.meta.url));
const answer = () => new Response(bytes);

describe('loadLand', () => {
  beforeEach(() =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => answer()),
    ),
  );
  afterEach(() => vi.unstubAllGlobals());

  it('knows the land from the sea and from the large lakes', async () => {
    const onLand = await loadLand('geo/kara.bin');
    expect(fetch).toHaveBeenCalledWith('geo/kara.bin');
    const land = {
      Ankara: [39.93, 32.86],
      Nairobi: [-1.29, 36.82],
      'La Paz': [-16.5, -68.15],
      Suva: [-17.8, 178],
    };
    const water = {
      'Black Sea': [43, 34],
      Marmara: [40.75, 28.3],
      Pacific: [0, -150],
      'Lake Van': [38.6, 42.9],
      'Lake Victoria': [-1, 33],
    };
    for (const [name, [lat, lon]] of Object.entries(land)) expect(onLand({ lat, lon }), name).toBe(true);
    for (const [name, [lat, lon]] of Object.entries(water)) expect(onLand({ lat, lon }), name).toBe(false);
  });

  it('says so when the file is not there', async () => {
    fetch.mockResolvedValue(new Response('', { status: 404 }));
    await expect(loadLand('geo/kara.bin')).rejects.toThrow('HTTP 404');
  });
});
