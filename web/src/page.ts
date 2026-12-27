import '@fontsource-variable/saira/wdth.css';
import './style.css';
import { Vector3 } from 'three';
import type { FromStage, ToStage } from '../../mobile/src/link';
import type { SessionState } from './app';
import { Camera } from './camera';
import { signal } from './cloud/finish';
import { loadAvatar, saveAvatar } from './cloud/avatar';
import { Locker } from './cloud/locker';
import { Marks } from './cloud/marks';
import { CourtStage, type View } from './cloud/scene';
import { madeUpJump } from './cloud/moves';
import { Trail } from './cloud/trail';
import { standing } from './cloud/trail-body';
import { ask, astraReady, type AskState } from './coach';
import { LiveCoach } from './coach-live';
import { controls } from './controls';
import { climb, loadCourse, newCourse, saveCourse, withJump } from './course';
import { feel } from './feel';
import { level, speak } from './feel/speak';
import { FilmKeeper, type JumpFilm } from './film';
import { FAKE_JUMPS } from './fixtures';
import { plan, savedPath, type GoalPath } from './goal';
import { HeadReader, listenToBridge } from './head';
import { newProgress, UNITS, type Unit } from './learn';
import { loadProgress, saveProgress } from './learn/storage';
import { step } from './levels';
import { type Exercise, type GameSpec, isJump, type JumpClip, type Rule } from './contract';
import { MadeUp } from './madeup';
import { findMove, MOVES } from './moves';
import { isActive, Play } from './play';
import { createPoseReader } from './pose';
import { Replay } from './replay';
import { assess, jumpCm } from './screens/stats';
import { nowOf } from './talk';
import { SPORTS } from './sports';
import { talkScreen } from './talkbox';
import type { PoseFrame } from './types';
import { Upright } from './upright';
import { gameScreen, numberLands } from './ui/game';
import { formDoor, openForm } from './form/door';
import { homeScreen } from './ui/home';
import { Lens, type Part } from './ui/lens';
import { lessonScreen } from './ui/lesson';
import { lockerScreen } from './ui/locker';
import { resultScreen } from './ui/result';

/** The Somatic page: ?practice runs it with a made-up player and no camera, ?camera shows only the camera and the 3D body. */
const params = new URLSearchParams(location.search), practice = params.has('practice'), only = params.has('camera');
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const HEIGHT = 'somatic.height', MADE_UP_HEIGHT = 178;
/** Astra looks at pictures up to 0.6 s after the landing, and a recording loses its last moments. */
const FILM_BEFORE = 500, FILM_AFTER = 900;
const TURN = 'Turn side on to the camera.';

document.title = 'Somatic';
$('sheet').remove();
document.querySelector('main')!.style.cssText = 'display: block; height: 100%';
$('stage').style.height = '100%';
$('prompt').textContent = '';
const video = $<HTMLVideoElement>('video'), host = $('screens');

// The camera's picture with the lines on the body: big while the player finds the right place, small in the game.
const glass = document.createElement('div');
glass.style.cssText = 'position: fixed; inset: 0; z-index: 1; pointer-events: none;';
host.before(glass);
const lens = practice || only ? null : new Lens(glass, video);
/** The part of the body that a broken rule is about. */
const PART: Partial<Record<Rule['metric'], Part>> = { lowAngle: 'knee', extendAngle: 'knee', landAngle: 'knee', armSwing: 'arms', lineOff: 'hip', headTilt: 'head' };
if (!only) $('camera').style.opacity = '0'; // Not display: none, or the browser may stop giving pictures.

