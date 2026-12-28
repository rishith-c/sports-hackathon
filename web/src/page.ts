import { Readings } from './app/readings';
import { historyButton } from './ui/readings';
import '@fontsource-variable/saira/wdth.css';
import './style.css';
import { Vector3 } from 'three';
import type { FromStage, ToStage } from '../../mobile/src/link';
import type { SessionState } from './app';
import { Camera } from './camera';
import { signal } from './cloud/finish';
import { loadAvatar, saveAvatar } from './cloud/avatar';
import { Locker } from './cloud/locker';
import { wear } from './cloud/look-words';
import { Marks } from './cloud/marks';
import { CourtStage, type View } from './cloud/scene';
import { madeUpJump } from './cloud/moves';
import { sweepFirst } from './cloud/sweep-first';
import { Trail } from './cloud/trail';
import { standing } from './cloud/trail-body';
import { world as behind } from './cloud/world-now';
import { astraReady } from './coach';
import { LiveCoach } from './coach-live';
import { controls } from './controls';
import { climb, type Course, loadCourse, loadUnit, newCourse, saveCourse, saveUnit, withJump } from './course';
import { feel } from './feel';
import { level, say, speak } from './feel/speak';
import { fightScreen } from './fight/page';
import { watchPair } from './fight/pair';
import { FilmKeeper, type JumpFilm } from './film';
import { FAKE_JUMPS } from './fixtures';
import { plan, savedPath } from './goal';
import { sportOf, wayOf } from './goal-way';
import { advice, sureCue } from './advice';
import { Auto, type AutoState } from './auto';
import { AirLink, type Spot } from './head';
import { newProgress, type Progress, UNITS, type Unit } from './learn';
import { type DayPlan, dayPlan, type DaysPath, samplePlayer, startDays, type Step, tickWarmUp, type Today } from './learn/days';
import { loadProgress, saveProgress } from './learn/storage';
import { step } from './levels';
import { type Exercise, type GameSpec, isHit, isJump, type JumpClip, type Rule } from './contract';
import { MadeUp } from './madeup';
import { Hitter } from './madeup-hits';
import { isPushup, MOVES } from './moves';
import { isActive, Play } from './play';
import { createPoseWatcher } from './pose';
import { settle, Steady } from './steady';
import { Replay } from './replay';
import { jumpCm } from './screens/stats';
import { nowOf } from './talk';
import { SPORTS } from './sports';
import { talkScreen } from './talkbox';
import type { PoseFrame } from './types';
import { Mirror } from './mirror';
import { Upright } from './upright';
import { type Page, topBar } from './ui/bar';
import { cameraPick } from './ui/camera-pick';
import { gameScreen, numberLands } from './ui/game';
import { clipDoor, openForm, trainingTarget } from './form/door';
import { homeScreen } from './ui/home';
import { dayDone } from './ui/daydone';
import { planScreen } from './ui/plan';
import { PlanWorld } from './ui/plan-world';
import { Lens, type Part } from './ui/lens';
import { lessonScreen } from './ui/lesson';
import { lockerScreen } from './ui/locker';
import { change, press } from './ui/motion';
import { podsScreen } from './ui/pods';
import { progressScreen } from './ui/progress';
import { loopScreen, resultAstra, resultScreen } from './ui/result';
import { type BallSkill, type SportId, sportsRoom, sportsScreen } from './ui/sports';
import { studyScreen } from './ui/study';
import { anyScreen } from './ui/any';
import { type Answers, forPlan, startScreen } from './ui/start';

/** The Somatic page: ?practice runs it with a made-up player and no camera, ?camera shows only the camera and the 3D body. */
const params = new URLSearchParams(location.search), practice = params.has('practice'), only = params.has('camera');
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const HEIGHT = 'somatic.height', MADE_UP_HEIGHT = 178;
/** Astra looks at pictures up to 0.6 s after the landing, and a recording loses its last moments. */
const FILM_BEFORE = 500, FILM_AFTER = 900;
const TURN = 'Stand sideways, and I can measure how far you jump';
/** The player's height, as typed. A browser that keeps nothing throws. */
function setHeight(cm: number | null) { try { if (cm) localStorage.setItem(HEIGHT, String(cm)); else localStorage.removeItem(HEIGHT); } catch { /* Then it is only for now. */ } draw(); }
const tall = () => { try { return localStorage.getItem(HEIGHT); } catch { return null; } };

/** A new part that fails is left out from then on, and the page goes on without it. */
const broken = new Set<string>();
function safe<T>(name: string, run: () => T): T | null {
  if (broken.has(name)) return null;
  try { return run(); } catch (e) { broken.add(name); console.error(`${name} does not work and is left out`, e); return null; }
}

