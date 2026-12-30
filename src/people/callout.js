/**
 * The large balloon above the chosen face: real DOM over the canvas, so that its text can be read
 * by a screen reader and its buttons can be pressed. The map gets its size (`setCallout`) and
 * answers with a place in every frame that moves the face. Until then nothing is seen.
 */
/** The name stays this far from the sides of the screen. */
const NAME_EDGE = 8;
/** Free ground between the face and its name. */
const NAME_GAP = 4;
/** A press that goes further than this is a push of the map. */
const PUSH_PX = 8;
const STYLE_ID = 'ng-people-style';
const CSS = `
.ng-people{position:absolute;inset:0;z-index:3;overflow:hidden;pointer-events:none;color:#fff}
.ng-people:not([data-placed]){visibility:hidden}
.ng-people-balloon{position:absolute;top:0;left:0;box-sizing:border-box;width:276px;padding:11px 12px 12px;
border-radius:10px;background:#f4f3f0;box-shadow:0 6px 22px rgb(0 0 0/.6);color:#111216;
translate:var(--x) var(--y);touch-action:none;transform-origin:var(--arrow) calc(100% + 8px)}
.ng-people[data-level=country] .ng-people-balloon{width:236px}
.ng-people[data-placed] .ng-people-balloon{animation:ng-people-in .2s .1s cubic-bezier(.2,.8,.2,1) backwards}
@keyframes ng-people-in{from{opacity:0;transform:scale(.92)}}
.ng-people-balloon::after{content:"";position:absolute;top:100%;left:var(--arrow);width:16px;height:8px;
margin:-.5px 0 0 -8px;background:inherit;clip-path:polygon(0 0,100% 0,50% 100%)}
.ng-people-name{position:absolute;top:0;left:0;max-width:min(240px,100% - 16px);overflow:hidden;
text-overflow:ellipsis;white-space:nowrap;font-size:14.5px;font-weight:700;line-height:20px;
text-shadow:0 0 4px #05060a,0 0 2px #05060a;translate:var(--name-x) var(--name-y)}
.ng-people p{margin:0}
.ng-people-about{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#55575e;
font-size:13.5px;font-weight:550;line-height:18px}
.ng-people-words{display:-webkit-box;overflow:hidden;font-size:15px;font-weight:550;line-height:1.3;
overflow-wrap:anywhere;-webkit-box-orient:vertical;-webkit-line-clamp:4}
.ng-people-about+.ng-people-words{margin-top:4px}
.ng-people-words b{font-weight:700}
.ng-people-acts{display:flex;gap:7px;margin-top:10px}
.ng-people-acts:first-child{margin-top:0}
.ng-people-acts button{position:relative;flex:1 1 0;min-width:0;min-height:38px;margin:0;padding:0 6px;border:0;
border-radius:8px;background:#dcdad4;color:#111216;font-family:inherit;font-size:14px;font-weight:600;line-height:1.2;cursor:pointer;
pointer-events:auto;touch-action:none}
.ng-people-acts button::after{content:"";position:absolute;inset:-3px}
.ng-people-acts button[data-main]{background:#111216;color:#fff}
.ng-people-acts button:focus-visible{outline:2px solid #111216;outline-offset:2px}
@media (max-height:560px){.ng-people .ng-people-balloon{width:min(340px,100% - 20px)}
.ng-people-words{-webkit-line-clamp:2}}
@media (prefers-reduced-motion:reduce){.ng-people[data-placed] .ng-people-balloon{animation:none}}
`;

