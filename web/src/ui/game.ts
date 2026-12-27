import { isJump, type Exercise, type GameSpec, type GameState, type Rep } from '../contract';
import { assess, bestJump, feedback, jumpCm, progress } from '../screens/stats';
import { arrive, still } from './motion';
import './tokens.css';
import './play.css';

/** Small helpers the lesson and the result use too. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...inside: (string | Node)[]) {
  const node = document.createElement(tag);
  node.className = cls;
  node.append(...inside);
  return node;
}
export function button(text: string, cls: string, click: () => void) {
  const b = el('button', cls, text);
  b.type = 'button';
  b.onclick = click;
  return b;
}
/** Only fixed drawings go in here, never text from a player or an AI. */
export function drawing(box: string, inside: string, cls = '') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', box);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', cls);
  svg.innerHTML = inside;
  return svg;
}
export function mount(host: HTMLElement, view: HTMLElement) {
  // The first screens put their own look on the host, and put it back when they return.
  host.classList.remove('somatic-screens');
  host.replaceChildren(view);
  host.hidden = false;
  // The keyboard starts on the main action.
  view.querySelector<HTMLElement>('.so-go')?.focus({ preventScroll: true });
}
/** A number that drops, hits its line and settles. */
export const drop = (node: Element, delay = 0) => still() ? null : node.animate([
  { transform: 'translateY(-34%) scale(1.75)', opacity: 0, easing: 'cubic-bezier(.6, 0, .9, .5)' },
  { transform: 'none', opacity: 1, offset: 0.3, easing: 'ease-out' },
  { transform: 'translateY(3%) scale(1.06, .9)', offset: 0.42, easing: 'ease-in-out' },
  { transform: 'translateY(-2%) scale(.985, 1.03)', offset: 0.66, easing: 'ease-in-out' },
  { transform: 'none' },
], { duration: 620, delay, fill: 'backwards' });

/**
 * How long the 3D court needs to show a jump again, in real milliseconds: from 300 before the dip, the flight at a quarter
 * of its speed (cloud/scene.ts). It is an estimate: the line under the number grows by it, and the number waits for numberLands().
 */
export function replayTimes(exercise: Exercise, rep: Rep) {
  const takeoff = rep.bottom + (rep.upMs ?? 250), land = takeoff + (rep.flightMs ?? 450);
  const stop = exercise === 'broadjump' ? Math.min(rep.end, land + 190) : rep.end;
  const smooth = (u: number) => { const x = Math.min(1, Math.max(0, u)); return x * x * x * (x * (x * 6 - 15) + 10); };
  const at = { takeoff: 0, land: 0, end: 0 };
  let ms = 0;
  for (let t = rep.start - 300; t < stop && ms < 9000; ms += 10) {
    t += 10 * (1 - 0.76 * smooth((t - takeoff + 160) / 160) * (1 - smooth((t - land + 30) / 160)));
    if (t < takeoff) at.takeoff = ms;
    if (t < land) at.land = ms;
  }
  return { ...at, end: ms };
}

/** What the camera is sure of. `picture` is PoseFrame.picture: x, y and how well it was seen, for 33 points. */
const PARTS = { head: [0, 7, 8], arms: [15, 16], trunk: [11, 12, 23, 24], legs: [25, 26], feet: [27, 28, 31, 32] };
export type Why = 'nobody' | 'feet' | 'camera';
export type Part = keyof typeof PARTS;
export function partsSeen(why: Why, picture?: ArrayLike<number> | null): Part[] {
  if (why !== 'feet') return [];
  // Without the points only this is known: there was a body.
  if (!picture) return ['head', 'trunk'];
  return (Object.keys(PARTS) as Part[]).filter((k) => PARTS[k].some((i) => picture[i * 3 + 2] > 0.5 && picture[i * 3] > 0 && picture[i * 3 + 1] > 0 && picture[i * 3 + 1] < 1));
}
/** A small standing person. Each part fills in when the camera sees it. */
export function outline() {
  const bar = (part: Part, x: number, y: number, w: number, h: number, r = w / 2) => `<rect data-part="${part}" x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/>`;
  const svg = drawing('0 0 60 144', `<circle data-part="head" cx="30" cy="14" r="11"/>${bar('trunk', 19, 29, 22, 50, 9)}${bar('arms', 6, 31, 9, 48)}${bar('arms', 45, 31, 9, 48)}${bar('legs', 19.5, 83, 9.5, 43)}${bar('legs', 31, 83, 9.5, 43)}${bar('feet', 13, 130, 16, 9, 4.5)}${bar('feet', 31, 130, 16, 9, 4.5)}`, 'sp-body');
  return { svg, draw(seen: Part[]) { svg.querySelectorAll('[data-part]').forEach((e) => e.toggleAttribute('data-seen', seen.includes(e.getAttribute('data-part') as Part))); } };
}