document.title = 'Somatic';
$('sheet').remove();
document.querySelector('main')!.style.cssText = 'display: block; height: 100%';
$('stage').style.height = '100%';
$('prompt').textContent = '';
$('stage').setAttribute('aria-label', 'Somatic 3D arena');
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
const moments: string[] = [], upright = new Upright(), mirror = new Mirror(standing);
const waiting = new Map<string, ToStage>();
const stage = safe('3D athlete', () => new CourtStage($('stage'), (m: FromStage) => {
  if (m.k === 'fps') fps = m.v;
  else if (m.k === 'error') console.error(m.text);
}));
const canvas = $('stage').querySelector('canvas');
if (canvas) canvas.style.cssText += 'width:100%;height:100%';
let replay: Replay | null = null, onStage: Replay | null = null, whole = false, lead: ReturnType<typeof sweepFirst> | null = null;
/** The last jump of a set and the best one get the whole replay, and so does one that the player asks for. */
function replayOf(clip: JumpClip): Replay {
  const s = play.session.state, rules = 'lesson' in s ? s.lesson.spec.rules : [], cue = sureCue({ rules }, clip);
  const cm = jumpCm(clip.exercise, clip.rep), before = best(clip.exercise), last = s.phase === 'result' || s.phase === 'rest';
  return new Replay(clip, {
    bad: rules.find((r) => r.cue === cue), best: cm !== null && before !== undefined && before <= Math.round(cm) ? undefined : before, full: whole || last,
    moment: heard,
  });
}
function heard(m: Parameters<typeof play.moment>[0]) { moments.push(m); play.moment(m); if (m === 'number') numberLands(host); }
const show = (m: ToStage) => {
  if (m.k === 'pose' && !madeUp()) {
    const s = play.session.state, f = mirror.copy(upright.fix(m.f), performance.now(), at === 'play' && 'lesson' in s && s.lesson ? s.lesson.spec.exercise : null);
    if (!f) return;
    m = { ...m, f };
  } else if (m.k === 'replay' && !madeUp()) m = { ...m, jump: { ...m.jump, frames: settle(m.jump.frames).map(upright.fix) } };
  if (m.k === 'replay' && !court) { replay = null; queueMicrotask(() => numberLands(host)); return false; }
  if (court) { if (m.k === 'replay') replay = replayOf(m.jump); else stage?.take(m); } else if (m.k === 'scene' || m.k === 'move' || m.k === 'inset') waiting.set(m.k, m);
};
/** The athlete stands there, or moves with the player. For a place with no movement to show, and for a game, where he follows the jump. */
const athlete = (tall: number, followFloor = false): View => {
  let copying = false, from: number[] | null = null, now: number[] | null = null, part = 1;
  return {
    frame(dt, c) {
      let f = c.live ?? { t: 0, joints: standing(), footHeight: 0 };
      // From the player's movement to standing by himself and back: a soft third of a second, never a jump.
      if (!!c.live !== copying) { copying = !!c.live; from = now; part = 0; }
      if (part < 1 && from) { part = Math.min(1, part + dt / 0.35); const k = part * part * (3 - 2 * part), old = from; f = { ...f, joints: f.joints.map((v, i) => old[i] + (v - old[i]) * k) }; }
      now = f.joints;
      const hip = (k: number) => (f.joints[69 + k] + f.joints[72 + k]) / 2;
      c.pose(f);
      // Match the low side-on camera to the single athlete once the player
      // is on the floor. CourtStage eases the transition from standing.
      if (followFloor && c.live) {
        const s = play.session.state;
        if ('game' in s && isPushup(s.move) && s.phase === 'playing') {
          return { at: new Vector3(hip(0), 0.43, hip(2)), yaw: 0.47, rise: 0.17, tall: 1.44, wide: 2.58 };
        }
      }
      return { at: new Vector3(hip(0), Math.max(0.95, hip(1) + 0.02), 0), yaw: 0.85, rise: 0.06, tall, wide: 1.5 };
    },
  };
};
/** Punches, as an example. The court knows the other movements itself. */
function boxer(): View {
  const arm = new Hitter('punch'), { frame } = athlete(2.5), body = { t: 0, joints: standing(), footHeight: 0 };
  return { frame(dt, c) { body.t += dt * 1000; if (body.t > arm.end) arm.hit(body.t, { punch: (['jab', 'cross', 'jab', 'hook'] as const)[arm.count % 4] }); return frame(dt, { ...c, live: arm.on(body) }); } };
}
/** The floor alone, for a page that covers the middle. */
const floor: View = { frame(dt, c) { const shot = company.frame(dt, c); c.hero.group.visible = false; return shot; } };
const company = athlete(2.5), boxing = boxer();
// No reference rig in solo tracking. The fight owns its opponent.
const player = athlete(2.45, true);
const trail = new Trail({ pick: (id) => choose(id) }), world = new PlanWorld({ over: (n) => planPage?.over(n), pick: (n) => planPage?.over(n) });
let locker = new Locker();
$('stage').style.opacity = '0'; // the page's own paper (or the dark) until the world is ready
const loaded = Promise.resolve().then(async () => {
  if (!stage) throw new Error('3D unavailable');
  await stage.load();
  stage?.wear(loadAvatar());
  // A direct bout only needs the ring. Replays prepare their own rig on first use.
  if (at !== 'fight') {
    await Marks.warm();
    const made = (['broadjump', 'highjump'] as const).map((kind) => new Marks(madeUpJump(kind, FAKE_JUMPS[0])));
    made[0].fix = { metric: 'lowAngle', is: 118, want: 92 };
    await stage.warm([player, locker, ...made, trail, world]);
  }
  court = true;
  waiting.forEach((m) => stage?.take(m));
  if (at) { stage?.show(places[at].view?.() ?? null); if (at === 'sports') look(looks); }
  draw();
  $('stage').style.opacity = '';
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) $('stage').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 900, easing: 'cubic-bezier(.25, .1, .25, 1)' });
}).catch(() => {
  $('stage').style.opacity = '';
  $('prompt').textContent = 'The 3D athlete could not load. You can still choose a lesson.';
});

// The film of the last jump, for the long flight. It stays in this page.

const film = new FilmKeeper();
let filming: Promise<JumpFilm | null> | null = null, filmed: MediaStream | null = null;
/** Astra looks at every jump and every set by itself, once the player has said yes. Until then nothing leaves this Mac. */
const auto = new Auto(() => draw());
// The question, the line and the off switch speak of every try, so she may look at whole sets too.
auto.sets = true;
auto.firstRep = true;
const readings = new Readings();
addEventListener('pagehide', () => readings.flush());
/** The last jump, while its advice comes and after it. over: whose words the player got. */
let advised: { clip: JumpClip; over: 'astra' | 'own' | null } | null = null, spokenOf: AutoState['note'] = null;
/** Astra's words for this page: the short line in big, and all of it out loud. */
const words = (): AutoState => ({ ...auto.state, fix: auto.state.note?.cue || auto.state.fix });
/** Says the advice as soon as it is here. Nobody waits longer than `advice` allows, and the player can jump earlier at any time. */
function advise() {
  const now = play.session.state;
  if (!playing() || !('lesson' in now)) advised = null;
  const a = auto.state, w = advised, mine = !!w && a.clip === w.clip, tell = (note: NonNullable<AutoState['note']>) => { spokenOf = note; const line = note.cue || note.say; said.push(line); say(line); };
  coach.eyes = a.on === true && !madeUp();
  if (w && w.over !== 'astra' && mine && a.note?.clear) { w.over = 'astra'; tell(a.note); }
  else if (w?.over === null && 'lesson' in now && !advice(now.lesson.spec, w.clip, a, performance.now()).waits && !(mine && a.fix)) { w.over = 'own'; coach.own(); }
  // A set's answer takes some seconds, and by then the player may be on another page.
  else if (playing() && (!a.firstRepN || !('reps' in now) || now.reps.length <= a.firstRepN) && (a.uncounted || a.note?.reps || (a.clip === null && 'lesson' in now && now.lesson.spec.exercise === 'pushup')) && a.note?.clear && a.note !== spokenOf) tell(a.note);
}
/** The one line after a jump. */
const astraNow = (spec: GameSpec) => { const clip = isJump(spec.exercise) && !madeUp() ? play.lastClip() : null; return clip && advice(spec, clip, words(), performance.now()); };
let astra: { ready: boolean; text: string | null } = { ready: false, text: null };

// The coach's voice. He watches every frame, and the visor shows when he speaks.
const said: string[] = [], coach = new LiveCoach((l) => { said.push(l.text); return speak(l.text, { urgent: l.urgent }); });
feel.setLive(true);
const playing = () => 'game' in play.session.state;
/** A try by the made-up player that a stuck player asked for. The coach has nothing to say about it. */
const sample = () => { const s = play.session.state; return 'madeUp' in s && !!s.madeUp; }, madeUp = () => practice || sample();
/** The player's own path and every measured jump, kept in this browser. The made-up player leaves nothing behind, and starts with the path of the first visit. */
const FIRST = 'somatic.first';
/** What the first visit hands to practice: the course, the path or sport to begin with, and whether its first lesson was opened already. */
interface First { course: Course; begun: Way | null; opened?: boolean }
const first = practice ? safe('first path', () => JSON.parse(sessionStorage.getItem(FIRST) ?? 'null') as First | null) : null;
/** Without a first visit the made-up player is in the middle of a plan. Its page says that he is made up. */
const someone = practice && !first ? safe('made-up plan', () => samplePlayer(new Date())) : null;
let course: Course = first?.course ?? (someone ? { ...newCourse(), path: someone.path, marks: someone.marks } : practice ? newCourse() : loadCourse());
function keep(next: typeof course) { course = next; if (!practice) saveCourse(course); }
const jumped = (kind: Exercise) => (kind === 'broadjump' || kind === 'highjump' ? climb(course, kind) : null);
const best = (kind: Exercise) => jumped(kind)?.best;