function addStyle(doc) {
  if (doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  doc.head.append(style);
}

/**
 * @param {{host: HTMLElement, map: object}} o `map`: the object of `createMap` (`setCallout`, `take`)
 * @returns `show(content | null)`, `place(at | null)`, `destroy()`. Content: {id, level, label, name?,
 *   about?, speaker?, words?, actions: [{label, main?, onClick}]}
 */
export function createCallout({ host, map }) {
  const doc = host.ownerDocument;
  const win = doc.defaultView;
  addStyle(doc);
  let root = null;
  let paper = null;
  let title = null;
  let watcher = null;
  let shown = '';
  let buttons = [];
  let at = null;
  let wide = 0;
  let nameWide = 0;
  const make = (tag, name, parent, text) => {
    const element = doc.createElement(tag);
    element.className = `ng-people-${name}`;
    if (text) element.textContent = text;
    parent.append(element);
    return element;
  };

  function draw() {
    if (!root) return;
    const here = at?.id === root.dataset.id ? at : null;
    root.toggleAttribute('data-placed', here !== null);
    if (!here) return;
    const last = wide - NAME_EDGE - nameWide;
    const set = (name, px) => root.style.setProperty(name, `${px}px`);
    set('--x', here.left);
    set('--y', here.top);
    set('--arrow', here.arrow);
    set('--name-x', Math.max(NAME_EDGE, Math.min(last, Math.round(here.x - nameWide / 2))));
    set('--name-y', here.under + NAME_GAP);
  }
  function measure() {
    if (!root) return;
    wide = root.clientWidth;
    nameWide = title?.offsetWidth ?? 0;
    map.setCallout({ width: paper.offsetWidth, height: paper.offsetHeight, name: nameWide });
    draw();
  }
  function clear() {
    watcher?.disconnect();
    root?.remove();
    root = paper = title = watcher = null;
    shown = '';
  }

  /**
   * The paper lets every finger through to the map. A button of it keeps a press, but a push
   * that begins there is the map's too, and presses nothing.
   */
  function letThrough(acts) {
    let press = null;
    let pushed = false;
    acts.addEventListener('pointerdown', (event) => {
      press = event;
      pushed = false;
      // A fast mouse is off the button before it moves for the first time.
      event.target.setPointerCapture?.(event.pointerId);
    });
    acts.addEventListener('pointermove', (event) => {
      if (press?.pointerId !== event.pointerId) return;
      if (Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) < PUSH_PX) return;
      const from = press;
      press = null;
      pushed = true;
      map.take(from);
    });
    for (const end of ['pointerup', 'pointercancel']) acts.addEventListener(end, () => (press = null));
    acts.addEventListener(
      'click',
      (event) => {
        // A click from the keyboard has no press before it.
        if (!pushed || event.detail === 0) return;
        event.preventDefault();
        event.stopPropagation();
      },
      true,
    );
    acts.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        map.take(event);
      },
      { passive: false },
    );
  }

  function show(content) {
    if (!content) {
      if (!root) return;
      clear();
      map.setCallout(null);
      return;
    }
    const { id, level, label, name, about, speaker, words, actions } = content;
    // The same words may come with other handlers: a button asks for its own when it is pressed.
    buttons = actions;
    const next = JSON.stringify([id, level, label, name, about, speaker, words, actions]);
    if (next === shown) return;
    const focused = root?.dataset.id === id && root.contains(doc.activeElement);
    clear();
    shown = next;
    root = doc.createElement('div');
    root.className = 'ng-people';
    root.dataset.id = id;
    root.dataset.level = level;
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', label);
    if (name) title = make('div', 'name', root, name);
    paper = make('div', 'balloon', root);
    if (about) make('p', 'about', paper, about);
    if (words) {
      const text = make('p', 'words', paper);
      if (speaker) {
        const who = doc.createElement('b');
        who.textContent = `${speaker}: `;
        text.append(who);
      }
      text.append(words);
    }
    if (actions.length > 0) {
      const acts = make('div', 'acts', paper);
      for (const [index, action] of actions.entries()) {
        const button = doc.createElement('button');
        button.type = 'button';
        button.textContent = action.label;
        if (action.main) button.dataset.main = '';
        button.addEventListener('click', () => buttons[index]?.onClick?.());
        acts.append(button);
      }
      letThrough(acts);
    }
    host.append(root);
    if (focused) paper.querySelector('button')?.focus({ preventScroll: true });
    watcher = new win.ResizeObserver(measure);
    for (const element of [root, paper, title]) if (element) watcher.observe(element);
    measure();
  }

  return {
    show,
    place(next) {
      at = next;
      draw();
    },
    destroy() {
      clear();
    },
  };
}
