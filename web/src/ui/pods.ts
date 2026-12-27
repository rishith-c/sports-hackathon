import * as THREE from 'three';
import { MarchingCubes } from 'three/addons/objects/MarchingCubes.js';
import { measures } from '../air/measures';
import { bodyFrame, still } from '../cloud/locker';
import type { Cast, Shot, View } from '../cloud/scene';
import { PLACES } from '../contract';
import { type AirLink, type AirSample, type AirState, DoubleTap, down, type Spot } from '../head';
import { HitFinder } from '../hits';
import { J, type PoseFrame } from '../types';
import './tokens.css';
import './pods.css';

export interface PodsState { link: AirLink; spot: Spot }

const V = THREE.Vector3, Q = THREE.Quaternion;

// ---- The AirPod: one smooth body in millimetres, along the axes of the sensor. x right, y along the nose, z up. This is the left one.

const hill = (a: number, b: number, k: number) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - (h * h * k) / 4; };
function rod(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number) {
  const x = b.x - a.x, y = b.y - a.y, z = b.z - a.z, u = Math.min(1, Math.max(0, ((p.x - a.x) * x + (p.y - a.y) * y + (p.z - a.z) * z) / (x * x + y * y + z * z)));
  return Math.hypot(p.x - a.x - x * u, p.y - a.y - y * u, p.z - a.z - z * u) - (ra + (rb - ra) * u);
}
const TOP = new V(-2.2, 0.6, 1), END = new V(-3.4, 3.4, -20), HEAD = new V(0, 0, 3), NOZZLE = new V(6.5, 2.2, 5), MOUTH = new V(10.5, 3.4, 6);
function shell(p: THREE.Vector3): number {
  const round = Math.hypot((p.x - HEAD.x) / 8.2, (p.y - HEAD.y) / 9.2, (p.z - HEAD.z) / 7.8);
  return hill(hill((round - 1) * 7.8, rod(p, TOP, END, 3.4, 2.75), 5), rod(p, HEAD, NOZZLE, 6, 4.4), 4);
}
const pure = (color: string, roughness: number, more: THREE.MeshPhysicalMaterialParameters = {}) => new THREE.MeshPhysicalMaterial({ color, roughness, ...more });

function airPod(): THREE.Group {
  const size = 72, box = 27, middle = new V(1.5, 0, -6), mc = new MarchingCubes(size, new THREE.MeshBasicMaterial(), false, false, 60000), p = new V();
  mc.isolation = 0;
  const at = (i: number) => ((i - size / 2) / (size / 2)) * box;
  for (let z = 0; z < size; z++) for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) mc.setCell(x, y, z, -shell(p.set(at(x), at(y), at(z)).add(middle)));
  mc.update();
  const index = new Uint32Array(mc.indexArray.subarray(0, mc.geometry.drawRange.count)), n = index.reduce((a, b) => Math.max(a, b), -1) + 1, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), g = new THREE.BufferGeometry(), d = 0.05;
  for (let i = 0; i < n; i++) {
    p.fromArray(mc.positionArray, i * 3).multiplyScalar(box).add(middle).toArray(pos, i * 3);
    const slope = (a: 'x' | 'y' | 'z') => { p[a] += d; const up = shell(p); p[a] -= 2 * d; const low = shell(p); p[a] += d; return up - low; };
    new V(slope('x'), slope('y'), slope('z')).normalize().toArray(nor, i * 3);
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setIndex(new THREE.BufferAttribute(index, 1));
  mc.geometry.dispose();

  const white = pure('#efeeea', 0.24, { clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 0.9 }), dark = pure('#0b0c0e', 0.55), metal = pure('#b9b6b0', 0.28, { metalness: 1 }), soft = pure('#d9d7d2', 0.72);
  const pod = new THREE.Group(), add = (geo: THREE.BufferGeometry, m: THREE.Material, where: THREE.Vector3, along: THREE.Vector3) => { const o = new THREE.Mesh(geo, m); o.position.copy(where); o.quaternion.setFromUnitVectors(new V(0, 1, 0), along.clone().normalize()); pod.add(o); return o; };
  pod.add(new THREE.Mesh(g, white));
  const into = MOUTH.clone().sub(NOZZLE).normalize(), stem = END.clone().sub(TOP).normalize();
  // The soft tip: a dome with a hole in it.
  const dome = [[2.1, 6.2], [2.7, 6.7], [3.6, 6.4], [4.9, 5], [5.8, 3], [6.2, 0.9], [6.1, 0], [5.6, -0.1], [5.3, 0.9], [4.2, 1.6]].map(([r, h]) => new THREE.Vector2(r, h));
  add(new THREE.LatheGeometry(new THREE.SplineCurve(dome).getPoints(40), 48), soft, NOZZLE.clone().addScaledVector(into, 1.3), into).material.side = THREE.DoubleSide;
  add(new THREE.CylinderGeometry(2.2, 2.2, 0.3, 32), dark, NOZZLE.clone().addScaledVector(into, 6.4), into);
  // The metal end of the stem with its microphone.
  add(new THREE.CylinderGeometry(2.78, 2.6, 1.5, 40), metal, END.clone().addScaledVector(stem, 2.1), stem.clone().negate());
  add(new THREE.CylinderGeometry(1.5, 1.5, 0.2, 32), dark, END.clone().addScaledVector(stem, 2.85), stem);
  // The black vent on the outside and the flat place to press.
  const vent = new THREE.SphereGeometry(1, 32, 16), out = new V(-1, 0.25, 0.35).normalize(), far = (dir: THREE.Vector3, from: THREE.Vector3) => { const q = from.clone(); while (shell(q) < 0) q.addScaledVector(dir, 0.05); return q; };
  add(vent, dark, far(out, HEAD), out).scale.set(1.5, 0.25, 3.6);
  const flat = new V(-1, 0.1, 0).normalize(), mid = TOP.clone().lerp(END, 0.66);
  add(vent, pure('#d4d2cc', 0.4), far(flat, mid).addScaledVector(flat, -0.12), flat).scale.set(0.9, 0.22, 3.4);
  return pod;
}

