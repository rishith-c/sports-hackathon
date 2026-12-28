import type { CameraState } from './camera';
import type { AutoState } from './auto';
import { AWAY, PICTURES } from './goal';
import './ui/tokens.css';

interface On {
  practice: boolean;
  height(): string | null;
  /** Opens the choice of cameras. */
  onCamera(): void;
  onHeight(cm: number | null): void;
  onSound(): void;
  onStop(): void;
  onAll(): void;
  /** The last jump alone. */
  onAsk(): void;
  onWatch(on: boolean): void;
}
interface View {
  hidden: boolean;
  /** What moves is not the player, and the page has to say so. */
  madeUp: boolean;
  camera: CameraState;
  fps: number;
  sound: boolean;
  /** A game is running. */
  active: boolean;
  tracking: boolean;
  /** The game goes on without a camera. */
  byHand: boolean;
  /** A path takes the place of the lessons, and there is a way back. */
  path: boolean;
  lines: (string | null)[];
  /** For the jumps and sets of a real player. `can`: there is one it may be asked about. `done`: the set is over. */
  /** Ask whether Astra may watch. */
  ask: boolean;
  /** Astra on a page without a jump of its own. */
  look: AutoState | null;
  astra: { ready: boolean; text: string | null; look: AutoState; can: boolean; done: boolean; set?: boolean } | null;
}

const CSS = `
#controls { position: fixed; z-index: 20; right: clamp(28px, 3.6vw, 60px); bottom: 22px; width: min(310px, calc(100vw - 48px)); display: grid; grid-template-columns: minmax(0, 1fr); justify-items: end; gap: 10px; pointer-events: none; font-size: 15px; }
#controls > * { pointer-events: auto; }
#controls section { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; padding: 14px 16px; width: 100%; border-radius: 18px; }
#controls div { display: flex; flex-wrap: wrap; gap: 8px 10px; align-items: center; justify-content: end; }
#controls > div { flex-wrap: nowrap; }
#controls section div { justify-content: start; }
#controls section button { justify-self: start; }
#controls[hidden], #controls [hidden] { display: none; }
#controls p { margin: 0; color: var(--soft); white-space: pre-line; }
#controls p.strong { color: var(--text); font-weight: 600; }
#controls .made-up { color: var(--soft); }
/* Under the top bar. */
.barred .sp-side { padding-top: 92px; }
.barred .locker-panel { top: 92px; }
#controls input { background: var(--lift-more); border-radius: 10px; padding: 8px 12px; }
#controls .so-quiet { white-space: nowrap; height: 40px; padding: 0 16px; font-size: 15px; }
/* The row is quiet: a picture each, the word comes with the pointer. */
#controls > div .so-quiet:has(svg) { padding: 0; width: 44px; height: 44px; border-radius: 22px; } #controls > div .so-quiet:has(svg) span { position: absolute; clip-path: inset(50%); }
#controls > div .so-quiet { background: var(--glass); -webkit-backdrop-filter: var(--blur); backdrop-filter: var(--blur); box-shadow: var(--edge-light); color: var(--strong); }
#controls > div .so-quiet:hover { background: var(--glass-deep); }
#controls section .watch { gap: 2px 10px; font-size: 14px; } #controls .watch button { height: auto; padding: 0; background: none; box-shadow: none; color: var(--text); font-size: 14px; text-decoration: underline; text-underline-offset: 3px; }
/* In a game it is one plain line at the bottom left, away from the coach's words. */
#controls > .watching { position: fixed; left: clamp(28px, 3.6vw, 60px); bottom: 34px; max-width: min(220px, 17vw); font-size: 14px; } #controls > .watching[hidden] { display: none; }
#controls svg { width: 17px; height: 17px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
#controls input { width: 72px; }
`;

