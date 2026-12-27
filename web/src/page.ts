import '@fontsource-variable/saira/wdth.css';
import './style.css';
import type { FromStage, ToStage } from '../../mobile/src/link';
import { Camera } from './camera';
import { CourtStage } from './cloud/scene';
import { ask, astraReady, type AskState } from './coach';
import { controls } from './controls';
import { feel } from './feel';
import { FilmKeeper, type JumpFilm } from './film';
import { plan, savedPath, type GoalPath } from './goal';
import { HeadReader, listenToBridge } from './head';
import { newProgress, UNITS } from './learn';
import { loadProgress, saveProgress } from './learn/storage';
import type { JumpClip } from './contract';
import { MadeUp } from './madeup';
import { findMove } from './moves';
import { isActive, Play } from './play';
import { createPoseReader } from './pose';
import { gameScreen, lessonScreen, pathScreen, resultScreen } from './screens';
import { assess } from './screens/stats';
import type { PoseFrame } from './types';

/** The Somatic page: ?practice runs it with a made-up player and no camera, ?camera shows only the camera and the 3D body. */
const params = new URLSearchParams(location.search), practice = params.has('practice'), only = params.has('camera');
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const HEIGHT = 'somatic.height', MADE_UP_HEIGHT = 178;
/** Astra looks at pictures up to 0.6 s after the landing, and a recording loses its last moments. */
const FILM_BEFORE = 500, FILM_AFTER = 900;

document.title = 'Somatic';
$('sheet').remove();
document.querySelector('main')!.style.display = 'block';
$('stage').style.height = '100%';
$('prompt').textContent = '';
const video = $<HTMLVideoElement>('video'), host = $('screens');

// The 3D court. Until its body has loaded, only the last scene and movement matter.
let court = false, fps = 0;
const waiting = new Map<string, ToStage>();
const stage = new CourtStage($('stage'), (m: FromStage) => {
  if (m.k === 'moment') play.moment(m.at);
  else if (m.k === 'fps') fps = m.v;
  else if (m.k === 'error') console.error(m.text);
});
$('stage').querySelector('canvas')!.style.cssText += 'width:100%;height:100%';
const show = (m: ToStage) => { if (court) stage.take(m); else if (m.k === 'scene' || m.k === 'move' || m.k === 'inset') waiting.set(m.k, m); };
void stage.load().then(() => { court = true; waiting.forEach((m) => stage.take(m)); });

// The film of the last jump. It stays in this page until the player asks Astra about it.
const film = new FilmKeeper();
let filmed: MediaStream | null = null, shot: { clip: JumpClip; film: JumpFilm } | null = null, asked: AskState | null = null, cancel: (() => void) | null = null;
let astra: { ready: boolean; text: string | null } = { ready: false, text: null };
function forget() { cancel?.(); cancel = null; shot = null; asked = null; }

const play: Play = new Play({
  stage: show, sound: feel, draw,
  height: () => (practice ? MADE_UP_HEIGHT : Number(localStorage.getItem(HEIGHT)) || null),
  save: (p) => (practice ? true : saveProgress(p)),
  onJump(clip) {
    forget();
    if (filmed) void film.clip(clip.rep.start - FILM_BEFORE, clip.land + FILM_AFTER).then((f) => { if (f && play.lastClip() === clip) { shot = { clip, film: f }; draw(); } });
  },
});

let path: GoalPath | null = null, planning: AbortController | null = null;
function usePath(p: GoalPath | null) { path = p; play.open(play.session.state.progress, p?.lessons); }

/** Goals about a whole sport, where one word also names a move: "dunk a basketball" is about jumping, not shooting. */
const SPORT = /\b(dunk|punch|box(er|ing)?\b)/i;

