// Sehir etiketi HAREKET kare maliyeti (etiket-hareket dali): DOM yazimi azaltma sozlesmesi.
// TEST ONCE yazildi (kod turundan ayri). Beklenen degerler ELLE hesaplandi (her testin yaninda).
// Kaynak: olcum out/olcum/etiket-hareket-2026-11-27/ (CDP iz kaydi, hareket, 40 etiket):
//   - hareket karesinde 18,55 metin dugumu yeniden yazildi (rank sirasina gore dugum-sehir eslemesi kayiyordu) -> layout + stil;
//   - 40 etiketin stil guncellemesi, etiket kokunde var(--eg-*) varken 0,229 ms, renk/golge metin dugumunde iken 0,08 ms (micro.mjs).
// Sozlesme: (1) gorunen sehir ayni dugumde kalir, metin yalniz yeni sehir icin yazilir; (2) degeri ayni kalan stil yazilmaz;
// (3) renk/golge degiskenleri hareket eden etiket kokunde degil, metin dugumunde.
// Sahte: DOM (yazim sayaci), Gercek: three Group/Camera, lod/labels/layer.

import { describe, it, expect, vi, afterEach } from 'vitest';
import * as THREE from 'three';
import { resolveGeo } from '../src/geo/config.js';
import { createGeoLayer } from '../src/geo/layer.js';
import { cameraDistanceForZoom } from '../src/math.js';

const settle = async () => { for (let i = 0; i < 25; i++) await new Promise((r) => setTimeout(r, 0)); };
afterEach(() => { vi.unstubAllGlobals(); });

// Yazim sayan sahte dugum: style.<alan> atamalari ve textContent atamalari sayilir.
function mkNode(tag = 'div') {
  const writes = {}; // alan -> atama sayisi
  const bump = (k) => { writes[k] = (writes[k] || 0) + 1; };
  const style = new Proxy({}, { set(t, k, v) { bump(`style.${String(k)}`); t[k] = v; return true; } });
  let text = '';
  const n = {
    tag, style, dataset: {}, children: [], parent: null, writes,
    appendChild(c) { c.parent = n; n.children.push(c); return c; },
    remove() { if (n.parent) n.parent.children = n.parent.children.filter((x) => x !== n); n.parent = null; },
  };
  Object.defineProperty(n, 'textContent', { get: () => text, set: (v) => { bump('textContent'); text = v; } });
  return n;
}
const allNodes = (n, out = []) => { n.children.forEach((c) => { out.push(c); allNodes(c, out); }); return out; };
const labelsOf = (el) => allNodes(el).filter((n) => n.dataset.earthGeoLabel !== undefined);
const shownOf = (el) => labelsOf(el).filter((n) => n.style.display !== 'none');
const textNode = (lab) => lab.children.find((c) => c.dataset.name !== undefined);
const nameOf = (lab) => textNode(lab).textContent;

// Kullanici verisi (11-27): etiket yalniz kullanici konumunda cikar. Her veri sehrine tam konumunda bir kullanici; count azalan (sira = eski sira).
const usersFrom = (d) => d.n.map((_, i) => ({ lat: d.la[i] * (d.step || 0.01), lon: d.lo[i] * (d.step || 0.01), count: d.n.length - i }));

async function mk(data, { zoom = 0.8, geo = {} } = {}) {
  const globe = new THREE.Group();
  globe.matrixAutoUpdate = false;
  const camera = new THREE.PerspectiveCamera(30, 800 / 600, 0.01, 500);
  camera.position.set(0, 0, cameraDistanceForZoom(zoom, 30)); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  const win = { getComputedStyle: () => ({ position: 'relative' }), performance: { now: () => 0 } };
  const el = mkNode('div');
  el.clientWidth = 800; el.clientHeight = 600;
  el.ownerDocument = { defaultView: win, createElement: (t) => mkNode(t) };
  const st = { zoom };
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => data })));
  const layer = createGeoLayer({ globe, camera, el, win, frame: { c: { x: 0, y: 0, z: 1 }, k: 1 }, cfg: resolveGeo(geo), getZoom: () => st.zoom + 3, render() {}, onError() {} }); // ad kademeleri (NAME_LOD) icin LOD zoom'u kameradan 3 yuksek: tum kademeler tam agirlik; kamera tam kure kalir (limb davranisi)
  layer.setUsers(usersFrom(data));
  layer.set({ cityNames: true });
  await settle();
  const rot = (rad) => { globe.matrix.makeRotationY(rad); globe.matrixWorldNeedsUpdate = true; };
  return { el, layer, st, rot };
}