// The 3D court. Until its body has loaded, only the last scene and movement matter.
let court = false, fps = 0;
const moments: string[] = [], upright = new Upright();
const waiting = new Map<string, ToStage>();
const stage = new CourtStage($('stage'), (m: FromStage) => {
  if (m.k === 'fps') fps = m.v;
  else if (m.k === 'error') console.error(m.text);
});
$('stage').querySelector('canvas')!.style.cssText += 'width:100%;height:100%';
let replay: Replay | null = null, onStage: Replay | null = null, whole = false;
/** The last jump of a set and the best one get the whole replay, and so does one that the player asks for. */
function replayOf(clip: JumpClip): Replay {
  const s = play.session.state, reps = 'reps' in s ? s.reps : [], rules = 'lesson' in s ? s.lesson.spec.rules : [], { cue } = assess(rules, clip.rep);
  const cm = jumpCm(clip.exercise, clip.rep), before = best(clip.exercise), last = s.phase === 'result' || s.phase === 'rest';
  return new Replay(clip, {
    bad: rules.find((r) => r.cue === cue), best: cm !== null && before === Math.round(cm) ? undefined : before, full: whole || last || (reps.length > 1 && cm !== null && cm > (before ?? 0)),
    moment: heard,
  });
}
function heard(m: Parameters<typeof play.moment>[0]) { moments.push(m); play.moment(m); if (m === 'number') numberLands(host); }
const show = (m: ToStage) => { if (!practice) m = m.k === 'pose' ? { ...m, f: upright.fix(m.f) } : m.k === 'replay' ? { ...m, jump: { ...m.jump, frames: m.jump.frames.map(upright.fix) } } : m; if (court) { if (m.k === 'replay') replay = replayOf(m.jump); else stage.take(m); } else if (m.k === 'scene' || m.k === 'move' || m.k === 'inset') waiting.set(m.k, m); };
/** The athlete stands there, or moves with the player. For a place with no movement to show, and for a game, where he follows the jump. */
const athlete = (tall: number): View => ({
  frame(_dt, c) {
    const f = c.live ?? { t: 0, joints: standing(), footHeight: 0 }, hip = (k: number) => (f.joints[69 + k] + f.joints[72 + k]) / 2;
    c.pose(f);
    return { at: new Vector3(hip(0), Math.max(0.95, hip(1) + 0.02), 0), yaw: 0.85, rise: 0.06, tall, wide: 1.5 };
  },
});
const company = athlete(2.5), player = athlete(2.45);
const trail = new Trail({ pick: (id) => choose(id) });
let locker = new Locker();
/** Two pictures later, what was asked for has been drawn. A page in the background draws nothing, so it does not wait for ever. */
const drawn = () => Promise.race([new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))), new Promise<void>((r) => setTimeout(r, 1500))]);
$('stage').style.filter = 'brightness(0)';
void stage.load().then(async () => {
  stage.wear(loadAvatar());
  // Draw every kind of picture one time now, in the dark, so that none of them stops the game later.
  await Marks.warm();
  const made = (['broadjump', 'highjump'] as const).map((kind) => new Marks(madeUpJump(kind, FAKE_JUMPS[0])));
  made[0].fix = { metric: 'lowAngle', is: 118, want: 92 };
  for (const v of [player, locker, ...made, trail]) { stage.show(v); await drawn(); await drawn(); }
  court = true;
  waiting.forEach((m) => stage.take(m));
  if (at) stage.show(places[at].view?.() ?? null);
  draw();
  // The lights go up on the athlete.
  $('stage').style.filter = '';
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) $('stage').animate([{ filter: 'brightness(0)' }, { filter: 'brightness(.35)', offset: 0.35 }, { filter: 'brightness(1)' }], { duration: 1400, easing: 'ease-out' });
});

// The film of the last jump. It stays in this page until the player asks Astra about it.
const film = new FilmKeeper();
let filmed: MediaStream | null = null, shot: { clip: JumpClip; film: JumpFilm } | null = null, asked: AskState | null = null, cancel: (() => void) | null = null;
let astra: { ready: boolean; text: string | null } = { ready: false, text: null };
function forget() { cancel?.(); cancel = null; shot = null; asked = null; }

