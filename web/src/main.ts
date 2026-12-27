import '@fontsource-variable/saira/wdth.css';
import './style.css';
import { AFTER, analyse, BEFORE, findLag, findShot, joint, poseAt, slopeAt, speedAt, turnSpeed, type Shot } from './analysis';
import { degrees, drawChart } from './chart';
import { HandReader } from './hand';
import { createPoseReader, onEachFrame } from './pose';
import { practiceFrame, practiceHand, swingFrame, swingHand } from './practice';
import { COLD, Stage, type Heat } from './stage';
import { sideJoints, type PoseFrame, type Side } from './types';

const params = new URLSearchParams(location.search);
const practice = params.has('practice');
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const video = $<HTMLVideoElement>('video'), chart = $<HTMLCanvasElement>('chart');

/** Speeds, in degrees per second, that count as fully lit in the 3D view. */
const FULL = { knee: 500, hip: 400, elbow: 600, hand: 1200 };
const SLOW = 0.22;
const REPLAY_FROM = -900, REPLAY_TO = 600;
const SWING_TIME = 9000;
/** Made-up AirPod delay in practice mode, so Match timing has something to find. */
const PRACTICE_DELAY = 90;

const saved = { side: 'follow-through.side', ghost: 'follow-through.ghost', lag: 'follow-through.lag' };
let side: Side = localStorage.getItem(saved.side) === 'left' ? 'left' : 'right';
let lag = practice ? 0 : Number(localStorage.getItem(saved.lag)) || 0;
let ghost: Shot | null = practice ? null : load();
let shot: Shot | null = null;
let replayStart = 0;
let lastAnchor = -Infinity;
let frames: PoseFrame[] = [];
let swingUntil = 0;
let note = '';
let noteUntil = 0;

const stage = new Stage($('stage'), side);
const hand = new HandReader(params.get('airpod') ?? 'ws://127.0.0.1:8765');

function load(): Shot | null {
  try { return JSON.parse(localStorage.getItem(saved.ghost) ?? 'null'); } catch { return null; }
}

function say(text: string, ms = 5000) { note = text; noteUntil = performance.now() + ms; }

const shifted = () => (lag ? hand.samples.map((s) => ({ t: s.t + lag, speed: s.speed })) : hand.samples);

function onFrame(f: PoseFrame) {
  frames.push(f);
  while (frames[0].t < f.t - 12000) frames.shift();
  if (shot || swingUntil) return;
  const at = findShot(frames, side, lastAnchor + 900);
  if (at === null) return;
  lastAnchor = at;
  const found = analyse(frames, shifted(), side, at, practice);
  if (found) startReplay(found);
}

function startReplay(s: Shot) {
  shot = { ...s, frames: soften(s.frames, s.planted) };
  replayStart = performance.now();
  stage.releaseCamera();
  const j = sideJoints(s.side), points: [number, number, number][] = [], heat: number[] = [];
  const l = s.handAirPod ?? s.handCamera;
  for (let ms = -500; ms <= 380; ms += 20) {
    points.push(joint(poseAt(shot.frames, s.anchor + ms), j.index));
    heat.push(Math.min(1, speedAt(l, ms) / FULL.hand));
  }
  stage.setTrail(points, heat, shiftFor(shot));
  describe();
}

/** Light smoothing for the replay, with the feet put back on the floor. Measurements use the original frames. */
function soften(input: PoseFrame[], planted: number): PoseFrame[] {
  return input.map((f, i) => {
    const near = input.slice(Math.max(0, i - 2), i + 3);
    const w = near.map((n) => Math.exp(-0.5 * ((n.t - f.t) / 28) ** 2)), sum = w.reduce((a, b) => a + b, 0);
    return { ...f, joints: f.joints.map((_, k) => near.reduce((a, n, q) => a + n.joints[k] * w[q], 0) / sum - (k % 3 === 1 ? planted : 0)) };
  });
}

/** Moves a shot so the player stands in the middle, or beside the ghost. */
function shiftFor(s: Shot): number {
  const j = sideJoints(s.side), start = poseAt(s.frames, s.anchor);
  return (ghost ? 0.55 : 0) - joint(start, j.hip)[0];
}

function heatAt(s: Shot, rel: number): Heat {
  return {
    knee: Math.min(1, speedAt(s.knee, rel) / FULL.knee), hip: Math.min(1, speedAt(s.hip, rel) / FULL.hip),
    elbow: Math.min(1, speedAt(s.elbow, rel) / FULL.elbow), hand: Math.min(1, speedAt(s.handAirPod ?? s.handCamera, rel) / FULL.hand),
  };
}

