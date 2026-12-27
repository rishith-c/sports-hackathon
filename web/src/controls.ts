import type { CameraState } from './camera';
import type { AskState } from './coach';

interface On {
  practice: boolean;
  height(): string | null;
  onCamera(id: string): void;
  onHeight(cm: number | null): void;
  onSound(): void;
  onStop(): void;
  onAll(): void;
  onAsk(): void;
}
interface View {
  hidden: boolean;
  camera: CameraState;
  fps: number;
  sound: boolean;
  /** A game is running. */
  active: boolean;
  tracking: boolean;
  /** Nobody is in the picture. */
  away: boolean;
  /** A path takes the place of the lessons, and there is a way back. */
  path: boolean;
  lines: (string | null)[];
  astra: { ready: boolean; text: string | null; asked: AskState | null } | null;
}

const CSS = `
#controls { position: fixed; z-index: 20; right: 20px; bottom: 20px; width: min(300px, calc(100vw - 40px)); display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; pointer-events: none; color: #f4f1ec; font: 14px/1.4 -apple-system, "SF Pro Text", system-ui, sans-serif; font-variant-numeric: tabular-nums; }
#controls > * { pointer-events: auto; }
#controls section { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; padding: 14px 16px; border-radius: 14px; background: rgb(13 14 16 / .88); }
#controls div { display: flex; flex-wrap: wrap; gap: 8px 10px; align-items: center; justify-content: end; }
#controls section div { justify-content: start; }
#controls section button { justify-self: start; }
#controls[hidden], #controls [hidden] { display: none; }
#controls p { margin: 0; color: #cfcac2; white-space: pre-line; }
#controls p.strong { color: #ffb27a; font-weight: 600; }
#controls :is(select, input, button) { font: inherit; font-weight: 600; color: #f4f1ec; background: rgb(255 255 255 / .1); border: 0; border-radius: 8px; padding: 7px 11px; }
#controls > div button { background: rgb(13 14 16 / .88); border-radius: 999px; padding: 9px 15px; }
#controls select { max-width: 100%; }
#controls input { width: 72px; }
#controls button { cursor: pointer; }
#controls button.go { background: #ff7a1f; color: #1b0f05; }
#controls :focus-visible { outline: 2px solid #ff9d4d; outline-offset: 2px; }
/* A narrow window has the menu along the bottom. */
@media (max-width: 960px) { #controls { bottom: 84px; } }
`;

function make<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.textContent = text;
  e.className = cls;
  return e;
}
const write = (e: HTMLElement, text: string | null) => { if (e.textContent !== (text ?? '')) e.textContent = text ?? ''; e.hidden = !text; };
const button = (text: string, click: () => void, cls = '') => { const b = make('button', text, cls); b.type = 'button'; b.onclick = click; return b; };

/**
 * What the screens do not have yet. The camera, the player's height and the sound sit behind one small button. What the player
 * has to know now stays out: that something is made up, what is wrong, and Astra.
 */
export function controls(on: On) {
  const box = make('aside'), pick = make('select'), cm = make('input'), sound = button('', on.onSound), stop = button('Stop', on.onStop, 'go');
  box.id = 'controls';
  pick.setAttribute('aria-label', 'Camera');
  pick.onchange = () => on.onCamera(pick.value);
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
  const more = make('section'), notes = make('section'), open = button('Camera', () => { more.hidden = !more.hidden; open.setAttribute('aria-expanded', String(!more.hidden)); });
  more.hidden = true;
  open.setAttribute('aria-expanded', 'false');
  const label = make('p', on.practice ? 'Practice with a made-up player. Nothing here is a real person, and nothing is saved.' : '', 'strong');
  label.hidden = !on.practice;
  const state = make('p'), warn = make('p', '', 'strong'), all = button('All lessons', on.onAll);
  const astraText = make('p'), askButton = button('Ask Astra about this jump', on.onAsk, 'go');
  row.append(all, stop, open);
  astraText.setAttribute('role', 'status');
  warn.setAttribute('role', 'status');
  first.hidden = on.practice;
  more.append(first, state, sound);
  notes.append(label, warn, astraText, askButton);
  box.append(notes, more, row);
  document.head.append(make('style', CSS));
  document.body.append(box);

  let names = '';
  return {
    update(v: View) {
      box.hidden = v.hidden;
      const c = v.camera, now = JSON.stringify(c.cameras);
      if (now !== names) { names = now; pick.replaceChildren(...c.cameras.map((x) => new Option(x.label || 'Camera', x.id))); }
      if (c.current && pick.value !== c.current.id) pick.value = c.current.id;
      pick.hidden = !c.cameras.length;
      // A jump is measured with the height the game started with.
      cm.disabled = v.active;
      write(state, on.practice ? null : c.phase === 'live' ? (v.tracking ? `Camera ${c.arriving ?? '…'} a second, tracked ${c.read ?? '…'}, 3D ${v.fps}, ${c.delay} ms late` : 'Loading body tracking') : c.text);
      write(sound, v.sound ? 'Sound on' : 'Sound off');
      stop.hidden = !v.active;
      write(open, on.practice ? 'Sound' : c.phase === 'live' || c.phase === 'starting' ? 'Camera' : 'Camera is off');
      write(warn, [...v.lines, !on.practice && c.phase !== 'live' && c.phase !== 'starting' ? c.text : null, v.away && !on.practice ? 'Nobody in the picture. Come closer, until you fill more than half of its height, and stand side on.' : null].filter(Boolean).join('\n'));
      all.hidden = !v.path;

      const a = v.astra, s = a?.asked;
      askButton.hidden = !a?.ready || !(!s || (s.k === 'no' && s.again) || s.k === 'cancelled');
      write(astraText, !a ? null
        : !a.ready ? a.text
        : !s || s.k === 'cancelled' ? 'Your film is still only on this Mac. If you ask Astra, 14 still pictures of this jump go to OpenAI.'
        : s.k === 'sending' ? 'Sending 14 pictures of your jump to Astra'
        : s.k === 'watching' ? 'Astra is looking at your jump. It takes about 10 seconds.'
        : s.k === 'no' ? s.text
        : s.note.clear ? `Astra: ${s.note.good}\nNext time: ${s.note.fix}\n${s.note.why}` : `Astra could not judge this film. ${s.note.why}\n${s.note.fix}`);
      notes.hidden = [...notes.children].every((e) => (e as HTMLElement).hidden);
    },
  };
}