const play: Play = new Play({
  stage: show, sound: feel, draw,
  height: () => (practice ? MADE_UP_HEIGHT : Number(tall()) || null),
  save: (p) => (practice ? true : saveProgress(p)),
  onRep: (rep) => coach.rep(rep),
  onCall: (c) => { said.push(c.words); speak(c.words, { urgent: true }); },
  onJump(clip) {
    coach.jump(clip);
    const now = play.session.state;
    advised = auto.state.on ? { clip, over: null } : null;
    if ('lesson' in now && !madeUp()) auto.jump(clip, now.lesson.spec.goal, 'teaches' in now.lesson ? String(now.lesson.teaches) : undefined);
    keep(withJump(course, clip, new Date()));
    if (lens) {
      const s = play.session.state, rules = 'lesson' in s ? s.lesson.spec.rules : [], cue = sureCue({ rules }, clip), bad = rules.find((r) => r.cue === cue);
      lens.fix = (bad && PART[bad.metric]) ?? null;
      lens.jump(clip);
    }
    filming = filmed ? film.clip(clip.rep.start - FILM_BEFORE, clip.land + FILM_AFTER) : null;
  },
});

/** The jumps come first, and take turns, so that the high jump opens after one game. The ids stay the same: stars are saved under them. */
const [far, high] = [savedPath('jump further', '', 'start-far'), savedPath('jump higher', '', 'start-high')].map((p) => [p.lessons[0], p.lessons.at(-1)!]);
const HOME: Unit[] = [{ id: 'start-jumps', title: 'Jump further and higher', lessons: far.flatMap((l, i) => [l, high[i]]) }, ...SPORTS, ...UNITS], ALL = HOME.flatMap((u) => u.lessons);
/** What the home page shows: the player's own path, or one of the sports. Null is every lesson there is. */
type Way = DaysPath;
let path: Way | null = first?.begun ?? (practice ? null : loadUnit(SPORTS)) ?? course.path, planning: AbortController | null = null;
/** The 14 days begin with a path that was written for this player, or go on. */
function usePath(p: Way | null, progress = play.session.state.progress) {
  path = p;
  keepDays(p?.goal ? startDays(progress, p, new Date()) : progress);
}
function keepDays(p: Progress) { if (!practice && path?.goal) saveProgress(p); play.open(p, path?.lessons ?? ALL); }
/** The plan day by day. The ready-made sports have none. */
const days = () => (path?.goal ? safe('plan', () => dayPlan(path!, play.session.state.progress, new Date(), course.marks)) : null);
/** What comes now on the plan: the first lesson of today that is not done. */
function upNext() {
  const step = days()?.today.day?.steps.find((s) => !s.done && s.lesson), lesson = step && path!.lessons.find((l) => l.id === step.lesson);
  return lesson ? { lesson, because: step.because } : null;
}
/** The black button of a day. Nobody can measure a warm-up, so the player says when it is done. */
function take(step: Step) {
  over = null;
  const plan = days();
  if (step.lesson) choose(step.lesson);
  else if (plan && plan.today.step?.id === step.id && step.kind === 'warmup') {
    keepDays(tickWarmUp(play.session.state.progress, plan, new Date()));
    const next = days()?.today.step;
    if (next?.lesson) choose(next.lesson);
  }
  draw();
}
/** A path that was just written opens with its days. A sport opens its next lesson. */
function arrive(way: Way | null) { if (!way?.goal) return train(way); usePath(way); go('plan'); }
/** The learn page is the player's own plan, whatever sport was last. */
function learn() { visit(null); if (course.path && path !== course.path && play.session.state.phase === 'home') usePath(course.path); }

async function onGoal(goal: string) {
  const route = wayOf(goal);
  planning?.abort();
  planning = null;
  if (route.to === 'form') return openForm(route.door);
  if (route.to === 'unit') { if (!practice) saveUnit(route.unit); return usePath(route.unit); }
  if (route.to === 'game') return play.session.goal(goal);
  const mine = (planning = new AbortController());
  asking = { goal, lessons: [] };
  draw();
  const answer = await plan(goal, (part) => { if (planning === mine && part.source === 'codex') { asking = { goal, lessons: part.lessons.map((l) => l.title) }; draw(); } }, mine.signal);
  if (planning !== mine) return;
  // Astra's answer often comes whole. Its lessons still come in one after the other, so that he sees what was written for him.
  for (let n = asking.lessons.length + 1; answer.source === 'codex' && planning === mine && n <= answer.lessons.length; n++) {
    asking = { goal, lessons: answer.lessons.slice(0, n).map((l) => l.title) };
    draw();
    await new Promise((r) => setTimeout(r, n < answer.lessons.length ? 230 : 800));
  }
  if (planning !== mine) return;
  planning = null;
  keep({ ...course, path: answer });
  if (!practice) saveUnit(null);
  arrive(answer);
}

const panel = controls({
  practice, height: tall,
  onCamera: () => {
    if (camera.state.phase === 'off' || camera.state.phase === 'blocked' || camera.state.phase === 'none') {
      void camera.start(undefined, true).then(() => { if (camera.state.current) pick?.open(); });
    } else pick?.open();
  },
  onHeight: setHeight,
  onSound() { feel.setOn(!feel.on); draw(); },
  onStop: () => play.session.stop(),
  onAll: () => usePath(null),
  onAsk: () => void auto.once(),
  onWatch: (on) => auto.set(on),
});

/** What Astra writes just now: his own words, and the lessons as they come. */
let asking: { goal: string; lessons: string[] } | null = null;
/** Who wrote this plan, and for which words. A saved one says so itself. */
const writtenBy = (p: Way | null) => (!p?.goal ? null : p.source === 'codex' ? `Astra wrote this for “${p.goal}”` : p.source === 'on-device-ai' ? `The AI on this Mac wrote this for “${p.goal}”` : p.note ?? 'Astra did not answer, so this is a saved path.');

function choose(id: string) { planning?.abort(); planning = null; play.session.choose(id); }
/** Boxing needs no camera while an AirPod in the hand moves. */
const byHand = () => { const s = play.session.state; return spot === 'wrist' && 'lesson' in s && s.lesson?.spec.exercise === 'punch' && air.state(performance.now()).status === 'moving'; };
/** Here, on the click itself: some browsers only ask for the camera then. */
const openCamera = () => {
  if (practice) return;
  if (camera.state.phase === 'live') beginTracking();
  else if (camera.state.phase !== 'starting') void camera.start(undefined, true);
};
function begin() { if (!byHand()) openCamera(); follow(); play.session.start(); }
/** The next lesson, at once: he is standing there already. Only the last of these pages is drawn. */
function ahead() {
  const next = upNext();
  still = true;
  if (next) { play.session.back(); choose(next.lesson.id); } else play.next();
  if (play.session.state.phase === 'lesson') begin();
  still = false;
  draw();
}
let still = false;
/** The coach and the small film follow the movement that comes now. */
function follow() {
  const s = play.session.state;
  advised = null;
  before = days()?.today ?? null;
  if (lens) { lens.fix = null; lens.clear(); }
  if ('lesson' in s) coach.begin({ exercise: s.lesson.spec.exercise, rules: s.lesson.spec.rules, move: s.move ?? undefined, repsPerSet: s.lesson.spec.repsPerSet, best: best(s.lesson.spec.exercise) });
}

