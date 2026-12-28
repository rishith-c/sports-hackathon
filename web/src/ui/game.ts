import { OFF_CM } from '../air/foot';
import { repFeedback } from '../app/rep-feedback';
import { jumpFeedback } from '../app/jump-feedback';
import { isJump, type JumpClip, type Exercise, type GameSpec, type GameState, type Rep } from '../contract';
import { assess, bestJump, feedback, jumpCm, progress } from '../screens/stats';
import type { CameraTrouble } from '../camera';
import type { PathLesson } from '../goal';
import type { Verdict } from '../loop';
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
 * of its speed (cloud/scene.ts). It is an estimate: the number waits for numberLands().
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

/** How long the number waits for its replay at most. Null: it lands at once, because a jump that only the AirPod on the foot felt has no replay. */
export const landsAfter = (exercise: Exercise, rep: Rep) => (isJump(exercise) && rep.seenBy !== 'airpods' ? replayTimes(exercise, rep).end + 5000 : null);

/** What the camera is sure of. `picture` is PoseFrame.picture: x, y and how well it was seen, for 33 points. */
const PARTS = { head: [0, 7, 8], arms: [15, 16], trunk: [11, 12, 23, 24], legs: [25, 26], feet: [27, 28, 31, 32] };
export type Why = 'nobody' | 'feet' | 'arms' | 'camera';
export type Part = keyof typeof PARTS;
export function partsSeen(why: Why, picture?: ArrayLike<number> | null): Part[] {
  if (why !== 'feet' && why !== 'arms') return [];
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
export interface Stuck { why: Why; picture?: ArrayLike<number> | null; /** The AirPod on the foot counted, and then it stopped sending. */ gone?: boolean; /** camera.state.why, or 'tracker' when body tracking did not load. */ trouble?: CameraTrouble | 'tracker' | null }
export interface GameOptions {
  saved?: boolean;
  /** The feet are not in the picture: only that is said. The last number does not come back after it. */
  back?: boolean;
  /** The player goes down for the next jump. "Got it" about the last one is over then. */
  jumping?: boolean;
  /** The player stepped right after the last landing (clip.stepped). The jump still counts. False says nothing about the landing. */
  stepped?: boolean;
  /** What stands on the court just now, over the number: "Your film", "Your athlete". While it is there the words are white, on the dark film. */
  says?: string | null;
  lastJump?: JumpClip | null;
  attempts?: readonly Rep[];
  stuck?: Stuck | null; onSample?(): void; onSkip?(): void; onRetryCamera?(): void; onClip?(): void;
  /** In a drill of the learning loop, the answer to the last try stands in the place of the number. */
  drill?: { verdict: Verdict | null; value: number | null } | null;
  /** Astra looks at pictures of each try. While it does (`waits`) and when it has answered (`fix`), its words stand in the place of ours. */
  astra?: { waits?: boolean; fix?: string | null } | null;
}
const CAMERA: Record<CameraTrouble | 'tracker', string> = {
  asking: 'Press Allow in the browser’s question', tracker: 'Tracking didn’t load. Try again or use a clip.', refused: 'Allow the camera in the browser', dismissed: 'Try again, then choose Allow', system: 'Switch the camera on in System Settings', insecure: 'Open this page with https',
  none: 'Connect a camera', busy: 'Close the app that uses the camera', black: 'Uncover the camera', frozen: 'Connect the camera again',
};
/** What to do now, in one line that can be read from three metres. */
export const doNow = ({ why, trouble, picture, gone }: Stuck) => (gone ? 'Your AirPod stopped. Put it in your ear for a moment' : why === 'feet' ? (picture && partsSeen(why, picture).includes('feet') ? 'One step back, you fill the picture' : 'Step back until I see your feet')
  : why === 'arms' ? "Close the screen a little, I can't see your arms"
  // Nobody is seen through a covered lens. Without a trouble the camera or the tracking is only starting.
  : trouble ? CAMERA[trouble] : why === 'nobody' ? 'Stand in front of the camera' : 'Getting ready to see you');

/** What to do now, what the camera sees, and two ways on. It goes by itself when the body is good. */
function helpLine(press: (way: 'onSample' | 'onSkip' | 'onRetryCamera' | 'onClip') => void, has: GameOptions) {
  const line = el('h2'), body = outline(), keys = new AbortController();
  const ways = ([['onSample', 'Space', 'Show me how'], ['onSkip', 'S', 'Skip this lesson']] as const).filter(([way]) => has[way]);
  const go = (way: (typeof ways)[number][0]) => { if (!keys.signal.aborted) press(way); };
  const buttons = ways.map(([way, key, text]) => { const b = button(text, way === ways[0][0] ? 'so-go' : 'sp-plain', () => go(way)); b.append(el('kbd', '', key)); return b; });
  line.setAttribute('role', 'status');
  const retry = button('Try camera again', 'so-go', () => press('onRetryCamera'));
  const clip = button('Grade a clip', 'sp-plain', () => press('onClip'));
  const view = el('div', 'sp-help', el('div', '', body.svg, line), el('div', 'sp-ways', retry, clip, ...buttons));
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
    draw(stuck: Stuck) {
      const now = doNow(stuck);
      const blocked = stuck.why === 'camera' && !!stuck.trouble;
      retry.hidden = !blocked || !has.onRetryCamera;
      clip.hidden = !has.onClip;
      if (buttons.length) buttons[0].className = retry.hidden ? 'so-go' : 'sp-plain';
      body.draw(partsSeen(stuck.why, stuck.picture));
      if (was === now) return;
      line.textContent = now;
      if (was) arrive([line]);
      was = now;
    },
    /** The last part fills in, and the line melts away. A timer ends it: in a hidden tab an animation never does. */
    leave(good: boolean, gone: () => void) {
      const wait = good ? 260 : 0, ms = 300;
      keys.abort();
      view.inert = true;
      if (good) body.draw(Object.keys(PARTS) as Part[]);
      view.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: still() ? 'none' : 'scale(.97)' }], { duration: ms, delay: wait, easing: 'ease-in', fill: 'both' });
      setTimeout(() => { view.remove(); gone(); }, wait + ms);
    },
  };
}

