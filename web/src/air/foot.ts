import type { EvidenceId } from '../../server/know/evidence';
import type { GameSpec } from '../contract';
import { down, type AirSample } from '../head';

/**
 * A broad jump from one AirPod on the foot, best under the laces, or in the sock at the outer ankle, with no camera. The foot stands still
 * before and after, and in between it travels exactly as far as the jump. It is not weightless in the air, because the leg swings it
 * forward: so take-off and landing come from how it tips and from the hit, not from free fall as in jump.ts.
 */

/** A number and how far it can be off, in the same unit: nine of ten made-up jumps were nearer. Not yet tried on a real foot. */
export interface Reading { value: number; off: number }

export interface FootJump {
  n: number;
  /** Milliseconds on the page clock. `still` is when the foot had come to rest, and that is when the jump comes out. */
  heelUp: number; takeoff: number; land: number; still: number;
  /** Heel up to take-off. Null when it looks longer than PUSH: at the ankle the AirPod leans with the shin, and the crouch gets in. */
  pushMs: Reading | null;
  airMs: Reading | null;
  /** Furthest the foot tipped in the air, in degrees from standing. More means the legs were pulled up more. */
  tucked: Reading | null;
  /** Toes at the landing, in degrees from standing. Above 0 they point up, below 0 they come down first. */
  toesUp: Reading | null;
  /** False: this foot stepped or hopped after the landing. A step of the other foot is not felt. */
  clean: boolean | null;
  /** Average trembling in the second after the landing, in degrees a second. Null after a step. */
  wobble: Reading | null;
  /** Toes at the line to heels at the landing. Say "about". `distanceBy` is 'tape' once a tape measure has corrected it. */
  distanceCm: Reading | null;
  distanceBy: 'foot' | 'tape' | null;
  madeUp: boolean;
}

type V = [number, number, number];
const G = 9.81, DEG = 180 / Math.PI;
/** Turning, in degrees a second, and force besides gravity, in g, that a standing foot stays under. After a landing people tremble. */
const REST = { turn: 30, force: 0.1 }, CALM = { turn: 90, force: 0.25 };
const READY_MS = 300, CALM_MS = 450, KEEP_MS = 7000;
/** A jump: the heel is up by this many degrees, the foot is in the air this long, and it comes down this hard, in g. A walking step is softer and shorter. */
const HEEL = 20, AIR = [220, 900], HIT = 2.2, FAR = 1, PUSH = 350;
/** Heel to toe. The foot travels this much further than a tape measure says. */
const SHOE_CM = 28;
/** No walking stride takes a foot this far, in metres. */
const STRIDE = 1.6;
/** How far the distance can be off either way, in centimetres. */
export const OFF_CM = 15;

/** The foot alone can count this game: a broad jump with a rule about something it measures. Arms and knees need the camera. */
export const footCounts = ({ exercise, rules }: Pick<GameSpec, 'exercise' | 'rules'>) => exercise === 'broadjump' && rules.some((r) => r.metric === 'distanceCm' || r.metric === 'flightMs');

const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: number[]): V => { const n = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

/** Turns a direction of the AirPod into the room, where z is up. */
function inRoom([x, y, z, w]: number[], v: V): V {
  const t = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])];
  return [v[0] + w * t[0] + y * t[2] - z * t[1], v[1] + w * t[1] + z * t[0] - x * t[2], v[2] + w * t[2] + x * t[1] - y * t[0]];
}

