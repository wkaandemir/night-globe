// Kullanici isik noktasi boyut/parlaklik carpani (setUsers bire bir). Saf mantik; three.js yok.
//   dotSizeFor(count, cfg) -> 1 + 2 * w, w = log10(1 + count) / log10(1 + saturation)

import { resolveUsers, userWeight } from './users.js';

/**
 * Kullanici noktasi icin boyut/parlaklik carpani (setUsers bire bir isik noktasi).
 * aSize = 1 + 2 * w, w = log10(1 + count) / log10(1 + saturation) [0, 1]: count artinca tek biçimli artar; tavan 3 (saturation ve ustu).
 * Cizim katmani vB = (aSize - 0.6) / 2.4 ile parlaklik cikarir.
 */
export function dotSizeFor(count, cfg) {
  return 1 + 2 * userWeight(count, resolveUsers(cfg).saturation);
}
