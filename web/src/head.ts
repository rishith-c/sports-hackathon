import type { HeadSample, Place } from './contract';

/** off: nothing has been heard yet. no-airpods: the reader works, but no AirPods are sending. */
export type HeadStatus = 'off' | 'no-airpods' | 'streaming';

/** The one state of the AirPods for the whole app. paused: they are connected, but nothing arrives, as when they were taken out of the ears. */
export type AirStatus = 'no-bridge' | 'not-allowed' | 'no-airpods' | 'paused' | 'moving';
export interface AirState { status: AirStatus; /** Readings that really arrived, per second. */ rate: number; bud: 'left' | 'right' | null; /** Degrees per second. */ turn: number }
/** Where the AirPod is worn. */
export type Spot = Place;

/** One reading from an AirPod worn anywhere. `total` works without knowing which way the AirPod points. */
export interface AirSample extends HeadSample {
  /** Everything the AirPod feels, gravity included, in g: 1 standing still, near 0 in the air, high on landing. */
  total: number;
  /** Which AirPod sent it, when Apple says so. Apple reads only one of the two, and an app cannot choose which. */
  bud: 'left' | 'right' | null;
  /** The raw numbers, along the AirPod's own axes: x to the right, y along the nose, z up when it sits in an ear. */
  spin?: [number, number, number];
  /** Apple's userAcceleration in g. It points against the real movement, see below. */
  push?: [number, number, number];
  /** Turns the AirPod's axes into the room, where z is up. x, y, z, w. Missing when the message has none that agrees with gravity. */
  q?: [number, number, number, number];
}

interface Vec { x: number; y: number; z: number }
interface Packet { type?: string; timestamp?: number; rotationRate?: Vec; userAcceleration?: Vec; gravity?: Vec; quaternion?: Vec & { w: number }; airpodsConnected?: boolean; authStatus?: string; sensorLocation?: unknown }

const DEG = 180 / Math.PI;
const KEEP_MS = 20_000;
const finite = (v?: Vec): v is Vec => !!v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);

/** The height of a point of the AirPod after the turn q. */
const heightOf = ([x, y, z, w]: number[], v: Vec) => 2 * (x * z - w * y) * v.x + 2 * (y * z + w * x) * v.y + (1 - 2 * (x * x + y * y)) * v.z;

/**
 * Puts the AirPods' own clock on the clock of the page. Bluetooth delivers in bursts, but their clock is steady, so use it, shifted by the
 * quickest delivery seen. The shift creeps up slowly in case the two clocks drift, and starts again when their clock jumps.
 */
export class AirClock {
  private offset: number | null = null;
  private own = -Infinity;
  /** The quickest of the late deliveries, and since when all of them are late. */
  private late = { least: Infinity, from: 0 };

  at(seconds: number, now: number): number {
    const own = seconds * 1000, delay = now - own, late = this.late;
    // Messages arrive in order, so an earlier time means that the clock was set back.
    if (this.offset === null || own < this.own - 500 || Math.abs(delay - this.offset) > 5000) { this.offset = delay; late.least = Infinity; }
    else if (delay < this.offset + 300) { this.offset = Math.min(this.offset + 0.01, delay); late.least = Infinity; }
    else {
      // A burst ends with a quick delivery. A whole second without one means that the clock stood still for a while.
      if (late.least === Infinity) late.from = now;
      late.least = Math.min(late.least, delay);
      if (now - late.from > 1000) { this.offset = late.least; late.least = Infinity; }
    }
    this.own = own;
    return own + this.offset;
  }
}

/**
 * Turns AirPods motion packets into movement of the head, or of wherever the AirPod is worn. The Mac bridge and the iPhone module send the same JSON.
 * It opens nothing and reads no clock: pass the arrival time in, on the same clock as the camera frames.
 */
export class HeadReader {
  samples: AirSample[] = [];
  /** What the bridge says about itself every second. */
  bridge: { connected: boolean; allowed: boolean } | null = null;
  /** How often somebody asked for a new "straight ahead" in the bridge's menu. */
  centred = 0;
  private clock = new AirClock();
  private lastAt = -Infinity;
  private heard = false;
  /** Below 0: Apple's quaternion turns the AirPod into the room. Above 0: the other way round. Gravity tells, so nothing is guessed. */
  private way = 0;

