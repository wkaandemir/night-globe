/**
 * "© OpenStreetMap" in the corner of the globe. The data licence (ODbL) asks for it where the streets are seen.
 * It comes with the first streets of the page, and goes after a few seconds or when the map is touched.
 */
export const CREDIT_URL = 'https://www.openstreetmap.org/copyright';
export const CREDIT_MS = 5000;
/** Touching the map sooner than this does not take it away: it has to be readable once. */
export const CREDIT_LEAST_MS = 1500;

/** Pages that have shown it. */
const seen = new WeakSet();

/**
 * @param {HTMLElement} host element of the globe
 * @param {EventTarget} surface what the visitor touches to move the map
 * @param {{bottom?: number, right?: number}} place px from the corner
 * @returns {{show: () => void, destroy: () => void}} `show` can be called for every picture; it does something once per page.
 */
export function createCredit(host, surface, { bottom = 8, right = 8 } = {}) {
  const doc = host.ownerDocument;
  const win = doc.defaultView;
  let link = null, timer = 0, shownAt = 0, over = false, late = false;

  function remove() {
    win.clearTimeout(timer);
    surface.removeEventListener('pointerdown', touched);
    surface.removeEventListener('wheel', touched);
    link?.remove();
    link = null;
  }
  /** Not under the pointer or with the focus on it: somebody is about to open it. */
  function leave() {
    if (over || doc.activeElement === link) late = true;
    else remove();
  }
  function leaveIn(ms) {
    win.clearTimeout(timer);
    timer = win.setTimeout(leave, ms);
  }
  function touched() {
    leaveIn(Math.max(0, CREDIT_LEAST_MS - (win.performance.now() - shownAt)));
  }
  function freed() {
    over = false;
    if (late) leaveIn(CREDIT_LEAST_MS);
  }

  return {
    show() {
      if (seen.has(doc)) return;
      seen.add(doc);
      link = doc.createElement('a');
      link.className = 'ng-credit';
      link.href = CREDIT_URL;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = '© OpenStreetMap';
      link.style.cssText = `position:absolute;z-index:2;right:${right}px;bottom:${bottom}px;padding:5px 10px;border-radius:6px;`
        + 'background:rgba(0,0,0,.6);color:rgba(255,240,220,.8);font:13px/1.3 system-ui,sans-serif;text-decoration:none';
      link.addEventListener('pointerenter', ({ pointerType }) => { over = pointerType === 'mouse'; });
      link.addEventListener('pointerleave', freed);
      link.addEventListener('blur', freed);
      host.append(link);
      shownAt = win.performance.now();
      surface.addEventListener('pointerdown', touched);
      surface.addEventListener('wheel', touched, { passive: true });
      leaveIn(CREDIT_MS);
    },
    destroy: remove,
  };
}
