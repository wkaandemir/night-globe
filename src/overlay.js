// Dilim 3 entegrasyonu: surukleme + isaretciler tek baglantida. createEarth yalniz
// attachOverlay'i cagirir, api'ye overlay.api'yi ekler, render oncesi update(), dispose'da dispose().
// Dilim 4a: gorunum durumu {lat, lon, zoom}; globe.matrix = D * B (B degisebilir taban = centerRotation(gorunum),
// D = 'return' modunda surukleme pozu). Serbest modda gezinme src/navigation.js attachNav ile baglanir.

import * as THREE from 'three';
import { attachDrag, dragMatrix, wrapDeg } from './interaction.js';
import { centerRotation } from './math.js';
import { attachNav, resolveView, flyView, pickLatLon, FLY_MS, PAN_REF_ZOOM } from './navigation.js';
import { createMarkerLayer } from './markers.js';
import { occludedBySphere, facing, fadeAlpha } from './overlayMath.js';

/**
 * @param {object} o {el, globe, camera, renderer, R (centerRotation), geoScale, drag (resolveDrag), render,
 *   nav ({mode, zoomRange}), tilt, home ({lat, lon, zoom}: config kadraji), onZoom (zoom => kamera mesafesi),
 *   onInteract (kullanici/API gorunumu degistirdi: setView, ucus, tekerlek, basma; otomatik donus bunu duraklatir)}
 */
