import type { HeadSample } from './contract';

/** off: nothing has been heard yet. no-airpods: the reader works, but no AirPods are sending. */
export type HeadStatus = 'off' | 'no-airpods' | 'streaming';

/** One reading from an AirPod worn anywhere. `total` works without knowing which way the AirPod points. */
export interface AirSample extends HeadSample {
  /** Everything the AirPod feels, gravity included, in g: 1 standing still, near 0 in the air, high on landing. */
  total: number;
  /** Which AirPod sent it, when Apple says so. Apple reads only one of the two, and an app cannot choose which. */
  bud: 'left' | 'right' | null;
}

interface Vec { x: number; y: number; z: number }
interface Packet { type?: string; timestamp?: number; rotationRate?: Vec; userAcceleration?: Vec; gravity?: Vec; airpodsConnected?: boolean; sensorLocation?: unknown }

const DEG = 180 / Math.PI;
const KEEP_MS = 20_000;
const finite = (v?: Vec): v is Vec => !!v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);

/**
 * Turns AirPods motion packets into movement of the head, or of wherever the AirPod is worn. The Mac bridge and the iPhone module send the same JSON.
 * It opens nothing and reads no clock: pass the arrival time in, on the same clock as the camera frames.
 */
export class HeadReader {
  samples: AirSample[] = [];
  private offset: number | null = null;
  private lastAt = -Infinity;
  private heard = false;

  /** Returns the new sample, or null when the text was not a usable motion packet. */
  read(text: string, now: number): AirSample | null {
    let m: Packet | null;
    try { m = JSON.parse(text); } catch { return null; }
    if (!m || typeof m !== 'object') return null;
    this.heard = true;
    if (m.type === 'status' && m.airpodsConnected === false) this.lastAt = -Infinity;
    if (m.type !== 'motion' || !Number.isFinite(m.timestamp) || !finite(m.gravity) || !finite(m.userAcceleration)) return null;
    const g = m.gravity, a = m.userAcceleration, size = Math.hypot(g.x, g.y, g.z);
    if (size < 0.5) return null;

    // Bluetooth delivers in bursts. The AirPods' own clock is steady, so use it, shifted by the quickest delivery seen.
    // The shift creeps up slowly in case the two clocks drift, and starts again after a reconnect.
    const own = m.timestamp! * 1000, delay = now - own;
    this.offset = this.offset === null || Math.abs(delay - this.offset) > 5000 ? delay : Math.min(this.offset + 0.01, delay);
    const t = own + this.offset;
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
    };
    this.samples.push(s);
    while (this.samples[0].t < s.t - KEEP_MS) this.samples.shift();
    return s;
  }

  status(now: number): HeadStatus {
    if (now - this.lastAt < 1000) return 'streaming';
    return this.heard ? 'no-airpods' : 'off';
  }

  /** Readings per second over the last two seconds. */
  rate(now: number): number {
    return this.samples.filter((s) => s.t > now - 2000).length / 2;
  }

  reset() { this.samples = []; this.offset = null; this.lastAt = -Infinity; this.heard = false; }
}

/** Which way is down, seen from the head. Undoes pitch and roll. */
const down = (s: Pick<HeadSample, 'pitch' | 'roll'>) => {
  const p = s.pitch / DEG, r = s.roll / DEG;
  return [Math.sin(r), -Math.cos(r) * Math.sin(p), -Math.cos(r) * Math.cos(p)];
};

/** How far the head tipped between two readings, in degrees. Does not care how the AirPods sit in the ear. */
export function tiltBetween(a: Pick<HeadSample, 'pitch' | 'roll'>, b: Pick<HeadSample, 'pitch' | 'roll'>): number {
  const u = down(a), v = down(b);
  return Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2]))) * DEG;
}

/** Web app only: feeds a reader from the Mac bridge and keeps retrying. Returns the function that stops it. */
export function listenToBridge(reader: HeadReader, url: string, onSample?: (s: AirSample) => void): () => void {
  let ws: WebSocket, stopped = false;
  const open = () => {
    ws = new WebSocket(url);
    ws.onmessage = (e) => { const s = reader.read(String(e.data), performance.now()); if (s) onSample?.(s); };
    ws.onclose = () => { if (!stopped) setTimeout(() => { if (!stopped) open(); }, 1500); };
  };
  open();
  return () => { stopped = true; ws.close(); };
}