// ---- The athlete, who shows where to wear it, with the big AirPod beside him.

const YAW = 1.2, AT = new V(0, 0.93, 0);
/** From the room, where z is up, into the gym. On the ears both look the same way as the athlete. Anywhere else the AirPod turns as it does in front of you. */
const basis = (x: THREE.Vector3, y: THREE.Vector3) => new Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, new V(0, 1, 0)));
const ATHLETE = basis(new V(0, 0, 1), new V(1, 0, 0)), PLAYER = basis(new V(Math.cos(YAW), 0, -Math.sin(YAW)), new V(-Math.sin(YAW), 0, -Math.cos(YAW)));
/** Nothing arrives yet: it waits so that its shape shows. */
const WAITING = new Q().setFromEuler(new THREE.Euler(0.15, 0.1, -0.75));

/** How the AirPod lies in the room. Without Apple's quaternion only the tilt is known. */
const lies = (s: AirSample) => (s.q ? new Q(...s.q) : new Q().setFromUnitVectors(new V(...down(s)), new V(0, 0, -1)));

class PodsView implements View {
  readonly mood = 'home';
  spot: Spot = 'ears';
  bud: 'left' | 'right' = 'right';
  live = false;
  /** Seconds since a double tap. */
  tapped = Infinity;
  /** Where the point of each place is in the picture, in pixels. */
  points: Partial<Record<Spot, { x: number; y: number }>> = {};
  private pod: THREE.Group | null = null;
  private ahead = new Q(); private to = new Q(); private now = WAITING.clone();
  private straight = true;
  private body: PoseFrame | null = null;

  /** From now on this is straight ahead. The tilt always stays the real one. */
  centre() { this.straight = true; }
  feel(s: AirSample) {
    const q = lies(s);
    if (this.straight) { this.straight = false; const a = 2 * Math.atan2(-q.z, q.w); this.ahead.set(0, 0, Math.sin(a / 2), Math.cos(a / 2)); }
    this.to.copy(this.ahead).multiply(q);
    if (s.bud) this.bud = s.bud;
  }
  enter(c: Cast) { this.pod ??= airPod(); c.scene.add(this.pod); }
  leave(c: Cast) { if (this.pod) c.scene.remove(this.pod); this.points = {}; }

  frame(dt: number, c: Cast): Shot {
    // As it was drawn last: the camera hardly moves here.
    if (this.body) {
      const w = c.host.clientWidth, h = c.host.clientHeight, j = this.body.joints, p = (i: number, x = 0, y = 0, z = 0) => { const v = new V(j[i * 3] + x, j[i * 3 + 1] + y, j[i * 3 + 2] + z).project(c.camera); return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h }; };
      this.points = { ears: p(J.leftEar), wrist: p(J.leftWrist), waist: p(J.leftHip, 0.09, 0.13, 0.05), pocket: p(J.leftHip, 0.06, -0.09, -0.06), foot: p(J.leftAnkle, 0.02, 0.05) };
    }
    const k = 1 - Math.exp(-dt * (this.live ? 30 : 5));
    this.now.slerp(this.live ? this.to : WAITING, k);
    this.tapped += dt;