function make<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.textContent = text;
  e.className = cls;
  return e;
}
const write = (e: HTMLElement, text: string | null) => { if (e.textContent !== (text ?? '')) e.textContent = text ?? ''; e.hidden = !text; };
const ICONS = {
  stop: '<rect x="5" y="5" width="14" height="14" rx="3"/>',
  camera: '<path d="M3 8.500a2 2 0 0 1 2-2h2.500L9 4h6l1.500 2.500H19a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><circle cx="12" cy="13" r="3.500"/>',
  on: '<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500ZM15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11"/>',
  off: '<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500ZM16 10l4.500 4.500M20.500 10 16 14.500"/>',
};
const button = (text: string, click: () => void, icon?: keyof typeof ICONS) => {
  const b = make('button', '', 'so-quiet');
  b.type = 'button';
  b.onclick = click;
  if (icon) b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[icon]}</svg>`;
  b.append(make('span', text)); b.title = text;
  return b;
};

/**
 * What the screens do not have yet. The camera, the player's height and the sound sit behind one small button. What the player
 * has to know now stays out: that something is made up, what is wrong, and Astra.
 */
export function controls(on: On) {
  const box = make('aside'), pick = button('Choose a camera', on.onCamera), cm = make('input'), sound = button('Sound', on.onSound, 'on'), stop = button('Stop', on.onStop, 'stop');
  box.id = 'controls';
  box.className = 'so';
  Object.assign(cm, { type: 'number', min: '90', max: '240', step: '1', placeholder: 'cm', value: on.height() ?? '' });
  cm.onchange = () => {
    const v = Number(cm.value), ok = cm.value !== '' && v >= 90 && v <= 240;
    if (!ok) cm.value = '';
    on.onHeight(ok ? v : null);
  };
  const height = make('label', 'Your height ');
  height.append(cm);
  const row = make('div'), first = make('div');
  first.append(pick, height);
  const more = make('section', '', 'so-glass'), notes = make('section', '', 'so-glass'), open = button('Camera', () => { more.hidden = !more.hidden; open.setAttribute('aria-expanded', String(!more.hidden)); }, 'camera');
  more.hidden = true;
  open.setAttribute('aria-expanded', 'false');
  open.hidden = on.practice;
  const label = make('p', 'Practice with a made-up player', 'made-up');
  const state = make('p'), warn = make('p', '', 'strong'), all = button('All lessons', on.onAll);
  const astraText = make('p'), askButton = button('Ask Astra about this jump', on.onAsk);
  // One quiet line for as long as pictures can leave this Mac.
  const watching = make('p'), off = button('Turn off', () => on.onWatch(false));
  const watch = make('div', '', 'watch');
  watch.append(watching, off);
  // Asked once, on a page that has no place of its own for the question.
  const question = make('p'), choice = make('div', '', 'watch');
  choice.append(question, button('Yes', () => on.onWatch(true)), button('Not now', () => on.onWatch(false)));
  row.append(all, stop, sound, open);
  astraText.setAttribute('role', 'status');
  warn.setAttribute('role', 'status');
  more.append(first, state);
  notes.append(warn, choice, astraText, askButton, watch);
  const aside = make('div', '', 'watching');
  box.append(aside, notes, more, row, label);
  document.head.append(make('style', CSS));
  document.body.append(box);

  return {
    update(v: View) {
      box.hidden = v.hidden;
      label.hidden = !v.madeUp;
      const c = v.camera;
      pick.hidden = !c.cameras.length;
      // A jump is measured with the height the game started with.
      cm.disabled = v.active;
      write(state, on.practice ? null : c.phase === 'live' ? (v.tracking ? `Camera ${c.arriving ?? '…'} a second, tracked ${c.read ?? '…'}, 3D ${v.fps}, ${c.delay} ms late` : 'Loading body tracking') : c.text);
      if (sound.ariaPressed !== String(v.sound)) { sound.ariaPressed = String(v.sound); sound.querySelector('svg')!.innerHTML = ICONS[v.sound ? 'on' : 'off']; }
      stop.hidden = !v.active;
      write(open.querySelector('span')!, c.phase === 'live' || c.phase === 'starting' ? 'Camera' : 'Camera is off');
      // In a game the game itself says what is wrong with the camera. Before the first start it is only off.
      write(warn, [...v.lines, !on.practice && !v.active && !v.byHand && !['off', 'live', 'starting'].includes(c.phase) ? c.text : null].filter(Boolean).join('\n'));
      all.hidden = !v.path;

      const a = v.astra, l = v.look ?? a?.look, waits = !!a?.done && l?.k === 'idle';
      // The line that says pictures leave this Mac stands as long as they can.
      const watchingNow = a?.ready === false ? 'Camera feedback only. Astra reconnecting.' :
        l?.k === 'looking' ? 'Astra is reviewing.' : a?.set ? 'Astra reviews each set.' : 'Astra reviews each try.';
      write(watching, l?.on ? `${watchingNow} ${PICTURES}` : null);
      const ask = a?.set ? 'Ask Astra about this set' : 'Ask Astra about this jump';
      if (askButton.title !== ask) { askButton.title = ask; askButton.querySelector('span')!.textContent = ask; }
      watch.hidden = !l?.on;
      const place = v.active ? aside : notes;
      if (watch.parentElement !== place) place.append(watch);
      aside.hidden = !v.active || watch.hidden;
      askButton.hidden = !a?.ready || !a.done || !a.can || !(l!.k === 'idle' || l!.k === 'no');
      // What Astra says stands on the page itself. Here is only what the player can decide.
      write(astraText, waits && !l!.on ? (!a!.ready ? a!.text : a!.can ? `The pictures are still only on this ${AWAY ? 'page' : 'Mac'}. If you ask Astra, ${a!.set ? 'selected pictures of these reps' : 'up to 36 small pictures of this jump'} go to OpenAI${AWAY ? ', through our own computer' : ''}.` : null) : null);
      write(question, v.ask ? `Let Astra watch? ${PICTURES}` : null);
      choice.hidden = !v.ask;
      notes.hidden = [...notes.children].every((e) => (e as HTMLElement).hidden);
    },
  };
}