function liveHeat(now: number): Heat {
  const recent = hand.samples.filter((s) => s.t > now - 120);
  return { ...COLD, hand: Math.min(1, Math.max(0, ...recent.map((s) => s.speed)) / FULL.hand) };
}

function describe() {
  const box = $('findings');
  box.replaceChildren();
  const add = (...parts: (string | [string])[]) => {
    const p = document.createElement('p');
    for (const x of parts) {
      if (typeof x === 'string') p.append(x);
      else { const b = document.createElement('strong'); b.textContent = x[0]; p.append(b); }
    }
    box.append(p);
  };
  if (!shot) { add('Take a shot and the chart shows when each joint fired, from the knees up to the wrist.'); return; }
  const h = shot.handAirPod;
  if (h) {
    add('The AirPod felt the wrist turn at ', [degrees(h.peak)], '. The camera alone saw ', [degrees(shot.handCamera.peak)], '.');
    add('The wrist peaked ', [`${Math.abs(Math.round(h.peakAt))} ms`], h.peakAt >= 0 ? ' after the elbow.' : ' before the elbow.');
  } else {
    add('No AirPod data for this shot, so the wrist line is the camera\u2019s guess.');
  }
  const order = [['knees', shot.knee], ['hips', shot.hip], ['elbow', shot.elbow]] as const;
  const early = order.slice(1).find(([, l], i) => l.peakAt < order[i][1].peakAt - 30);
  if (shot.knee.peak < 150 || shot.hip.peak < 100) add('The camera saw too little leg movement to time it. Stand side on for a better reading.');
  else if (early) add(`The ${early[0]} peaked before the ${order[order.findIndex((o) => o[0] === early[0]) - 1][0]}.`);
  else add('Knees, hips and elbow peaked in order, from the ground up.');
  const g = ghost?.handAirPod;
  if (g && h) {
    const d = h.peak - g.peak;
    add('Compared with the ghost, the wrist was ', [`${degrees(Math.abs(d))} ${d >= 0 ? 'faster' : 'slower'}`], '.');
  } else if (shot.jumpCm >= 8) add('Feet left the floor by about ', [`${Math.round(shot.jumpCm)} cm`], '.');
}

function backToLive() {
  shot = null;
  lastAnchor = performance.now();
  stage.setTrail(null, []);
  stage.releaseCamera();
  describe();
}

function matchTiming() {
  if (hand.status !== 'streaming') { say('Connect the AirPod first'); return; }
  backToLive();
  swingUntil = performance.now() + SWING_TIME;
}

function finishMatch() {
  const from = swingUntil - SWING_TIME;
  swingUntil = 0;
  lastAnchor = performance.now();
  const sync = findLag(frames.filter((f) => f.t > from), hand.samples.filter((s) => s.t > from - 50), side);
  if (!sync || sync.match < 0.6) { say('No match. Try bigger swings, facing side on'); return; }
  lag = sync.lag;
  if (!practice) localStorage.setItem(saved.lag, String(lag));
  say(`Matched, ${Math.abs(lag)} ms apart`);
}

function prompt(now: number): string {
  if (swingUntil) return `Stiff wrist. Swing your arm at an uneven speed. ${Math.ceil((swingUntil - now) / 1000)}`;
  if (now < noteUntil) return note;
  if (shot) return '';
  if (!frames.length || now - frames[frames.length - 1].t > 1500) return 'Stand side on, head to feet in view';
  return 'Take your shot';
}

function statusText(): [string, boolean] {
  if (practice) return ['Practice data, not a real person', false];
  if (hand.status === 'streaming') return [`AirPod on, ${Math.round(hand.rate)} readings a second`, true];
  return [hand.status === 'no-airpod' ? 'Mac connected. Waiting for the AirPod' : 'Looking for the AirPod', false];
}

function controls() {
  $<HTMLButtonElement>('again').disabled = !shot;
  $<HTMLButtonElement>('save').disabled = !shot;
  $<HTMLButtonElement>('clear').disabled = !ghost;
  $('hand').textContent = side === 'right' ? 'Right-handed' : 'Left-handed';
}