export type Slot = 'good' | 'retry' | 'unseen' | 'done' | 'now' | 'next';

/** What one count is: a jump, a repetition, five seconds of a hold, or a left and a right step. */
export function counts(spec: Pick<GameSpec, 'exercise'>): [string, number] {
  const kind = (spec as Partial<PathLesson['spec']>).move?.kind;
  return isJump(spec.exercise) ? ['Jump', 1] : kind === 'hold' ? ['Second', 5] : kind === 'cycle' ? ['Step', 2] : ['Rep', 1];
}

/** Everything the game screen says, with no page around it. `reps` are the ones this screen saw, `landed` is false until the replay is over. */
export function gameView(spec: GameSpec, state: GameState, reps: Rep[], landed: boolean, showing: boolean) {
  const { set, rep, fraction } = progress(spec, state), jump = isJump(spec.exercise), { last } = state;
  // A jump that was just made keeps the words, also when it was the last one of its set.
  const about = last && rep > 0 && (showing || state.phase === 'done');
  const [name, each] = counts(spec), said = feedback(spec, about ? { ...state, phase: 'playing' } : state);
  // Five still seconds are no "rep".
  const words = each > 1 && said.text === 'Nice rep!' ? { ...said, text: 'Nice!' } : said;
  const cm = jumpCm(spec.exercise, last), best = bestJump(spec.exercise, reps);
  const shown = !landed ? rep - 1 : rep, set1 = reps.slice(-rep || reps.length);
  const slots = Array.from({ length: spec.repsPerSet }, (_, i): Slot => {
    if (i >= shown) return i === shown && state.phase !== 'rest' && state.phase !== 'done' ? 'now' : 'next';
    const r = set1[i - (rep - set1.length)];
    return r ? assess(spec.rules, r).outcome : 'done';
  });
  // From four metres the player needs the instruction big, not "Get ready". The page sends it as `why`.
  const wait = !about && (state.phase === 'ready' || state.phase === 'rest'), told = state.phase === 'ready' && !!words.detail && words.detail.length <= 60;
  const shut = wait || (jump && (!rep || !landed));
  return {
    ...words, slots, fraction, set: spec.sets > 1 ? `Set ${set} of ${spec.sets}` : '',
    text: wait && told ? words.detail : words.tone === 'unseen' ? 'Counted.' : words.text,
    detail: wait && told ? '' : words.tone === 'unseen' ? 'Keep your whole body in view, and I can say how it was.'
      : about && landed && reps.length > 1 && cm !== null && cm === best ? 'Your best jump so far' : words.detail,
    number: shut ? '' : !jump ? String(rep * each) : cm === null ? (last?.flightMs ? (last.flightMs / 1000).toFixed(2) : `Jump ${rep}`) : String(Math.round(cm)),
    unit: shut ? '' : !jump ? `of ${spec.repsPerSet * each}${name === 'Second' ? ' seconds' : ''}` : cm === null ? (last?.flightMs ? 'seconds in the air' : '') : last?.seenBy === 'airpods' ? `cm, give or take ${OFF_CM}` : 'cm',
    missing: !shut && jump && cm === null,
  };
}

