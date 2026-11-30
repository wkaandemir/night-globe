// Kapi 0: gzip boyut kapisi (scripts/size-gate.mjs).
// KB tanimi: 1 KB = 1000 bayt. Kaynak: `vite build` raporu gzip sutunu bayt/1000 yazar
// (olculdu: demo js 144559 bayt -> raporda "144.56 kB").
// Tum beklenen degerler elle hesaplandi; koddan turetilmedi.
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { checkBudget } from '../scripts/size-gate.mjs';

const cek = (gzipBayt, ad = 'demo.js') => ({ ad, gzipBayt, cekirdek: true });
const lazy = (gzipBayt, ad = 'layer.js') => ({ ad, gzipBayt, cekirdek: false });

describe('checkBudget (saf fonksiyon)', () => {
  it('sinir 150 KB = 150000 bayt (1 KB = 1000)', () => {
    // elle: 150 * 1000 = 150000
    expect(checkBudget([cek(100000)], 150).sinirBayt).toBe(150000);
  });

  it('tam sinirda (150000 bayt) gecer', () => {
    const r = checkBudget([cek(150000)], 150);
    expect(r.gecti).toBe(true);
    expect(r.payBayt).toBe(0); // 150000 - 150000
  });

  it('sinirin 1 bayt ustu (150001) kirilir', () => {
    const r = checkBudget([cek(150001)], 150);
    expect(r.gecti).toBe(false);
    expect(r.payBayt).toBe(-1); // 150000 - 150001
  });

  it('sinirin 1 bayt alti (149999) gecer, pay 1', () => {
    const r = checkBudget([cek(149999)], 150);
    expect(r.gecti).toBe(true);
    expect(r.payBayt).toBe(1);
  });

  it('gercek olcum: demo js 144559 bayt gecer, pay 5441', () => {
    // kaynak: vite build raporu 144.56 kB (2026-11-27), elle 150000 - 144559 = 5441
    const r = checkBudget([cek(144559, 'demo-BIEc4dez.js'), lazy(3230, 'layer-CV4uc2Yk.js')], 150);
    expect(r.gecti).toBe(true);
    expect(r.cekirdekBayt).toBe(144559);
    expect(r.payBayt).toBe(5441);
  });

  it('lazy parca cekirdege sayilmaz: 100000 + lazy 80000 -> cekirdek 100000', () => {
    const r = checkBudget([cek(100000), lazy(80000, 'geo.js')], 150);
    expect(r.cekirdekBayt).toBe(100000);
    expect(r.gecti).toBe(true);
  });

  it('lazy parca ayri listelenir', () => {
    const r = checkBudget([cek(100000), lazy(80000, 'geo.js'), lazy(5000, 'b.js')], 150);
    expect(r.lazy).toEqual([
      { ad: 'geo.js', gzipBayt: 80000 },
      { ad: 'b.js', gzipBayt: 5000 },
    ]);
  });

  it('cok buyuk lazy parca kapiyi kirmaz (150 KB ustu lazy, cekirdek 1000)', () => {
    expect(checkBudget([cek(1000), lazy(500000)], 150).gecti).toBe(true);
  });

  it('pay 2000 bayt (2 KB) tam: uyari yok', () => {
    // 150000 - 148000 = 2000; uyari yalniz pay < 2000
    const r = checkBudget([cek(148000)], 150);
    expect(r.payBayt).toBe(2000);
    expect(r.uyari).toBe(false);
  });

  it('pay 1999 bayt: uyari var, yine gecer', () => {
    // 150000 - 148001 = 1999
    const r = checkBudget([cek(148001)], 150);
    expect(r.payBayt).toBe(1999);
    expect(r.uyari).toBe(true);
    expect(r.gecti).toBe(true);
  });

  it('tam sinirda uyari var (pay 0 < 2000) ama gecer', () => {
    const r = checkBudget([cek(150000)], 150);
    expect(r.uyari).toBe(true);
    expect(r.gecti).toBe(true);
  });

  it('cekirdek yoksa hata firlatir', () => {
    expect(() => checkBudget([lazy(1000)], 150)).toThrow(/cekirdek/i);
  });

  it('kucuk sinir: 2 KB sinir, 2001 bayt kirilir', () => {
    // 2 * 1000 = 2000; 2001 > 2000
    expect(checkBudget([cek(2001)], 2).gecti).toBe(false);
    expect(checkBudget([cek(2000)], 2).gecti).toBe(true);
  });
});

describe('size-gate CLI', () => {
  const betik = resolve(import.meta.dirname, '../scripts/size-gate.mjs');

  // Sahte dist: html giris js'i gosterir; rastgele bayt gzip ile kuculmez
  // (gzip >= ham boyut), bu yuzden gzip boyutu >= yazilan bayt.
  function sahteDist(cekirdekHam, lazyHam) {
    const kok = mkdtempSync(join(tmpdir(), 'sizegate-'));
    mkdirSync(join(kok, 'assets'));
    mkdirSync(join(kok, 'demo'));
    writeFileSync(join(kok, 'demo', 'index.html'), '<html><script type="module" src="../assets/demo-X.js"></script></html>');
    writeFileSync(join(kok, 'assets', 'demo-X.js'), randomBytes(cekirdekHam));
    if (lazyHam) writeFileSync(join(kok, 'assets', 'layer-Y.js'), randomBytes(lazyHam));
    return kok;
  }
  const kos = (dist, limit) =>
    spawnSync('node', [betik, '--dist', dist, '--limit', String(limit)], { encoding: 'utf8', timeout: 30000 });

  it('sisirilmis cekirdek (200000 rastgele bayt, sinir 150): cikis kodu 1', () => {
    // rastgele 200000 bayt gzip'te kuculmez (> 200000) -> 150000 asilir
    const dist = sahteDist(200000);
    try {
      const r = kos(dist, 150);
      expect(r.status).toBe(1);
      expect(r.stdout + r.stderr).toMatch(/demo-X\.js/);
    } finally { rmSync(dist, { recursive: true, force: true }); }
  });

  it('kucuk cekirdek (1000 bayt) + buyuk lazy (400000): cikis kodu 0, lazy ayri satirda', () => {
    const dist = sahteDist(1000, 400000);
    try {
      const r = kos(dist, 150);
      expect(r.status).toBe(0);
      expect(r.stdout).toMatch(/layer-Y\.js/);
      expect(r.stdout).toMatch(/lazy/i);
    } finally { rmSync(dist, { recursive: true, force: true }); }
  });

  it('dist yoksa cikis kodu 1', () => {
    const r = kos(join(tmpdir(), 'sizegate-yok-' + Date.now()), 150);
    expect(r.status).toBe(1);
  });
});