    // On the ears the athlete's head turns with yours.
    const b = still(), worn = this.live && this.spot === 'ears';
    if (worn) {
      const nose = new V(0, 1, 0).applyQuaternion(this.now), right = new V(1, 0, 0).applyQuaternion(this.now), deg = 180 / Math.PI, hold = THREE.MathUtils.clamp;
      b.headYaw = hold(Math.atan2(-nose.x, nose.y) * deg, -80, 80); b.headPitch = hold(-Math.asin(hold(nose.z, -1, 1)) * deg, -50, 55); b.headRoll = hold(-Math.asin(hold(right.z, -1, 1)) * deg, -45, 45);
    }
    this.body = bodyFrame(b); c.pose(this.body);

    const pod = this.pod!, t = this.tapped, jump = t < 0.7 ? Math.sin(Math.min(1, t / 0.7) * Math.PI * 2) * Math.exp(-t * 4) : 0;
    pod.position.copy(AT).add(new V(Math.sin(YAW) * 1.5 - Math.cos(YAW) * 0.47, 0.3 + jump * 0.08, Math.cos(YAW) * 1.5 + Math.sin(YAW) * 0.47));
    pod.quaternion.copy(this.spot === 'ears' ? ATHLETE : PLAYER).multiply(this.now);
    const s = 0.0125 * (1 + jump * 0.22); pod.scale.set(this.bud === 'right' ? -s : s, s, s);
    return { at: AT, yaw: YAW, rise: 0.05, tall: 2.35, wide: 1.9 };
  }
}

// ---- The words.

const NAME: Record<Spot, string> = { ears: 'Ears', wrist: 'Hand', waist: 'Waist', foot: 'Foot', pocket: 'Pocket' };
const WORN: Record<Spot, string> = { ears: 'In your ears', wrist: 'In your fist', waist: 'In your waistband', foot: 'In your sock', pocket: 'In a tight pocket' };
const STEPS = [
  ['Open the Mac app', 'It is called AirPods Lab Bridge and shows headphones in the menu bar. This page finds it by itself.'],
  ['Allow motion', 'Click Allow when the Mac asks. If you said no: System Settings, Privacy & Security, Motion & Fitness.'],
  ['Put them in your ears', 'AirPods Pro, AirPods Max, or AirPods 3 or newer, connected to this Mac.'],
];
/** From Apple's support page 108764. Outside the ears the Mac stops them otherwise. */
const SETTING = 'System Settings, the name of your AirPods, Automatic Ear Detection';
const ELSEWHERE = ['Turn off Automatic Ear Detection', `Outside your ears they stop by themselves. ${SETTING}.`];
/** Not connected yet, and not meant for the ears: the Mac only shows the setting while they are connected. */
const FIRST = ['Put them in your ears once', `Then they connect to this Mac. Turn off Automatic Ear Detection: ${SETTING}. Then take one out.`];
const HOW: Partial<Record<Spot, string>> = { wrist: 'Close your punching hand around one AirPod and hold it tight. Leave the other one in the case. For a paddle, wear it under a wristband.' };
/** What to do as the proof, and what is said once it was felt. */
const PROOF = (spot: Spot, felt: boolean) => spot === 'wrist' ? (felt ? 'It felt both punches. You are ready to box.' : 'Punch twice. The line below must jump twice.') : felt ? 'It felt both taps. Everything you see here is your own movement.' : 'Tap one twice. The big one jumps too.';

/** What the page says in each state. `at` is the step to do now. */
export function wordsFor(a: AirState, reach: boolean, felt: boolean, spot: Spot = 'ears'): { title: string; lead: string; at: number | null } {
  if (!reach) return { title: 'AirPods need the Mac app', lead: 'A website cannot read AirPods. The camera measures your jumps, push-ups and squats on its own.', at: null };
  if (a.status === 'moving') return { title: 'Your AirPods are live', lead: PROOF(spot, felt), at: null };
  if (a.status === 'paused') return { title: 'Your AirPods are quiet', lead: 'They are connected, but no movement arrives.', at: 2 };
  return { title: 'Connect your AirPods', lead: 'They feel what the camera cannot see.', at: a.status === 'no-bridge' ? 0 : a.status === 'not-allowed' ? 1 : 2 };
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...inside: (Node | string)[]): HTMLElementTagNameMap[K] { const e = document.createElement(tag); e.className = cls; e.append(...inside); return e; }
const press = (cls: string, click: () => void, ...inside: (Node | string)[]) => { const b = el('button', cls, ...inside); b.type = 'button'; b.onclick = click; return b; };
const write = (e: Node, text: string) => { if (e.textContent !== text) e.textContent = text; };
const SVG = 'http://www.w3.org/2000/svg';
const SHOWN = 6000;