/** Better, same or worse than the try before, with what was measured. Never a word without a number. */
export const drillWords = ({ verdict, value }: NonNullable<GameOptions['drill']>) => (value === null ? ['Not seen', ''] : verdict ? [{ better: 'Better', same: 'Same', worse: 'Worse' }[verdict], `${Math.round(value)}°`] : [String(Math.round(value)), '°']);

/** One line of advice at a time: Astra's, when it looks or has answered, else what was measured. After the last jump nobody walks back. */
export function cueWords({ text, detail }: { text: string; detail: string }, astra: GameOptions['astra'], last = false, over = false) {
  const said = astra?.fix || (astra?.waits ? 'Got it. Walk back, I’m looking at it.' : '');
  if (!said.startsWith('Got it.')) return said ? [said] : [text, detail];
  return [over ? '' : last ? said.replace(/ Walk back[,.] ?/, ' ').trim() : said];
}

/** Advice about the last jump, Astra's or our own. "Got it" is none. */
export const adviceIn = (astra: GameOptions['astra']) => (astra?.fix && !astra.fix.startsWith('Got it.') ? astra.fix : null);

/**
 * Everything the line under the number says. `gone`: he has stepped out of the picture since the last jump. `helps`: the help card says
 * what to do. Astra needs longer than the way to the laptop, so advice stays in big until the next jump, wherever he is.
 */
export function gameWords(v: { text: string; detail: string }, astra: GameOptions['astra'], { back = false, gone = false, helps = false, last = false, left = false }) {
  const cue = adviceIn(astra), step = back ? [doNow({ why: 'feet' })] : [];
  return cue ? [cue, ...(helps ? [] : step)] : back ? step : gone ? ['Let’s go!'] : cueWords(v, astra, last, left);
}

/** A line that keeps its place: the old words fade out in 120 ms, then the new ones come. A timer ends it, also in a hidden tab. */
function line(node: HTMLElement, put: (words: string[]) => void) {
  let now = '', fade: Animation | null = null, pending: number | undefined;
  return (words: string[], quiet = false) => {
    const next = words.join('\n'), was = now;
    if (next === was) return;
    now = next;
    if (fade) {
      if (!quiet) return;
      clearTimeout(pending); fade.cancel(); fade = null;
    }
    const come = () => { put(now.split('\n')); if (now && !quiet) arrive([node]); };
    if (!was || quiet) return come();
    fade = node.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, fill: 'forwards' });
    pending = window.setTimeout(() => { come(); fade?.cancel(); fade = null; }, 120);
  };
}

