import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { poseAt } from '../analysis';
import { MIN_CONFIDENCE } from '../app/sensors';
import { followVideo } from '../app/track';
import { LiveBody } from '../live';
import { Pace } from '../pace';
import { openTracker } from '../tracker';
import { gym } from '../arena/gym';
import { HandReader } from '../hand';
import { Moves, Person, PEOPLE, type PersonId } from '../person';
import { COLD } from '../stage';
import type { PoseFrame } from '../types';
import { Music } from './music';
import { BEAT, clock, coachAt, JUMP_DAY, SHORT, STEPS, turnAt, type Routine, type Step, type StepId } from './routine';
import { hint, judge, judgeHand, jumpHeight, mirror, Tally, together, type Verdict } from './score';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const ask = new URLSearchParams(location.search), ids = Object.keys(PEOPLE) as PersonId[];
const V3 = THREE.Vector3, WAIT = 480; // Milliseconds after a move before it is judged, for people and cameras that are a little late.

// The gym, with the coach on the left and the player on the right.
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05; renderer.shadowMap.enabled = true;
$('view').append(renderer.domElement);
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(36, 1, 0.05, 60);
scene.background = new THREE.Color('#0d0e10');
const sun = new THREE.DirectionalLight('#fff1de', 2), edge = new THREE.DirectionalLight('#ffd2a1', 1.1), face = new THREE.DirectionalLight('#fff4e8', 2.1);
sun.position.set(-2.2, 5, 2.6); edge.position.set(3, 3.2, -3.5); face.position.set(1.2, 2.2, 6);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 5; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.012;
Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 3, bottom: -2.6, near: 1, far: 10 });
scene.add(sun, edge, face);
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.1, 0.4, 1.6));
composer.addPass(new OutputPass());

const PLACE = { coach: -0.85, you: 0.85 };
/** A ring on the floor under each of the two. It opens on every beat. */
const ring = (color: string, x: number) => {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.56, 0.6, 72).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false }));
  m.position.set(x, 0.006, 0); m.visible = false; scene.add(m);
  return m;
};
const rings = [ring('#ff8a34', PLACE.coach), ring('#f4f1ec', PLACE.you)];

interface Actor { id: PersonId; body: Person; moves: Moves }
const files = new Map<PersonId, Promise<[ArrayBuffer, Moves]>>();
const read = (id: PersonId) => { if (!files.has(id)) files.set(id, Promise.all([fetch(`./people/${id}.glb`).then((r) => r.arrayBuffer()), Moves.load(id)])); return files.get(id)!; };
/** A new body every time, so the coach and the player can be the same person. */
const hire = async (id: PersonId): Promise<Actor> => { const [file, moves] = await read(id); return { id, moves, body: await Person.parse(file.slice(0)) }; };

/** Shows the coach's pose at a beat on any body. */
function act(a: Actor, r: Routine, beat: number) {
  const p = coachAt(r, beat);
  a.body.play(a.moves, a.moves.find(p.move), p.seconds, p.from ? { move: a.moves.find(p.from.move), seconds: p.from.seconds, mix: p.mix } : undefined);
}

/** The wall lights are right behind the two people here. Turned down, faces and words can be read from across a room. */
function dim() {
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.MeshBasicMaterial) || !o.material.map) return;
    const m = o.material, first = m.onBeforeCompile;
    m.onBeforeCompile = (shader, r) => { first.call(m, shader, r); shader.fragmentShader = shader.fragmentShader.replace('lit * lit * 7.;', 'min(lit * lit * 7., vec3(1.5)) * .5;'); };
    m.customProgramCacheKey = () => 'dim';
  });
}

/** Photographs of the people and of the moves, taken on a small stage of their own. */
function photographer() {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }), s = new THREE.Scene(), c = new THREE.PerspectiveCamera(24, 0.8, 0.1, 20);
  r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.15;
  const key = new THREE.DirectionalLight('#fff1de', 3), back = new THREE.DirectionalLight('#ffc58f', 3);
  key.position.set(-1.5, 2.5, 3); back.position.set(2, 2.5, -3);
  s.add(key, back, new THREE.HemisphereLight('#dfe8ff', '#4b4038', 1.5));
  return {
    take(a: Actor, w: number, h: number, look: THREE.Vector3, from: THREE.Vector3) {
      const home = a.body.group.parent; s.add(a.body.group); a.body.group.position.set(0, 0, 0);
      r.setSize(w, h); c.aspect = w / h; c.updateProjectionMatrix(); c.position.copy(from); c.lookAt(look); r.render(s, c);
      const url = r.domElement.toDataURL('image/webp', 0.85);
      if (home) home.add(a.body.group); else a.body.group.removeFromParent();
      return url;
    },
    done() { r.dispose(); r.forceContextLoss(); },
  };
}

