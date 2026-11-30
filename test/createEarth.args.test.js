// createEarth giris dogrulamasi: hata, renderer (WebGL) OLUSMADAN ONCE firlatilmali.
// Node ortaminda `document` ve WebGL yok. Dogrulama renderer'dan sonra olsaydi hata
// ReferenceError (document tanimsiz) olurdu; burada TypeError/RangeError beklenir ve
// sahte kabin appendChild'i HIC cagrilmamalidir.

import { describe, it, expect } from 'vitest';
import { createEarth } from '../src/createEarth.js';

function fakeEl() {
  const calls = [];
  return { calls, appendChild: (c) => calls.push(c), clientWidth: 100, clientHeight: 100 };
}

describe('createEarth: gecersiz arguman renderer oncesi hata verir', () => {
  it('el null -> TypeError (mesajda "el")', () => {
    expect(() => createEarth(null)).toThrow(TypeError);
    expect(() => createEarth(null)).toThrow(/el/);
  });

  it('el DOM ogesi degil (appendChild yok) -> TypeError', () => {
    expect(() => createEarth({})).toThrow(TypeError);
    expect(() => createEarth('div')).toThrow(TypeError);
  });

  it('gecersiz config (lat 91) -> RangeError, kaba dokunulmaz', () => {
    const el = fakeEl();
    expect(() => createEarth(el, { center: { lat: 91, lon: 0 } })).toThrow(RangeError);
    expect(el.calls).toHaveLength(0);
  });

  it('config nesne degil -> TypeError, kaba dokunulmaz', () => {
    const el = fakeEl();
    expect(() => createEarth(el, 'gold')).toThrow(TypeError);
    expect(el.calls).toHaveLength(0);
  });

  it('opts.assetBase dize degil -> TypeError, kaba dokunulmaz', () => {
    const el = fakeEl();
    expect(() => createEarth(el, {}, { assetBase: 5 })).toThrow(TypeError);
    expect(el.calls).toHaveLength(0);
  });
});