/** How far the foot travelled between two moments at which it stood still, in metres. Null without Apple's direction of the AirPod. */
export function travelled(s: AirSample[]): number | null {
  if (s.length < 5 || s.some((x) => !x.q || !x.push)) return null;
  // Apple's userAcceleration points against the real movement.
  const a = s.map((x) => inRoom(x.q!, x.push!).map((v) => -v * G));
  // How sharply the force bends at a reading: there the sum over 40 ms steps goes wrong the most.
  const bend = a.map((_, i) => (i > 0 && i < a.length - 1 ? (a[i + 1][0] - 2 * a[i][0] + a[i - 1][0]) ** 2 + (a[i + 1][1] - 2 * a[i][1] + a[i - 1][1]) ** 2 : 0));
  const speed = [[0, 0]], hard = [0];
  for (let i = 1; i < s.length; i++) {
    const dt = (s[i].t - s[i - 1].t) / 1000;
    speed.push([0, 1].map((k) => speed[i - 1][k] + ((a[i][k] + a[i - 1][k]) / 2) * dt));
    hard.push(hard[i - 1] + (bend[i] + bend[i - 1]) * dt);
  }
  // It stood still at the end, so what speed is left over is error, and it is taken out where it most likely came in.
  const last = speed[speed.length - 1], all = hard[hard.length - 1] || 1, v = speed.map((x, i) => x.map((y, k) => y - (last[k] * hard[i]) / all));
  let x = 0, y = 0;
  for (let i = 1; i < s.length; i++) { const dt = (s[i].t - s[i - 1].t) / 1000; x += ((v[i][0] + v[i - 1][0]) / 2) * dt; y += ((v[i][1] + v[i - 1][1]) / 2) * dt; }
  return Math.hypot(x, y);
}

export class FootJumps {
  state: 'stand still' | 'ready' | 'jumping' | 'landed' = 'stand still';
  /** When the jump landed that this reading ended without a number, because the player walked on. Null after a mere step or a stamp. */
  walked: number | null = null;
  /** What the last jump travelled, in metres, before any correction. */
  private raw: number | null = null;
  private seen: AirSample[] = [];
  private quiet: number | null = null;
  private left = 0;
  private n = 0;
  private tapes: number[] = [];
  /** `factor` comes from an earlier tape(). `shoeCm` is heel to toe. */
  constructor(private set: { factor?: number; madeUp?: boolean; shoeCm?: number } = {}) {}

  push(s: AirSample): FootJump | null {
    const last = this.seen[this.seen.length - 1];
    this.walked = null;
    if (last && (s.t <= last.t || s.t - last.t > 250 || (s.bud && last.bud && s.bud !== last.bud))) this.start();
    this.seen.push(s);
    while (this.seen[0].t < s.t - KEEP_MS) this.seen.shift();
    const moving = this.state === 'jumping' || this.state === 'landed', { turn, force } = moving ? CALM : REST;
    if (s.turn < turn && Math.abs(s.total - 1) < force) this.quiet ??= s.t; else this.quiet = null;
    if (!moving) {
      if (this.quiet !== null) { if (s.t - this.quiet >= READY_MS) this.state = 'ready'; this.left = s.t; return null; }
      if (this.state === 'ready') this.state = 'jumping';
      return null;
    }
    if (s.total > HIT && s.t - this.left > 350) this.state = 'landed';
    if (s.t - this.left > KEEP_MS - 1500) { this.quiet = s.t; this.measure(); this.start(); return null; }
    // One second after the landing is needed to see how still it stands.
    if (this.quiet === null || s.t - this.quiet < CALM_MS) return null;
    const jump = this.measure();
    if (jump && s.t < jump.land + 1150) return null;
    this.start();
    if (!jump) return null;
    this.n++;
    return jump;
  }

  /**
   * The player measured the last jump with a tape. Returns the factor to keep for the next time, or null when that jump cannot be
   * used. One jump is off by chance too, so the factor goes only half of the way with the first tape, and further with each one more.
   */
  tape(cm: number): number | null {
    if (!this.raw || !(cm > 30 && cm < 400)) return null;
    const factor = (cm + (this.set.shoeCm ?? SHOE_CM)) / 100 / this.raw;
    if (factor < 0.6 || factor > 1.7) return null;
    this.tapes.push(factor);
    this.set = { ...this.set, factor: mean([1, ...this.tapes]) };
    return this.set.factor!;
  }

  reset() { this.start(); this.seen = []; this.raw = null; this.n = 0; }

  private start() { this.state = 'stand still'; this.seen = this.seen.slice(-1); this.quiet = null; }

