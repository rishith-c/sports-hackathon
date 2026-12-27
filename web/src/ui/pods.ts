import * as THREE from 'three';
import { MarchingCubes } from 'three/addons/objects/MarchingCubes.js';
import { bodyFrame, still } from '../cloud/locker';
import type { Cast, Shot, View } from '../cloud/scene';
import { PLACES } from '../contract';
import { FootJumps, type FootJump } from '../air/foot';
import { measures } from '../air/measures';
import { type AirLink, type AirSample, type AirState, DoubleTap, down, type Spot } from '../head';
import { HitFinder } from '../hits';
import { J, type PoseFrame } from '../types';
import { arrive } from './motion';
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
  /** The same AirPod small, where it is worn. */
  private worn: THREE.Group | null = null;
  /** The foot: how gravity lies in the AirPod while it stands, the way it tips first, and how far, in degrees. */
  private flat: THREE.Vector3 | null = null; private first: THREE.Vector3 | null = null; private tip = 0; private tipped = 0;

  /** From now on this is straight ahead. The tilt always stays the real one. */
  centre() { this.straight = true; this.flat = this.first = null; this.tip = 0; }
  feel(s: AirSample) {
    const q = lies(s);
    if (this.straight) { this.straight = false; const a = 2 * Math.atan2(-q.z, q.w); this.ahead.set(0, 0, Math.sin(a / 2), Math.cos(a / 2)); }
    this.to.copy(this.ahead).multiply(q);
    if (s.bud) this.bud = s.bud;
    const g = new V(...down(s));
    if (!this.flat || (s.turn < 30 && Math.abs(s.total - 1) < 0.1 && g.angleTo(this.flat) < 0.2)) this.flat = this.flat ? this.flat.lerp(g, 0.1).normalize() : g;
    const lean = g.angleTo(this.flat);
    // However it sits in the sock, the heel comes up first. So the first way it tips is toes down.
    if (!this.first && lean > 0.2) this.first = g.clone().addScaledVector(this.flat, -g.dot(this.flat)).normalize();
    this.tip = this.first ? Math.atan2(g.dot(this.first), g.dot(this.flat)) * (180 / Math.PI) : 0;
  }
  enter(c: Cast) { this.pod ??= airPod(); this.worn ??= this.pod.clone(); c.scene.add(this.pod, this.worn); }
  leave(c: Cast) { if (this.pod && this.worn) c.scene.remove(this.pod, this.worn); this.points = {}; }

  /** Where each place is on the athlete, in the room. */
  private places({ joints: j }: PoseFrame): Record<Spot, THREE.Vector3> {
    const p = (i: number, x = 0, y = 0, z = 0) => new V(j[i * 3] + x, j[i * 3 + 1] + y, j[i * 3 + 2] + z);
    return { ears: p(J.leftEar), wrist: p(J.leftIndex), waist: p(J.leftHip, 0.09, 0.13, 0.05), pocket: p(J.leftHip, 0.06, -0.09, -0.06), foot: p(J.leftAnkle, 0.01, 0.05, -0.05) };
  }

  frame(dt: number, c: Cast): Shot {
    // As it was drawn last: the camera hardly moves here.
    if (this.body) {
      const w = c.host.clientWidth, h = c.host.clientHeight, places = this.places(this.body);
      for (const id of PLACES) { const v = places[id].project(c.camera); this.points[id] = { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h }; }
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
    this.tipped += ((this.live && this.spot === 'foot' ? THREE.MathUtils.clamp(this.tip, -30, 62) : 0) - this.tipped) * k;
    b.heelL = this.tipped;
    this.body = bodyFrame(b); c.pose(this.body);

    const pod = this.pod!, t = this.tapped, jump = t < 0.7 ? Math.sin(Math.min(1, t / 0.7) * Math.PI * 2) * Math.exp(-t * 4) : 0;
    pod.position.copy(AT).add(new V(Math.sin(YAW) * 1.5 - Math.cos(YAW) * 0.62, 0.3 + jump * 0.08, Math.cos(YAW) * 1.5 + Math.sin(YAW) * 0.62));
    pod.quaternion.copy(this.spot === 'ears' ? ATHLETE : PLAYER).multiply(this.now);
    const s = 0.0125 * (1 + jump * 0.22); pod.scale.set(this.bud === 'right' ? -s : s, s, s);
    // Three times its real size, or nobody sees it.
    this.worn!.position.copy(this.places(this.body)[this.spot]); this.worn!.quaternion.copy(ATHLETE); this.worn!.scale.setScalar(0.003);
    return { at: AT, yaw: YAW, rise: 0.05, tall: 2.35, wide: 1.9 };
  }
}

// ---- The words.