// AirPods, when the Mac bridge runs. Everything works without them. On a public address the browser would ask to look for devices near you, so only when asked.
const bridge = 'ws://127.0.0.1:8765';
const linkAir = (url: string | null) => new AirLink(url, (sample) => {
  const s = play.session.state;
  if (document.hidden) return;
  // A wrist pulse is not a head reading. Keep mismatched sensors out of the grade.
  if (at === 'fight') {
    if (!friends && !practice && spot === 'wrist') fight?.air(sample);
    return;
  }
  if (!practice && s.phase !== 'home' && (s.lesson.spec.airpods ?? 'ears') === spot) play.air(sample);
});
let air = linkAir(params.has('airpod') || ['localhost', '127.0.0.1'].includes(location.hostname) ? params.get('airpod') || bridge : null);

/** The last game, for the coach: what it was, and what is known about it. */
let last: { spec: GameSpec; facts: ReturnType<typeof nowOf> } | null = null, told: SessionState | null = null;

/** Where the player is. The session knows most of it. The other pages lie over the home page. */
type Over = 'start' | 'plan' | 'done' | 'sports' | 'fight' | 'study' | 'any' | 'progress' | 'pods' | 'locker' | 'talk';
type Place = 'home' | Over | 'lesson' | 'framing' | 'play' | 'replay' | 'result';
let over: Over | null = null, at: Place | null = null, built: unknown = null;
function where(): Place {
  const { state: s } = play.session;
  if (s.phase === 'home') return over && !broken.has(over) ? over : 'home';
  if (s.phase === 'lesson') return 'lesson';
  if (play.replay) return 'replay';
  return s.phase === 'result' ? 'result' : s.phase === 'getReady' ? 'framing' : 'play';
}
function go(to: typeof over) { if (to === 'any') openCamera(); over = to; draw(); }
/** To a page from anywhere, also out of a game. */
function visit(to: typeof over) {
  if (to === 'pods' && !air.url) air = linkAir(bridge);
  planning?.abort();
  planning = null;
  over = to;
  if (isActive(play.session.state)) play.session.stop();
  if (play.session.state.phase === 'home') draw(); else play.session.back();
}
/** From left to right in the top bar, and then deeper into a game. */
const ORDER: Place[] = ['start', 'home', 'plan', 'done', 'talk', 'sports', 'fight', 'study', 'any', 'progress', 'locker', 'pods', 'lesson', 'framing', 'play', 'replay', 'result'];
const TAB: Partial<Record<Place, Page>> = { home: 'learn', plan: 'learn', done: 'learn', talk: 'learn', lesson: 'learn', result: 'learn', sports: 'sports', study: 'sports', any: 'sports', progress: 'progress', locker: 'athlete', pods: 'pods' };
const bar = topBar(document.body, { go: (to) => (to === 'learn' ? learn() : visit(to === 'athlete' ? 'locker' : to)) });

/** Where the player wears the AirPod. */
const SPOT = 'somatic-air-spot', WORN: Record<Spot, string> = { ears: 'in your ears', wrist: 'on your wrist', waist: 'at your waist', foot: 'on your foot', pocket: 'in your pocket' };
let podsPage: ReturnType<typeof podsScreen> | null = null, spot: Spot = safe('AirPods place', () => localStorage.getItem(SPOT)) as Spot;
if (!(spot in WORN)) spot = 'foot';

/** Opens the lesson of a sport that comes next. */
function train(way: Way | null, has: Exercise[] = []) {
  usePath(way);
  over = null;
  const { currentLesson: now } = play.session, l = upNext()?.lesson ?? (now && (!has.length || has.includes(now.spec.exercise)) ? now : way?.lessons[0]);
  if (l) choose(l.id); else draw();
}
const LOOKS: Record<SportId, Exercise> = { jump: 'broadjump', pushups: 'pushup', squats: 'squat', boxing: 'punch', coach: 'squat', form: 'highjump' };
let looks: Exercise | BallSkill | null = 'broadjump', sports: ReturnType<typeof sportsScreen> | null = null, progressPage: ReturnType<typeof progressScreen> | null = null, starting: ReturnType<typeof startScreen> | null = null, study: ReturnType<typeof studyScreen> | null = null, anyPage: ReturnType<typeof anyScreen> | null = null, fight: ReturnType<typeof fightScreen> | null = null;
const ballPreviews = new Map<BallSkill, View>();
/** The court knows most movements itself. Boxing and the ball sports bring their own. Null: he stands. */
const shown = () => (looks === 'punch' ? boxing : looks ? ballPreviews.get(looks as BallSkill) ?? null : company);
function look(kind: Exercise | BallSkill | null) {
  looks = kind;
  if (!court || at !== 'sports') return;
  show({ k: 'scene', name: 'plan' });
  if (kind === 'shot' || kind === 'pound' || kind === 'throw') {
    show({ k: 'move', name: null });
    // Keep 3D sport previews off the critical path for the home and camera pages.
    void import('./cloud/ball-view').then(({ ballView }) => {
      if (at !== 'sports' || looks !== kind) return;
      let preview = ballPreviews.get(kind);
      if (!preview) { preview = ballView(kind); ballPreviews.set(kind, preview); }
      stage?.show(preview);
    }).catch(() => { if (at === 'sports' && looks === kind) stage?.show(null); });
    return;
  }
  show({ k: 'move', name: kind === 'punch' ? null : kind });
  stage?.show(shown());
}
function openSport(id: SportId) {
  if (id === 'coach' || id === 'form') { location.href = id === 'coach' ? './follow.html' : './app.html'; return; }
  const kind = LOOKS[id], own = course.path;
  if (id === 'jump') train(own && isJump(own.exercise) ? own : HOME[0]);
  else train([...SPORTS, ...UNITS].find((u) => u.lessons.some((l) => l.spec.exercise === kind)) ?? null, [kind]);
}

/** Opens the lesson that trains what the film showed. The study speaks of the skills of the broad jump. */
function practise(skill: string) {
  const l = savedPath('jump further', '', 'study').lessons.find((l) => l.skill === skill);
  usePath(HOME[0]);
  over = null;
  if (l) play.session.begins(l); else train(HOME[0], ['broadjump']);
}