  /** Returns the new sample, or null when the text was not a usable motion packet. */
  read(text: string, now: number): AirSample | null {
    let m: Packet | null;
    try { m = JSON.parse(text); } catch { return null; }
    if (!m || typeof m !== 'object') return null;
    this.heard = true;
    if (m.type === 'recenter') this.centred++;
    if (m.type === 'status') {
      this.bridge = { connected: m.airpodsConnected === true, allowed: !m.authStatus || m.authStatus === 'authorized' || m.authStatus === 'unknown' };
      if (m.airpodsConnected === false) this.lastAt = -Infinity;
    }
    if (m.type !== 'motion' || !Number.isFinite(m.timestamp) || !finite(m.gravity) || !finite(m.userAcceleration)) return null;
    const g = m.gravity, a = m.userAcceleration, size = Math.hypot(g.x, g.y, g.z);
    if (size < 0.5) return null;

    const t = this.clock.at(m.timestamp!, now);
    this.lastAt = now;
    const last = this.samples[this.samples.length - 1];
    if (last && t <= last.t) {
      if (last.t - t < 5000) return null;
      this.samples = [];
    }

    // Apple's gravity points down, and its total (gravity + userAcceleration) is 0 in free fall. So userAcceleration points
    // up while the body falls: it is the opposite of the real movement, and "up" is its share along gravity, not against it.
    const [gx, gy, gz] = [g.x / size, g.y / size, g.z / size];
    const up = a.x * gx + a.y * gy + a.z * gz;
    const w = finite(m.rotationRate) ? m.rotationRate : { x: 0, y: 0, z: 0 };
    const s: AirSample = {
      t, up, total: Math.hypot(a.x + g.x, a.y + g.y, a.z + g.z),
      side: Math.sqrt(Math.max(0, a.x ** 2 + a.y ** 2 + a.z ** 2 - up ** 2)),
      // From gravity and not from Apple's pitch and roll, which jump when the face points straight at the floor.
      pitch: Math.atan2(-gy, -gz) * DEG,
      roll: Math.asin(Math.max(-1, Math.min(1, gx))) * DEG,
      turn: Math.hypot(w.x, w.y, w.z) * DEG,
      bud: m.sensorLocation === 'left' || m.sensorLocation === 'right' ? m.sensorLocation : null,
      spin: [w.x * DEG, w.y * DEG, w.z * DEG], push: [a.x, a.y, a.z],
    };
    const q = m.quaternion, long = finite(q) && Number.isFinite(q.w) ? Math.hypot(q.x, q.y, q.z, q.w) : 0;
    if (q && long > 0.5) {
      const to = [q.x / long, q.y / long, q.z / long, q.w / long], back = [-to[0], -to[1], -to[2], to[3]], n = { x: gx, y: gy, z: gz };
      this.way = this.way * 0.98 + heightOf(to, n) - heightOf(back, n);
      const best = this.way > 0.01 ? back : to;
      if (heightOf(best, n) < -0.9) s.q = best as AirSample['q'];
    }
    this.samples.push(s);
    while (this.samples[0].t < s.t - KEEP_MS) this.samples.shift();
    return s;
  }

  status(now: number): HeadStatus {
    if (now - this.lastAt < 1000) return 'streaming';
    return this.heard ? 'no-airpods' : 'off';
  }

  /** Readings per second over the last two seconds, or since they began. */
  rate(now: number): number { return perSecond(this.samples, now); }

  reset() { this.samples = []; this.clock = new AirClock(); this.lastAt = -Infinity; this.heard = false; this.bridge = null; this.way = 0; }
}

export function perSecond(samples: { t: number }[], now: number): number {
  let i = samples.length;
  while (i && samples[i - 1].t > now - 2000) i--;
  const n = samples.length - i;
  return n < 2 ? 0 : (n * 1000) / Math.max(200, now - samples[i].t);
}

/** Which way is down, seen from the head. Undoes pitch and roll. */
export const down = (s: Pick<HeadSample, 'pitch' | 'roll'>) => {
  const p = s.pitch / DEG, r = s.roll / DEG;
  return [Math.sin(r), -Math.cos(r) * Math.sin(p), -Math.cos(r) * Math.cos(p)];
};

/** How far the head tipped between two readings, in degrees. Does not care how the AirPods sit in the ear. */
export function tiltBetween(a: Pick<HeadSample, 'pitch' | 'roll'>, b: Pick<HeadSample, 'pitch' | 'roll'>): number {
  const u = down(a), v = down(b);
  return Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2]))) * DEG;
}