function createGame() {
  const title = el('h1', 'sp-hide'), set = el('span'), saved = el('span', '', 'Saved game'), slots = el('div', 'sp-slots');
  slots.setAttribute('role', 'progressbar');
  slots.setAttribute('aria-label', 'Game progress');
  const says = el('p', 'sp-over'), number = el('strong'), unit = el('span'), value = el('div', '', number, unit), count = el('div', 'sp-number', value);
  const text = el('strong'), detail = el('span'), cue = el('p', 'sp-cue', text, ' ', detail);
  cue.setAttribute('role', 'status');
  cue.setAttribute('aria-atomic', 'true');
  const scale = el('p', 'sp-easier');
  scale.hidden = true;
  const foot = el('div', 'sp-foot', says, count, cue, scale, el('div', 'sp-row', slots, set, saved));
  const over = line(says, ([t]) => { says.textContent = t; }), counted = line(count, ([n, u = '']) => { number.textContent = n; unit.textContent = u; }), told = line(cue, ([t, d = '']) => { text.textContent = t; detail.textContent = d; });
  // Also for a player who is seen, but does not get into the position.
  const skip = button('Skip this lesson', 'sp-corner sp-top', () => opts.onSkip?.());
  const marker = el('span'), measurement = el('strong'), positive = el('p'), change = el('h2'), evidence = el('p');
  const summary = el('aside', 'sp-jump-review', marker, measurement, positive, change, evidence);
  summary.setAttribute('aria-label', 'Jump feedback');
  summary.setAttribute('aria-live', 'polite');
  summary.setAttribute('aria-atomic', 'true');
  summary.hidden = true;
  let reviewed: JumpClip | null = null;
  let described: readonly Rep[] | undefined;
  let push: ReturnType<typeof repFeedback> = null;
  const view = el('section', 'so sp-game', title, foot, skip, summary);

  let spec: GameSpec, state: GameState, reps: Rep[] = [], key: string | null = null;
  let first = true, begun = false, gone = false, left = false, phase: GameState['phase'] = 'ready', landed = true, showing = false, timer: ReturnType<typeof setTimeout>, opts: GameOptions = {}, help: ReturnType<typeof helpLine> | null = null, melting = false;
  const write = (node: HTMLElement, value: string) => { if (node.textContent !== value) node.textContent = value; };

  function melt(good: boolean) {
    melting = true;
    help?.leave(good, () => { melting = false; if (view.isConnected) draw(); });
    help = null;
  }
  function draw() {
    const v = gameView(spec, state, reps, landed, showing), { stuck } = opts, last = state.phase === 'done';
    // First the help comes or goes. Until its line is gone nothing else takes its place, so no line and no button stands here twice.
    if (stuck && !help && !melting) {
      help = helpLine((way) => { melt(false); opts[way]?.(); }, opts);
      foot.append(help.view);
      arrive([help.view]);
    } else if (!stuck && help) melt(true);
    if (stuck) help?.draw(stuck);
    const helps = !!help || melting;
    view.toggleAttribute('data-stuck', helps);
    skip.hidden = helps || last || !opts.onSkip;

    write(title, spec.title); write(set, v.set);
    // The last jump stays readable while the athlete walks back, even if the
    // camera loses their feet or the voice service has not replied yet.
    const clip = opts.lastJump?.exercise === 'broadjump' ? opts.lastJump : null;
    if (clip !== reviewed) {
      reviewed = clip;
      summary.hidden = !clip;
      if (clip) {
        const note = jumpFeedback(clip, spec.rules);
        write(marker, (clip.madeUp ? 'Practice · ' : '') + 'Jump ' + clip.rep.n);
        write(measurement, note.distance);
        positive.hidden = !note.good;
        write(positive, note.good ?? '');
        write(change, note.cue);
        write(evidence, note.why);
      }
    }
    gone ||= !!opts.back;
    over([opts.says ?? (opts.stepped && v.number && !gone ? 'Counted, with a step after the landing' : '')], !begun);
    // A real rep updates the text in this frame. Never wait for the
    // entrance animation, a voice request or a server verdict.
    if (described !== opts.attempts) {
      described = opts.attempts;
      push = described ? repFeedback(spec, described) : null;
    }
    const live = push && state.rep && state.phase === 'playing' && !helps && !opts.back ? push : null;
    const unit = live && v.unit ? v.unit + ' · ' + live.clean + ' clean' : v.unit;
    view.toggleAttribute('data-rep', !!live);
    counted(gone ? ['', ''] : opts.drill && v.number ? drillWords(opts.drill) : [v.number, unit], !!live || !begun);
    told(live ? [live.cue, live.why] : gameWords(v, opts.astra, { back: opts.back, gone, helps, last, left }), !!live || !begun || (phase === 'ready' && state.phase !== 'ready'));
    scale.hidden = !live?.easier;
    write(scale, live?.easier ?? '');
    begun = true; phase = state.phase;
    view.dataset.tone = v.tone;
    // Only the film itself is dark. The room round the athlete is white.
    view.toggleAttribute('data-film', /film|points/.test(opts.says ?? ''));
    view.toggleAttribute('data-missing', v.missing);
    view.toggleAttribute('data-back', !!opts.back);
    view.toggleAttribute('data-cue', !!adviceIn(opts.astra));
    // While the camera picture is big, the lens says what to do right under it, and this screen steps back.
    const lens = Number(document.querySelector<HTMLElement>('.lens')?.style.getPropertyValue('--big')) > 0.05;
    view.toggleAttribute('data-lens', lens);
    if (slots.children.length !== v.slots.length) slots.replaceChildren(...v.slots.map(() => el('i')));
    v.slots.forEach((is, i) => { (slots.children[i] as HTMLElement).dataset.is = is; });
    slots.setAttribute('aria-valuenow', String(Math.round(v.fraction * 100)));
  }
  function land() {
    if (landed) return;
    clearTimeout(timer);
    landed = true;
    draw();
    if (!push) drop(value);
    timer = setTimeout(() => { showing = false; draw(); }, 2500);
  }
  function update(s: GameSpec, g: GameState, o: GameOptions) {
    // Only the moment it begins counts: it can still be on when the jump itself comes.
    left ||= !!o.jumping && !opts.jumping;
    spec = s; state = g; opts = o; saved.hidden = !o.saved;
    // The state object can be used again by the engine, so a new rep is known by its times.
    const now = g.last && g.rep ? `${g.set}-${g.rep}-${g.last.end}` : null;
    if (!now && g.set === 1) reps = [];
    if (now && now !== key) {
      reps = [...reps, g.last!]; gone = left = false;
      // The words about the jump before are over, also when the new ones are the same.
      told([''], true);
      if (!first) {
        clearTimeout(timer);
        landed = false; showing = true;
        const wait = landsAfter(s.exercise, g.last!);
        // The page calls numberLands() at the end of the replay. This is only for when that never comes: a busy Mac plays it slower.
        if (wait !== null) timer = setTimeout(land, wait); else land();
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