/** The first visit: the path is written while the player reads, and used when he starts. */
let begun: Way | null = null, writing: AbortController | null = null;
async function write(a: Answers) {
  writing?.abort();
  const mine = (writing = new AbortController());
  if (wayOf(a.goal).to === 'form') {
    begun = null;
    return starting?.draw({ lessons: [], building: false, note: 'Choose a lesson or check your form.' });
  }
  begun = sportOf(a.goal) ?? null;
  if (begun) return starting?.draw({ title: begun.title, lessons: begun.lessons, building: false });
  starting?.draw({ lessons: [], building: true });
  const made = await plan(forPlan(a), (part) => { if (writing === mine) starting?.draw({ title: part.title, lessons: part.lessons, building: true }); }, mine.signal);
  if (writing !== mine) return;
  // His own words, without what the first visit adds for the AI.
  begun = { ...made, goal: a.goal };
  course = { ...course, path: { ...made, goal: a.goal } };
  starting?.draw({ title: made.title, lessons: made.lessons, building: false, note: made.note });
}
function started(a: Answers) {
  writing = null;
  if (a.heightCm) try { localStorage.setItem(HEIGHT, String(a.heightCm)); } catch { /* Then it is only for now. */ }
  const route = wayOf(a.goal);
  if (route.to === 'form') return openForm(route.door);
  if (a.camera === 'practice' && !practice) {
    try { sessionStorage.setItem(FIRST, JSON.stringify({ course, begun } satisfies First)); } catch { /* Then practice starts with the lessons that are always there. */ }
    location.search = '?practice';
    return;
  }
  keep(course);
  if (!practice) void camera.start(undefined, true).then(() => {
    // The iPhone comes first by itself. Who picked the laptop's own camera gets that one.
    const own = a.camera === 'mac' && camera.state.cameras.find((c) => !/iphone|continuity/i.test(c.label));
    if (own && camera.state.current?.id !== own.id) void camera.choose(own.id);
  });
  arrive(begun);
}

/** Today's plan when the last game began. When that game finished the day, he jumps on to tomorrow before home comes. */
let before: Today | null = null, ended: { plan: DayPlan; from: number } | null = null, planPage: ReturnType<typeof planScreen> | null = null, ending: ReturnType<typeof dayDone> | null = null;
function dayEnds() {
  const plan = before && days(), was = before;
  before = null;
  if (!plan || !was || was.finished || !plan.today.finished || plan.today.day?.n !== was.day?.n) return;
  ended = { plan, from: was.streak };
  over = 'done';
}


