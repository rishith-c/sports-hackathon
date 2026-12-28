import type { Avatar } from '../cloud/avatar';
import type { View } from '../cloud/scene';
import type { AirSample } from '../head';
import type { Progress } from '../learn';
import type { PoseFrame } from '../types';
import { arrive, count as roll, still } from '../ui/motion';
import { LEVELS } from './bot';
import { ROUND_TARGET, ShadowRound } from './training';
import { FightInput } from './input';
import { duelKey } from './duel';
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
  onFriends?(two: boolean, leaving?: boolean): void;
  friends?: boolean;
  preview?: HTMLVideoElement;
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

// A rematch or Back → Boxing reuses the same rig and GPU resources.
let loadedRing: Promise<FightView> | undefined;
const prepared = new WeakSet<FightView>();
function getRing() {
  return loadedRing ??= import('./stage').then(m => m.FightView.load()).catch(e => {
    loadedRing = undefined;
    throw e;
  });
}

/** The game: choose an opponent, three, two, one, fight, and the numbers of your real punches. */
export function fightScreen(host: HTMLElement, o: FightOptions) {
  const input = new FightInput(), second = new FightInput(), first = LEVELS.findIndex((_, i) => !beaten(o.progress(), i));
  let level = o.practice ? 1 : first < 0 ? LEVELS.length - 1 : first, fight: Fight | null = null, place: 'choose' | 'fight' | 'train' | 'result' = 'choose', seed = Math.floor(Math.random() * 2 ** 31), left = false;
  let training: ShadowRound | null = null;
  let friends = !!o.friends && !o.practice;
  let rival: { f: PoseFrame; at: number } | null = null;
  let live: { f: PoseFrame; at: number } | null = null, view: FightView | null = null, fist: MadeUpFist | null = null, last = performance.now(), frame = 0, hands = '';

  const title = el('h1'), says = el('p', 'fi-says'), levels = el('div', 'fi-levels'), numbers = el('dl', 'fi-numbers'), row = el('div', 'fi-row');
  const pads = el('div', 'fi-pads', el('span', '', 'P1  ·  A S D punch   W guard   E dodge'), el('span', '', 'P2  ·  J K L punch   I guard   O dodge'));
  const caption = el('div', 'fi-foot', levels, title, says, numbers, pads, row), big = el('p', 'fi-count'), time = el('p', 'fi-time'), madeUp = el('p', 'fi-madeup', 'A made-up player');
  const you = corner('fi-you'), bot = corner('fi-bot'), hud = el('div', 'fi-hud', you.node, bot.node);
  const back = press('fi-back', 'Back', () => (place === 'choose' ? o.onBack() : choose()));
  const hero = outline('fi-player'), opponent = outline('fi-rival');
  const ring = el('div', 'fi-ring', hero.fighter, opponent.fighter);
  ring.ariaHidden = 'true';
  const camera = press('so-quiet', 'Enable camera', () => o.onCamera?.());
  const train = press('so-quiet', 'Train with camera', startTraining);
  const repeat = press('so-go', 'Another round', startTraining);
  const lesson = el('p','fi-lesson');
  const solo = press('', 'Vs computer', () => switchMode(false)), pair = press('', 'Fight a friend', () => switchMode(true));
  const mode = el('div', 'fi-mode', solo, pair);
  mode.setAttribute('aria-label', 'Choose opponent');
  const screen = el('canvas'), mirror = el('div', 'fi-mirror', screen);
  screen.width = 304; screen.height = 171;
  const a = el('span'), b = el('span'); mirror.append(a, b); mirror.hidden = true;
  const page = el('section', 'so fight', ring, hud, caption, big, time, back, madeUp, mode, mirror, lesson);
  page.setAttribute('aria-label', 'Fight the bot'); title.setAttribute('role', 'status'); big.ariaHidden = 'true'; madeUp.hidden = !o.practice;
  const buttons = LEVELS.map((l, i) => { const b = press('', l.name, () => { level = i; paint(); }); levels.append(b); return b; });
  host.classList.remove('somatic-screens'); host.replaceChildren(page); host.hidden = false;

  if (friends) o.onFriends?.(true);
  function switchMode(two: boolean) {
    if (two === friends || place !== 'choose') return;
    friends = two;
    live = rival = null; input.body(null); second.body(null);
    o.onFriends?.(two);
    paint();
  }

  let lastPreview = -Infinity;
  function preview(now: number) {
    const film = o.preview;
    mirror.hidden = !film || o.camera() !== 'live' || place === 'result';
    if (mirror.hidden || !film || !film.videoWidth || !film.videoHeight || now - lastPreview < 80) return;
    lastPreview = now;
    const h = Math.round(screen.width * film.videoHeight / film.videoWidth);
    if (screen.height !== h) screen.height = h;
    if (film.readyState >= 2) screen.getContext('2d')?.drawImage(film, 0, 0, screen.width, h);
    const label = (who: string, pad: FightInput) => who + (pad.tracking.guarding ? ' · Guard' : pad.tracking.ready ? ' · Ready' : pad.tracking.seen ? ' · Hands up' : ' · Waiting');
    write(a, label(friends ? 'P1' : 'You', input)); b.hidden = !friends;
    if (friends) write(b, label('P2', second));
  }
  const next = () => { level = Math.min(LEVELS.length - 1, level + 1); start(); };
  /** What the page knows about the hands, in words. */
  function sensor(): string {
    if (o.practice) return 'A made-up player shows you how it goes.';
    if (friends) {
      if (o.camera() === 'live') {
        if (!input.tracking.seen || !second.tracking.seen) return 'One person on each side of the preview. Face the screen, well apart.';
        if (!input.tracking.ready || !second.tracking.ready) return 'Both raise your hands to your cheeks. Punch toward the screen.';
        return 'Both ready. Stay on your side and shadowbox toward the screen.';
      }
      if (o.camera() === 'starting') return 'Starting the camera for both players…';
      if (['lost', 'blocked', 'none'].includes(o.camera())) return 'Camera unavailable. Try again or share the keyboard.';
      return 'Share a keyboard or use one camera. Stand apart and face the screen.';
    }
    const status = o.air(), air = status === 'moving', eye = !!live && performance.now() - live.at < 700;
    if (air && eye) return 'I feel your AirPod and I see you. Fists up.';
    if (air) return 'I feel your AirPod. Hold it in your fist, up by your chin.';
    if (eye) return input.tracking.ready ? 'Ready. Punch toward the screen, guard at your cheeks and lean to dodge.' : 'I see you. Sitting is fine. ' + input.tracking.hint;
    if (status === 'paused') return 'Your AirPod sends nothing. Turn off Automatic Ear Detection in System Settings, or use the camera.';
    const eyes = o.camera();
    if (eyes === 'live') return 'I see nobody yet. Step in front of the camera, or put one AirPod in your fist.';
    if (eyes === 'blocked' || eyes === 'none' || eyes === 'lost') return 'No picture from the camera. Put one AirPod in your fist, or punch with J, K and L.';
    if (eyes === 'starting') return 'Starting the camera…';
    return 'Enable the camera to shadowbox, or use J, K and L to punch.';
  }

  function show(to: typeof place) {
    place = to; page.dataset.at = to;
    lesson.hidden = to !== 'train';
    mode.hidden = to !== 'choose' || o.practice;
    pads.hidden = !friends || to !== 'choose';
    levels.hidden = friends || to !== 'choose'; numbers.hidden = to !== 'result'; row.hidden = to === 'fight'; hud.hidden = to !== 'fight'; time.hidden = to !== 'fight'; big.textContent = '';
    // At the end Back stands next to Fight again.
    back.hidden = to === 'result'; write(back, to === 'fight' || to === 'train' ? 'Stop' : 'Back');
  }
  function choose() {
    training = null; fist = null;
    fight = null; input.counts = second.counts = false; input.letGo(); second.letGo(); o.sound.stop();
    show('choose');
    const go = press('so-go', 'Fight', start);
    row.replaceChildren(go, train, camera); paint(); go.focus({ preventScroll: true });
  }
  function paint() {
    solo.setAttribute('aria-pressed', String(!friends)); pair.setAttribute('aria-pressed', String(friends));
    page.dataset.mode = friends ? 'duel' : 'bot';
    page.setAttribute('aria-label', friends ? 'Fight a friend' : 'Fight the bot');
    levels.hidden = friends; pads.hidden = !friends;
    train.hidden = o.practice || friends || !o.onCamera;
    buttons.forEach((b, i) => { b.setAttribute('aria-pressed', String(i === level)); b.toggleAttribute('data-beaten', beaten(o.progress(), i)); b.title = beaten(o.progress(), i) ? 'You have beaten this one' : ''; });
    camera.hidden = !o.onCamera || o.practice || o.camera() === 'live';
    write(title, friends ? 'Two players, one ring' : LEVELS[level].about); write(says, hands = sensor());
    // The two already stand there, and the one who was chosen is the one who is seen.
    fight = new Fight(level, seed, friends);
  }

  function startTraining() {
    if (friends || o.practice || !o.onCamera) return;
    // Keep the real fighter in a ready stance. The arm rig follows the player
    // continuously, with no opponent, damage, keyboard points or saved XP.
    const f = fight = new Fight(level, ++seed);
    f.you.x = 0;
    f.bot.act = 'gone';
    fist = null;
    training = new ShadowRound();
    input.body(null);
    input.begin(f);
    input.counts = true;
    live = null;
    show('train');
    page.setAttribute('aria-label', 'Camera boxing training');
    write(title, 'Shadowboxing');
    write(says, 'Face the screen with room to punch.');
    row.replaceChildren(camera, repeat);
    repeat.hidden = true;
    write(lesson, '0 / ' + ROUND_TARGET + ' punches');
    // Permission must be requested within the player's click.
    o.onCamera();
  }

  function updateTraining(now: number) {
    if (!training) return;
    const phase = o.camera(), visible = phase === 'live' && !!live && now - live.at < 400;
    if (!visible && input.tracking.seen) input.body(null);
    training.update(now, input.measured.punches, input.tracking);
    const { punches, returns, complete } = training;
    input.counts = !complete && phase === 'live';
    const failed = ['blocked', 'lost', 'none'].includes(phase);
    camera.hidden = complete || phase === 'live' || phase === 'starting';
    camera.disabled = false;
    write(camera, failed ? 'Retry camera' : 'Enable camera');
    repeat.hidden = !complete;
    write(lesson, punches + ' / ' + ROUND_TARGET + ' punches · ' + returns + ' back to guard');
    write(title, complete ? 'Round complete' : failed ? 'Camera unavailable' : 'Shadowboxing');
    write(says, complete ? training.cue(input.tracking)
      : failed ? 'Allow camera access, then try again.'
      : phase !== 'live' ? 'Opening camera…'
      : !visible ? 'Face the screen and show your shoulders and hands.'
      : training.cue(input.tracking));
  }

  function start() {
    said = { until: 0, rank: 0 };
    const f = fight = new Fight(level, ++seed, friends);
    input.begin(f); if (friends) second.begin(f.second);
    fist = o.practice ? new MadeUpFist(f, dice(seed)) : null;
    // Space and Enter must not press a button again in the middle of a fight.
    (document.activeElement as HTMLElement | null)?.blur?.();
    show('fight'); write(title, ''); write(says, friends ? (o.camera() === 'live' ? 'Fists up. Lean to dodge.' : 'P1 · A S D / W guard      P2 · J K L / I guard') : o.air() === 'moving' || o.practice ? 'Fists up. Punch to hit, hold still to guard.' : live && performance.now() - live.at < 700 ? 'Punch to hit. Hands by your face to guard, lean to dodge.' : 'J, K, L punch, Space guards, arrows walk and dodge.');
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
      if (hit.special && !hit.blocked) tell(hit.finish ? 'Finishing blow' : 'Power shot', 1000, hit.finish ? 8 : 5);
      else if (friends) {
        const by = hit.by === 'you' ? 'P1' : 'P2', guard = hit.by === 'you' ? 'P2' : 'P1';
        tell(hit.blocked ? guard + ' blocked' : by + (hit.combo > 1 ? ' · ' + hit.combo + ' hit combo' : ' · +' + hit.damage + '%'), 750, 3);
      }
      else if (hit.by === 'you') tell(hit.blocked ? 'Blocked' : hit.special ? 'The big one' : hit.combo > 1 ? `${hit.combo} in a row` : hit.size === 'big' ? 'Hard punch' : hit.size === 'solid' ? 'Good hit' : 'Faster hits harder', 800, hit.special ? 5 : 2);
      else tell(hit.blocked ? (hit.damage ? 'Guard held' : 'Well blocked') : 'Hands up', 550, 4);
    } else if (e.k === 'windup' && s.level < 2) tell('Guard now', 700, 4);
    else if (e.k === 'dodged') { if (friends) tell((e.who === 'you' ? 'P1' : 'P2') + ' dodged', 820, 4); else if (e.who === 'you') tell('Dodged. Counter now', 900, 4); }
    else if (e.k === 'full') { if (friends || e.who === 'you') { sound.unlock(); tell((friends ? (e.who === 'you' ? 'P1' : 'P2') + ' · ' : '') + 'Power ready. Strike fast', 1300, 4); } }
    else if (e.k === 'gone') tell(friends ? (e.who === 'bot' ? 'P1' : 'P2') + ' · Ring out' : e.who === 'bot' ? 'Over the edge' : 'One life gone', 1300, 6);
    else if (e.k === 'go') { input.counts = true; second.counts = friends; write(big, ''); tell('Fight', 700, 1); }
    else if (e.k === 'end') { input.counts = second.counts = false; const f = fight; if (f?.winner) tell(!s.you.lives || !s.bot.lives ? 'Knockout' : 'Time', 1500, 10); setTimeout(() => { if (fight === f && !left) finish(); }, 1500); }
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
    if (friends) {
      write(title, !f.winner ? 'Draw' : won ? 'Player 1 wins' : 'Player 2 wins');
      const stats = [count('P1 hits landed', f.tally.landed), count('P2 hits landed', f.secondTally.landed)];
      numbers.replaceChildren(...stats.map(m => m.box)); stats.forEach(m => m.run());
      write(says, 'Lives left · ' + f.you.lives + ' to ' + f.bot.lives + '   /   Best combo · ' + f.tally.longest + ' to ' + f.secondTally.longest);
      o.sound.moment('end');
      const again = press('so-go', 'Rematch', start);
      row.replaceChildren(press('so-quiet', 'Back', choose), again);
      again.focus({ preventScroll: true });
      return;
    }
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
    if (friends) second.tick(now);
    preview(now);
    f.advance(ms);
    const s = f.picture();
    view?.take(s, live && now - live.at < 400 ? live.f : null, friends ? (rival && now - rival.at < 400 ? rival.f : null) : undefined);
    if (!view) { hero.draw(s.you); opponent.draw(s.bot); }
    if (place === 'train') { updateTraining(now); return; }
    if (place === 'choose') {
      const phase = o.camera();
      camera.hidden = !o.onCamera || o.practice || phase === 'live';
      camera.disabled = phase === 'starting';
      write(camera, camera.disabled ? 'Starting camera…' : ['lost', 'blocked', 'none'].includes(phase) ? 'Retry camera' : 'Enable camera');
      const hint = sensor();
      if (hands !== hint) write(says, hands = hint);
      return;
    }
    if (place !== 'fight') return;
    s.events.forEach((e) => happens(e, s));
    you.draw(friends ? 'P1' : o.practice ? 'Made-up player' : 'You', s.you); bot.draw(friends ? 'P2' : LEVELS[s.level].name, s.bot);
    write(time, s.phase === 'fight' ? String(Math.ceil(s.left)) : '');
    if (now > said.until && title.textContent && s.phase === 'fight') write(title, '');
    // The help goes when it was read, or used.
    if (s.phase === 'fight' && s.phaseT > 6000) {
      const lost = !input.tracking.ready ? friends ? 'P1' : 'You' : friends && !second.tracking.ready ? 'P2' : '';
      const hint = lost && o.camera() === 'live' ? (friends ? lost + ' · ' : '') + (lost === 'P2' ? second : input).tracking.hint : '';
      write(says, hint || (s.phaseT < 12000 ? 'Higher damage sends you farther. Stay in the ring.' : ''));
    }
  }

  const typing = (e: KeyboardEvent) => e.metaKey || e.ctrlKey || e.altKey || host.hidden;
  const route = (code: string) => {
    const [player, key] = friends ? duelKey(code) : [0, code] as const;
    return { pad: player ? second : input, key };
  };
  const down = (e: KeyboardEvent) => {
    if (typing(e)) return;
    // Before the page's own keys: Escape goes one step back, not out of everything.
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); back.click(); return; }
    if (place === 'fight') {
      const { pad, key } = route(e.code);
      if (pad.owns(key)) { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat && !o.practice) pad.key(key, true); }
      return;
    }
    if (!friends && place === 'choose' && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) { e.preventDefault(); level = Math.max(0, Math.min(LEVELS.length - 1, level + (e.code === 'ArrowRight' ? 1 : -1))); paint(); }
  };
  const release = (e: KeyboardEvent) => {
    if (place !== 'fight' || o.practice) return;
    const { pad, key } = route(e.code);
    if (pad.key(key, false)) { e.preventDefault(); e.stopImmediatePropagation(); }
  };
  const away = () => { input.letGo(); second.letGo(); };
  addEventListener('keydown', down, true); addEventListener('keyup', release, true); addEventListener('blur', away);

  choose();
  frame = requestAnimationFrame(step);
  // The bodies are large, so they come after the page. The words and the numbers do not wait for them.
  void Promise.all([o.stage, o.load ? o.load() : o.stage && getRing()]).then(async ([stage, v]) => {
    if (left || !v) return;
    if (o.avatar) v.wear?.(o.avatar);
    if (stage && !prepared.has(v)) {
      await stage.warm([v]);
      prepared.add(v);
    }
    if (left) return;
    if (fight) v.take(fight.picture(), null, friends ? null : undefined);
    stage?.show(v); view = v; ring.hidden = true;
  }).catch((e) => console.error('The fight has no 3D picture', e));

  return {
    /** The 3D part, once it is loaded. */
    get view(): View | null { return view; },
    /** Every reading of the AirPod. */
    air(s: AirSample) { if (!o.practice && place !== 'train') input.airpod(s); },
    /** Every steady frame of the player's body. */
    body(f: PoseFrame | null) {
      if (o.practice || friends || (place === 'train' && o.camera() !== 'live')) return;
      live = f ? { f, at: performance.now() } : null;
      input.body(f);
    },
    pair(one: PoseFrame | null, two: PoseFrame | null) {
      if (!friends || o.practice) return;
      const at = performance.now();
      live = one ? { f: one, at } : null;
      rival = two ? { f: two, at } : null;
      input.body(one); second.body(two);
    },
    leave() {
      left = true;
      if (friends) o.onFriends?.(false, true);
      cancelAnimationFrame(frame); fight = null; o.sound.stop();
      removeEventListener('keydown', down, true); removeEventListener('keyup', release, true); removeEventListener('blur', away);
      page.remove();
    },
    /** For the checks. */
    get now() { return { place, level, fight, measured: input.measured, input, second, friends }; },
  };
}