const state = {
  phase: 'start' as 'start' | 'playing' | 'end', coach: (ask.get('coach') ?? 'leo') as PersonId, you: (ask.get('you') ?? 'maya') as PersonId,
  routine: ask.has('short') ? SHORT : JUMP_DAY, practice: false,
};
let coach: Actor, you: Actor, shadow: Actor;
let music: Music | null = null, zero = 0, tally = new Tally(1), judged = 0, frames: PoseFrame[] = [], live: PoseFrame | null = null, seenAt = -Infinity, problem: string | null = null;
let stopCamera: (() => void) | null = null, jump: { cm: number; error: number } | null = null, replay: PoseFrame[] = [], verdictAt = -Infinity, cast = 0;
const cards: { el: HTMLElement; at: number; beats: number }[] = [], pictures = new Map<string, string>(), leads = new Map<StepId, PoseFrame[]>();
const smooth = new LiveBody(); // The player between two pictures of the camera. Only for showing, never for scoring.
const kept: PoseFrame[] = []; // Only for our own tests: the whole round, in memory.
const hand = new HandReader(ask.get('airpod') ?? 'ws://127.0.0.1:8765');

/** What the coach does in every step, 30 times a second, to compare the player with. */
function study() {
  leads.clear();
  for (const id of Object.keys(STEPS) as StepId[]) {
    const step = STEPS[id], move = coach.moves.find(step.move), list: PoseFrame[] = [];
    for (let t = 0; t <= step.beats * BEAT * 1000; t += 1000 / 30) { coach.body.play(coach.moves, move, clock(step, t / 1000 / BEAT)); list.push(coach.body.frame(t)); }
    leads.set(id, list);
  }
}

async function casting() {
  const mine = ++cast, [a, b, c] = await Promise.all([hire(state.coach), hire(state.you), hire(state.you)]);
  if (mine !== cast) return;
  for (const old of [coach, you]) if (old) { scene.remove(old.body.group); old.body.dispose(); }
  shadow?.body.dispose();
  coach = a; you = b; shadow = c;
  study();
  const shot = photographer();
  for (const id of Object.keys(STEPS) as StepId[]) {
    const step = STEPS[id];
    a.body.play(a.moves, a.moves.find(step.move), clock(step, step.picture));
    // Close enough that the pose fills the picture, whether the coach is stretched or folded.
    const { joints } = a.body.frame(0), xs = joints.filter((_, i) => i % 3 === 0), ys = joints.filter((_, i) => i % 3 === 1), z = a.body.middle().z;
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys) + 0.14], c = new V3((x0 + x1) / 2, (y0 + y1) / 2, z);
    const away = Math.max((y1 - y0) / 0.8, (x1 - x0 + 0.12) / 0.62) / (2 * Math.tan(THREE.MathUtils.degToRad(12))) ;
    pictures.set(id, shot.take(a, 300, 375, c, c.clone().add(new V3(0.13, 0.03, 1).setLength(away * 0.9))));
  }
  shot.done();
  a.body.group.position.x = PLACE.coach; b.body.group.position.x = PLACE.you;
  scene.add(a.body.group, b.body.group);
}

