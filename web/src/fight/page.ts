import type { Avatar } from '../cloud/avatar';
import type { View } from '../cloud/scene';
import type { AirSample } from '../head';
import { finishGraded, type Earned, type Progress, starsFor } from '../learn';
import type { PoseFrame } from '../types';
import { arrive, count as roll, still } from '../ui/motion';
import { LEVELS } from './bot';
import { FightInput } from './input';
import { MadeUpFist } from './madeup';
import { dice, Fight, LIVES } from './rules';
import type { FightEvent, FightStage, FightState, Fighter, Hit } from './types';
import '../ui/tokens.css';
import './fight.css';

type Blow = 'light' | 'solid' | 'big' | 'block' | 'special';
/** The recorded sounds this page uses. A fall has none: there is no real recording of one. */
export interface FightSound {
  countdown(onTick?: (n: 3 | 2 | 1 | 0) => void): Promise<boolean>;
  punch(how: Blow): void;
  moment(at: 'end'): void;
  unlock(): void; lessonDone(): void; stop(): void;
}
export type FightView = View & FightStage & { wear?(a: Avatar): void };
export interface FightOptions {
  /** A made-up player fights, and the page says so. */
  practice: boolean;
  sound: FightSound;
  progress(): Progress;
  /** Takes the new progress into the app and saves it. */
  keep(p: Progress): void;
  /** 'moving' while an AirPod sends. */
  air(): string;
  /** 'live' while the camera is on. */
  camera(): string;
  onBack(): void;
  /** Loads the 3D part, and puts it on the stage. Without it the page is only words. */
  stage?: { warm(views: View[]): Promise<void>; show(v: View | null): void };
  avatar?: Avatar;
  load?(): Promise<FightView>;
}

const idOf = (level: number) => `fight-${level + 1}`;
/** Three stars are only for a win. */
const beaten = (p: Progress, level: number) => starsFor(p, idOf(level)) === 3;
/** What a fight is worth: a win everything, a lost one a part for each life the bot lost. */
export const worth = (won: boolean, knockouts: number) => (won ? 100 : 25 + 20 * Math.min(2, knockouts));

/** Writes a fight into the progress. Only punches that a sensor measured earn something. */
export function finishFight(p: Progress, level: number, won: boolean, knockouts: number, punches: number, now: Date): { progress: Progress; earned: Earned } {
  return finishGraded(p, { id: idOf(level), xp: 20 + 5 * level, optional: true }, [{ won: worth(won, knockouts), seen: punches > 0 ? 100 : 0 }], 1, now, null);
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...inside: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); e.className = cls; e.append(...inside); return e;
}
const press = (cls: string, text: string, click: () => void) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = click; return b; };
const write = (e: Node, text: string) => { if (e.textContent !== text) e.textContent = text; };