// The coach's voice. He watches every frame, and the visor shows when he speaks.
const said: string[] = [], coach = new LiveCoach((l) => { said.push(l.text); return speak(l.text, { urgent: l.urgent }); });
feel.setLive(true);
const playing = () => 'game' in play.session.state;
/** The player's own path and every measured jump, kept in this browser. The made-up player leaves nothing behind. */
let course = practice ? newCourse() : loadCourse();
function keep(next: typeof course) { course = next; if (!practice) saveCourse(course); }
const jumped = (kind: Exercise) => (kind === 'broadjump' || kind === 'highjump' ? climb(course, kind) : null);
const best = (kind: Exercise) => jumped(kind)?.best;

const play: Play = new Play({
  stage: show, sound: feel, draw,
  height: () => (practice ? MADE_UP_HEIGHT : Number(localStorage.getItem(HEIGHT)) || null),
  save: (p) => (practice ? true : saveProgress(p)),
  onRep: (rep) => coach.rep(rep),
  onJump(clip) {
    forget();
    coach.jump(clip);
    keep(withJump(course, clip, new Date()));
    if (lens) {
      const s = play.session.state, rules = 'lesson' in s ? s.lesson.spec.rules : [], { cue } = assess(rules, clip.rep), bad = rules.find((r) => r.cue === cue);
      lens.fix = (bad && PART[bad.metric]) ?? null;
      lens.jump(clip);
    }
    if (filmed) void film.clip(clip.rep.start - FILM_BEFORE, clip.land + FILM_AFTER).then((f) => { if (f && play.lastClip() === clip) { shot = { clip, film: f }; draw(); } });
  },
});

/** The jumps come first, and take turns, so that the high jump opens after one game. The ids stay the same: stars are saved under them. */
const [far, high] = [savedPath('jump further', '', 'start-far'), savedPath('jump higher', '', 'start-high')].map((p) => [p.lessons[0], p.lessons.at(-1)!]);
const HOME: Unit[] = [{ id: 'start-jumps', title: 'Jump further and higher', lessons: far.flatMap((l, i) => [l, high[i]]) }, ...SPORTS, ...UNITS], ALL = HOME.flatMap((u) => u.lessons);
/** What the home page shows: the player's own path, or one of the sports. Null is every lesson there is. */
type Way = Unit & Partial<Pick<GoalPath, 'why' | 'note' | 'exercise'>>;
let path: Way | null = course.path, planning: AbortController | null = null;
function usePath(p: Way | null) { path = p; play.open(play.session.state.progress, p?.lessons ?? ALL); }

/** Pickleball and boxing are ready-made: nobody has to write a path for them. */
const sportOf = (goal: string) => SPORTS.find((u) => u.id === (/pickle|\bdink/i.test(goal) ? 'pickleball' : /\b(box|punch|jab)/i.test(goal) ? 'boxing' : ''));

async function onGoal(goal: string) {
  const door = formDoor(goal);
  if (door) return openForm(door);
  const sport = sportOf(goal);
  if (sport) { planning?.abort(); planning = null; return usePath(sport); }
  const found = findMove(goal);
  // A path is written for the four movements the game teaches. The session handles every other goal itself.
  const taught = !found || found.as === 'jump' || (found.as === 'move' && (found.id === 'pushup' || found.id === 'squat'));
  if (!taught) return play.session.goal(goal);
  if (practice) return usePath(savedPath(goal));
  planning?.abort();
  const mine = (planning = new AbortController());
  draw();
  const answer = await plan(goal, undefined, mine.signal);
  if (planning !== mine) return;
  planning = null;
  keep({ ...course, path: answer });
  usePath(answer);
}