/** What each place shows. `once` is for a screen that must not be built again under the player's hand: only when its value changes. */
interface Shown { draw(): void; leave?(): void; once?(): unknown; view?(): View | null; inset?: () => { top?: number; bottom?: number; left?: number; right?: number } }
const besideWords = () => ({ left: Math.min(innerWidth * 0.46, 640) + 48, right: 24 });
const game: Shown = {
  // The feet stand above the words.
  view: () => player, inset: () => ({ top: innerHeight * 0.14, bottom: innerHeight * 0.27 }),
  draw() {
    const s = play.session.state;
    if (!('game' in s)) return;
    const { spec } = s.lesson, dark = !madeUp() && !play.handOnly && !['live', 'starting'].includes(camera.state.phase), why = dark ? camera.state.text : play.facing ? TURN : s.phase !== 'getReady' ? null : !madeUp() && !play.handOnly && performance.now() - lookedAt > 700 ? 'One moment.' : s.message;
    const clip = play.stuck ? clipDoor(spec.exercise, s.move) : null;
    // The help card says it all by itself.
    gameScreen(host, s.phase === 'getReady' && why && !play.stuck ? { ...spec, why } : spec, s.game, { saved: s.saved, stuck: play.stuck && { ...play.stuck, trouble: camera.state.why ?? (trackerFailed ? 'tracker' : null) }, onSample: () => play.sample(), onSkip: () => play.skip(),
      lastJump: s.lastJump,
      attempts: s.reps,
      onRetryCamera: openCamera, onClip: clip ? () => openForm(clip) : undefined,
      astra: astraNow(spec), back: play.back, stepped: play.lastClip()?.stepped, says: over3d, jumping: coach['body'] === 'push', drill: play.loop?.step === 'drill' ? play.loop.tries.at(-1) ?? null : null });
  },
};
/** The feet stand above the words of this page, however many they are. */
const overWords = (usual: number) => { const top = host.querySelector('.sp-foot')?.getBoundingClientRect().top; return top ? innerHeight - top + 16 : usual; };
const places: Record<Place, Shown> = {
  home: {
    view: () => (days() ? world : trail),
    draw() {
      const s = play.session.state, plan = days();
      if (court && at === 'home') stage?.show(places.home.view!());
      homeScreen(host, {
        units: path ? [path] : HOME, progress: s.progress, now: new Date(), busy: !!planning || (s.phase === 'home' && s.busy), writing: planning && asking, by: plan && writtenBy(path), error: s.message ?? (plan ? null : path && [path.why, path.note].filter(Boolean).join(' ')),
        trail: court ? trail : null, onGoal: (g) => void onGoal(g), onLesson: choose, onTalk: () => go('talk'), climb: jumped(path?.exercise ?? 'broadjump'),
        plan, world: court ? world : null, onStep: take, onPlan: () => go('plan'),
      });
    },
  },
  plan: {
    view: () => world, leave() { planPage?.leave(); planPage = null; },
    draw() {
      const plan = days(), on = { by: plan?.madeUp ? null : writtenBy(path), world: court ? world : null, onBack: () => go(null), onStart: (step: Step) => (step.lesson ? take(step) : go(null)) };
      if (!plan) throw new Error('There is no plan to show');
      planPage ??= planScreen(host, plan, on);
      planPage.draw(plan, on);
    },
  },
  done: {
    once: () => true, view: () => world, leave() { ending?.leave(); ending = null; },
    draw() {
      const { plan, from } = ended!;
      // He can only jump while the runway is there.
      if (court) stage?.show(world);
      ending = dayDone(host, { plan, day: plan.today.day!.n, streak: { from, to: plan.today.streak }, world: court ? world : null, onDone: () => go(null) });
    },
  },
  start: {
    once: () => true, view: () => company, inset: besideWords, leave() { starting?.leave(); starting = null; },
    draw() { starting = startScreen(host, { build: (a) => void write(a), done: started }); starting.draw({ lessons: [], building: false }); },
  },
  sports: {
    view: shown, inset: sportsRoom, leave() { sports?.leave(); sports = null; },
    draw() {
      sports ??= sportsScreen(host, {
        compete: () => { void import('./screens/competition').then(({ chooseEvent }) => {
          if (at === 'sports') chooseEvent(id => openForm('app.html?compete=' + id));
        }); },
        check: skill => openForm('app.html?skill=' + skill + '&check'), look: (id) => look(LOOKS[id]), open: openSport, study: () => go('study'), any: () => go('any'), fight: () => go('fight'), back: () => go(null),
        // Taught by the form coach. He has no shot or throw of his own here, so he stands and waits.
        ball: { look, open: (skill) => openForm(`app.html?skill=${skill}`) } });
      sports.draw({ progress: play.session.state.progress, lessons: ALL });
    },
  },
  study: {
    once: () => true, view: () => study?.view ?? floor, inset: () => study?.inset() ?? {}, leave() { study?.leave(); study = null; },
    draw() {
      study = studyScreen(host, {
        // A film shows a real person, also in practice.
        height: () => Number(tall()) || null, onHeight: setHeight, stream: () => camera.stream,
        open: practice ? undefined : async () => { await camera.start(undefined, true); return camera.stream; },
        astra: () => auto.state.on === true, onAstra: (on) => auto.set(on),
        onInset: frame, onPractise: practise, onBack: () => go('sports'),
      });
    },
  },
  any: {
    view: () => anyPage?.view ?? player, inset: () => ({ top: 70, bottom: 190 }), leave() { anyPage?.leave(); anyPage = null; },
    draw() {
      anyPage ??= anyScreen(host, { video, sheets: practice ? null : auto.keeper, onBack: () => go('sports'), onLesson(goal) { go(null); void onGoal(goal); } });
      anyPage.draw({ sees: practice || performance.now() - seenAt < 700, height: practice ? MADE_UP_HEIGHT : Number(tall()) || null, astra: !practice && astra.ready && auto.state.on === true });
    },
  },
  fight: {
    once: () => true, view: () => fight?.view ?? company, leave() { fight?.leave(); fight = null; },
    draw() {
      film.stop(); filmed = null;
      if (camera.state.phase === 'live' && !params.has('versus')) beginTracking();
      fight = fightScreen(host, { practice, sound: feel, stage: loaded.then(() => { if (!stage) throw new Error('3D unavailable'); return stage; }), avatar: loadAvatar(),
        progress: () => play.session.state.progress, keep(p) { if (!practice) saveProgress(p); play.open(p, path?.lessons ?? ALL); },
        air: () => spot === 'wrist' ? air.state(performance.now()).status : 'off',
        onCamera: openCamera, preview: video, friends: params.has('versus'), onFriends: trackFriends,
        camera: () => trackerFailed ? 'lost' : camera.state.phase, onBack: () => go('sports') });
    },
  },
  progress: {
    view: () => floor, leave() { progressPage?.leave(); progressPage = null; },
    draw() {
      progressPage ??= progressScreen(host, { history: practice ? undefined : historyButton(readings), onPractise: (id) => { over = null; choose(id); }, onJump: (kind) => { over = null; void play.session.goal(kind === 'broadjump' ? 'broad jump' : 'high jump'); }, onStudy: () => go('study') });
      progressPage.draw({ course, progress: play.session.state.progress, lessons: path?.lessons ?? ALL, now: new Date(), practice });
    },
  },
  pods: {
    view: () => podsPage?.view ?? company, inset: () => podsPage?.inset() ?? {}, leave() { podsPage?.leave(); podsPage = null; },
    draw() {
      podsPage ??= podsScreen(host, { onSpot(s) { spot = s; try { localStorage.setItem(SPOT, s); } catch { /* Then it is only for now. */ } draw(); }, onDone: () => go(null), onPlay: (kind) => (kind === 'punch' ? openSport('boxing') : train(HOME[0], ['broadjump'])) });
      podsPage.draw({ link: air, spot });
    },
  },
  locker: {
    once: () => true, view: () => locker, inset: () => ({ right: 528 }),
    draw() {
      const avatar = loadAvatar();
      locker = new Locker();
      locker.wear(avatar);
      lockerScreen(host, { avatar, onPart: (p) => locker.focus(p), onDone: () => go(null), words: wear, onChange(a) { if (court) stage?.wear(a); locker.wear(a); saveAvatar(a); } });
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
    // Built again once when Astra answers that she is there: only then the page can ask about the pictures.
    once: () => { const s = play.session.state; return s.phase === 'lesson' && (astra.ready ? s.lesson : s.lesson.id); }, inset: () => ({ top: 92, bottom: overWords(250) }),
    // The court can show jumps, squats and push-ups.
    view: () => { const s = play.session.state; return s.phase === 'lesson' && s.lesson.spec.exercise === 'punch' ? boxing : s.phase === 'lesson' && s.move && s.move !== MOVES.squat && s.move !== MOVES.pushup ? company : null; },
    // The tracker loads while the player reads, so the game does not wait for it.
    draw() { const s = play.session.state; beginTracking(); if (court && at === 'lesson') stage?.show(places.lesson.view!()); if (s.phase === 'lesson') lessonScreen(host, s.lesson, { onStart: begin, onBack: () => play.session.back(), height: practice ? MADE_UP_HEIGHT : Number(tall()) || null, onHeight: setHeight, onQuestion: () => { if (court) stage?.show(floor); },
      astra: practice || !astra.ready || !auto.watches(s) ? null : { on: auto.state.on, set: (on) => auto.set(on) } }); },
  },
  framing: game, play: game, replay: { ...game, view: () => replay?.view ?? player, inset: () => ({ top: innerHeight * 0.12, bottom: innerHeight * 0.2 }) },
  result: {
    // Built again when Astra has judged a set: she may take out what was none.
    once: () => play.loop?.step ?? (auto.verdicts.length ? auto.verdicts : play.session.state), inset: () => ({ left: innerWidth * 0.36, top: 92, bottom: overWords(230) }),
    draw() {
      const s = play.session.state, { session } = play;
      if (play.loop && (play.loop.step === 'weakest' || play.loop.step === 'result')) return loopScreen(host, play.loop, { onGo() { play.go(); follow(); }, onStop: () => session.back(), onNext: ahead });
      if (s.phase !== 'result') return;
      // On a plan the days say what comes next. After the last lesson of today that is home.
      const lesson = s.source === 'lesson', plan = lesson && !!days(), next = lesson ? session.currentLesson : null, up = plan ? upNext() : null;
      const seen = auto.counted(s.reps, s.lesson.spec.exercise);
      resultScreen(host, s.lesson.spec, s.game, seen.reps, {
        lastJump: s.lastJump, out: seen.line, verdict: (r) => auto.verdict(r.n), clean: (r) => auto.verdict(r.n)?.clean, calm: at === 'result',
        saved: s.saved, earned: auto.won(s.lesson.spec, s.reps, s.earned), path: lesson && !plan ? { lessons: path?.lessons ?? ALL, progress: s.progress, id: s.lesson.id } : undefined, onAgain: begin, onNew: () => session.back(),
        nothing: s.nothing, madeUp: s.madeUp, astra: auto.state, next: up, onNext: plan && !up ? undefined : ahead,
        // Home, where the athlete jumps to the next plate.
        onContinue: plan || (next && next.id !== s.lesson.id) ? () => session.back() : undefined,
      });
    },
  },
};
/** What the long flight shows just now, for the caption. */
let over3d: string | null = null;
const frame = () => { if (at) show({ k: 'inset', top: 0, bottom: 0, left: 0, right: 0, ...places[at].inset?.() }); };
addEventListener('resize', frame);

let deep = false;
addEventListener('popstate', () => { if (deep) { deep = false; if (at !== 'home') visit(null); } });

function draw() {
  if (still) return;
  // The ring has its own animation and controls. Do not paint the entire home
  // session or inspect storage on each camera status change and clock tick.
  if (at === 'fight' && over === 'fight' && fight && play.session.state.phase === 'home') {
    camera.hold = fight.now.place === 'fight' || fight.now.place === 'train';
    return;
  }
  const s = play.session.state;
  behind(at === 'fight' ? 'punch' : at === 'sports' ? (looks === 'pound' || looks === 'shot' || looks === 'throw' ? null : looks) : 'lesson' in s && s.lesson ? s.lesson.spec.exercise : path?.exercise, at);
  safe('Astra', () => { auto.phase(s, madeUp()); advise(); });
  if (!practice) safe('Save readings', () => readings.observe(s, auto.state, madeUp()));
  camera.hold = (isActive(s) && at !== 'framing') || (at === 'fight' && (fight?.now.place === 'fight' || fight?.now.place === 'train'));
  if ('game' in s && s !== told) { told = s; last = { spec: s.lesson.spec, facts: nowOf(s, play.missed) }; }
  if (!only) {
    if (s.phase === 'home' && !over) dayEnds();
    const to = where(), place = places[to], key = place.once?.(), moved = to !== at;
    if (moved && at) safe(`${at} leaving`, () => places[at!].leave?.());
    if (moved || !place.once || key !== built) {
      built = key;
      const paint = () => { if (moved && at) change(host, () => place.draw(), ORDER.indexOf(to) < ORDER.indexOf(at) ? -1 : 1); else place.draw(); };
      if (over === to) { safe(to, paint); if (broken.has(to)) return go(null); } else paint();
    }
    if (moved) {
      at = to;
      syncJumpRecorder();
      frame();
      document.body.classList.toggle('barred', !!TAB[to]);
      // The browser's Back goes home before it leaves the page.
      if (to !== 'home' && to !== 'start' && !deep) { deep = true; history.pushState(null, ''); }
      if (court && to !== 'replay') { stage?.show(place.view?.() ?? null); if (to === 'sports') look(looks); }
      if (lens && to === 'play') lens.clear();
    }
    // A new jump can come while the last one still plays.
    const next = to === 'replay' ? replay : null;
    if (next !== onStage) {
      lead?.stop();
      lead = null;
      over3d = null;
      onStage?.stop();
      if (next) {
        const start = (short = false) => { lead = null; stage?.show(next.view); next.start(document.body, short); };
        // The best jump: once around it in the air, and then its marks.
        if (stage && next.full && (madeUp() || filming)) lead = sweepFirst(stage, next.clip, madeUp() ? null : filming, () => start(true), { madeUp: madeUp(), onWords: (text) => { over3d = text; } });
        else start();
      }
      onStage = next;
    }
    if (lens) {
      const game = !sample() && !play.handOnly && (isActive(s) || to === 'replay');
      if (!game || camera.state.phase !== 'live') lens.state = 'off';
      else if (lens.state === 'off') lens.state = 'looking';
      // The help for a player who is not seen stands where the big film would be, and says the same words.
      lens.size = !game ? 'hidden' : to === 'framing' && !play.stuck ? 'big' : 'small'; lens.say(play.stuck || ('lesson' in s && isPushup(s.move)) ? '' : null);
      // Push-ups right in front of the laptop have no feet in the picture. A plank, which also counts as push-up, needs the whole body.
      if ('lesson' in s && s.lesson) lens.need = isPushup(s.move) || isHit(s.lesson.spec.exercise) ? 'arms' : 'body';
    }
  }
  if (at === 'result') safe('Astra on the result', () => resultAstra(host, auto.state));
  // The words of the game make room for the long flight.
  host.querySelector('.sp-game')?.toggleAttribute('data-sweep', !!lead);
  if (pick) safe('camera choice', () => pick.draw(camera.state, {
    needed: at === 'framing' && !play.handOnly,
    clip: at === 'framing' && 'lesson' in s ? clipDoor(s.lesson.spec.exercise, s.move) : null,
  }));
  safe('bar', () => bar.draw({ page: (!only && at && TAB[at]) || null, air: air.state(performance.now()), worn: WORN[spot], progress: s.progress, now: new Date() }));
  if (playing() && !sample()) coach.phase(at === 'framing' ? 'framing' : at === 'replay' ? 'replay' : at === 'result' ? 'done' : s.phase === 'rest' ? 'rest' : 'ready');
  corner(s);
}

function corner(s: typeof play.session.state) {
  const spec = 'lesson' in s ? s.lesson.spec : null, clip = 'lastJump' in s ? s.lastJump : null, cm = tall();
  panel.update({
    hidden: at === 'locker' || at === 'start' || at === 'fight', madeUp: madeUp(),
    camera: camera.state, fps, sound: feel.on, active: isActive(s), tracking: !!read,
    path: at === 'home' && !!path,
    byHand: byHand(),
    ask: (at === 'any' || (at === 'framing' && auto.watches(s))) && !madeUp() && astra.ready && auto.state.on === null, look: at === 'any' && !practice ? auto.state : null,
    // While the player is stuck the game says why, in big.
    lines: play.stuck ? [] : [
      play.missed, 'saveError' in s ? s.saveError : null,
      !practice && spec?.exercise === 'broadjump' && !cm ? 'Add your height in Camera to estimate distance. We can still check your form.' : null,
      clip?.cut ? 'You landed outside the picture. Start one step further back.' : null,
      clip?.exercise === 'broadjump' && clip.rep.distanceCm != null && clip.distanceErrorCm != null ? `Estimated distance ±${Math.ceil(clip.distanceErrorCm)} cm.${clip.distanceErrorCm > clip.rep.distanceCm / 4 ? ' Jump across the picture for a closer estimate.' : ''}` : null,
      clip?.exercise === 'highjump' && clip.heightError ? `The height can be ${Math.ceil(clip.heightError)} cm off, because of the camera's frame rate.` : null,
    ],
    astra: !madeUp() && auto.watches(s) ? { ...astra, look: auto.state, can: auto.can, done: at === 'result', set: !!spec && !isJump(spec.exercise) } : null,
  });
}

// The camera, and the body in it.
const steady = new Steady();
let acceptAfter = 0;
let read: Awaited<ReturnType<typeof createPoseWatcher>> | null = null, seenAt = 0, lookedAt = -Infinity, bodies = 0;
/** `f` is what the tracker saw: it is measured, kept for Astra and heard by the coach. `figure` is the steadied body, for the screen. */
function body(f: PoseFrame, figure = f) {
  seenAt = lookedAt = performance.now();
  auto.body(f);
  bodies++;
  upright.see(figure);
  if (playing() && !sample()) coach.frame(f, seenAt);
  fight?.body(f);
  if (at === 'any') { anyPage?.frame(figure); if (!practice) auto.keeper.body(f); }
  play.body(f, undefined, figure);
}
// Starting a lesson can require tens of megabytes of model data. Do not
// compete with the first render, onboarding or practice for that bandwidth.
let loadingTracker = false, trackerFailed = false, trackerGeneration = 0, friends = false;
function trackFriends(two: boolean, leaving = false) {
  if (friends === two) return;
  friends = two;
  // A solo camera and a two-person camera must never compete for the same frames.
  trackerGeneration++; read?.close(); read = null; loadingTracker = trackerFailed = false;
  if (!leaving && (camera.state.phase === 'live' || camera.state.phase === 'starting')) beginTracking();
}
function beginTracking() {
  if (practice || read || loadingTracker) return;
  loadingTracker = true;
  trackerFailed = false;
  const generation = ++trackerGeneration;
  const fail = () => {
    if (generation !== trackerGeneration) return;
    trackerGeneration++;
    loadingTracker = false;
    trackerFailed = true;
    read?.close(); read = null;
    draw();
  };
  if (friends) {
    read = watchPair(([one, two]) => {
      if (generation !== trackerGeneration || document.hidden || camera.state.phase !== 'live' || at !== 'fight') return;
      const t = (one ?? two)?.t;
      if (t !== undefined && (t < acceptAfter || performance.now() - t > 400)) return;
      fight?.pair(one, two);
    }, fail);
    loadingTracker = false;
    return;
  }
  const timeout = setTimeout(fail, 25000);
  void createPoseWatcher(params.get('model') === 'lite' ? 'lite' : 'full', (f) => {
    if (generation !== trackerGeneration || document.hidden || camera.state.phase !== 'live' || (f && f.t < acceptAfter)) return;
    if (at === 'fight') { if (!f || performance.now() - f.t <= 400) fight?.body(f); return; }
    lookedAt = performance.now();
    play.picture(lookedAt);
    const now = play.session.state;
    steady.boxing = ('lesson' in now && now.lesson?.spec.exercise === 'punch');
    const g = steady.push(f, lookedAt);
    lens?.draw(g, lookedAt);
    // With all joints guessed the tracker saw nobody, or somebody else walked by.
    if (g) { if (f && g.guessed.length < 33) body(f, g); else play.figure(g); }
  }).then((r) => {
    clearTimeout(timeout);
    if (generation !== trackerGeneration) return r.close();
    read = r;
    loadingTracker = false;
    draw();
  }, () => { clearTimeout(timeout); fail(); });
}

// Only jumps need the overlapping MP4 buffers. The last clip may still
// be finishing when replay starts, so keep the stream through the result.
function syncJumpRecorder() {
  const state = play.session.state;
  const jumping = 'lesson' in state && !!state.lesson && isJump(state.lesson.spec.exercise);
  if (!jumping || practice || at === 'fight') {
    if (filmed) { film.stop(); filmed = null; }
    return;
  }
  if (camera.state.phase === 'live' && camera.stream && camera.stream !== filmed && film.start(camera.stream)) filmed = camera.stream;
}
const camera = new Camera(video, (t) => {
  if (at === 'fight') { if (!document.hidden) read?.(video, t); return; }
  if (filmed) film.saw(t);
  auto.saw(video, t);
  if (at === 'any' && !practice) auto.keeper.saw(video, t);
  // The film study reads its own film: two at once are slow.
  if (!document.hidden && (only || at === 'any' || at === 'lesson' || at === 'play' || at === 'framing' || at === 'replay')) read?.(video, t);
}, (c) => {
  if (c.phase === 'starting') beginTracking();
  if (c.phase !== 'live') { acceptAfter = performance.now(); if (c.phase !== 'starting') play.session.cameraLost(); film.stop(); auto.keeper.stop(); filmed = null; }
  else syncJumpRecorder();
  $('camera-status').textContent = c.text;
  draw();
});

// A worker can finish an old camera picture while the page is hidden or coming back.
document.addEventListener('visibilitychange', () => {
  acceptAfter = performance.now();
  if (document.hidden) play.session.pause();
  else play.session.resume();
});
let restoreCamera = false;
addEventListener('pagehide', (event) => {
  if (!event.persisted) { trackerGeneration++; read?.close(); }
  restoreCamera = !practice && ['starting', 'lost', 'live'].includes(camera.state.phase);
  play.session.pause();
  camera.stop();
  air.stop();
});
addEventListener('pageshow', (event) => {
  if (!event.persisted) return;
  acceptAfter = performance.now();
  if (air.url) air = linkAir(air.url);
  if (restoreCamera) void camera.start();
  play.session.resume();
});

addEventListener('keydown', (e) => {
  if (only || at === 'fight' || e.metaKey || e.ctrlKey || e.altKey || e.repeat || (e.target as Element).closest?.('input, select, textarea')) return;
  const key = e.key.toLowerCase();
  if (key === 'h') learn();
  else if (key === 'r') { whole = true; play.again(); whole = false; }
  else if (key === 'f') void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
});

// Also out of the boxes that keep their keys to themselves. Some pages have their own Esc.
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || only || ['sports', 'any', 'start', 'plan', 'done', 'fight'].includes(at ?? '') || document.querySelector('dialog[open], .cp-panel:not([hidden]), .locker.ready')) return;
  // The film study closes one jump first, and then itself.
  if (at === 'study') setTimeout(() => { if (!e.defaultPrevented && at === 'study') go('sports'); });
  else if (at === 'home') (document.activeElement as HTMLElement | null)?.blur?.();
  else if (isActive(play.session.state)) play.session.stop();
  else visit(null);
}, true);