async function onGoal(goal: string) {
  const found = findMove(goal);
  // A path is written for the four movements the game teaches, and for goals no camera can measure, such as a marathon: then it trains
  // the legs or arms for it. The session handles every other move itself.
  const taught = !found || SPORT.test(goal) || found.as === 'jump' || found.as === 'no' || (found.as === 'move' && (found.id === 'pushup' || found.id === 'squat'));
  if (!taught) return play.session.goal(goal);
  if (practice) return usePath(savedPath(goal));
  planning?.abort();
  const mine = (planning = new AbortController());
  draw();
  const answer = await plan(goal, undefined, mine.signal);
  if (planning !== mine) return;
  planning = null;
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

let drawn: unknown = null, framed = 0;
function draw() {
  const s = play.session.state, { session } = play;
  if (!only) {
    // The lesson and the result are built once, or their buttons would be replaced under the player's hand.
    if (s.phase === 'home') pathScreen(host, {
      units: path ? [path] : UNITS, progress: s.progress, now: new Date(), busy: !!planning || s.busy, error: s.message,
      onGoal: (g) => void onGoal(g), onLesson: (id) => session.choose(id),
    });
    else if (s.phase === 'lesson') { if (drawn !== s.lesson) lessonScreen(host, s.lesson, { onStart() { forget(); session.start(); }, onBack: () => session.back() }); }
    else if (s.phase !== 'result' || play.replay) gameScreen(host, s.message && s.phase === 'getReady' ? { ...s.lesson.spec, why: s.message } : s.lesson.spec, s.game, { saved: s.saved });
    else if (drawn !== s) {
      const next = s.source === 'lesson' ? session.currentLesson : null;
      resultScreen(host, s.lesson.spec, s.game, s.reps, {
        saved: s.saved, earned: s.earned,
        onContinue: next && next.id !== s.lesson.id ? () => { session.back(); session.choose(next.id); } : undefined,
        onAgain() { forget(); session.start(); }, onNew: () => session.back(),
      });
    }
    drawn = s.phase === 'lesson' ? s.lesson : s.phase === 'result' && !play.replay ? s : null;
  }
  const spec = 'lesson' in s ? s.lesson.spec : null, clip = 'lastJump' in s ? s.lastJump : null;
  // What the game screen covers, so the athlete's head and feet stay in view.
  const covered = !only && 'game' in s, inset = covered ? 1 : 0;
  if (inset !== framed) { framed = inset; show({ k: 'inset', top: covered ? innerHeight * 0.15 : 0, bottom: covered ? innerHeight * 0.23 : 0 }); }
  panel.update({
    camera: camera.state, fps, sound: feel.on, active: isActive(s), tracking: !!read,
    away: isActive(s) && performance.now() - seenAt > 1000,
    path: s.phase === 'home' || s.phase === 'lesson' ? path : null,
    lines: [
      play.missed, 'saveError' in s ? s.saveError : null,
      !practice && spec?.exercise === 'broadjump' && !localStorage.getItem(HEIGHT) ? 'No distance without your height. Type it here before you start.' : null,
      clip && spec && assess(spec.rules, clip.rep).outcome === 'unseen' ? 'Turn side on to the camera, so your knees and arms can be measured.' : null,
      clip?.exercise === 'highjump' && clip.heightError ? `The height can be ${Math.ceil(clip.heightError)} cm off, because of the camera's frame rate.` : null,
    ],
    astra: shot && !practice ? { ...astra, asked } : null,
  });
}

// The camera, and the body in it.
let read: Awaited<ReturnType<typeof createPoseReader>> | null = null, seenAt = 0, bodies = 0;
function body(f: PoseFrame) {
  seenAt = performance.now();
  bodies++;
  play.body(f);
}
const camera = new Camera(video, (t) => {
  film.saw(t);
  const f = read?.(video, t);
  if (f) body(f);
}, (c) => {
  if (c.phase !== 'live') { if (c.phase !== 'starting') play.session.cameraLost(); film.stop(); filmed = null; }
  else if (camera.stream && camera.stream !== filmed && film.start(camera.stream)) filmed = camera.stream;
  $('camera-status').textContent = c.text;
  draw();
});

play.open(practice ? newProgress() : loadProgress());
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
// AirPods, when the Mac bridge runs. Everything works without them.
listenToBridge(new HeadReader(), params.get('airpod') ?? 'ws://127.0.0.1:8765', (s) => { if (!practice) play.air(s); });
setInterval(() => { play.tick(performance.now()); draw(); }, 100);

// For the checks in tests/page.check.ts.
Object.assign(window, { somatic: { camera, stage, play, get bodies() { return bodies; } } });