const panel = controls({
  practice, height: () => localStorage.getItem(HEIGHT),
  onCamera: (id) => void camera.choose(id),
  onHeight(cm) { try { if (cm) localStorage.setItem(HEIGHT, String(cm)); else localStorage.removeItem(HEIGHT); } catch { /* Then it is only for now. */ } draw(); },
  onSound() { feel.setOn(!feel.on); draw(); },
  onStop: () => play.session.stop(),
  onAll: () => usePath(null),
  onAsk() {
    if (!shot) return;
    const { clip, film: f } = shot, s = play.session.state;
    cancel = ask({ blob: f.blob, start: f.startMs }, clip, 'lesson' in s ? s.lesson.spec.goal : '', (a) => { asked = a; draw(); });
  },
});

function choose(id: string) { planning?.abort(); planning = null; play.session.choose(id); }
function begin() {
  const s = play.session.state;
  forget();
  if (lens) { lens.fix = null; lens.clear(); }
  if ('lesson' in s) coach.begin({ exercise: s.lesson.spec.exercise, rules: s.lesson.spec.rules, move: s.move ?? undefined, repsPerSet: s.lesson.spec.repsPerSet, best: best(s.lesson.spec.exercise) });
  play.session.start();
}

/** The last game, for the coach: what it was, and what is known about it. */
let last: { spec: GameSpec; facts: ReturnType<typeof nowOf> } | null = null, told: SessionState | null = null;

/** Where the player is. The session knows most of it. The locker and the talk lie over the home page. */
type Place = 'home' | 'locker' | 'talk' | 'lesson' | 'framing' | 'play' | 'replay' | 'result';
let over: 'locker' | 'talk' | null = null, at: Place | null = null, built: unknown = null;
function where(): Place {
  const { state: s } = play.session;
  if (s.phase === 'home') return over ?? 'home';
  if (s.phase === 'lesson') return 'lesson';
  if (play.replay) return 'replay';
  return s.phase === 'result' ? 'result' : s.phase === 'getReady' ? 'framing' : 'play';
}
function go(to: typeof over) { over = to; draw(); }

/** What each place shows. `once` is for a screen that must not be built again under the player's hand: only when its value changes. */
interface Shown { draw(): void; once?(): unknown; view?(): View | null; inset?: () => { top?: number; bottom?: number; left?: number; right?: number } }
const besideWords = () => ({ left: innerWidth * 0.44, right: innerWidth * 0.1 });
const game: Shown = {
  view: () => player,
  draw() {
    const s = play.session.state;
    if (!('game' in s)) return;
    const { spec } = s.lesson, why = play.facing ? TURN : s.phase !== 'getReady' ? null : performance.now() - lookedAt > 700 ? 'One moment.' : s.message;
    gameScreen(host, s.phase === 'getReady' && why ? { ...spec, why } : spec, s.game, { saved: s.saved });
  },
};
const places: Record<Place, Shown> = {
  home: {
    view: () => trail,
    draw() {
      const s = play.session.state;
      homeScreen(host, {
        units: path ? [path] : HOME, progress: s.progress, now: new Date(), busy: !!planning || (s.phase === 'home' && s.busy), error: s.message ?? (path && [path.why, path.note].filter(Boolean).join(' ')),
        trail: court ? trail : null, onGoal: (g) => void onGoal(g), onLesson: choose, onTalk: () => go('talk'), climb: jumped(path?.exercise ?? 'broadjump'),
      });
    },
  },
  locker: {
    once: () => true, view: () => locker, inset: () => ({ right: 528 }),
    draw() {
      const avatar = loadAvatar();
      locker = new Locker();
      locker.wear(avatar);
      lockerScreen(host, { avatar, onPart: (p) => locker.focus(p), onDone: () => go(null), onChange(a) { if (court) stage.wear(a); locker.wear(a); saveAvatar(a); } });
    },
  },
  talk: {
    once: () => true, view: () => company, inset: besideWords,
    draw: () => talkScreen(host, {
      now: () => (practice ? {} : last?.facts ?? nowOf(play.session.state)),
      offer: (a) => a.kind === 'path' ? 'Build this path' : a.kind === 'jump' ? 'Jump now' : a.kind === 'move' ? `Start ${a.move.name}` : last && isJump(last.spec.exercise) ? (a.kind === 'harder' ? 'Make it harder' : 'Make it easier') : null,
      onBack: () => go(null),
      onAct(a) {
        go(null);
        if (a.kind === 'path') void onGoal(a.goal);
        else if (a.kind === 'jump') void play.session.goal(a.exercise === 'broadjump' ? 'broad jump' : 'high jump');
        else if (a.kind === 'move') void play.ask(a.move);
        else if (last) void play.ask(step(last.spec, a.kind === 'harder'));
      },
    }),
  },
  lesson: {
    once: () => { const s = play.session.state; return s.phase === 'lesson' && s.lesson; }, inset: besideWords,
    // The court can show jumps, squats and push-ups.
    view: () => { const s = play.session.state; return s.phase === 'lesson' && s.move && s.move !== MOVES.squat && s.move !== MOVES.pushup ? company : null; },
    draw() { const s = play.session.state; if (s.phase === 'lesson') lessonScreen(host, s.lesson, { onStart: begin, onBack: () => play.session.back() }); },
  },
  framing: game, play: game, replay: { ...game, view: () => replay!.view, inset: () => ({ top: innerHeight * 0.15, bottom: innerHeight * 0.23 }) },
  result: {
    once: () => play.session.state, inset: besideWords,
    draw() {
      const s = play.session.state, { session } = play;
      if (s.phase !== 'result') return;
      const next = s.source === 'lesson' ? session.currentLesson : null;
      resultScreen(host, s.lesson.spec, s.game, s.reps, {
        saved: s.saved, earned: s.earned, path: s.source === 'lesson' ? { lessons: path?.lessons ?? ALL, progress: s.progress, id: s.lesson.id } : undefined, onAgain: begin, onNew: () => session.back(),
        // Home, where the athlete jumps to the next plate.
        onContinue: next && next.id !== s.lesson.id ? () => session.back() : undefined,
      });
    },
  },
};
const frame = () => { if (at) show({ k: 'inset', top: 0, bottom: 0, left: 0, right: 0, ...places[at].inset?.() }); };
addEventListener('resize', frame);