/** The game cannot go on: nobody is in the picture, the feet are outside it, or the camera is off. */
export interface Stuck { why: Why; picture?: ArrayLike<number> | null }
export interface GameOptions { saved?: boolean; stuck?: Stuck | null; onSample?(): void; onSitting?(): void; onSkip?(): void }
export const DO_NOW: Record<Why, string> = { nobody: 'Stand in front of the camera', feet: 'Step back until I see your feet', camera: 'Allow the camera in the address bar' };

/** What to do now, what the camera sees, and three ways on. It goes by itself when the body is good. */
function helpCard(jump: boolean, press: (way: 'onSample' | 'onSitting' | 'onSkip') => void, has: GameOptions) {
  const line = el('h2'), body = outline(), keys = new AbortController();
  const ways = ([['onSample', 'Space', jump ? 'Show me a made-up jump' : 'Show me a made-up try'], ['onSitting', 'B', 'Box instead, sitting is fine'], ['onSkip', 'S', 'Skip this lesson']] as const).filter(([way]) => has[way]);
  const go = (way: (typeof ways)[number][0]) => { if (!keys.signal.aborted) press(way); };
  const buttons = ways.map(([way, key, text]) => { const b = button(text, 'sp-answer', () => go(way)); b.prepend(el('kbd', '', key)); return b; });
  line.setAttribute('role', 'status');
  const view = el('div', 'so-glass sp-help', el('div', '', body.svg, line), ...buttons);
  addEventListener('keydown', (e) => {
    const on = e.target as Element, way = ways.find(([, key]) => (key === 'Space' ? e.key === ' ' : e.key.toUpperCase() === key));
    if (!view.isConnected) return keys.abort();
    // Space on a button presses that button.
    if (!way || e.repeat || e.metaKey || e.ctrlKey || e.altKey || on.closest?.(e.key === ' ' ? 'input, select, textarea, button, a, summary' : 'input, select, textarea')) return;
    e.preventDefault();
    go(way[0]);
  }, { signal: keys.signal });
  let was = '';
  return {
    view,
    draw({ why, picture }: Stuck) {
      body.draw(partsSeen(why, picture));
      if (was === why) return;
      line.textContent = DO_NOW[why];
      if (was) arrive([line]);
      was = why;
    },
    /** The last part fills in, and the card is gone. */
    leave(good: boolean) {
      keys.abort();
      view.inert = true;
      if (good) body.draw(Object.keys(PARTS) as Part[]);
      const a = view.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: still() ? 'none' : 'scale(.97)' }], { duration: 380, delay: good ? 260 : 0, easing: 'ease-in', fill: 'both' });
      a.onfinish = () => view.remove();
    },
  };
}

export type Slot = { is: 'good' | 'retry' | 'unseen' | 'done' | 'now' | 'next'; cm: string };