function draw() {
  requestAnimationFrame(draw);
  const now = performance.now();
  if (practice) {
    for (let t = Math.max(practiceAt, now - 400); t < now; t += 1000 / 30) { onFrame(swingUntil ? swingFrame(t) : practiceFrame(t, side)); practiceAt = t + 1000 / 30; }
    for (let t = Math.max(handAt, now - 400); t < now; t += 20) { hand.add(swingUntil ? { t, speed: swingHand(t - PRACTICE_DELAY).speed } : practiceHand(t)); handAt = t + 20; }
  }
  if (swingUntil && now > swingUntil) finishMatch();

  let playhead: number | null = null;
  if (shot) {
    const span = REPLAY_TO - REPLAY_FROM;
    const run = ((now - replayStart) * SLOW) % (span + 130);
    playhead = REPLAY_FROM + Math.min(span, run);
    stage.show(poseAt(shot.frames, shot.anchor + playhead), heatAt(shot, playhead), shiftFor(shot));
    stage.revealTrail((playhead + 500) / 880);
    if (ghost) stage.showGhost(poseAt(ghost.frames, ghost.anchor + playhead), COLD, -0.55 - joint(poseAt(ghost.frames, ghost.anchor), sideJoints(ghost.side).hip)[0]);
    stage.look(ghost ? -0.35 : side === 'right' ? -0.95 : 0.95, 0.03);
  } else {
    const f = frames[frames.length - 1];
    stage.show(f && now - f.t < 1500 ? f : null, liveHeat(now));
    stage.showGhost(null, COLD, 0);
    stage.look(0.25);
  }
  stage.render();
  drawChart(chart, shot, ghost, playhead);

  $('prompt').textContent = prompt(now);
  const [text, on] = statusText();
  $('airpod-status').textContent = text;
  $('airpod-status').classList.toggle('on', on);
  controls();
}
let practiceAt = 0, handAt = 0;

$('again').onclick = backToLive;
$('save').onclick = () => {
  if (!shot) return;
  const round = (f: PoseFrame) => ({ ...f, joints: f.joints.map((v) => Math.round(v * 1e4) / 1e4) });
  ghost = { ...shot, frames: shot.frames.map(round), planted: 0 };
  if (!practice) localStorage.setItem(saved.ghost, JSON.stringify(ghost));
  say('Saved. Beat this one', 3000);
  startReplay({ ...shot, planted: 0 });
};
$('clear').onclick = () => { ghost = null; if (!practice) localStorage.removeItem(saved.ghost); if (shot) startReplay({ ...shot, planted: 0 }); };
$('match').onclick = matchTiming;
$('hand').onclick = () => { side = side === 'right' ? 'left' : 'right'; localStorage.setItem(saved.side, side); stage.setSide(side); backToLive(); };
addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLButtonElement && (e.key === ' ' || e.key === 'Enter')) return;
  if (e.key === ' ') { e.preventDefault(); if (shot) backToLive(); }
  if (e.key === 'g') $('save').click();
  if (e.key === 'm') matchTiming();
  if (e.key === 'f') void document.documentElement.requestFullscreen();
});

async function startCamera() {
  const caption = $('camera-status');
  if (practice) { $('camera').hidden = true; return; }
  try {
    caption.textContent = 'Loading body tracking';
    const read = await createPoseReader(params.get('model') === 'lite' ? 'lite' : 'full');
    const file = params.get('video');
    if (file) { video.src = file; video.loop = true; }
    else {
      caption.textContent = 'Allow the camera to start';
      video.srcObject = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } }, audio: false });
    }
    await video.play();
    let count = 0, since = performance.now();
    onEachFrame(video, (t) => {
      const f = read(video, t);
      if (f) onFrame(f);
      count++;
      const now = performance.now();
      if (now - since > 1000) { caption.textContent = `${file ? 'Video' : 'Camera'}, ${Math.round((count * 1000) / (now - since))} frames a second`; count = 0; since = now; }
    });
  } catch (e) {
    const denied = e instanceof DOMException && e.name === 'NotAllowedError';
    caption.textContent = denied ? 'Camera blocked. Allow it in the address bar, then reload.' : `Camera did not start: ${e instanceof Error ? e.message : e}`;
  }
}

describe();
controls();
void document.fonts.load('650 19px "Saira Variable"');
void startCamera();
draw();
// Exposed so the browser check in scripts/ can read results without scraping the page.
Object.assign(window, { followThrough: { get shot() { return shot; }, get ghost() { return ghost; }, get frames() { return frames; }, get lag() { return lag; }, get hand() { return hand; }, AFTER, BEFORE, slopeAt, turnSpeed } });