function draw() {
  const s = play.session.state;
  camera.hold = isActive(s);
  if ('game' in s && s !== told) { told = s; last = { spec: s.lesson.spec, facts: nowOf(s, play.missed) }; }
  if (!only) {
    const to = where(), place = places[to], key = place.once?.(), moved = to !== at;
    if (moved || !place.once || key !== built) { built = key; place.draw(); }
    if (moved) {
      at = to;
      frame();
      if (court && to !== 'replay') stage.show(place.view?.() ?? null);
      if (lens && to === 'play') lens.clear();
    }
    // A new jump can come while the last one still plays.
    const next = to === 'replay' ? replay : null;
    if (next !== onStage) {
      onStage?.stop();
      if (next) { stage.show(next.view); next.start(document.body); }
      onStage = next;
    }
    if (lens) {
      const game = isActive(s) || to === 'replay';
      if (!game || camera.state.phase !== 'live') lens.state = 'off';
      else if (lens.state === 'off') lens.state = 'looking';
      lens.size = !game ? 'hidden' : to === 'framing' ? 'big' : 'small';
      if ('lesson' in s) lens.sideOn = !s.move || s.move.view === 'side';
    }
  }
  if (playing()) coach.phase(at === 'framing' ? 'framing' : at === 'replay' ? 'replay' : at === 'result' ? 'done' : s.phase === 'rest' ? 'rest' : 'ready');
  corner(s);
}