// The choice of cameras, the line that says which one is used now, and help when there is none.
const pick = practice || only ? null : safe('camera choice', () => cameraPick(document.body, {
  preview: (id) => camera.preview(id), endPreviews: () => camera.endPreviews(), choose: (id) => void camera.choose(id), again: () => void camera.start(undefined, true),
  openClip: openForm,
  practice: () => { location.search = '?practice'; },
}));

// Nothing saved: this is the first visit. ?start shows it again.
const trainNow = params.get('train');
const spar = trainNow === 'boxing';
const direct = trainingTarget(trainNow);
if (!direct && !spar && (params.has('start') || (!practice && !only && !course.path && !course.marks.length && !tall() && !loadProgress().xp))) over = 'start';
usePath(path, practice ? someone?.progress ?? newProgress() : loadProgress());
if (spar) go('fight');
else if (direct?.door) openForm(direct.door);
else if (direct?.goal) void play.session.goal(direct.goal);
else if (first && !first.opened) {
  safe('first path', () => sessionStorage.setItem(FIRST, JSON.stringify({ ...first, opened: true } satisfies First)));
  arrive(path);
}
feel.prepare();
press();
host.addEventListener('click', (e) => { if ((e.target as Element).closest('button')) feel.tap(); });

if (practice) {
  $('camera').hidden = true;
  const player = new MadeUp((f) => body(f));
  setInterval(() => { if (!document.hidden) player.step(performance.now(), play.session.state, !!play.replay); }, 33);
} else {
  const from = params.get('video');
  // The studio and avatar editor can open without a camera prompt or model download.
  if (from) void camera.film(from);
  else if (only) void camera.start();
  const look = () => void astraReady().then((a) => { const now = a.ready !== astra.ready || a.text !== astra.text; astra = a; if (now) draw(); });
  look();
  setInterval(look, 30_000);
}
setInterval(() => {
  if (document.hidden) return;
  const now = performance.now();
  play.tick(now);
  // Without new pictures nobody knows whether the player is there, so the coach does not ask.
  if (playing() && !sample() && (practice || play.replay || play.session.state.phase === 'result' || now - lookedAt < 700)) coach.tick(now);
  draw();
}, 100);
setInterval(() => { if (!document.hidden && sample()) play.tick(performance.now()); }, 33);
const visor = () => { signal.talk.value = level(); requestAnimationFrame(visor); };
visor();

// For the checks in tests/page.check.ts.
Object.assign(window, { somatic: { camera, stage, play, auto, moments, said, get bodies() { return bodies; } } });