/** The small faces to choose from are ready-made pictures, so only the bodies on the court have to load. */
function portraits() {
  for (const id of ids) for (const who of ['coach', 'you'] as const) {
    const b = document.createElement('button'), img = new Image();
    b.type = 'button'; b.dataset.id = id; img.src = `./people/${id}.webp`; img.alt = ''; b.append(img, PEOPLE[id].name);
    b.onclick = () => { state[who] = id; mark(); void casting(); };
    $(who).append(b);
  }
}
/** Takes those pictures. Run by blender/portraits.mjs after the people change. */
async function sitting(id: PersonId) {
  const shot = photographer(), a = await hire(id);
  a.body.play(a.moves, a.moves.find('highjump'), 0);
  const h = a.body.place('Head'), url = shot.take(a, 240, 286, new V3(h.x, h.y + 0.05, h.z), new V3(h.x + 0.1, h.y + 0.07, h.z + 0.86));
  a.body.dispose(); shot.done();
  return url;
}
function mark() {
  for (const who of ['coach', 'you'] as const) for (const b of $(who).children) b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.id === state[who]));
  for (const b of $('songs').children) b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.id === state.routine.name));
}
for (const r of [JUMP_DAY, SHORT]) {
  const b = document.createElement('button'); b.type = 'button'; b.dataset.id = r.name; b.textContent = `${r.name}, ${Math.round(r.length * BEAT)} seconds`;
  b.onclick = () => { state.routine = r; mark(); }; $('songs').append(b);
}

/** The practice player: the same moves from another body, a little late, sometimes small, and once missed. It shows the game without a camera. */
function practiceFrame(now: number): PoseFrame {
  const r = state.routine, beat = (now - 90 - zero) / 1000 / BEAT, turn = turnAt(r, beat), mood = turn ? (turn.index * 7) % 10 : 0;
  act(shadow, r, mood === 4 ? beat - 0.62 : mood === 8 ? r.turns[turn!.index].at : beat);
  const f = shadow.body.frame(now);
  if (mood === 6) { act(shadow, r, turn!.at + 0.5); const still = shadow.body.frame(now); f.joints = f.joints.map((v, i) => still.joints[i] + (v - still.joints[i]) * 0.55); f.footHeight *= 0.55; }
  return mirror(f);
}

async function begin(practice: boolean) {
  state.practice = practice; problem = null; frames = []; live = null; smooth.forget(); jump = null; replay = []; judged = 0; seenAt = -Infinity;
  tally = new Tally(state.routine.turns.length);
  const video = $('eye').querySelector('video')!;
  video.hidden = practice;
  if (!practice) {
    const go = $<HTMLButtonElement>('camera');
    go.disabled = true; go.textContent = 'Opening the camera';
    try {
      if (ask.has('film')) { video.src = ask.get('film')!; video.loop = true; await video.play(); }
      else { video.srcObject = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } }, audio: false }); await video.play(); }
    } catch {
      go.disabled = false; go.textContent = 'Play with the camera';
      $('setup').textContent = 'The camera did not open. Allow it for this page in the browser, close other apps that use it, and try again.';
      return;
    }
    let first: () => void = () => {};
    const ready = new Promise<void>((done) => { first = done; });
    const broken = () => { problem = 'Body tracking stopped. Reload the page.'; first(); };
    const tracker = await openTracker('full', (f, framing) => {
      first();
      if (!f || framing.tooClose || (framing.confidence ?? 1) < MIN_CONFIDENCE) { problem = framing.tooClose ? 'Step back, all of you must be in the picture' : 'I cannot see your whole body'; return; }
      problem = null; live = f; seenAt = performance.now(); smooth.see(f, seenAt); frames.push(f);
      while (frames[0].t < f.t - 9000) frames.shift();
      if (import.meta.env.DEV) kept.push(f);
    }).catch(() => { broken(); return null; });
    const stop = tracker && followVideo(video, (t) => tracker.look(video, t), broken);
    stopCamera = () => { stop?.(); tracker?.close(); };
    go.textContent = 'Getting ready';
    await ready;
    go.disabled = false; go.textContent = 'Play with the camera';
  }
  const last = state.routine.turns.at(-1)!;
  music = new Music(state.routine.length, last.at);
  zero = music.begin();
  deal();
  state.phase = 'playing'; screen();
}

/** Lays out the cards of all moves. */
function deal() {
  for (const c of cards.splice(0)) c.el.remove();
  for (const t of state.routine.turns) {
    const el = document.createElement('div'), img = new Image(), b = document.createElement('b');
    el.className = `card${t.step.id === 'jump' ? ' last' : ''}`; img.src = pictures.get(t.step.id)!; img.alt = ''; b.textContent = t.step.name; el.append(img, b);
    $('lane').append(el); cards.push({ el, at: t.at, beats: t.step.beats });
  }
  const bar = $('bar');
  bar.querySelectorAll('b').forEach((b) => b.remove());
  for (const s of [0.35, 0.6, 0.8]) { const b = document.createElement('b'); b.style.left = `${s * 100}%`; b.dataset.at = String(s); bar.append(b); }
}
function screen() {
  $('start').hidden = state.phase !== 'start'; $('play').hidden = state.phase !== 'playing'; $('end').hidden = state.phase !== 'end';
  for (const r of rings) r.visible = state.phase === 'playing';
  $('tagCoach').textContent = PEOPLE[state.coach].name; $('tagYou').textContent = state.practice ? 'Practice player' : 'You';
  if (state.phase !== 'playing') return;
  $('points').textContent = '0'; $('run').textContent = ''; $('verdict').hidden = true; $('bar').querySelector('i')!.style.width = '0';
}