function corner(s: typeof play.session.state) {
  const spec = 'lesson' in s ? s.lesson.spec : null, clip = 'lastJump' in s ? s.lastJump : null, tall = localStorage.getItem(HEIGHT);
  panel.update({
    hidden: at === 'locker',
    camera: camera.state, fps, sound: feel.on, active: isActive(s), tracking: !!read,
    away: isActive(s) && performance.now() - seenAt > 1000 && performance.now() - lookedAt < 700,
    path: at === 'home' && !!path,
    lines: [
      play.missed, 'saveError' in s ? s.saveError : null,
      !practice && spec?.exercise === 'broadjump' && !tall ? 'No distance without your height. Open Camera and type it before you start.' : null,
      play.facing && at === 'play' ? TURN : null,
      clip?.exercise === 'broadjump' && tall && clip.rep.distanceCm === null && !play.facing ? 'No distance for that jump. Stand still side on for two seconds, then jump.' : null,
      clip?.exercise === 'highjump' && clip.heightError ? `The height can be ${Math.ceil(clip.heightError)} cm off, because of the camera's frame rate.` : null,
    ],
    astra: shot && !practice && at === 'result' ? { ...astra, asked } : null,
  });
}

// The camera, and the body in it.
let read: Awaited<ReturnType<typeof createPoseReader>> | null = null, seenAt = 0, lookedAt = -Infinity, bodies = 0;
function body(f: PoseFrame) {
  seenAt = lookedAt = performance.now();
  bodies++;
  upright.see(f);
  if (playing()) coach.frame(f, seenAt);
  play.body(f);
}
const camera = new Camera(video, (t) => {
  film.saw(t);
  const f = read?.(video, t);
  if (read) { lookedAt = performance.now(); lens?.draw(f ?? null, lookedAt); }
  if (f) body(f);
}, (c) => {
  if (c.phase !== 'live') { if (c.phase !== 'starting') play.session.cameraLost(); film.stop(); filmed = null; }
  else if (camera.stream && camera.stream !== filmed && film.start(camera.stream)) filmed = camera.stream;
  $('camera-status').textContent = c.text;
  draw();
});

function home() {
  planning?.abort();
  planning = null;
  over = null;
  if (isActive(play.session.state)) play.session.stop();
  if (play.session.state.phase === 'home') draw(); else play.session.back();
}
addEventListener('keydown', (e) => {
  if (only || e.metaKey || e.ctrlKey || e.altKey || e.repeat || (e.target as Element).closest?.('input, select, textarea')) return;
  const key = e.key.toLowerCase();
  if (key === 'h') home();
  else if (key === 'r') { whole = true; play.again(); whole = false; }
  else if (key === 'f') void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
});

play.open(practice ? newProgress() : loadProgress(), path?.lessons ?? ALL);
feel.prepare();
host.addEventListener('click', (e) => { if ((e.target as Element).closest('button')) feel.tap(); });

if (practice) {
  $('camera').hidden = true;
  const player = new MadeUp(body);
  setInterval(() => player.step(performance.now(), play.session.state, !!play.replay), 33);
} else {
  void createPoseReader(params.get('model') === 'lite' ? 'lite' : 'full').then((r) => { read = r; }, (e) => { $('prompt').textContent = `Body tracking did not load: ${e}`; });
  const from = params.get('video');
  void (from ? camera.film(from) : camera.start());
  const look = () => void astraReady().then((a) => { astra = a; });
  look();
  setInterval(look, 30_000);
}
// AirPods, when the Mac bridge runs. Everything works without them. On a public address the browser would ask to look for devices near you, so only when asked.
if (params.has('airpod') || ['localhost', '127.0.0.1'].includes(location.hostname)) listenToBridge(new HeadReader(), params.get('airpod') ?? 'ws://127.0.0.1:8765', (s) => { if (!practice) play.air(s); });
setInterval(() => {
  const now = performance.now();
  play.tick(now);
  // Without new pictures nobody knows whether the player is there, so the coach does not ask.
  if (playing() && (practice || now - lookedAt < 700)) coach.tick(now);
  draw();
}, 100);
const visor = () => { signal.talk.value = level(); requestAnimationFrame(visor); };
visor();

// For the checks in tests/page.check.ts.
Object.assign(window, { somatic: { camera, stage, play, moments, said, get bodies() { return bodies; } } });