const NAME: Record<Spot, string> = { ears: 'Ears', wrist: 'Hand, for boxing', waist: 'Waist', foot: 'Foot, for jumps', pocket: 'Pocket' };
/** From Apple's support page 108764. Outside the ears the Mac stops them otherwise. */
const SETTING = 'System Settings, the name of your AirPods, Automatic Ear Detection';
const HOW: Record<Spot, string> = {
  foot: 'Tuck one AirPod into your sock, on the outside of your ankle. Leave the other in the case.',
  wrist: 'Close your punching hand around one AirPod and hold it tight. Leave the other in the case.',
  ears: 'Wear them as always. The big one jumps too.',
  waist: 'Tuck one AirPod tightly into your waistband. Leave the other in the case.',
  pocket: 'Put one AirPod into a tight pocket. Leave the other in the case.',
};

/** What the page knows besides the state: the player said that Automatic Ear Detection is off (no app can read that setting), the proof was felt, the foot in a jump, the last jump, that the readings come without a direction, and how opening the Mac app went. */
export interface Known { reach: boolean; spot: Spot; off: boolean; felt: boolean; foot: FootJumps['state']; jump: FootJump | null; blind: boolean; opening: 'no' | 'yes' | 'failed' }
export interface Caption { title: string; lead: string; note?: string; ok?: boolean; /** The button of this step. */ go?: 'start' | 'off' | 'play' }

/** The one thing to do now, in words. */
export function captionFor(status: AirState['status'], { reach, spot, off, felt, foot, jump, blind, opening }: Known): Caption {
  const away = spot !== 'ears';
  if (!reach) return { title: 'AirPods need the Mac app', lead: 'A website cannot read them. The camera measures your jumps, push-ups and squats on its own.' };
  if (status === 'no-bridge') return {
    title: 'Start your AirPods', go: 'start',
    lead: opening === 'failed' ? 'It did not open. Open AirPodsLabBridge in the bridge folder of this project.' : opening === 'yes' ? 'Opening. If the Mac asks about your motion, click Allow.' : 'This opens a small Mac app that reads them. The Mac asks if it may use your motion: click Allow.',
  };
  if (status === 'not-allowed') return { title: 'Allow motion', lead: 'Click Allow when the Mac asks. If you said no: System Settings, Privacy & Security, Motion & Fitness.' };
  if (status === 'no-airpods') return { title: away ? 'Put them in your ears once' : 'Put them in your ears', lead: away ? 'That connects them to this Mac. After that one of them moves.' : 'AirPods Pro, AirPods Max, or AirPods 3 or newer, connected to this Mac.' };
  if (status === 'paused' && !away) return { title: 'Put them in your ears', lead: 'Your AirPods are connected, but no movement arrives.' };
  if (away && !off) return { title: 'Turn off Automatic Ear Detection', lead: `Or they stop as soon as they leave your ears. ${SETTING}.`, go: 'off' };
  if (status === 'paused') return { title: 'No movement arrives', lead: 'Put it back in your ear for a moment. If it moves only there, Automatic Ear Detection is still on.', note: `${SETTING}.` };

  if (spot === 'foot' && felt) {
    if (blind) return { title: 'It feels your foot', lead: 'But these AirPods send no direction, and a jump cannot be timed without it. The camera measures your jumps.', ok: true, go: 'play' };
    if (jump?.airMs && foot !== 'jumping') return { title: `${(jump.airMs.value / 1000).toFixed(2)} s in the air`, lead: `Give or take ${(jump.airMs.off / 1000).toFixed(2)} s, felt by your foot alone.`, note: `From here it also measures: ${measures.foot.slice(1, 5).join(', ').toLowerCase()}.`, ok: true, go: 'play' };
    // A stamp is a hard hit too, so only a jump that was measured is called one.
    return { title: 'Jump once', lead: foot === 'ready' || foot === 'jumping' ? 'Jump forward, and stand still where you land.' : 'Now stand still for a second.', ok: true, go: 'play' };
  }
  if (felt) return spot === 'wrist' ? { title: 'Ready to box', lead: 'It felt both punches, with the same rule that counts them in the game.', ok: true, go: 'play' } : { title: 'Your AirPods are live', lead: 'It felt both taps. Everything you see here is your own movement.', ok: true };
  return { title: spot === 'foot' ? 'Stamp twice' : spot === 'wrist' ? 'Punch twice' : 'Tap it twice', lead: HOW[spot] };
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...inside: (Node | string)[]): HTMLElementTagNameMap[K] { const e = document.createElement(tag); e.className = cls; e.append(...inside); return e; }
const press = (cls: string, click: () => void, ...inside: (Node | string)[]) => { const b = el('button', cls, ...inside); b.type = 'button'; b.onclick = click; return b; };
const write = (e: Node, text: string) => { if (e.textContent !== text) e.textContent = text; };
const SVG = 'http://www.w3.org/2000/svg';
const SHOWN = 6000, OFF = 'somatic-ear-detection-off';