describe('etiket hareket: kararli dugum (metin yeniden yazilmaz)', () => {
  // Veri (elle): A sira 0 lon -30, B sira 1 lon 0, C sira 2 lon +30; hepsi kademe 0, lat 0; maxLabels 2.
  // Kure (800x600, zoom 0.8): yaricap 0.8*300 = 240 px. Bir sehrin gorunurlugu: f = cos(lon_gorunen) > 0.12 (minF) <=> |lon| < 83 derece.
  // Basta (dönüş 0): A,B,C hepsi gorunur; en onemli 2 = A,B (sira onceligi). Kure -70 derece doner (rotY(-70 deg)): lon -> lon - 70:
  //   A -100 (arkada, elenir), B -70 (cos70 = 0.34 > 0.12 gorunur), C -40 gorunur. Gorunen: B,C. Kutular: B x=400-240*sin70=174, C x=400-240*sin40=246: cakismaz.
  // Beklenen: B ayni dugumde kalir; toplam metin yazimi 3 (A, B, C her biri bir kez); havuz 2 dugum; C, A'nin bosalttigi dugumu alir.
  const DATA = { v: 1, step: 0.01, tc: [3, 0, 0], n: ['A', 'B', 'C'], la: [0, 0, 0], lo: [-3000, 0, 3000] };
  it('B ayni dugumde kalir; metin yazimi sehir basina bir kez (3), havuz 2 dugum', async () => {
    const t = await mk(DATA, { geo: { maxLabels: 2 } });
    t.layer.update();
    expect(shownOf(t.el).map(nameOf).sort()).toEqual(['A', 'B']);
    const bDugumu = shownOf(t.el).find((n) => nameOf(n) === 'B');
    for (let k = 1; k <= 70; k++) { t.rot(-(k * Math.PI) / 180); t.layer.update(); }
    expect(shownOf(t.el).map(nameOf).sort()).toEqual(['B', 'C']);
    expect(shownOf(t.el).find((n) => nameOf(n) === 'B')).toBe(bDugumu);
    const metinYazimi = labelsOf(t.el).reduce((a, n) => a + textNode(n).writes.textContent, 0);
    expect(metinYazimi).toBe(3);
    expect(labelsOf(t.el).length).toBe(2);
    expect(t.layer.stats().created).toBe(2);
  });
});

