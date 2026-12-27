import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { COLD } from '../stage';
import { J } from '../types';
import { hall as build } from './hall';
import { Shooter } from './player';
import { BALL, END, landing, measure, shotFrame, SHOOTERS, START, through, type ShooterId } from './shot';
import { Sound } from './sound';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const V3 = THREE.Vector3, clamp = THREE.MathUtils.clamp, ease = THREE.MathUtils.smootherstep;
const WHO = ['klay', 'ray'] as const;
const ABOUT: Record<ShooterId, string> = {
  klay: 'Wide base, short dip, ball set in front of his forehead. He lets go while still rising.',
  ray: 'Deep dip to the knees, ball set above his head. He lets go at the top of a high jump.',
};

const host = $('view');
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.32;
renderer.shadowMap.enabled = true;
host.append(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#030406'); scene.environmentIntensity = 1.15;
const camera = new THREE.PerspectiveCamera(30, 1, 0.08, 90);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.minDistance = 0.9; controls.maxDistance = 9; controls.maxPolarAngle = 1.56; controls.enablePan = false;

// --- Picture: a little glow on the lamps, then the grade of a sports photo.
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.16, 0.55, 1.35));
composer.addPass(new OutputPass());
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, time: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float time; varying vec2 vUv;
    void main() { vec3 c = texture2D(tDiffuse, vUv).rgb; c = mix(c, c * c * (3. - 2. * c), .42); float l = dot(c, vec3(.2126, .7152, .0722)); c = mix(vec3(l), c, 1.16);
      c *= 1. - .34 * pow(length((vUv - .5) * vec2(1.05, .9)) * 1.35, 2.6); float n = fract(sin(dot(gl_FragCoord.xy + time * 61., vec2(12.9898, 78.233))) * 43758.5453); gl_FragColor = vec4(c + (n - .5) * .018, 1.); }`,
});
composer.addPass(grade);
// lift: how far the picture moves up, as a share of the page, to sit in the space the words leave free.
let wide = 1, lift = 0.06, dots = 4.2e6; // dots: how many the page draws at most, fewer on a slower computer
const head = document.querySelector('header')!, panel = document.querySelector('footer')!, nums = document.querySelector<HTMLElement>('.nums')!;
const size = () => {
  const { clientWidth: w, clientHeight: h } = host; if (!w || !h) return;
  const phone = w <= 720, floor = panel.offsetTop, words = head.offsetTop + (phone ? head : head.firstElementChild as HTMLElement).offsetHeight;
  document.body.style.setProperty('--panel', `${panel.offsetHeight}px`); document.body.style.setProperty('--mid', `${(words + floor) / 2}px`);
  const top = phone ? words : 0, low = phone ? nums.offsetTop : floor;
  lift = phone ? 0.5 - (top + low) / 2 / h : 0.09 + 0.6 * Math.max(0, 0.8 - low / h);
  camera.aspect = w / h; wide = clamp(1.35 / camera.aspect, 1, 1.9) * 1.1 * (phone ? clamp(0.46 * h / (low - top), 1, 1.25) : Math.max(1, 0.8 * h / low));
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2, Math.sqrt(dots / (w * h)))); renderer.setSize(w, h, false); composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h);
};
const fit = new ResizeObserver(size);
for (const el of [host, head, panel]) fit.observe(el);

const q = new URLSearchParams(location.search);
const state = { who: (q.get('who') === 'ray' ? 'ray' : 'klay') as ShooterId, t: q.has('t') ? Number(q.get('t')) : START, playing: !q.has('t') && !matchMedia('(prefers-reduced-motion: reduce)').matches, speed: q.get('speed') ?? 'slow', cam: q.get('cam') ?? 'auto' };

// The player on show loads first, the other one right after the page is up.
const cast: Partial<Record<ShooterId, Shooter>> = {};
async function cue(id: ShooterId) {
  const s = await Shooter.load(id); s.group.visible = id === state.who; scene.add(s.group);
  s.pose(START, COLD); await renderer.compileAsync(s.group, camera, scene); cast[id] = s;
}
const [hall] = await Promise.all([build(renderer, scene), cue(state.who)]);

// --- Cameras. Each shot is a camera position, what it looks at, the angle of the lens and how soft the stands are.
type View = [from: THREE.Vector3, to: THREE.Vector3, fov: number, blur: number];
const v = (x: number, y: number, z: number) => new V3(x, y, z);
const blend = (a: View, b: View, k: number): View => [a[0].clone().lerp(b[0], k), a[1].clone().lerp(b[1], k), a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k];
const FIXED: Record<string, View> = {
  side: [v(-5.6, 1.35, 0.35), v(0, 1.36, 0.25), 34, 1.3], front: [v(-1.35, 1.2, 5.3), v(0, 1.42, 0), 35, 1.5],
  back: [v(-0.95, 1.75, -3.9), v(0.05, 1.95, 3), 40, 0.6], rim: [v(-1.7, 2.75, 5.35), v(0.05, 2.86, 7.5), 40, 2.8],
};

/** The side and front cameras pull back as he rises, so the ball stays in the picture when he lets go, and close in again after the basket. */
const RISEN: Record<string, View> = { side: [v(-6.2, 1.45, 0.45), v(0, 1.72, 0.45), 38, 1.3], front: [v(-1.45, 1.25, 5.9), v(0, 1.78, 0), 38, 1.5] };
function fixed(cam: string, who: ShooterId, t: number): View {
  const { at } = SHOOTERS[who], hoop = through(who), u = (a: number, b: number) => ease(clamp((t - a) / (b - a), 0, 1), 0, 1);
  return RISEN[cam] ? blend(FIXED[cam], RISEN[cam], u(at.low, at.release - 0.03) * (1 - u(hoop, hoop + 0.7))) : FIXED[cam];
}

/** The broadcast cut: low and wide on the catch, tight on the release, over his shoulder for the flight, under the net for the swish. */
function director(who: ShooterId, t: number): { shot: number; view: View } {
  const { at } = SHOOTERS[who], hoop = through(who), u = (a: number, b: number) => ease(clamp((t - a) / (b - a), 0, 1), 0, 1);
  const rise = at.set - 0.03, flight = at.release + 0.26, net = hoop - 0.24, home = hoop + 0.78;
  if (t < rise) return { shot: 0, view: blend([v(-3.5, 0.72, 3.5), v(0, 1.0, 0), 30.5, 1.1], [v(-3.05, 0.62, 3.05), v(0, 0.94, 0.05), 28.5, 1.3], u(START, rise)) };
  if (t < flight) return { shot: 1, view: blend([v(-3.5, 0.95, 1.25), v(0, 1.62, 0.15), 30, 2.2], [v(-3.45, 1.0, 0.85), v(0, 2.02 + 0.6 * SHOOTERS[who].jump, 0.32), 32, 2.2], u(rise, at.release)) };
  // Wide enough for the top of the arc, almost 5 m up, then closer as the ball comes down.
  if (t < net) return { shot: 2, view: blend([v(0.95, 1.5, -3.3), v(-0.05, 3.35, 7.5), 46, 0.5], [v(0.9, 1.7, -2.6), v(-0.02, 3.1, 7.5), 37, 0.2], u(flight + 0.3, net)) };
  if (t < home) return { shot: 3, view: blend([v(-1.45, 2.42, 6.0), v(0, 3.0, 7.5), 41, 3], [v(-1.35, 2.34, 6.1), v(0, 2.78, 7.5), 41, 3], u(hoop, home)) };
  return { shot: 4, view: blend([v(-1.7, 0.9, 3.9), v(0, 1.25, 0.2), 29, 1.4], [v(-1.35, 0.98, 3.5), v(0, 1.3, 0.2), 27, 1.4], u(home, END)) };
}

/** Slides the picture up and to the right, so the player stands clear of the numbers on the left and the panel below. */
function frame() {
  const { clientWidth: w, clientHeight: h } = host, wideEnough = clamp((w / h - 0.9) / 0.7, 0, 1);
  camera.setViewOffset(w, h, -w * 0.09 * wideEnough, h * lift, w, h);
}

let mine = false, shot = -1; // mine: the viewer took the camera
controls.addEventListener('start', () => { mine = true; });
const target = new V3(), eye = new V3();
function aim(now: number, snap = false) {
  if (mine) { controls.update(); frame(); return; }
  const auto = state.cam === 'auto', d = director(state.who, state.t), [from, to, fov, blur] = auto ? d.view : fixed(state.cam, state.who, state.t), id = auto ? d.shot : 10 + Object.keys(FIXED).indexOf(state.cam);
  const cut = snap || id !== shot, k = cut ? 1 : 0.12; shot = id;
  eye.lerp(from, k); target.lerp(to, k);
  // A shoulder camera is never perfectly still.
  const s = now / 1000, sway = 0.006; camera.position.copy(eye).add(v(Math.sin(s * 1.1) * sway, Math.sin(s * 1.7 + 1) * sway, Math.cos(s * 0.9) * sway));
  camera.lookAt(target.x + Math.sin(s * 0.83) * 0.008, target.y + Math.sin(s * 1.31) * 0.006, target.z);
  camera.fov += (fov * wide - camera.fov) * k; frame(); hall.blur.value = blur; controls.target.copy(target);
}

// --- Controls on the page
const sound = new Sound(), time = $<HTMLInputElement>('time'), bar = $('bar');
time.min = String(START); time.max = String(END);
const marks: { el: HTMLElement; t: number }[] = [], share = (t: number) => (t - START) / (END - START);
function choose() {
  const s = SHOOTERS[state.who];
  $('name').textContent = s.name; $('about').textContent = ABOUT[state.who];
  for (const m of marks.splice(0)) m.el.remove();
  for (const [label, t] of [['Dip', 0], ['Set', s.at.set], ['Release', s.at.release], ['Rim', through(state.who)]] as const) {
    const el = document.createElement('i'); el.textContent = label; el.style.left = `calc(9px + (100% - 18px) * ${share(t)})`; bar.append(el); marks.push({ el, t });
  }
  for (const k of WHO) if (cast[k]) cast[k].group.visible = k === state.who;
  for (const id of ['who', 'speed', 'cam'] as const) for (const b of $(id).querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.v === state[id]));
}
for (const id of ['who', 'speed', 'cam'] as const) $(id).addEventListener('click', (e) => {
  const value = (e.target as HTMLElement).closest('button')?.dataset.v;
  if (!value) return;
  if (id === 'who') { state.who = value as ShooterId; state.t = START; state.playing = true; } else state[id] = value;
  if (id !== 'speed') { mine = false; shot = -1; }
  choose();
});
const toggle = () => { state.playing = !state.playing; };
addEventListener('visibilitychange', () => sound.still(document.hidden || !state.playing));
$('play').addEventListener('click', toggle);
$('sound').addEventListener('click', () => { sound.toggle(); $('sound').setAttribute('aria-pressed', String(sound.on)); });
time.addEventListener('input', () => { state.playing = false; state.t = Number(time.value); });
// A button clicked with the mouse must not keep the Space bar for itself.
addEventListener('click', (e) => { if (e.detail) (document.activeElement as HTMLElement | null)?.blur(); });
addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); toggle(); }
  if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') { e.preventDefault(); state.playing = false; state.t = clamp(state.t + (e.code === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 0.2 : 1 / 30), START, END); }
});

/** Sounds and flashes that belong to a moment play when time passes it. */
function events(from: number, to: number, slow: number) {
  const { at } = SHOOTERS[state.who], hoop = through(state.who), land = landing(state.who), hit = (t: number) => from < t && t <= to;
  if (hit(at.catch)) sound.hit('catch', 1, slow);
  if (hit(at.catch - 0.14)) sound.hit('step', 0.5, slow);
  if (hit(at.low - 0.12)) { sound.hit('step', 0.7, slow); sound.hit('squeak', 1, slow); }
  if (hit(at.release)) sound.mood(0.028, 0.25);
  if (hit(land)) { sound.hit('step', 1, slow); sound.hit('squeak', 0.6, slow); }
  if (hit(hoop + 0.02)) { sound.hit('swish', 1, slow); sound.mood(0.34, 0.16); }
  if (hit(hoop + 0.9)) sound.mood(0.05, 1.4);
  const a = shotFrame(state.who, from).ball[1], b = shotFrame(state.who, to).ball[1], c = shotFrame(state.who, to + 0.004).ball[1];
  if (to > hoop + 0.2 && b < a && c > b && b < BALL + 0.12) sound.hit('bounce', clamp(1.3 - (to - hoop) * 0.4, 0.15, 1), slow);
}

function draw() {
  const f = cast[state.who]?.pose(state.t, COLD) ?? shotFrame(state.who, state.t), { at } = SHOOTERS[state.who], held = state.t > at.clear ? shotFrame(state.who, at.clear).pose : f.pose, m = measure(held), hoop = through(state.who), j = f.pose.joints;
  hall.ball.position.set(...f.ball); hall.ball.quaternion.setFromAxisAngle(new V3(...f.axis), f.spin); hall.swish(f.scored, f.ball[1]);
  for (const [i, a, b] of [[0, J.leftHeel, J.leftFoot], [1, J.rightHeel, J.rightFoot]]) hall.feet[i].set((j[a * 3] + j[b * 3]) / 2, Math.max(0, Math.min(j[a * 3 + 1], j[b * 3 + 1]) - 0.014), (j[a * 3 + 2] + j[b * 3 + 2]) / 2, 0);
  const near = Math.max(Math.exp(-(((state.t - at.release) / 0.18) ** 2)), state.t > hoop ? Math.exp(-(state.t - hoop) * 1.6) : 0); hall.flashes = 1.2 + 26 * near;
  hall.cheer.value = state.t < hoop ? 0.05 : Math.min(1, 0.05 + (state.t - hoop) * 6) * Math.max(0.25, Math.exp(-(state.t - hoop) * 0.5));
  hall.clock(state.t > hoop + 0.05 ? 24 : Math.max(0, 7.4 - state.t));
  $('clock').textContent = `${clamp(state.t, 0, at.clear).toFixed(2)} s`;
  $('knee').textContent = `${m.knee.toFixed(0)}°`; $('elbow').textContent = `${m.elbow.toFixed(0)}°`; $('air').textContent = `${(held.footHeight * 100).toFixed(0)} cm`;
  $('play').textContent = state.playing ? 'Pause' : 'Play';
  time.value = String(state.t); time.style.setProperty('--at', `calc(9px + (100% - 18px) * ${share(state.t)})`);
  const passed = marks.filter((k) => state.t >= k.t);
  for (const k of marks) { k.el.classList.toggle('on', state.t >= k.t); k.el.classList.toggle('now', k === passed.at(-1)); }
}

choose(); aim(0, true);
let last = performance.now();
let ran = true;
/** Movement matters more than sharpness: when two stretches of two seconds in a row ran below 55 pictures a second, the page draws fewer dots. */
let since = 0, drawn = 0, slow = 0;
function pace(now: number) {
  if (now - since > 4000) { since = now; drawn = slow = 0; return; } // just started, or the page was in the background
  drawn++; if (now - since < 2000) return;
  slow = drawn / (now - since) < 0.055 ? slow + 1 : 0;
  if (slow > 1 && dots > 1.5e6) { dots *= 0.78; slow = 0; size(); }
  since = now; drawn = 0;
}

renderer.setAnimationLoop((now) => {
  pace(now);
  if (state.playing !== ran) { ran = state.playing; sound.still(!ran); }
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (state.playing) {
    const { at } = SHOOTERS[state.who], hoop = through(state.who), slow = state.speed === 'slow';
    const rate = !slow ? 1 : state.t > -0.1 && state.t < at.release + 0.12 ? 0.2 : state.t > hoop - 0.12 && state.t < hoop + 0.4 ? 0.25 : 0.65, before = state.t;
    state.t += dt * rate; events(before, state.t, 1 / rate);
    if (state.t > END) { state.t = START; shot = -1; sound.mood(0.05, 0.3); }
  }
  draw(); hall.tick(state.playing && state.speed === 'slow' ? dt * 0.6 : dt); aim(now); grade.uniforms.time.value = now % 1000; composer.render();
});
host.classList.add('on');
void cue(state.who === 'klay' ? 'ray' : 'klay').then(choose, () => { $('who').style.display = 'none'; });