export function podsScreen(host: HTMLElement, on: { onSpot(s: Spot): void; onDone(): void; /** Opens the game this AirPod is for. */ onPlay?(kind: 'punch' | 'broadjump'): void }): { draw(s: PodsState): void; leave(): void; view: View; inset(): { top: number; bottom: number } } {
  const view = new PodsView();
  let state: PodsState | null = null, seen = -Infinity, centred = 0, going = 0, was: AirState['status'] | null = null, top = 1, told = 0;
  let off = false; try { off = localStorage.getItem(OFF) === 'yes'; } catch { /* Then it is asked again. */ }
  let felt = false, opening: Known['opening'] = 'no', marks: number[] = [], jump: FootJump | null = null;
  // The proof goes through the readers that the games use.
  let taps = new DoubleTap(), punches = new HitFinder('punch'), foot = new FootJumps();
  const fresh = (spot: Spot) => { felt = false; marks = []; jump = null; taps = spot === 'foot' ? DoubleTap.stamps() : new DoubleTap(); punches = new HitFinder('punch'); foot = new FootJumps(); view.centre(); };

  function feel(s: AirSample) {
    view.feel(s);
    const { spot } = state!;
    // In the ears a nod could pass for a punch: first the step before.
    if (spot !== 'ears' && !off) return;
    const hit = spot === 'wrist' ? punches.push({ t: s.t, speed: s.turn })?.at : (taps.feel(s), taps.hits.at(-1));
    if (hit !== undefined && hit !== marks.at(-1)) {
      marks.push(hit);
      if (!felt && marks.length > 1 && hit - marks[marks.length - 2] < (spot === 'wrist' ? 5000 : 1500)) { felt = true; view.tapped = 0; }
    }
    if (spot === 'foot') { const j = foot.push(s); if (j) { jump = j; felt = true; view.tapped = 0; } }
  }

  const title = el('h1'), lead = el('p', 'pods-lead'), note = el('p', 'pods-note'), graph = el('canvas'), facts = el('p', 'pods-facts');
  lead.setAttribute('role', 'status'); graph.setAttribute('aria-hidden', 'true');
  const live = el('div', 'pods-live', graph, facts);
  const go = press('so-go', async () => {
    if (step === 'play') return on.onPlay?.(state?.spot === 'wrist' ? 'punch' : 'broadjump');
    if (step === 'off') { off = true; try { localStorage.setItem(OFF, 'yes'); } catch { /* Then it is only for now. */ } fresh(state!.spot); return words(); }
    const failed = () => { if (opening === 'yes') { opening = 'failed'; words(); } };
    // Opened, and still nobody answers.
    opening = 'yes'; words(); setTimeout(failed, 12_000); if (!await state?.link.start()) failed();
  });
  let step: Caption['go'];
  const done = press('', () => on.onDone());
  const caption = el('section', 'pods-caption', title, lead, live, el('div', 'pods-row', go, done), note);

  const lines = document.createElementNS(SVG, 'svg'); lines.setAttribute('class', 'pods-lines'); lines.setAttribute('aria-hidden', 'true');
  const spots = PLACES.map((id) => {
    const line = document.createElementNS(SVG, 'path'); lines.append(line);
    return { id, line, b: press('pods-spot', () => { if (state && state.spot !== id) { on.onSpot(id); draw({ ...state, spot: id }); } }, NAME[id]) };
  });
  const names = el('div', 'pods-spots', ...spots.map((s) => s.b)); names.setAttribute('role', 'group'); names.setAttribute('aria-label', 'Where you wear it'); names.hidden = true; lines.style.opacity = '0';
  const page = el('div', 'so pods', lines, names, caption);

  /** The last six seconds, with a dot on each hit it felt. A foot shows how hard it is pushed, everything else how fast it turns. */
  function trace(samples: AirSample[], now: number) {
    const ratio = Math.min(2, devicePixelRatio), w = graph.clientWidth, h = graph.clientHeight, g = graph.getContext('2d')!, hard = state!.spot === 'foot';
    if (!w) return;
    if (graph.width !== Math.round(w * ratio)) { graph.width = Math.round(w * ratio); graph.height = Math.round(h * ratio); }
    g.setTransform(ratio, 0, 0, ratio, 0, 0); g.clearRect(0, 0, w, h);
    let i = samples.length; while (i && samples[i - 1].t > now - SHOWN) i--;
    const part = samples.slice(i).map((s) => ({ t: s.t, v: hard ? Math.hypot(...(s.push ?? [0, 0, 0])) : s.turn }));
    const most = Math.max(hard ? 1.2 : 180, ...part.map((s) => s.v)) * 1.15; top = Math.abs(top - most) > most ? most : top + (most - top) * 0.15;
    const x = (t: number) => w - ((now - t) / SHOWN) * w, y = (v: number) => h - 6 - (Math.min(v, top) / top) * (h - 14);
    g.fillStyle = g.strokeStyle = getComputedStyle(graph).color; g.lineWidth = 2; g.lineJoin = 'round'; g.beginPath();
    part.forEach((s, k) => { if (!k || s.t - part[k - 1].t > 300) g.moveTo(x(s.t), y(s.v)); else g.lineTo(x(s.t), y(s.v)); });
    g.stroke();
    for (const m of marks) { const near = part.filter((s) => Math.abs(s.t - m) < 200); if (!near.length) continue; const peak = near.reduce((a, b) => (b.v > a.v ? b : a)); g.beginPath(); g.arc(x(peak.t), y(peak.v), 5, 0, 7); g.fill(); }
  }

  function place() {
    const ready = !!view.points.ears; names.hidden = !ready; lines.style.opacity = ready ? '1' : '0';
    if (!ready) return;
    // The names stand in one column beside him, each as near to its place as the others let it.
    const x = Math.max(...spots.map((s) => view.points[s.id]!.x)) + 70, sorted = spots.map((s) => ({ ...s, p: view.points[s.id]!, y: view.points[s.id]!.y })).sort((a, b) => a.p.y - b.p.y);
    for (let n = 0; n < 30; n++) for (let i = 1; i < sorted.length; i++) { const over = 44 - (sorted[i].y - sorted[i - 1].y); if (over > 0) { sorted[i].y += over / 2; sorted[i - 1].y -= over / 2; } }
    for (const { b, line, p, y } of sorted) {
      b.style.transform = `translate(${x.toFixed(1)}px, ${(y - 22).toFixed(1)}px)`;
      line.setAttribute('d', `M${(p.x + 12).toFixed(1)} ${p.y.toFixed(1)}L${(x - 26).toFixed(1)} ${y.toFixed(1)}H${(x - 4).toFixed(1)}`);
    }
  }

  function tick() {
    going = 0;
    if (!state || !page.isConnected) return;
    const now = performance.now(), { reader } = state.link, a = state.link.state(now), all = reader.samples;
    if (reader.centred !== centred) { centred = reader.centred; view.centre(); }
    if (a.status !== was) { if (a.status === 'moving') view.centre(); else if (was === 'moving') fresh(state.spot); was = a.status; if (a.status !== 'no-bridge') opening = 'no'; }
    let i = all.length; while (i && all[i - 1].t > seen) i--;
    for (const s of all.slice(i)) feel(s);
    if (all.length) seen = all[all.length - 1].t;
    view.live = a.status === 'moving';
    if (view.live) { trace(all, now); if (now - told > 250) { told = now; write(facts, `${Math.round(a.rate)} readings a second`); } }
    words(); place();
    going = requestAnimationFrame(tick);
  }

  function words() {
    if (!state) return;
    const { link, spot } = state, status = was ?? link.state().status, c = captionFor(status, { reach: link.url !== null, spot, off, felt, foot: foot.state, jump, blind: !!link.reader.samples.at(-1) && !link.reader.samples.at(-1)!.q, opening });
    if (title.textContent !== c.title) { const first = !title.textContent; title.textContent = c.title; if (!first) arrive([title]); }
    write(lead, c.lead); write(note, c.note ?? ''); note.hidden = !c.note; live.hidden = status !== 'moving'; title.toggleAttribute('data-ok', !!c.ok);
    step = c.go === 'play' && !on.onPlay ? undefined : c.go;
    go.hidden = !step; go.disabled = step === 'start' && opening === 'yes'; if (step) write(go, step === 'start' ? 'Start AirPods' : step === 'off' ? 'It is off' : spot === 'wrist' ? 'Start boxing' : 'Start jumping');
    done.hidden = step === 'play'; done.className = step || (status === 'moving' && !c.ok) ? 'so-quiet' : 'so-go'; write(done, status === 'moving' && c.ok ? 'Done' : 'Carry on with the camera');
  }

  function draw(s: PodsState) {
    const first = page.parentNode !== host, moved = s.spot !== state?.spot;
    if (first) { host.classList.remove('somatic-screens'); host.replaceChildren(page); host.hidden = false; seen = performance.now(); }
    state = s; view.spot = s.spot;
    if (first || moved) { fresh(s.spot); for (const p of spots) { const own = p.id === s.spot; p.b.setAttribute('aria-pressed', String(own)); p.line.classList.toggle('on', own); } words(); }
    if (!going) going = requestAnimationFrame(tick);
  }
  return { draw, view, inset: () => ({ top: 84, bottom: Math.min(330, innerHeight * 0.4) }), leave() { cancelAnimationFrame(going); going = 0; state = null; was = null; page.remove(); } };
}