const WORD: Record<Verdict['mark'], string> = { great: 'Spot on', good: 'Nice', almost: 'Close', missed: 'Missed' };
function verdict(v: Verdict, step: Step) {
  const el = $('verdict');
  el.hidden = false; el.className = v.mark; void el.offsetWidth; el.classList.add('pop');
  el.querySelector('b')!.textContent = WORD[v.mark]; el.querySelector('span')!.textContent = hint(v, tally.usual, step) ?? '';
  verdictAt = performance.now();
  $('points').textContent = String(tally.points); $('run').textContent = tally.run >= 3 ? `${tally.run} in a row` : '';
  $('bar').querySelector('i')!.style.width = `${Math.min(100, tally.share * 100)}%`;
  $('bar').querySelectorAll('b').forEach((b) => b.classList.toggle('on', tally.share >= Number(b.dataset.at)));
  music?.tell(v.points);
}

/** Judges every move that is over. */
function referee(now: number) {
  const t = state.routine.turns[judged];
  if (!t) return;
  const from = zero + t.at * BEAT * 1000, to = from + t.step.beats * BEAT * 1000;
  if (now < to + WAIT) return;
  const id = t.step.id as StepId, lead = leads.get(id)!.map((f) => ({ ...f, t: f.t + from })), part = frames.filter((f) => f.t > from - 500 && f.t < to + 500);
  const usual = tally.usual, seen = part.length > 5 ? judge(lead, part, usual) : null, felt = state.practice ? null : judgeHand(lead, hand.samples, 'right', usual);
  const v = together(seen, felt);
  tally.add(v); judged++; verdict(v, t.step);
  if (id !== 'jump') return;
  jump = jumpHeight(part); replay = part.map((f) => mirror(f));
  if (jump) $('verdict').querySelector('span')!.textContent = `${Math.round(jump.cm)} cm`;
}

function finish() {
  music?.stop(); music = null; stopCamera?.(); stopCamera = null;
  const video = $('eye').querySelector('video')!;
  if (video.srcObject instanceof MediaStream) { for (const t of video.srcObject.getTracks()) t.stop(); video.srcObject = null; }
  state.phase = 'end'; screen();
  const { stars } = tally;
  $('stars').innerHTML = [1, 2, 3].map((n) => `<svg viewBox="0 0 24 24" class="${n <= stars ? 'on' : ''}" aria-hidden="true"><path d="M12 1.6l3.1 6.7 7.3.9-5.4 5 1.4 7.2L12 17.8l-6.4 3.6L7 14.2l-5.4-5 7.3-.9z"/></svg>`).join('');
  $('title').textContent = ['Have another go', 'Good start', 'Strong round', 'You had it'][stars];
  const numbers: [string, string][] = [[String(tally.points), `of ${tally.total * 100} points`], [String(tally.longest), 'good moves in a row']];
  if (jump) numbers.push([`${Math.round(jump.cm)} cm`, `highest jump, give or take ${Math.ceil(jump.error)}`]);
  $('numbers').replaceChildren(...numbers.map(([a, b]) => { const d = document.createElement('div'), n = document.createElement('b'), s = document.createElement('span'); n.textContent = a; s.textContent = b; d.append(n, s); return d; }));
  const per = new Map<string, number[]>();
  state.routine.turns.forEach((t, i) => { const v = tally.verdicts[i]; if (v) per.set(t.step.name, [...(per.get(t.step.name) ?? []), v.points]); });
  const rows = [...per].map(([name, p]) => ({ name, points: Math.round(p.reduce((a, b) => a + b, 0) / p.length) }));
  $('moves').replaceChildren(...rows.map((r) => { const d = document.createElement('div'), n = document.createElement('span'), i = document.createElement('i'), e = document.createElement('em'); n.textContent = r.name; i.style.setProperty('--w', `${r.points}%`); e.textContent = String(r.points); d.append(n, i, e); return d; }));
  // The one thing to work on: the hint of the move that cost the most.
  const worst = [...rows].sort((a, b) => a.points - b.points)[0], at = state.routine.turns.findIndex((t, i) => t.step.name === worst.name && tally.verdicts[i]?.points < 80);
  const say = at >= 0 ? hint(tally.verdicts[at], tally.usual, state.routine.turns[at].step) : null;
  $('tip').textContent = say ? `Work on this next: ${worst.name.toLowerCase()}. ${say}.` : 'Every move was close to the coach.';
  $('honest').textContent = `${state.practice ? 'This was the practice player, not a real person. ' : ''}${jump ? 'The jump height comes from the time in the air. ' : ''}Your last jump plays beside the coach in slow motion.`;
}