describe('etiket hareket: degeri ayni kalan stil yazilmaz', () => {
  // Veri (elle): tek sehir 'Tek' lat 0 lon 0 (ekran ortasi), kademe 0 -> alfa 1. Zoom 0.8 -> 0.9 (kamera yerinde): kademe agirliklari [1,0,0] ayni;
  // anahtar degisir (secim yeniden yapilir) ama x, y, alfa ayni. Beklenen: transform 1 yazim, opacity 1, display '' 1 (ilk gosterim).
  const DATA = { v: 1, step: 0.01, tc: [1, 0, 0], n: ['Tek'], la: [0], lo: [0] };
  it('secim yeniden yapilsa da konum/alfa ayniysa transform, opacity ve display yeniden yazilmaz', async () => {
    const t = await mk(DATA);
    t.layer.update();
    const p0 = t.layer.stats().picks;
    t.st.zoom = 0.9; t.layer.update();
    t.st.zoom = 1.0; t.layer.update();
    expect(t.layer.stats().picks).toBe(p0 + 2); // secim gercekten yeniden yapildi
    const lab = shownOf(t.el)[0];
    expect(lab.writes['style.transform']).toBe(1);
    expect(lab.writes['style.opacity']).toBe(1);
    // display: dugum olusunca 'none' (1), gosterilince '' (2); sonra yazilmaz
    expect(lab.writes['style.display']).toBe(2);
  });
  // Merkezdeki sehir 10 kez 1 derece doner: x degisir (R sin(a) ~ 4 px/derece) -> 10 farkli transform; alfa hep 1 -> opacity 1 yazim.
  it('hareket: konum her karede yazilir (1 ilk + 10 degisim = 11), alfa ayni kaldigi icin opacity bir kez', async () => {
    const t = await mk(DATA);
    t.layer.update();
    for (let k = 1; k <= 10; k++) { t.rot(-(k * Math.PI) / 180); t.layer.update(); }
    const lab = shownOf(t.el)[0];
    expect(lab.writes['style.transform']).toBe(11);
    expect(lab.writes['style.opacity']).toBe(1);
  });
  // Sehir limbden gorunmez olunca gizlenir (display 'none') ve geri gelince gosterilir: display yazimi yalniz gecislerde.
  // Elle: lon 0 sehir; kure -90 derece doner -> lon -90 (cos90 = 0 <= 0.12) gizli; geri 0 -> gorunur. Display yazimlari: olusum none(1), goster ''(2), gizle none(3), goster ''(4).
  it('display yalniz gorunur/gizli gecislerinde yazilir', async () => {
    const t = await mk(DATA);
    t.layer.update();
    const lab = labelsOf(t.el)[0];
    t.rot(-Math.PI / 2); t.layer.update();
    expect(shownOf(t.el).length).toBe(0);
    t.rot(-Math.PI / 2 - 0.001); t.layer.update(); // hala gizli: ek yazim yok
    expect(lab.writes['style.display']).toBe(3);
    t.rot(0); t.layer.update();
    expect(shownOf(t.el).length).toBe(1);
    expect(lab.writes['style.display']).toBe(4);
  });
});

describe('etiket hareket: tum etiketleri gizleme (sehir adlari kapatilinca)', () => {
  // Veri (elle): P lon 0, Q lon 20 (sira 0, 1). Kure -90 derece: P -90 (f = cos90 = 0 <= 0.12, gizli), Q -70 (cos70 = 0.34, gorunur; x farkli, kutu cakismasi yok).
  // P dugumu: olusum none (1), gosterim '' (2), limbde gizleme none (3). Q dugumu: none (1), '' (2).
  // set({cityNames:false}): gorunen Q gizlenir -> Q: none (3). Zaten gizli P'ye ek yazim yok: P = 3.
  it('kapatinca yalniz gorunen etiketin display yazilir; zaten gizli etikete yazilmaz', async () => {
    const t = await mk({ v: 1, step: 0.01, tc: [2, 0, 0], n: ['P', 'Q'], la: [0, 0], lo: [0, 2000] });
    t.layer.update();
    t.rot(-Math.PI / 2); t.layer.update();
    const [kisi] = [shownOf(t.el)];
    expect(kisi.map(nameOf)).toEqual(['Q']);
    const dugum = (ad) => labelsOf(t.el).find((n) => nameOf(n) === ad);
    t.layer.set({ cityNames: false });
    expect(shownOf(t.el).length).toBe(0);
    expect(dugum('Q').writes['style.display']).toBe(3);
    expect(dugum('P').writes['style.display']).toBe(3);
  });
});

describe('etiket hareket: renk/golge degiskenleri metin dugumunde', () => {
  // Kaynak: micro.mjs (40 etiket transform yazimi + stil/layout, 1000 tekrar): kokte var() 0,229 ms; metin dugumunde var() 0,08 ms.
  // color ve text-shadow miras alinir: gorunum ayni (metin dugumu ayni rengi alir); nokta (dot) kendi --eg-d degiskenini kullanir.
  const DATA = { v: 1, step: 0.01, tc: [1, 0, 0], n: ['Tek'], la: [0], lo: [0] };
  it('etiket koku var() icermez; metin dugumu color ve text-shadow degiskenlerini tasir', async () => {
    const t = await mk(DATA);
    t.layer.update();
    const lab = shownOf(t.el)[0];
    expect(lab.style.cssText).not.toContain('var(');
    expect(textNode(lab).style.cssText).toContain('color:var(--eg-c)');
    expect(textNode(lab).style.cssText).toContain('text-shadow:var(--eg-s)');
    expect(lab.children[0].style.cssText).toContain('background:var(--eg-d)'); // nokta (ilk cocuk) degismedi
  });
});