export function podsScreen(host: HTMLElement, on: { onSpot(s: Spot): void; onDone(): void }): { draw(s: PodsState): void; leave(): void; view: View } {
  const view = new PodsView();
  // The proof is felt by the same reader that counts punches in the game.
  let taps = new DoubleTap(), punches = new HitFinder('punch'), hits: number[] = [];
  const proven = (s: AirSample) => {
    if (state?.spot !== 'wrist') return taps.feel(s);
    const hit = punches.push({ t: s.t, speed: s.turn });
    if (hit) hits = [...hits.filter((t) => hit.at - t < 5000), hit.at];
    if (hits.length < 2) return false;
    hits = []; return true;
  };
  let state: PodsState | null = null, seen = -Infinity, centred = 0, tapped = false, going = 0, was: AirState['status'] | null = null, top = 180;

  const title = el('h1'), lead = el('p', 'pods-lead'); lead.setAttribute('role', 'status');
  const steps = el('ol', 'pods-steps', ...STEPS.map(([a, b]) => el('li', '', el('div', '', el('strong', '', a), el('p', '', b)))));
  const speed = el('b'), graph = el('canvas'), facts = el('p', 'pods-facts');
  const straight = press('so-quiet', () => view.centre(), 'Straighten');
  const live = el('div', 'pods-live', el('div', 'pods-speed', el('span', '', 'Turning speed'), el('span', '', speed, ' degrees a second')), graph, el('div', 'pods-under', facts, straight));
  graph.setAttribute('aria-hidden', 'true');
  const where = el('h2'), what = el('ul'), how = el('p'), wear = el('div', 'pods-wear', where, what, how);
  const done = press('', () => on.onDone());
  const panel = el('section', 'pods-panel', title, lead, steps, live, wear, done);

  const lines = document.createElementNS(SVG, 'svg'); lines.setAttribute('class', 'pods-lines'); lines.setAttribute('aria-hidden', 'true');
  const spots = PLACES.map((id) => {
    const line = document.createElementNS(SVG, 'path'), dot = document.createElementNS(SVG, 'circle'); dot.setAttribute('r', '6'); lines.append(line, dot);
    const b = press('pods-spot', () => { if (state && state.spot !== id) { on.onSpot(id); draw({ ...state, spot: id }); } }, NAME[id]);
    return { id, b, line, dot };
  });
  const names = el('div', 'pods-spots', ...spots.map((s) => s.b)); names.setAttribute('role', 'group'); names.setAttribute('aria-label', 'Where you wear it'); names.hidden = true; lines.style.opacity = '0';
  const page = el('div', 'so pods', lines, names, panel);

  /** The last six seconds. It stands still when nothing arrives. */
  function trace(samples: AirSample[], now: number) {
    const ratio = Math.min(2, devicePixelRatio), w = graph.clientWidth, h = graph.clientHeight, g = graph.getContext('2d')!;
    if (!w) return;
    if (graph.width !== Math.round(w * ratio)) { graph.width = Math.round(w * ratio); graph.height = Math.round(h * ratio); }
    g.setTransform(ratio, 0, 0, ratio, 0, 0); g.clearRect(0, 0, w, h);
    let i = samples.length; while (i && samples[i - 1].t > now - SHOWN) i--;
    const part = samples.slice(i);
    top += (Math.max(180, ...part.map((s) => s.turn)) * 1.08 - top) * 0.12;
    g.fillStyle = g.strokeStyle = getComputedStyle(graph).color;
    g.globalAlpha = 0.25; g.fillRect(0, h - 1, w, 1); g.globalAlpha = 1; g.lineWidth = 2.5; g.lineJoin = 'round'; g.beginPath();
    part.forEach((s, k) => { const x = w - ((now - s.t) / SHOWN) * w, y = h - 2 - (Math.min(s.turn, top) / top) * (h - 6); if (!k || s.t - part[k - 1].t > 300) g.moveTo(x, y); else g.lineTo(x, y); });
    g.stroke();
  }

  function place() {
    const ready = !!view.points.ears; names.hidden = !ready; lines.style.opacity = ready ? '1' : '0';
    if (!ready) return;
    // The names stand in one column beside him, each as near to its place as the others let it.
    const x = Math.min(innerWidth - Math.min(60, Math.max(28, innerWidth * 0.036)) - Math.max(...spots.map((s) => s.b.offsetWidth)), Math.max(...spots.map((s) => view.points[s.id]!.x)) + 90), sorted = spots.map((s) => ({ ...s, p: view.points[s.id]!, y: view.points[s.id]!.y })).sort((a, b) => a.p.y - b.p.y);
    for (let n = 0; n < 30; n++) for (let i = 1; i < sorted.length; i++) { const over = 60 - (sorted[i].y - sorted[i - 1].y); if (over > 0) { sorted[i].y += over / 2; sorted[i - 1].y -= over / 2; } }
    for (const { b, line, dot, p, y } of sorted) {
      b.style.transform = `translate(${x.toFixed(1)}px, ${(y - 24).toFixed(1)}px)`;
      line.setAttribute('d', `M${p.x.toFixed(1)} ${p.y.toFixed(1)}L${(x - 34).toFixed(1)} ${y.toFixed(1)}H${(x - 8).toFixed(1)}`); dot.setAttribute('cx', p.x.toFixed(1)); dot.setAttribute('cy', p.y.toFixed(1));
    }
  }

  function tick() {
    going = 0;
    if (!state || !page.isConnected) return;
    const now = performance.now(), { reader } = state.link, a = state.link.state(now), all = reader.samples;
    if (reader.centred !== centred) { centred = reader.centred; view.centre(); }
    if (a.status === 'moving' && was !== 'moving') view.centre();
    if (a.status !== was) { was = a.status; words(a); }
    let i = all.length; while (i && all[i - 1].t > seen) i--;
    for (const s of all.slice(i)) { view.feel(s); if (proven(s) && a.status === 'moving') { view.tapped = 0; if (!tapped) { tapped = true; words(a); } } }
    if (all.length) seen = all[all.length - 1].t;
    view.live = a.status === 'moving';
    if (view.live) { trace(all, now); if (now - told > 150) { told = now; write(speed, String(Math.round(a.turn))); write(facts, `${Math.round(a.rate)} readings a second${a.bud ? `, from the ${a.bud} one` : ''}`); } }
    place();
    going = requestAnimationFrame(tick);
  }
  let told = 0;

  function words(a: AirState) {
    const { link, spot } = state!, reach = link.url !== null, moving = a.status === 'moving', w = wordsFor(a, reach, tapped, spot);
    write(title, w.title); write(lead, w.lead);
    steps.hidden = w.at === null; live.hidden = !moving;
    [...steps.children].forEach((li, i) => { (li as HTMLElement).dataset.is = i < w.at! ? 'done' : i === w.at ? 'now' : 'later'; if (i === w.at) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current'); });
    write(where, WORN[spot]); const list = measures[spot].length ? measures[spot] : ['You see it move here, but the games do not use this place yet.'];
    if (what.childElementCount !== list.length || what.firstChild?.textContent !== list[0]) what.replaceChildren(...list.map((t) => el('li', '', t)));
    // Worn elsewhere and quiet: then it is this setting, and not the ears.
    const setting = a.status === 'paused' && spot !== 'ears', first = a.status !== 'paused' && spot !== 'ears', step = steps.lastElementChild!.lastElementChild!;
    [...step.children].forEach((e, i) => write(e, (setting ? ELSEWHERE : first ? FIRST : STEPS[2])[i]));
    how.hidden = !reach || spot === 'ears';
    write(how, HOW[spot] ?? `First turn off Automatic Ear Detection, or it stops outside your ears: ${SETTING}.`);
    // One orange thing on the page: the step to do now, or else this button.
    done.className = w.at === null ? 'so-go' : 'so-quiet'; write(done, moving ? 'Done' : 'Carry on with the camera');
  }

  function draw(s: PodsState) {
    const first = page.parentNode !== host;
    if (first) { host.classList.remove('somatic-screens'); host.replaceChildren(page); host.hidden = false; tapped = false; seen = performance.now(); view.centre(); }
    const changed = first || s.spot !== state?.spot || s.link !== state?.link;
    if (s.spot !== state?.spot) { tapped = false; taps = new DoubleTap(); punches = new HitFinder('punch'); hits = []; }
    state = s; view.spot = s.spot;
    if (changed) { if (!first) view.centre(); for (const p of spots) { const own = p.id === s.spot; p.b.setAttribute('aria-pressed', String(own)); p.line.classList.toggle('on', own); p.dot.classList.toggle('on', own); } words(s.link.state()); }
    if (!going) going = requestAnimationFrame(tick);
  }
  return { draw, view, leave() { cancelAnimationFrame(going); going = 0; state = null; was = null; page.remove(); } };
}