/** Names stand under the feet, just above the cards. */
const tag = (el: HTMLElement, x: number) => { el.style.left = `${(new V3(x, 0, 0.6).project(camera).x + 1) * 50}%`; };

const eyes = new V3(0, 1.4, 6), aim = new V3(0, 1, 0);
function shoot(beat: number, dt: number) {
  const wide = camera.aspect, tall = Math.max(0, Math.max(PEOPLE[coach.id].height, PEOPLE[you.id].height) - 1.7), far = wide < 1 ? 7.1 : 5 + tall * 3, last = state.routine.turns.at(-1)!.at;
  const side = wide > 1.4 ? 0.3 : 0; // Room on the right for the word after each move.
  let from = new V3(side + Math.sin(performance.now() / 9000) * 0.3, 1.45, far), to = new V3(side, (wide < 1 ? 0.8 : 0.74) + tall * 0.3, 0);
  // Come closer for the last jump, from lower down, so it looks as high as it is.
  if (state.phase === 'playing' && beat > last - 1) { from = new V3(side + 0.4, 0.62, far * 0.98); to = new V3(side, 0.86, 0); }
  if (state.phase === 'start') { from = new V3(-0.5, 1.45, far); to = new V3(wide < 1 ? 0 : -1.25, 1, 0); }
  if (state.phase === 'end') { from = new V3(-1, 0.95, far * 1.06); to = new V3(wide < 1 ? 0 : -1.05, 1.05, 0); }
  const k = 1 - Math.exp(-dt * 2.4);
  eyes.lerp(from, k); aim.lerp(to, k); camera.position.copy(eyes); camera.lookAt(aim);
}

let before = performance.now(), slow = 0, eased = 0;
/** Only so that a screen with 144 pictures a second does not take twice the work from the body tracker. */
const pace = new Pace(() => 1, () => {});
/** A laptop that also tracks a body may not keep up. Then the picture gets simpler, never the timing. */
function ease(dt: number) {
  slow += ((dt > 1 / 40 ? 1 : 0) - slow) * 0.02;
  if (slow < 0.6 || eased > 1) return;
  slow = 0; eased++;
  if (eased === 1) { renderer.setPixelRatio(1); composer.setPixelRatio(1); } else { sun.shadow.mapSize.set(1024, 1024); sun.shadow.map?.dispose(); sun.shadow.map = null; }
}
function draw(now: number) {
  if (!pace.due(now)) return;
  const dt = Math.min(0.1, (now - before) / 1000), beat = state.phase === 'playing' ? (now - zero) / 1000 / BEAT : 0;
  before = now;
  if (state.phase === 'playing') {
    ease(dt);
    if (state.practice) { live = practiceFrame(now); frames.push(live); while (frames[0].t < now - 9000) frames.shift(); }
    act(coach, state.routine, beat);
    const shown = state.practice ? live : smooth.at(performance.now());
    if (shown) you.body.pose(mirror(shown), COLD); else act(you, state.routine, 0);
    // Whoever walks around in the picture stays on their own side of the court.
    const m = you.body.middle();
    you.body.group.position.set(PLACE.you - THREE.MathUtils.clamp(m.x, -9, 9) + THREE.MathUtils.clamp(m.x, -0.25, 0.25), 0, -m.z);
    referee(now);
    hud(now, beat);
    if (beat > state.routine.length && judged >= state.routine.turns.length) finish();
  } else if (state.phase === 'end') {
    // The last jump again, four times slower, with the coach at the same moment.
    const long = STEPS.jump.beats * BEAT * 1000, t = ((now / 4) % (long + 250));
    coach.body.play(coach.moves, coach.moves.find(STEPS.jump.move), clock(STEPS.jump, Math.min(long, t) / 1000 / BEAT));
    if (replay.length > 5) { const f = poseAt(replay, zero + state.routine.turns.at(-1)!.at * BEAT * 1000 + tally.usual + Math.min(long, t)); you.body.pose(f, COLD); }
  } else if (coach) {
    for (const [i, a] of [coach, you].entries()) { const m = a.moves.find('jacks'); a.body.play(a.moves, m, 0.25 + ((now / 1000 + i * 0.4) % 2.2)); a.body.group.position.set(i ? PLACE.you : PLACE.coach, 0, 0); }
  }
  if (coach) { shoot(beat, dt); composer.render(); }
}