/**
 * Listens to the Mac bridge and never gives up. The bridge says something every second, so five silent seconds mean a dead line, even when
 * nobody closed it, as after the Mac slept. Returns the function that stops it.
 */
export function keepListening(url: string, hear: (text: string) => void, change: (open: boolean) => void = () => {}): () => void {
  let ws: WebSocket | null = null, again: ReturnType<typeof setTimeout> | undefined, quiet = 0;
  const lost = () => {
    if (ws) { ws.onopen = ws.onmessage = ws.onclose = null; ws = null; change(false); }
    again = setTimeout(open, 1500);
  };
  const open = () => {
    quiet = 0;
    try { ws = new WebSocket(url); } catch { return lost(); } // Some browsers do not let a secure page try at all.
    ws.onopen = () => { quiet = 0; change(true); };
    ws.onmessage = (e) => { quiet = 0; hear(String(e.data)); };
    ws.onclose = lost;
  };
  const watch = setInterval(() => { if (ws && ++quiet > 5) { const dead = ws; lost(); dead.close(); } }, 1000);
  open();
  return () => { clearInterval(watch); clearTimeout(again); if (ws) { ws.onopen = ws.onmessage = ws.onclose = null; ws.close(); ws = null; } };
}

/** The AirPods for the whole app: one line to the bridge, one reader, one state. With no address, as on the public website, it never looks for a bridge. */
export class AirLink {
  readonly reader = new HeadReader();
  readonly stop: () => void;
  private open = false;

  constructor(readonly url: string | null, onSample?: (s: AirSample) => void) {
    this.stop = url === null ? () => {} : keepListening(url,
      (text) => { const s = this.reader.read(text, performance.now()); if (s) onSample?.(s); },
      (open) => { this.open = open; if (!open) this.reader.bridge = null; });
  }

  /** Asks our own server on this Mac to open the bridge app. The line above finds it by itself. */
  async start(): Promise<boolean> { try { return (await fetch('/api/airpods', { method: 'POST' })).ok; } catch { return false; } }

  state(now = performance.now()): AirState {
    const { reader: r } = this, last = r.samples.at(-1), moving = this.open && r.status(now) === 'streaming';
    const status = !this.open ? 'no-bridge' : moving ? 'moving' : r.bridge && !r.bridge.allowed ? 'not-allowed' : r.bridge?.connected ? 'paused' : 'no-airpods';
    return { status, rate: moving ? r.rate(now) : 0, bud: moving ? last?.bud ?? null : null, turn: moving ? last?.turn ?? 0 : 0 };
  }
}

/** What makes two knocks: how hard in g at least, how many times harder than the shaking before, how long one may last, and how far apart they are, in ms. */
const TAPS = { least: 0.12, over: 5, long: 170, near: 90, far: 650 }, STAMPS: typeof TAPS = { least: 0.8, over: 4, long: 380, near: 200, far: 1500 };

/** Feels two quick taps on the AirPod, or two stamps of the foot that wears it. Not tried with real AirPods yet. */
export class DoubleTap {
  /** When the knocks of this pair were felt. */
  hits: number[] = [];
  private calm = 0.02;
  private from: number | null = null;

  constructor(private is = TAPS) {}
  static stamps() { return new DoubleTap(STAMPS); }

  feel(s: AirSample): boolean {
    const { least, over, long, near, far } = this.is, hit = Math.hypot(...(s.push ?? [0, 0, 0])), high = Math.max(least, this.calm * over), last = this.hits.at(-1) ?? -Infinity;
    if (this.hits.length > 1 || s.t - last > far) this.hits = [];
    if (this.from === null) {
      if (hit > high) this.from = s.t; else this.calm += (hit - this.calm) * 0.06;
      return false;
    }
    if (hit > high / 2) { this.calm += (hit - this.calm) * 0.02; return false; }
    const { from } = this;
    this.from = null;
    if (s.t - from >= long) { this.hits = []; return false; }
    if (from - last < near) return false;
    this.hits.push(from);
    return this.hits.length === 2;
  }
}

/** Feeds a reader from the Mac bridge. AirLink does the same and knows the state too. */
export function listenToBridge(reader: HeadReader, url: string, onSample?: (s: AirSample) => void): () => void {
  return keepListening(url, (text) => { const s = reader.read(text, performance.now()); if (s) onSample?.(s); });
}