  private measure(): FootJump | null {
    const s = this.seen, first = s.findIndex((x) => x.t > this.left);
    if (first < 2) return null;
    const flat = unit([0, 1, 2].map((k) => mean(s.slice(Math.max(0, first - 8), first).map((x) => down(x)[k]))));
    // The heel comes up first, so the way the foot tips then is "toes down", however the AirPod sits.
    const lean = (x: AirSample) => Math.acos(Math.max(-1, Math.min(1, dot(down(x), flat)))) * DEG;
    const heel = s.findIndex((x, i) => i >= first && lean(x) >= HEEL);
    if (heel < 0) return null;
    const g = down(s[heel]), along = unit(g.map((v, k) => v - dot(g, flat) * flat[k]));
    const tip = s.map((x) => Math.atan2(dot(down(x), along), dot(down(x), flat)) * DEG);
    let up = heel;
    while (up > first && tip[up - 1] > 4) up--;
    const heelUp = s[up - 1].t + ((s[up].t - s[up - 1].t) * Math.max(0, Math.min(1, (4 - tip[up - 1]) / (tip[up] - tip[up - 1] || 1))));

    // Take-off is where the heel rises fastest, the last push of the ankle. The leg swings forward even faster later, but then the toes come up.
    let off = heel;
    for (let i = heel; i < s.length && (i === heel || tip[i] > tip[i - 1] - 3); i++) if (s[i].turn > s[off].turn) off = i;
    const takeoff = s[off].t;
    // The leg brakes the foot hard before it lands, so a strong force alone is not the floor. The floor is what holds the foot still:
    // so first the moment it stands, and then back to the first push straight up.
    const stands = (i: number) => { const w = s.filter((x) => x.t >= s[i].t && x.t <= s[i].t + 130); return w.length >= 3 && w.every((x) => x.turn < 200 && Math.abs(x.total - 1) < 0.5); };
    let planted = off + 1;
    while (planted < s.length && !(s[planted].t - takeoff > AIR[0] && Math.abs(tip[planted]) < 25 && stands(planted))) planted++;
    if (planted >= s.length) return null;
    const hit = s.findIndex((x, i) => i > off && x.t > s[planted].t - 210 && x.up > 0.7);
    if (hit < 0 || hit > planted || Math.max(...s.slice(hit - 1, planted + 1).map((x) => x.total)) < HIT) return null;
    const land = (s[hit - 1].t + s[hit].t) / 2, gap = s[hit].t - s[hit - 1].t;
    if (land - takeoff < AIR[0] || land - takeoff > AIR[1]) return null;
    const raw = travelled(s.slice(first - 1, planted + 1));
    // Without the way it went, a stamp or a step looks the same.
    if (raw === null || raw < FAR) return null;
    // Someone who walks on for longer than this did not hold the landing, or only walked.
    if (this.quiet! - land > 1600) { if (raw > STRIDE) this.walked = land; return null; }
    this.raw = raw;
    const after = s.map((x, i) => ({ x, tip: tip[i] })).filter(({ x }) => x.t > land + 220);
    const clean = !after.some(({ x, tip: a }) => Math.abs(a) > 15 || Math.abs(x.total - 1) > 0.6);
    const second = after.filter(({ x }) => x.t < land + 1220).map(({ x }) => x.turn);
    const { factor, madeUp = false, shoeCm = SHOE_CM } = this.set;
    return {
      n: this.n + 1, heelUp, takeoff, land, still: this.quiet!,
      pushMs: takeoff - heelUp > PUSH ? null : { value: Math.round(takeoff - heelUp), off: 100 }, airMs: { value: Math.round(land - takeoff), off: 70 },
      tucked: { value: Math.round(Math.max(...tip.slice(off, hit))), off: 15 },
      toesUp: gap < 90 ? { value: Math.round(-(tip[hit] + tip[hit - 1]) / 2), off: 10 } : null,
      clean, wobble: clean && second.length >= 12 ? { value: Math.round(mean(second)), off: 40 } : null,
      distanceCm: { value: Math.round(raw * (factor ?? 1) * 100 - shoeCm), off: OFF_CM }, distanceBy: factor ? 'tape' : 'foot', madeUp,
    };
  }
}