/** Everything the game screen says, with no page around it. `reps` are the ones this screen saw, `landed` is false until the replay is over. */
export function gameView(spec: GameSpec, state: GameState, reps: Rep[], landed: boolean, showing: boolean) {
  const { set, rep, fraction } = progress(spec, state), jump = isJump(spec.exercise), { last } = state;
  // A jump that was just made keeps the words, also when it was the last one of its set.
  const about = last && rep > 0 && (showing || state.phase === 'done');
  const words = feedback(spec, about ? { ...state, phase: 'playing' } : state);
  const cm = jumpCm(spec.exercise, last), best = bestJump(spec.exercise, reps);
  const shown = !landed ? rep - 1 : rep, set1 = reps.slice(-rep || reps.length);
  const slots = Array.from({ length: spec.repsPerSet }, (_, i): Slot => {
    if (i >= shown) return { is: i === shown && state.phase !== 'rest' && state.phase !== 'done' ? 'now' : 'next', cm: '' };
    const r = set1[i - (rep - set1.length)], far = r ? jumpCm(spec.exercise, r) : null;
    return { is: r ? assess(spec.rules, r).outcome : 'done', cm: far === null ? '' : String(Math.round(far)) };
  });
  // From four metres the player needs the instruction big, not "Get ready". The page sends it as `why`.
  const wait = !about && (state.phase === 'ready' || state.phase === 'rest'), told = state.phase === 'ready' && !!words.detail && words.detail.length <= 60;
  const shut = wait || (jump && (!rep || !landed));
  return {
    ...words, slots, fraction, set: spec.sets > 1 ? `Set ${set} of ${spec.sets}` : '',
    text: wait && told ? words.detail : words.text,
    detail: wait && told ? words.text : words.tone === 'unseen' ? 'Stand side on, with your whole body in view.'
      : about && landed && reps.length > 1 && cm !== null && cm === best ? 'Your best jump so far' : words.detail,
    number: shut ? '' : !jump ? String(rep) : cm === null ? (words.tone === 'unseen' ? 'Not seen' : spec.exercise === 'broadjump' ? 'No distance' : 'No height') : String(Math.round(cm)),
    unit: shut ? '' : !jump ? `of ${spec.repsPerSet}` : cm === null ? '' : 'cm',
    missing: !shut && jump && cm === null,
  };
}

const MARKS = {
  good: '<circle cx="32" cy="32" r="30" fill="var(--titanium)"/><path d="m18 33 10 10 19-21" stroke="var(--on-titanium)" stroke-width="7"/>',
  retry: '<path d="M52 22A23 23 0 1 0 55 34" stroke="var(--text)" stroke-width="8"/><path d="M56 6v18H38" stroke="var(--text)" stroke-width="8"/>',
  unseen: '<circle cx="32" cy="32" r="28" stroke="var(--soft)" stroke-width="5" stroke-dasharray="9.6 8"/><path d="m22 22 20 20m0-20L22 42" stroke="var(--soft)" stroke-width="6"/>',
  rest: '<path d="M22 14v36m20-36v36" stroke="var(--titanium)" stroke-width="11"/>',
  ready: '',
};