/** One corner at the bottom: the name, the percent, the lives, and for you the bar of the big punch. */
function corner(cls: string) {
  const name = el('p', 'fi-name'), percent = el('p', 'fi-percent'), lives = el('p', 'fi-lives', ...Array.from({ length: LIVES }, () => el('i'))), fill = el('i'), bar = el('div', 'fi-bar', fill);
  lives.setAttribute('role', 'img');
  let was = 0;
  return {
    node: el('div', `fi-side ${cls}`, name, percent, el('div', 'fi-under', lives, bar)),
    draw(who: string, f: Fighter) {
      write(name, who); write(percent, `${f.percent}%`);
      if (f.percent > was && !still()) percent.animate([{ transform: `scale(${1.12 + Math.min(0.3, (f.percent - was) / 40)})` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2, .8, .2, 1)' });
      was = f.percent;
      [...lives.children].forEach((l, i) => l.toggleAttribute('data-gone', i >= f.lives));
      lives.ariaLabel = `${f.lives} of ${LIVES} lives`;
      fill.style.transform = `scaleX(${f.bar.toFixed(3)})`; bar.toggleAttribute('data-full', f.bar >= 1);
    },
  };
}

/** The game: choose an opponent, three, two, one, fight, and the numbers of your real punches. */
export function fightScreen(host: HTMLElement, o: FightOptions) {
  const input = new FightInput(), first = LEVELS.findIndex((_, i) => !beaten(o.progress(), i));
  let level = o.practice ? 1 : first < 0 ? LEVELS.length - 1 : first, fight: Fight | null = null, place: 'choose' | 'fight' | 'result' = 'choose', seed = Math.floor(Math.random() * 2 ** 31), left = false;
  let live: { f: PoseFrame; at: number } | null = null, view: FightView | null = null, fist: MadeUpFist | null = null, last = performance.now(), frame = 0, hands = '';

  const title = el('h1'), says = el('p', 'fi-says'), levels = el('div', 'fi-levels'), numbers = el('dl', 'fi-numbers'), row = el('div', 'fi-row');
  const caption = el('div', 'fi-foot', levels, title, says, numbers, row), big = el('p', 'fi-count'), time = el('p', 'fi-time'), madeUp = el('p', 'fi-madeup', 'A made-up player');
  const you = corner('fi-you'), bot = corner('fi-bot'), hud = el('div', 'fi-hud', you.node, bot.node);
  const back = press('fi-back', 'Back', () => (place === 'choose' ? o.onBack() : choose()));
  const page = el('section', 'so fight', hud, caption, big, time, back, madeUp);
  page.setAttribute('aria-label', 'Fight the bot'); title.setAttribute('role', 'status'); big.ariaHidden = 'true'; madeUp.hidden = !o.practice;
  const buttons = LEVELS.map((l, i) => { const b = press('', l.name, () => { level = i; paint(); }); levels.append(b); return b; });
  host.classList.remove('somatic-screens'); host.replaceChildren(page); host.hidden = false;

  const next = () => { level = Math.min(LEVELS.length - 1, level + 1); start(); };
  /** What the page knows about the hands, in words. */
  function sensor(): string {
    if (o.practice) return 'A made-up player shows you how it goes.';
    const air = o.air() === 'moving', eye = !!live && performance.now() - live.at < 700;
    if (air && eye) return 'I feel your AirPod and I see you. Fists up.';
    if (air) return 'I feel your AirPod. Hold it in your fist, up by your chin.';
    if (eye) return 'I see you. Sitting is fine, your arms are enough.';
    return 'Put one AirPod in your fist, or stand in front of the camera.';
  }

  function show(to: typeof place) {
    place = to; page.dataset.at = to;
    levels.hidden = to !== 'choose'; numbers.hidden = to !== 'result'; row.hidden = to === 'fight'; hud.hidden = to !== 'fight'; time.hidden = to !== 'fight'; big.textContent = '';
    write(back, to === 'choose' ? 'Back' : to === 'fight' ? 'Stop' : 'Opponents');
  }
  function choose() {
    fight = null; input.counts = false; o.sound.stop();
    show('choose');
    const go = press('so-go', 'Fight', start);
    row.replaceChildren(go); paint(); go.focus({ preventScroll: true });
    // Before the first count the two already stand there.
    fight = new Fight(level, seed);
  }
  function paint() {
    buttons.forEach((b, i) => { b.setAttribute('aria-pressed', String(i === level)); b.toggleAttribute('data-beaten', beaten(o.progress(), i)); b.title = beaten(o.progress(), i) ? 'You have beaten this one' : ''; });
    write(title, LEVELS[level].about); write(says, hands = sensor());
  }

  function start() {
    const f = fight = new Fight(level, ++seed);
    input.begin(f);
    fist = o.practice ? new MadeUpFist(f, dice(seed)) : null;
    // Space and Enter must not press a button again in the middle of a fight.
    (document.activeElement as HTMLElement | null)?.blur?.();
    show('fight'); write(title, ''); write(says, o.air() === 'moving' || o.practice ? 'Punch. Hold your fist still to guard.' : live && performance.now() - live.at < 700 ? 'Punch. Hands by your face to guard, lean to dodge.' : 'J, K, L punch, Space guards, arrows walk and dodge.');
    f.count();
    void o.sound.countdown((n) => { if (fight === f && n) beat(String(n)); });
  }
  /** Three, two, one. */
  function beat(text: string) {
    write(big, text);
    if (!still()) big.animate([{ transform: 'scale(1.35)', opacity: 0 }, { transform: 'none', opacity: 1, offset: 0.25 }, { transform: 'none', opacity: 1, offset: 0.8 }, { transform: 'scale(.94)', opacity: 0 }], { duration: 950, easing: 'cubic-bezier(.2, .8, .2, 1)', fill: 'forwards' });
  }

  // One caption, for as long as it matters.
  let said = { until: 0, rank: 0 };
  function tell(text: string, ms: number, rank = 1) {
    const now = performance.now();
    if (now < said.until && rank < said.rank) return;
    said = { until: now + ms, rank };
    if (title.textContent === text) return;
    write(title, text);
    if (text && !still()) title.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 160, easing: 'cubic-bezier(.2, .8, .2, 1)' });
  }

  const blow = (h: Hit): Blow => (h.blocked ? 'block' : h.special ? 'special' : h.size === 'weak' ? 'light' : h.size);
  function happens(e: FightEvent, s: FightState) {
    const { sound } = o;
    if (e.k === 'hit') {
      const { hit } = e;
      sound.punch(blow(hit));
      if (hit.by === 'you') tell(hit.special ? 'The big one' : hit.combo > 1 ? `${hit.combo} in a row` : hit.blocked ? 'He blocked it' : hit.size === 'big' ? 'Hard punch' : hit.size === 'solid' ? 'Good hit' : 'Faster hits harder', 800, hit.special ? 5 : 2);
      else tell(hit.blocked ? (hit.damage ? 'Guard held' : 'Well blocked') : '', 700, 3);
    } else if (e.k === 'windup' && s.level < 2) tell('Guard now', 700, 4);
    else if (e.k === 'dodged') { if (e.who === 'you') tell('Dodged. Now hit him', 900, 4); }
    else if (e.k === 'full') { if (e.who === 'you') { sound.unlock(); tell('Full power. Now a fast one', 1600, 4); } }
    else if (e.k === 'gone') tell(e.who === 'bot' ? 'Off he goes' : 'One life gone', 1300, 6);
    else if (e.k === 'go') { input.counts = true; tell('Fight', 700, 1); }
    else if (e.k === 'end') { input.counts = false; const f = fight; setTimeout(() => { if (fight === f && !left) finish(); }, 1500); }
  }

  function finish() {
    const f = fight!, won = f.winner === 'you', { punches, fastest, by } = input.measured, name = LEVELS[level].name;
    show('result');
    write(title, won ? `You beat ${name}` : f.winner ? `${name} wins this one` : 'Nobody wins this one');
    const count = (label: string, n: number | null, unit: string, why = '') => {
      const dd = el('dd', '', n === null ? 'Not measured' : ''), dt = el('dt', '', label), box = el('div', n === null ? 'fi-none' : '', dd, dt);
      box.title = why;
      return { box, run: () => { if (n !== null) roll(dd, 0, n, (v) => `${v}${unit}`); } };
    };
    const all = [count('punches', punches || null, ''), count('fastest hand, turn in a second', fastest === null ? null : Math.round(fastest / 10) * 10, '°', by === 'camera' ? 'From the camera, which reads a quick hand too low' : 'How fast your forearm turned. Not a force.'), count('longest combo', f.tally.longest, '')];
    numbers.replaceChildren(...all.map((a) => a.box));
    all.forEach((a) => a.run());
    let line: string;
    if (o.practice) line = 'These are the numbers of a made-up player. They win nothing.';
    else if (!punches) line = 'With the keys nothing is measured, so there is no XP.';
    else {
      const { progress, earned } = finishFight(o.progress(), level, won, f.tally.knockouts, punches, new Date());
      o.keep(progress);
      line = earned.xp ? `${earned.xp} XP${earned.streakGrew ? `, day ${earned.streak} of your streak` : ''}` : 'No new XP: you already had it for this opponent.';
    }
    write(says, line);
    if (won) o.sound.lessonDone(); else o.sound.moment('end');
    const more = won && level < LEVELS.length - 1, main = press('so-go', more ? 'Next opponent' : 'Again', more ? next : start);
    row.replaceChildren(...(more ? [press('so-quiet', 'Again', start)] : []), main);
    main.focus({ preventScroll: true });
    arrive([title, numbers, says, row]);
  }

  function step(now: number) {
    frame = requestAnimationFrame(step);
    const ms = now - last; last = now;
    const f = fight; if (!f) return;
    fist?.step(performance.now(), input);
    input.tick(now);
    f.advance(ms);
    const s = f.picture();
    view?.take(s, live && now - live.at < 500 ? live.f : null);
    if (place === 'choose') { if (hands !== sensor()) write(says, hands = sensor()); return; }
    if (place !== 'fight') return;
    s.events.forEach((e) => happens(e, s));
    you.draw(o.practice ? 'Made-up player' : 'You', s.you); bot.draw(LEVELS[s.level].name, s.bot);
    write(time, s.phase === 'fight' ? String(Math.ceil(s.left)) : '');
    if (now > said.until && title.textContent && s.phase === 'fight') write(title, '');
    // The help goes when it was read, or used.
    if (s.phase === 'fight' && s.phaseT > 6000) write(says, '');
  }

  const typing = (e: KeyboardEvent) => e.metaKey || e.ctrlKey || e.altKey || host.hidden;
  const down = (e: KeyboardEvent) => {
    if (typing(e)) return;
    // Before the page's own keys: Escape goes one step back, not out of everything.
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); back.click(); return; }
    if (place === 'fight') { if (!o.practice && input.key(e.code, !e.repeat || e.code.startsWith('Arrow'))) { e.preventDefault(); e.stopImmediatePropagation(); } return; }
    if (place === 'choose' && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) { e.preventDefault(); level = Math.max(0, Math.min(LEVELS.length - 1, level + (e.code === 'ArrowRight' ? 1 : -1))); paint(); }
  };
  const release = (e: KeyboardEvent) => { if (place === 'fight' && !o.practice && input.key(e.code, false)) { e.preventDefault(); e.stopImmediatePropagation(); } };
  addEventListener('keydown', down, true); addEventListener('keyup', release, true);

  choose();
  frame = requestAnimationFrame(step);
  void o.load?.().then(async (v) => {
    if (left) return;
    if (o.avatar) v.wear?.(o.avatar);
    await o.stage?.warm([v]);
    if (left) return;
    view = v; o.stage?.show(v);
  }).catch((e) => console.error('The fight has no 3D picture', e));

  return {
    /** The 3D part, once it is loaded. */
    get view(): View | null { return view; },
    /** Every reading of the AirPod. */
    air(s: AirSample) { if (!o.practice) input.airpod(s); },
    /** Every steady frame of the player's body. */
    body(f: PoseFrame) { if (o.practice) return; live = { f, at: performance.now() }; input.body(f); },
    leave() {
      left = true; cancelAnimationFrame(frame); fight = null; o.sound.stop();
      removeEventListener('keydown', down, true); removeEventListener('keyup', release, true);
      page.remove();
    },
    /** For the checks. */
    get now() { return { place, level, fight, measured: input.measured, input }; },
  };
}