export interface FootCue {
  key: 'toesUp' | 'clean' | 'wobble' | 'tucked' | 'distance';
  /** What was measured, and what to aim for. Without a study the target is our own rule of thumb, and the screen has to say so. */
  seen: string; target: string;
  say: string; drill: string; study: EvidenceId | null;
}

/** Where a good jump lies. Our own rules of thumb: no study was found that ties any of them to the distance. */
export const FOOT_TARGETS = { toesUp: 10, wobble: 25, tucked: 75 } as const;

/**
 * The one thing to work on, from the last three jumps: what is furthest from its target, counted only when it is further away than
 * the measurement can be wrong. Nothing to fix gives the cue that helped beginners in a study. Null without a jump.
 */
export function footCue(jumps: FootJump[]): FootCue | null {
  const now = jumps.slice(-3), last = now[now.length - 1];
  if (!last) return null;
  /** Average over the jumps. A loose AirPod is off in the same way every time, so more jumps do not make the error smaller. */
  const over = (k: 'toesUp' | 'wobble' | 'tucked') => { const v = now.map((j) => j[k]).filter((r): r is Reading => r !== null); return v.length ? { value: Math.round(mean(v.map((r) => r.value))), off: mean(v.map((r) => r.off)) } : null; };
  const found: { miss: number; cue: FootCue }[] = [];
  const landed = now.filter((j) => j.clean !== null), stepped = landed.filter((j) => !j.clean).length;
  if (last.clean === false && stepped * 2 >= landed.length) {
    found.push({ miss: 1, cue: { key: 'clean', seen: landed.length > 1 ? `A step after ${stepped} of ${landed.length} landings` : 'A step after the landing', target: 'One landing, no step', say: 'Stick to the spot where you land.', drill: 'Jump half as far and stay on the spot for two seconds. Do it three times.', study: null } });
  }
  const toes = over('toesUp'), wobble = over('wobble'), tuck = over('tucked');
  if (toes && toes.value + toes.off < FOOT_TARGETS.toesUp) {
    found.push({ miss: (FOOT_TARGETS.toesUp - toes.value) / 15, cue: { key: 'toesUp', seen: toes.value < 0 ? `Toes ${-toes.value}° down at the landing` : `Toes ${toes.value}° up at the landing`, target: `Toes ${FOOT_TARGETS.toesUp}° up or more`, say: 'Land past the line with your toes up.', drill: 'Put a towel where you land now, and get your heels over it.', study: null } });
  }
  if (tuck && tuck.value + tuck.off < FOOT_TARGETS.tucked) {
    found.push({ miss: (FOOT_TARGETS.tucked - tuck.value) / 25, cue: { key: 'tucked', seen: `The foot tipped ${tuck.value}° in the air`, target: `${FOOT_TARGETS.tucked}° or more`, say: 'Jump as if there were a box in the middle.', drill: 'Lay a rolled towel halfway and jump over it, three times.', study: null } });
  }
  if (wobble && wobble.value - wobble.off > FOOT_TARGETS.wobble) {
    found.push({ miss: (wobble.value - FOOT_TARGETS.wobble) / 40, cue: { key: 'wobble', seen: `The foot trembled at ${wobble.value}° a second after the landing`, target: `Under ${FOOT_TARGETS.wobble}° a second`, say: 'Land quietly and hold the floor for two seconds.', drill: 'Make three small jumps and count to two after each one.', study: null } });
  }
  if (found.length) return found.reduce((a, b) => (b.miss > a.miss ? b : a)).cue;
  const seen = last.distanceCm ? `About ${last.distanceCm.value} cm, give or take ${last.distanceCm.off}` : last.clean ? 'A clean landing' : 'A good jump';
  return { key: 'distance', seen, target: 'A little further', say: 'Look at a spot far ahead and jump towards it.', drill: 'Put a shoe far in front of you and jump towards it.', study: 'far-target' };
}