function createGame() {
  const title = el('h1'), set = el('span'), saved = el('span', '', 'Saved game'), slots = el('div', 'sp-slots');
  slots.setAttribute('role', 'progressbar');
  slots.setAttribute('aria-label', 'Game progress');
  const number = el('strong'), unit = el('span'), value = el('div', '', number, unit), line = el('i'), count = el('div', 'sp-number', value, line);
  const mark = el('div', 'sp-mark'), text = el('strong'), detail = el('p'), cue = el('div', 'sp-cue', mark, el('div', '', text, detail));
  cue.setAttribute('role', 'status');
  cue.setAttribute('aria-atomic', 'true');
  const view = el('section', 'so sp-game', el('header', 'so-glass', el('div', '', title, el('p', '', set, saved)), slots), el('div', 'sp-dock', count, cue));

  let spec: GameSpec, state: GameState, reps: Rep[] = [], key: string | null = null, tone = '', place = '';
  let first = true, landed = true, showing = false, timer: ReturnType<typeof setTimeout>, opts: GameOptions = {}, help: ReturnType<typeof helpCard> | null = null;
  const write = (node: HTMLElement, value: string) => { if (node.textContent !== value) node.textContent = value; };

  function draw() {
    const v = gameView(spec, state, reps, landed, showing), said = text.textContent, more = detail.textContent;
    write(title, spec.title); write(set, v.set);
    write(number, v.number); write(unit, v.unit); write(text, v.text); write(detail, v.detail);
    view.dataset.tone = v.tone;
    const counts = !!v.number || !landed;
    view.toggleAttribute('data-number', counts);
    view.toggleAttribute('data-missing', v.missing);
    // While the camera picture is big, the lens says what to do right under it, and this screen steps back.
    const lens = Number(document.querySelector<HTMLElement>('.lens')?.style.getPropertyValue('--big')) > 0.05;
    view.toggleAttribute('data-lens', lens);
    const { stuck } = opts;
    view.toggleAttribute('data-stuck', !!stuck);
    if (stuck && !help) {
      help = helpCard(isJump(spec.exercise), (way) => { help?.leave(false); help = null; opts[way]?.(); }, opts);
      view.append(help.view);
      arrive([help.view]);
    } else if (!stuck && help) { help.leave(true); help = null; }
    if (stuck) help!.draw(stuck);
    const mood = `${v.tone} ${key}`, now = `${counts} ${lens} ${!!stuck}`, begun = !!place;
    // When the number comes or goes, the words get another place, so all of it arrives there. Else only what is new.
    if (begun && place !== now) arrive(counts ? [count, cue] : [cue]);
    else if (begun && (tone !== mood || said !== v.text)) arrive([text, detail]);
    else if (begun && more !== v.detail) arrive([detail]);
    place = now;
    if (tone !== mood) { tone = mood; mark.replaceChildren(...(MARKS[v.tone] ? [drawing('0 0 64 64', MARKS[v.tone])] : [])); }
    if (slots.children.length !== v.slots.length) slots.replaceChildren(...v.slots.map(() => el('i')));
    v.slots.forEach(({ is, cm }, i) => {
      const plate = slots.children[i] as HTMLElement, was = plate.dataset.is;
      write(plate, cm);
      if (was === is) return;
      plate.dataset.is = is;
      if (was === 'now' && is !== 'next') arrive([plate]);
    });
    slots.toggleAttribute('data-jump', isJump(spec.exercise));
    slots.setAttribute('aria-valuenow', String(Math.round(v.fraction * 100)));
  }
  function land() {
    if (landed) return;
    clearTimeout(timer);
    landed = true;
    draw();
    drop(value);
    if (!still()) line.animate([{ transform: 'scaleY(1)' }, { transform: 'scaleY(1)', offset: 0.28 }, { transform: 'scaleY(3.2)', offset: 0.36 }, { transform: 'none' }], 620);
    timer = setTimeout(() => { showing = false; draw(); }, 2500);
  }
  function update(s: GameSpec, g: GameState, o: GameOptions) {
    spec = s; state = g; opts = o; saved.hidden = !o.saved;
    // The state object can be used again by the engine, so a new rep is known by its times.
    const now = g.last && g.rep ? `${g.set}-${g.rep}-${g.last.end}` : null;
    if (!now && g.set === 1) reps = [];
    if (now && now !== key) {
      reps = [...reps, g.last!];
      if (!first) {
        clearTimeout(timer);
        landed = false; showing = true;
        const at = isJump(s.exercise) ? replayTimes(s.exercise, g.last!) : null;
        // The line under the number grows while the athlete is in the air.
        if (at && !still()) line.animate([{ transform: 'scaleX(0)' }, { transform: 'none' }], { duration: at.land - at.takeoff, delay: at.takeoff, fill: 'backwards' });
        // The page calls numberLands() at the end of the replay. This is only for when that never comes: a busy Mac plays it slower.
        if (at) timer = setTimeout(land, at.end + 5000); else land();
      }
    }
    key = now; first = false;
    draw();
  }
  return { view, update, land };
}

const games = new WeakMap<HTMLElement, ReturnType<typeof createGame>>();

/** The replay on the 3D court is over (its moment `end`), so the number can land. */
export const numberLands = (host: HTMLElement) => games.get(host)?.land();

export function gameScreen(host: HTMLElement, spec: GameSpec, state: GameState, opts: GameOptions = {}): void {
  let game = games.get(host);
  if (!game || game.view.parentNode !== host) {
    games.set(host, game = createGame());
    mount(host, game.view);
  }
  game.update(spec, state, opts);
  if (host.hidden) host.hidden = false;
}
