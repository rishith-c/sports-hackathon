import type { Avatar } from '../cloud/avatar';
import type { View } from '../cloud/scene';
import type { AirSample } from '../head';
import type { Progress } from '../learn';
import type { PoseFrame } from '../types';
import { arrive, count as roll, still } from '../ui/motion';
import { LEVELS } from './bot';
import { FightInput } from './input';
import { MadeUpFist } from './madeup';
import { beaten, finishFight } from './page-xp';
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
  /** The camera's phase: 'live' while it gives a picture, 'blocked' or 'none' when it cannot. */
  camera(): string;
  onCamera?(): void;
  onBack(): void;
  /** The 3D world, once it is loaded. Without it the page is only words and numbers. */
  stage?: Promise<{ warm(views: View[]): Promise<void>; show(v: View | null): void }>;
  avatar?: Avatar;
  /** Only for the lab: another picture of the fight. */
  load?(): Promise<FightView>;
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
  let was = 0, left = -1, full = -1;
  return {
    node: el('div', `fi-side ${cls}`, name, percent, el('div', 'fi-under', lives, bar)),
    draw(who: string, f: Fighter) {
      write(name, who); write(percent, `${f.percent}%`);
      if (f.percent > was && !still()) percent.animate([{ transform: `scale(${1.12 + Math.min(0.3, (f.percent - was) / 40)})` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2, .8, .2, 1)' });
      was = f.percent;
      if (f.lives !== left) { left = f.lives; [...lives.children].forEach((l, i) => l.toggleAttribute('data-gone', i >= left)); lives.ariaLabel = `${left} of ${LIVES} lives`; }
      if (f.bar !== full) { full = f.bar; fill.style.transform = `scaleX(${full.toFixed(3)})`; bar.toggleAttribute('data-full', full >= 1); }
    },
  };
}

/** Draw the real fight state while the 3D models load, or if WebGL is unavailable. */
function outline(who: string) {
  const fighter = el('div', 'fi-outline ' + who, el('i'), el('i'), el('i'), el('i'), el('i'));
  function draw(f: Fighter) {
    fighter.hidden = f.act === 'gone';
    fighter.dataset.act = f.act;
    fighter.style.left = `${50 + 14 * f.x}%`;
    fighter.style.bottom = `${Math.max(-90, f.y * 41)}%`;
    fighter.style.transform = `scaleX(${f.facing}) rotate(${f.act === 'hurt' ? -24 : f.act === 'dodge' ? -34 : f.act === 'windup' ? -12 : f.act === 'punch' ? 9 : 0}deg)`;
  }
  return { fighter, draw };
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
  const hero = outline('fi-player'), opponent = outline('fi-rival');
  const ring = el('div', 'fi-ring', hero.fighter, opponent.fighter);
  ring.ariaHidden = 'true';
  const camera = press('so-quiet', 'Enable camera', () => o.onCamera?.());
  const page = el('section', 'so fight', ring, hud, caption, big, time, back, madeUp);
  page.setAttribute('aria-label', 'Fight the bot'); title.setAttribute('role', 'status'); big.ariaHidden = 'true'; madeUp.hidden = !o.practice;
  const buttons = LEVELS.map((l, i) => { const b = press('', l.name, () => { level = i; paint(); }); levels.append(b); return b; });
  host.classList.remove('somatic-screens'); host.replaceChildren(page); host.hidden = false;

  const next = () => { level = Math.min(LEVELS.length - 1, level + 1); start(); };
  /** What the page knows about the hands, in words. */
  function sensor(): string {
    if (o.practice) return 'A made-up player shows you how it goes.';
    const status = o.air(), air = status === 'moving', eye = !!live && performance.now() - live.at < 700;
    if (air && eye) return 'I feel your AirPod and I see you. Fists up.';
    if (air) return 'I feel your AirPod. Hold it in your fist, up by your chin.';
    if (eye) return 'I see you. Sitting is fine, your arms are enough.';
    if (status === 'paused') return 'Your AirPod sends nothing. Turn off Automatic Ear Detection in System Settings, or use the camera.';
    const eyes = o.camera();
    if (eyes === 'live') return 'I see nobody yet. Step in front of the camera, or put one AirPod in your fist.';
    if (eyes === 'blocked' || eyes === 'none' || eyes === 'lost') return 'No picture from the camera. Put one AirPod in your fist, or punch with J, K and L.';
    return 'Put one AirPod in your fist, or stand in front of the camera. The keys J, K and L punch too.';
  }

  function show(to: typeof place) {
    place = to; page.dataset.at = to;
    levels.hidden = to !== 'choose'; numbers.hidden = to !== 'result'; row.hidden = to === 'fight'; hud.hidden = to !== 'fight'; time.hidden = to !== 'fight'; big.textContent = '';
    // At the end Back stands next to Fight again.
    back.hidden = to === 'result'; write(back, to === 'fight' ? 'Stop' : 'Back');
  }
  function choose() {
    fight = null; input.counts = false; o.sound.stop();
    show('choose');
    const go = press('so-go', 'Fight', start);
    row.replaceChildren(go, camera); paint(); go.focus({ preventScroll: true });
  }
  function paint() {
    buttons.forEach((b, i) => { b.setAttribute('aria-pressed', String(i === level)); b.toggleAttribute('data-beaten', beaten(o.progress(), i)); b.title = beaten(o.progress(), i) ? 'You have beaten this one' : ''; });
    camera.hidden = !o.onCamera || o.practice || o.camera() === 'live';
    write(title, LEVELS[level].about); write(says, hands = sensor());
    // The two already stand there, and the one who was chosen is the one who is seen.
    fight = new Fight(level, seed);
  }

  function start() {
    said = { until: 0, rank: 0 };
    const f = fight = new Fight(level, ++seed);
    input.begin(f);
    fist = o.practice ? new MadeUpFist(f, dice(seed)) : null;
    // Space and Enter must not press a button again in the middle of a fight.
    (document.activeElement as HTMLElement | null)?.blur?.();
    show('fight'); write(title, ''); write(says, o.air() === 'moving' || o.practice ? 'Fists up. Punch to hit, hold still to guard.' : live && performance.now() - live.at < 700 ? 'Punch to hit. Hands by your face to guard, lean to dodge.' : 'J, K, L punch, Space guards, arrows walk and dodge.');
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
      if (hit.by === 'you') tell(hit.blocked ? 'Blocked' : hit.special ? 'The big one' : hit.combo > 1 ? `${hit.combo} in a row` : hit.size === 'big' ? 'Hard punch' : hit.size === 'solid' ? 'Good hit' : 'Faster hits harder', 800, hit.special ? 5 : 2);
      else tell(hit.blocked ? (hit.damage ? 'Guard held' : 'Well blocked') : 'Hands up', 550, 4);
    } else if (e.k === 'windup' && s.level < 2) tell('Guard now', 700, 4);
    else if (e.k === 'dodged') { if (e.who === 'you') tell('Dodged. Now hit him', 900, 4); }
    else if (e.k === 'full') { if (e.who === 'you') { sound.unlock(); tell('Full power. Now a fast one', 1600, 4); } }
    else if (e.k === 'gone') tell(e.who === 'bot' ? 'Over the edge' : 'One life gone', 1300, 6);
    else if (e.k === 'go') { input.counts = true; write(big, ''); tell('Fight', 700, 1); }
    else if (e.k === 'end') { input.counts = false; const f = fight; setTimeout(() => { if (fight === f && !left) finish(); }, 1500); }
  }

  function finish() {
    const f = fight!, won = f.winner === 'you', { punches, fastest, by, keys } = input.measured, name = LEVELS[level].name;
    show('result');
    write(title, won ? `You beat ${name}` : f.winner ? `${name} wins this one` : 'Nobody wins this one');
    const count = (label: string, n: number | null, why = '') => {
      const dd = el('dd', '', n === null ? 'Not measured' : ''), dt = el('dt', '', label), box = el('div', n === null ? 'fi-none' : '', dd, dt);
      box.title = why;
      return { box, run: () => { if (n !== null) roll(dd, 0, n); } };
    };
    const all = [count('punches', punches || null), count('degrees a second, your fastest hand', fastest === null ? null : Math.round(fastest / 10) * 10, by === 'camera' ? 'From the camera, which reads a quick hand too low' : 'How fast your forearm turned. Not a force.'), count('longest combo', f.tally.longest)];
    numbers.replaceChildren(...all.map((a) => a.box));
    all.forEach((a) => a.run());
    let line: string;
    if (o.practice) line = 'These are the numbers of a made-up player. They win nothing.';
    else if (keys > punches) line = 'With the keys nothing is measured, so there is no XP.';
    else if (!punches) line = 'No punch was felt or seen, so there is no XP.';
    else {
      const { progress, earned } = finishFight(o.progress(), level, won, f.tally.knockouts, punches, new Date());
      o.keep(progress);
      line = earned.xp ? `${earned.xp} XP${earned.streakGrew ? `, day ${earned.streak} of your streak` : ''}` : 'No new XP: you already had it for this opponent.';
    }
    write(says, line);
    if (won) o.sound.lessonDone(); else o.sound.moment('end');
    const more = won && level < LEVELS.length - 1, main = press('so-go', more ? 'Next opponent' : 'Fight again', more ? next : start);
    row.replaceChildren(press('so-quiet', 'Back', choose), ...(more ? [press('so-quiet', 'Fight again', start)] : []), main);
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
    if (!view) { hero.draw(s.you); opponent.draw(s.bot); }
    if (place === 'choose') { camera.hidden = !o.onCamera || o.practice || o.camera() === 'live'; if (hands !== sensor()) write(says, hands = sensor()); return; }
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
    if (place === 'fight') { if (input.owns(e.code)) { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat && !o.practice) input.key(e.code, true); } return; }
    if (place === 'choose' && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) { e.preventDefault(); level = Math.max(0, Math.min(LEVELS.length - 1, level + (e.code === 'ArrowRight' ? 1 : -1))); paint(); }
  };
  const release = (e: KeyboardEvent) => { if (place === 'fight' && !o.practice && input.key(e.code, false)) { e.preventDefault(); e.stopImmediatePropagation(); } }, away = () => input.letGo();
  addEventListener('keydown', down, true); addEventListener('keyup', release, true); addEventListener('blur', away);

  choose();
  frame = requestAnimationFrame(step);
  // The bodies are large, so they come after the page. The words and the numbers do not wait for them.
  void Promise.all([o.stage, o.load ? o.load() : o.stage && import('./stage').then((m) => m.FightView.load())]).then(async ([stage, v]) => {
    if (left || !v) return;
    if (o.avatar) v.wear?.(o.avatar);
    await stage?.warm([v]);
    if (left) return;
    stage?.show(v); view = v; ring.hidden = true;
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
      removeEventListener('keydown', down, true); removeEventListener('keyup', release, true); removeEventListener('blur', away);
      page.remove();
    },
    /** For the checks. */
    get now() { return { place, level, fight, measured: input.measured, input }; },
  };
}
