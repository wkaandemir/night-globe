// Ton eslemesi telafisi (src/aces.js): acesInv(hex) ACES sonrasi ekranda ayni hex'i verir (tasarim tur 2 olcumu: telafisiz kara #0c1424).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { aces, acesInv } from '../src/aces.js';

const hexAfter = (c) => { const y = aces([c.r, c.g, c.b]); return new THREE.Color(y[0], y[1], y[2]); };
const dist = (a, b) => Math.max(...['r', 'g', 'b'].map((k) => Math.abs(a.clone().convertLinearToSRGB()[k] - b.clone().convertLinearToSRGB()[k]) * 255));

describe('aces / acesInv', () => {
  it('telafisiz koyu renk ekranda koyulasir (sorunun kaniti)', () => {
    const c = new THREE.Color('#1e2636');
    expect(hexAfter(c).getHexString()).not.toBe('1e2636');
  });
  it.each(['#1e2636', '#05070b', '#aab4c8', '#4a566d', '#3d4a63', '#ffad42', '#fff3df', '#e6b874', '#f4e6c8', '#b88446',
    // tasarim tur 4 paleti; #1c2433 eski sabit nokta cozucusunde #091623 cikiyordu (kanallar bagli)
    '#1c2433', '#07090e', '#212c3e', '#232c3b', '#6e7a93', '#364258', '#262f3f', '#10161f', '#2f3a4c', '#252f3e',
    '#111215', '#030304', '#2c2f35', '#16171b', '#17191d', '#5c616b', '#2a2d33', '#3f434a', '#202226', '#1d1f23', '#060708', '#25282d', '#1c1e22'])('%s: ekranda en cok 1 birim sapma', (h) => {
    expect(dist(hexAfter(acesInv(h)), new THREE.Color(h))).toBeLessThanOrEqual(1);
  });
  it('kisi turuncusu turuncu kalir: R - B >= 120 (sRGB 0..255)', () => {
    const o = hexAfter(acesInv('#ffad42')).convertLinearToSRGB();
    expect((o.r - o.b) * 255).toBeGreaterThanOrEqual(120);
  });
});
