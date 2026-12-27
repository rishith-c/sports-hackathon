import { Vector3 } from 'three';
import { AnyWatcher, type AnyMove, type MoveName } from '../anymove';
import type { View } from '../cloud/scene';
import type { SheetKeeper } from '../sheets';
import { settle } from '../steady';
import type { PoseFrame, Side } from '../types';
import { Upright } from '../upright';
import { askName, type AnyWords } from './any-ask';
import './tokens.css';
import './any.css';

export interface AnyOptions {
  onBack(): void;
  /** Hands the movement to the one who writes the lesson paths, as a goal in words. */
  onLesson(goal: string): void;
  video?: HTMLVideoElement;
  /** The camera's last seconds, for Astra. Without it the names and numbers of our own rules stay. */
  sheets?: Pick<SheetKeeper, 'cut'> | null;
}
export interface AnyNow { /** Whether the camera has a body right now. */ sees: boolean; height: number | null; astra: boolean }

/** One movement on this page. `words` is what Astra said, once she did. */
interface Done { m: AnyMove; name: string; words: AnyWords | null; asking: boolean; frames: PoseFrame[] | null; /** Cut at once: the camera's pictures are kept for seven seconds only. */ sheets: ReturnType<SheetKeeper['cut']> | null }

/** Slower than he was, so that the eye can follow. A long one goes faster, because nobody waits that long. */
const SLOW = 0.6, LONGEST_REPLAY = 5000, HOLD_MS = 500, BLEND_MS = 260, KEEP = 8;
/** So long a kick or a jump keeps its words, while he walks back to where he began. */
const STAYS_MS = 20_000;

const ARM: MoveName[] = ['punch', 'wave'];
const big = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** The name our rules gave, in words. */
export function nameOf(name: MoveName, side: Side | null, m?: AnyMove): string {
  if (name === 'step') return 'On the move';
  if (name === 'turn') { const d = m?.measured.turn?.value.degrees ?? 0; return `${d >= 330 ? 'Full turn' : d >= 150 && d <= 210 ? 'Half turn' : 'Turn'}${side ? ` to the ${side}` : ''}`; }
  return big(name) + (side ? `, ${side} ${ARM.includes(name) ? 'arm' : 'leg'}` : '');
}

/** At most three measured values for a caption, the ones that matter for this movement first. Each says what it is based on. */
export function numbersOf(m: AnyMove): { text: string; from: string }[] {
  const d = m.measured, all: Record<string, { text: string; from: string } | null> = {
    turn: d.turn && { text: `${d.turn.value.degrees}° to the ${d.turn.value.to}`, from: d.turn.from },
    high: d.heightCm && { text: `${d.heightCm.value} cm high`, from: d.heightCm.from },
    air: d.airMs && { text: `${(d.airMs.value / 1000).toFixed(2)} s in the air`, from: d.airMs.from },
    far: d.travelCm && { text: `hips moved ${d.travelCm.value} cm`, from: d.travelCm.from },
    foot: d.highestFoot && d.highestFoot.value.level !== 'floor' ? { text: `foot at ${d.highestFoot.value.level} height`, from: d.highestFoot.from } : null,
    hand: d.highestHand && ['shoulder', 'head'].includes(d.highestHand.value.level) ? { text: `hand at ${d.highestHand.value.level} height`, from: d.highestHand.from } : null,
    footSpeed: d.fastestFoot && { text: `foot ${d.fastestFoot.value.speed} m/s`, from: d.fastestFoot.from },
    handSpeed: d.fastestHand && { text: `hand ${d.fastestHand.value.speed} m/s`, from: d.fastestHand.from },
    knee: d.deepestKnee && { text: `knee bent to ${d.deepestKnee.value}°`, from: d.deepestKnee.from },
    hands: d.handsOnFloorMs && { text: `hands on the floor for ${(d.handsOnFloorMs.value / 1000).toFixed(1)} s`, from: d.handsOnFloorMs.from },
    leg: d.oneLegMs && { text: `${(d.oneLegMs.value.ms / 1000).toFixed(1)} s on one leg`, from: d.oneLegMs.from },
  };
  const first: Record<MoveName, string[]> = {
    jump: ['high', 'air', 'turn'], turn: ['turn'], kick: ['foot', 'footSpeed', 'leg'], 'flying kick': ['foot', 'air', 'high'], 'spin kick': ['foot', 'turn', 'footSpeed'], punch: ['handSpeed', 'hand'],
    squat: ['knee'], lunge: ['knee'], 'push-up': ['hands'], step: ['far'], wave: ['hand'], 'something new': ['turn', 'foot', 'hands', 'hand', 'leg', 'far', 'knee'],
  };
  return first[m.name].flatMap((k) => all[k] ?? []).slice(0, 3);
}