function hud(now: number, beat: number) {
  const r = state.routine, turn = turnAt(r, beat), next = r.turns.find((t) => t.at > beat), W = innerWidth, step = Math.max(76, W * 0.066);
  const shown = turn ?? next;
  // Nothing hangs over the player in the last jump.
  const said = shown && beat < r.turns.at(-1)!.at + 1.2 ? shown.step : null;
  $('name').textContent = said?.name ?? ''; $('cue').textContent = said?.cue ?? '';
  const left = Math.ceil((r.turns[0]?.at ?? 0) - beat);
  $('count').style.left = `${(new V3(0, 1, 0).project(camera).x + 1) * 50}%`;
  $('count').textContent = beat < 0 || left > 4 || left <= 0 ? '' : String(left);
  for (const c of cards) {
    const x = W * 0.21 + (c.at - beat) * step, w = c.beats * step - 12;
    c.el.style.width = `${w}px`; c.el.style.transform = `translateX(${x}px)`; c.el.style.visibility = x > W || x + w < 0 ? 'hidden' : 'visible'; c.el.classList.toggle('past', beat > c.at + c.beats);
  }
  const u = ((beat % 1) + 1) % 1;
  for (const ringMesh of rings) { ringMesh.scale.setScalar(1 + 0.22 * u); (ringMesh.material as THREE.MeshBasicMaterial).opacity = 0.95 * (1 - u) ** 1.5; }
  tag($('tagCoach'), PLACE.coach); tag($('tagYou'), PLACE.you);
  const el = $('verdict'), narrow = camera.aspect < 1, p = new V3(PLACE.you, PEOPLE[you.id].height + 0.2, 0).project(camera);
  el.style.left = narrow ? `${(p.x + 1) * 50}%` : '84%'; el.style.top = narrow ? `${(1 - p.y) * 50}%` : '50%';
  if (now - verdictAt > 1500) el.hidden = true;
  const note = $('eye').querySelector('p')!, air = hand.status === 'streaming';
  const lost = !state.practice && now - seenAt > 700;
  note.className = lost ? 'bad' : '';
  note.textContent = state.practice ? 'Practice player, not a real person' : lost ? problem ?? 'Looking for you' : air ? 'Camera and AirPod' : 'Camera';
}

new ResizeObserver(() => {
  const { clientWidth: w, clientHeight: h } = $('view');
  camera.aspect = w / h; camera.fov = w < h ? 50 : 36; // The wall is 8 metres away, so a tall window looks wider instead of from further back.
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false); composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h);
}).observe($('view'));

$('camera').onclick = () => void begin(false);
$('practice').onclick = () => void begin(true);
$('again').onclick = () => void begin(state.practice);
$('home').onclick = () => { state.phase = 'start'; screen(); };
addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.phase === 'playing') { finish(); $('home').click(); } });

await Promise.all([gym(renderer, scene).then(dim), casting()]);
portraits(); mark(); screen();
for (const [id, text] of [['camera', 'Play with the camera'], ['practice', 'Watch a practice player']]) { const b = $<HTMLButtonElement>(id); b.disabled = false; b.textContent = text; }
renderer.setAnimationLoop(draw);
if (import.meta.env.DEV) Object.assign(window, { follow: { sitting, state, tally: () => tally, jump: () => jump, all: kept, zero: () => zero, frames: () => frames, beat: () => (performance.now() - zero) / 1000 / BEAT, renderer } });