export function attachOverlay({ el, globe, camera, renderer, R, geoScale, drag, render, runFrame = (f) => f(), nav, tilt = 0, home, onZoom = () => {}, onInteract = () => {} }) {
  // Bakis ekseni kure cercevesinde: R^T * (0,0,1) = R'nin 3. satiri (shader lensC ile ayni, surukleme oncesi).
  const frame = { c: { x: R[6], y: R[7], z: R[8] }, k: geoScale };
  const dpr = renderer.getPixelRatio();
  const markers = createMarkerLayer(globe, el, frame, dpr);
  markers.setZoom(home.zoom);
  const win = el.ownerDocument.defaultView;
  const range = nav.zoomRange;
  let dead = false;
  let view = { lat: home.lat, lon: home.lon, zoom: home.zoom };
  let pose = { yaw: 0, pitch: 0 }; // yalniz 'return' modu
  const mB = new THREE.Matrix3().set(...R), mD = new THREE.Matrix3();

  const compose = () => {
    globe.matrix.setFromMatrix3(mD.set(...dragMatrix(pose.yaw, pose.pitch)).multiply(mB));
    globe.matrixWorldNeedsUpdate = true;
  };
  // 'return' modu (eski davranis birebir): surukleme pozu D'yi surer, B config kadrajinda kalir.
  const setPose = (p) => {
    pose = { yaw: p.yaw, pitch: p.pitch };
    compose();
    render();
  };
  /** Gecerli gorunumu uygula: taban matris + (zoom degistiyse) kamera mesafesi + kare. */
  const applyView = (nv) => {
    const zoomed = nv.zoom !== view.zoom;
    view = { lat: nv.lat, lon: nv.lon, zoom: nv.zoom };
    mB.set(...centerRotation(view.lat, view.lon, tilt));
    compose();
    if (zoomed) { onZoom(view.zoom); markers.setZoom(view.zoom); }
    render();
  };

  // Ucus: tek rAF dongusu; yeni ucus, setView ya da kullanici jesti oncekini iptal eder (Promise false).
  let flight = null; // { raf, resolve }
  const stopFlight = () => {
    if (!flight) return;
    const f = flight;
    flight = null;
    win.cancelAnimationFrame(f.raf);
    f.resolve(false);
  };
  const flyTo = (to, ms = FLY_MS) => {
    if (dead) return Promise.resolve(false);
    if (typeof ms !== 'number' || Number.isNaN(ms)) throw new TypeError(`ms sayi olmali: ${ms}`);
    return flyToTarget(resolveView(to, view, range), ms);
  };
  // Hedef zaten gecerli gorunum (resetView: config kadraji lat +-90 olabilir, kisilmez).
  const flyToTarget = (target, ms) => {
    stopFlight();
    onInteract();
    if (!(ms > 0)) { applyView(target); return Promise.resolve(true); }
    const a = { ...view }, t0 = win.performance.now();
    return new Promise((resolve) => {
      const f = { raf: 0, resolve };
      flight = f;
      const step = () => {
        const t = (win.performance.now() - t0) / ms;
        applyView(flyView(a, target, t));
        if (t >= 1) { flight = null; resolve(true); } else f.raf = win.requestAnimationFrame((ts) => runFrame(step, ts));
      };
      f.raf = win.requestAnimationFrame((ts) => runFrame(step, ts));
    });
  };

  /** Ekran noktasi (CSS px) -> kure cercevesi lat/lon ya da null (kure disi). */
  const pick = (cx, cy) => {
    const r = renderer.domElement.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    const ray = new THREE.Raycaster();
    camera.updateMatrixWorld();
    ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, 1 - ((cy - r.top) / r.height) * 2), camera);
    const e = globe.matrix.elements; // sutun oncelikli 4x4 -> satir oncelikli 3x3
    return pickLatLon(ray.ray.origin, ray.ray.direction, [e[0], e[4], e[8], e[1], e[5], e[9], e[2], e[6], e[10]]);
  };

  const free = drag.enabled && nav.mode === 'free';
  const dragger = drag.enabled && !free ? attachDrag(renderer.domElement, drag, setPose, runFrame) : null;
  const navigator = free
    ? attachNav(renderer.domElement, {
      view: () => view,
      set: applyView,
      stop: () => { onInteract(); stopFlight(); }, // basma ve tekerlek (attachNav)
      fly: flyTo,
      pick,
      sens: drag.sensitivity,
      refZoom: PAN_REF_ZOOM, // acilis kadrajina bagli degil (navigation.js PAN_REF_ZOOM)
      range,
      tilt,
    })
    : null;

  const v = new THREE.Vector3();
  /** Kure cercevesindeki nokta -> kap CSS px + gorunurluk (kure arkasi degil). */
  function project(local) {
    globe.updateMatrixWorld(true);
    camera.updateMatrixWorld();
    v.copy(local).applyMatrix4(globe.matrixWorld);
    const alpha = occludedBySphere(v, camera.position) ? 0 : fadeAlpha(facing(v, camera.position));
    v.project(camera);
    const w = el.clientWidth || 1, h = el.clientHeight || 1;
    return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, visible: alpha > 0, alpha };
  }

  // dispose sonrasi API guvenli no-op (hata yok): addMarker -> null, removeMarker -> false,
  // markerScreen -> null, dragPose/getView -> son deger, setView -> yok, flyTo/resetView -> Promise false.
  // Kapta etiket katmani ya da sahnede geometri birakmaz.
  return {
    update() { if (!dead) markers.updateLabels(project); },
    /** Kullanici bir seyi tutuyor ya da gorunum animasyonu suruyor mu (parmak/fare basili, ucus, geri donus)? */
    busy: () => !dead && (!!flight || !!navigator?.holding() || !!dragger?.dragging()),
    /** Otomatik donus: yalniz merkez boylamini degistirir (kullanici jesti sayilmaz; render eder). */
    spinTo(lon) { if (!dead) applyView({ ...view, lon }); },
    /** Gecerli gorunum (kopya). */
    view: () => ({ ...view }),
    dispose() {
      if (dead) return;
      dead = true;
      stopFlight();
      navigator?.detach();
      dragger?.detach();
      markers.dispose();
    },
    api: {
      addMarker(m) { if (dead) return null; const id = markers.add(m); render(); return id; },
      removeMarker(id) { if (dead) return false; const ok = markers.remove(id); if (ok) render(); return ok; },
      /** Isaretcinin ekran konumu (CSS px, kap cercevesi) ya da null. */
      markerScreen: (id) => (dead ? null : markers.screen(id, project)),
      /**
       * Kadrajdan sapma (derece). 'return' modunda surukleme pozu; serbest modda
       * {yaw: config boylamindan -dlon, pitch: dlat}; kadrajdayken {yaw:0, pitch:0}.
       */
      dragPose: () => (free
        ? { yaw: wrapDeg(home.lon - view.lon) + 0, pitch: view.lat - home.lat }
        : { ...pose }),
      /** Ekran merkezindeki yon ve zoom: {lat, lon, zoom} (kure cercevesi). */
      getView: () => ({ ...view }),
      /** Kismi gorunum: eksik alan mevcuttan; lat +-85, lon sarilir, zoom zoomRange'e kisilir. Gecersiz -> TypeError. */
      setView(p) {
        if (dead) return;
        const next = resolveView(p, view, range);
        stopFlight();
        onInteract();
        applyView(next);
      },
      /** Ucus (ms, varsayilan 1200; 0 = aninda). Promise: bitti true, iptal/dispose false. */
      flyTo,
      /** Config kadrajina ucus. */
      resetView(ms = FLY_MS) {
        if (dead) return Promise.resolve(false);
        if (typeof ms !== 'number' || Number.isNaN(ms)) throw new TypeError(`ms sayi olmali: ${ms}`);
        return flyToTarget({ lat: home.lat, lon: home.lon, zoom: home.zoom }, ms);
      },
    },
  };
}