/** Steps and small turns happen all the time between two movements, and nobody can name what the camera saw only half of. */
const small = (m: AnyMove) => m.name === 'step' || (!!m.lost && m.name === 'something new') || (m.name === 'turn' && (m.measured.turn?.value.degrees ?? 0) < 140);

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...inside: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); e.className = cls; e.append(...inside); return e;
}
const press = (cls: string, click: () => void, ...inside: (Node | string)[]) => { const b = el('button', cls, ...inside); b.type = 'button'; b.onclick = click; return b; };
const write = (e: Node, text: string) => { if (e.textContent !== text) e.textContent = text; };

/** "Do anything": the athlete does what the player does. After each movement come its name, what was measured, and Astra's one thing to change. */
export function anyScreen(host: HTMLElement, o: AnyOptions) {
  const watch = new AnyWatcher(), upright = new Upright();
  let now: AnyNow = { sees: false, height: null, astra: false }, done: Done[] = [], shown: Done | null = null, shownAt = -Infinity, early: string | null = null, state = '';
  let lastT = 0, lastAt = 0, gone = true;

  const name = el('h1'), by = el('p', 'any-by'), numbers = el('p', 'any-numbers'), fix = el('p', 'any-fix');
  const again = press('so-quiet', () => shown && play(shown), 'Again'), lesson = press('any-lesson', () => shown && o.onLesson(goalOf(shown)), 'Make this a lesson');
  const row = el('div', 'any-row', again, lesson), last = el('ol', 'any-last');
  name.setAttribute('role', 'status'); last.setAttribute('aria-label', 'Your last movements');
  const page = el('section', 'so any', el('div', 'any-foot', name, numbers, fix, by, row, last));
  // The bar at the top leads back too, as on Sports.
  const keys = (e: KeyboardEvent) => { if (e.key === 'Escape' && !host.hidden && !e.metaKey && !e.ctrlKey && !e.altKey && !e.defaultPrevented) { e.preventDefault(); o.onBack(); } };
  addEventListener('keydown', keys);
  host.classList.remove('somatic-screens');
  host.replaceChildren(page);
  host.hidden = false;

  const goalOf = (d: Done) => `Get better at this movement: ${d.name.toLowerCase()}`;

  // Astra looks at one movement at a time. Of those that wait, only the newest is worth her time.
  let busy = false, next: Done | null = null, stop = new AbortController();
  async function ask(d: Done) {
    if (!now.astra || !o.sheets) return;
    d.asking = true;
    d.sheets ??= o.sheets.cut(d.m.start, d.m.end).catch(() => null);
    if (busy) { if (next) { next.asking = false; next.sheets = null; } next = d; return; }
    busy = true;
    const { signal } = stop, sheets = await d.sheets;
    d.sheets = null;
    const words = sheets && !signal.aborted ? await askName(d.m, sheets, (n) => { if (signal.aborted) return; d.name = big(n); paint(); }, signal) : null;
    // Turned off, or left the page: what was on its way is not used.
    if (signal.aborted) return;
    d.asking = false;
    if (words) { d.words = words; if (words.clear) d.name = big(words.name); }
    busy = false;
    paint();
    const then = next; next = null;
    if (then) void ask(then);
  }

  /** The player said no to Astra after all. */
  function hush() {
    stop.abort(); stop = new AbortController(); busy = false; next = null;
    for (const d of done) if (d.asking) { d.asking = false; d.name = nameOf(d.m.name, d.m.side, d.m); }
  }

  function take(m: AnyMove) {
    const at = performance.now(), d: Done = { m, name: nameOf(m.name, m.side, m), words: null, asking: false, frames: null, sheets: null };
    early = null;
    // Walking back does not take the words of a jump away.
    if (small(m)) { if (shown && !small(shown.m) && at - shownAt < STAYS_MS) return; shown = d; shownAt = at; paint(); return; }
    done = [d, ...done].slice(0, KEEP);
    shown = d; shownAt = at;
    void ask(d);
    play(d);
  }

  function paint() {
    const d = early ? null : shown, words = d?.words, rules = d ? numbersOf(d.m) : [];
    write(name, early ?? d?.name ?? (state === 'part' ? 'Step back' : state === 'nobody' ? 'Step in front of the camera' : 'Do anything'));
    numbers.replaceChildren(...rules.map((n) => { const s = el('span', '', n.text); s.title = `Measured from ${n.from}`; return s; }));
    write(fix, words ? words.fix : d || early ? '' : state === 'part' ? 'I can only name what I see from head to feet.' : `Jump, turn, kick, or something of your own.${now.astra && o.sheets ? ' Astra gets a few still pictures of each movement.' : ''}`);
    write(by, !d || small(d.m) ? '' : d.asking && !words ? 'Astra is looking' : words?.clear ? (words.sure === 'sure' ? 'Named by Astra' : words.sure === 'guessing' ? 'Named by Astra, who is guessing' : 'Named by Astra, who is fairly sure') : '');
    row.hidden = !d || small(d.m);
    const old = done.filter((x) => x !== d);
    last.replaceChildren(...old.map((x) => el('li', '', press('', () => { shown = x; shownAt = performance.now(); early = null; paint(); play(x); }, x.name))));
    last.hidden = !old.length;
  }

  // The athlete: live, or once more what was just done.
  let playing: { d: Done; from: number; rate: number } | null = null, pose: PoseFrame | null = null, blend: { from: PoseFrame; at: number } | null = null;
  /** What the camera looks at: a little below his hips, so that he stands above the words also when all of them are there. */
  const LOW = 0.82, middle = new Vector3(0, LOW, 0);
  function play(d: Done) {
    d.frames ??= settle(d.m.frames).map(upright.fix);
    const long = d.m.end - d.m.start;
    if (pose) blend = { from: pose, at: performance.now() };
    playing = { d, from: performance.now(), rate: Math.max(SLOW, long / LONGEST_REPLAY) };
    paint();
  }
  function live() { if (!playing) return; playing = null; if (pose) blend = { from: pose, at: performance.now() }; }
  const mix = (a: PoseFrame, b: PoseFrame, u: number): PoseFrame => ({ t: b.t, joints: b.joints.map((v, i) => a.joints[i] + (v - a.joints[i]) * u), footHeight: a.footHeight + (b.footHeight - a.footHeight) * u });
  function replayed(at: number): PoseFrame | null {
    if (!playing?.d.frames?.length) return null;
    const { frames } = playing.d, t = frames[0].t + (at - playing.from) * playing.rate, end = frames[frames.length - 1];
    if (t > end.t + HOLD_MS) { live(); return null; }
    const i = frames.findIndex((f) => f.t > t);
    return i < 0 ? end : i === 0 ? frames[0] : mix(frames[i - 1], frames[i], (t - frames[i - 1].t) / (frames[i].t - frames[i - 1].t));
  }

  const view: View = {
    frame(dt, c) {
      const at = performance.now();
      // Nobody calls when there is no body any more, so the page has to notice it itself.
      if (!gone && at - lastAt > 300) { gone = true; heard(watch.push(null, lastT + at - lastAt)); }
      let f = replayed(at) ?? c.live;
      if (f && blend) { const u = Math.min(1, (at - blend.at) / BLEND_MS); f = mix(blend.from, f, u * u * (3 - 2 * u)); if (u === 1) blend = null; }
      if (f) { pose = f; c.pose(f); }
      const hip = (k: number) => (pose ? (pose.joints[69 + k] + pose.joints[72 + k]) / 2 : 0);
      middle.lerp(new Vector3(hip(0), LOW + Math.max(0, hip(1) - 0.92) * 0.6, 0), 1 - Math.exp(-dt * 7));
      return { at: middle, yaw: 0.6, rise: 0.06, tall: 2.45, wide: 1.8 };
    },
  };

  function heard(moves: AnyMove[]) {
    moves.forEach(take);
    const e = watch.early && !['step', 'turn', 'something new'].includes(watch.early.name) ? nameOf(watch.early.name, watch.early.side) : null;
    if (e && e !== early) { early = e; live(); paint(); }
    if (watch.state !== state) { state = watch.state; paint(); }
  }

  paint();
  return {
    view,
    /** Every steady frame of the live body, as it came from the tracker. */
    frame(f: PoseFrame) {
      watch.heightCm = now.height;
      lastT = f.t; lastAt = performance.now(); gone = false;
      upright.see(f);
      heard(watch.push(f));
    },
    draw(n: AnyNow) { if (now.astra && !n.astra) hush(); now = n; if (!page.isConnected) host.replaceChildren(page); paint(); },
    leave() { stop.abort(); watch.reset(); removeEventListener('keydown', keys); },
  };
}
