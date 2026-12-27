import { HeadReader, listenToBridge, tiltBetween, type AirSample, type HeadStatus } from '../head';
import type { AirTools } from './session';
import type { AirPlace, Attempt, Stat } from './types';

const BRIDGE = 'ws://127.0.0.1:8765';
const KEEP_MS = 75_000;
const GAP_MS = 150;

/** The bridge sends a status packet every second, even without earbuds. */
class BridgeReader extends HeadReader {
  private lastPacket = -Infinity;

  override read(text: string, now: number) {
    const sample = super.read(text, now);
    if (sample) this.lastPacket = now;
    else {
      // Ignore corrupt packets and unrelated bridge messages such as recenter.
      try { if (JSON.parse(text)?.type === 'status') this.lastPacket = now; }
      catch { /* Not a bridge heartbeat. */ }
    }
    // HeadReader accepts older packets without a gyro and supplies a zero.
    // Preserve their other measurements, but don't count that zero as a reading.
    if (sample?.turn === 0) {
      const rate = JSON.parse(text).rotationRate;
      if (![rate?.x, rate?.y, rate?.z].every(Number.isFinite)) return { ...sample, turn: NaN };
    }
    return sample;
  }

  connection(now: number): HeadStatus {
    return now - this.lastPacket > 2500 ? 'off' : this.status(now);
  }
}

/** The session converts these page times to film times once, at the end of recording. */
export function airpods(): AirTools {
  const listeners = new Set<(s: HeadStatus) => void>();
  const history: AirSample[] = [];
  let status: HeadStatus = 'off';
  let disconnect: (() => void) | undefined;

  function publish(next: HeadStatus) {
    if (next === status) return;
    status = next;
    for (const tell of listeners) tell(next);
  }
  return {
    onStatus(tell) {
      listeners.add(tell);
      tell(status);
      return () => listeners.delete(tell);
    },
    between(from, to) {
      return history.filter(s => s.t >= from && s.t <= to).map(s => ({ ...s }));
    },
    connect() {
      if (disconnect) return;
      const reader = new BridgeReader();
      let closed = false;
      const update = () => publish(reader.connection(performance.now()));
      let stop: () => void;
      try {
        // listenToBridge retries a closed socket itself. Keep one reader per connection.
        stop = listenToBridge(reader, BRIDGE, sample => {
          if (closed || !Number.isFinite(sample.t)) return;
          if (sample.t <= (history.at(-1)?.t ?? -Infinity)) return;
          history.push(sample);
          while (history[0].t < sample.t - KEEP_MS) history.shift();
          update();
        });
      } catch {
        // A browser can block local sockets entirely. The camera still works.
        return;
      }
      const timer = setInterval(update, 200);
      disconnect = () => {
        closed = true;
        clearInterval(timer);
        stop();
      };
    },
    close() {
      disconnect?.();
      disconnect = undefined;
      history.length = 0;
      publish('off');
    },
  };
}

// Stat requires a range. No coaching limits or tips on these descriptive readings.
export const AIR_STATS: Stat[] = [
  { id: 'snap', label: 'Wrist speed at release', unit: '°/s', from: 'airpods', points: 0, good: [0, Number.MAX_VALUE] },
  { id: 'head', label: 'Head tilt', unit: '°', from: 'airpods', points: 0, good: [0, 180] },
  { id: 'impact', label: 'Landing impact', unit: 'g', from: 'airpods', points: 0, good: [0, Number.MAX_VALUE] },
];

/** Only use a peak when the whole window, including its edges, has coverage. */
function covered(air: AirSample[], from: number, to: number, valid: (s: AirSample) => boolean) {
  const samples = air.filter(s => s.t >= from && s.t <= to && valid(s));
  if (samples.length < 2 || samples[0].t - from > GAP_MS || to - samples.at(-1)!.t > GAP_MS) return [];
  for (let i = 1; i < samples.length; i++) {
    const gap = samples[i].t - samples[i - 1].t;
    if (gap <= 0 || gap > GAP_MS) return [];
  }
  return samples;
}

function headTilt(air: AirSample[], from: number, to: number) {
  if (to - from < 300) return null;
  const samples = covered(air, from, to, s => Number.isFinite(s.pitch) && Number.isFinite(s.roll));
  const baseline = samples.filter(s => s.t <= from + 300);
  if (baseline.length < 2) return null;
  // Average directions, since +179° and -179° are almost the same pose.
  const rad = Math.PI / 180;
  let x = 0, y = 0, z = 0;
  for (const sample of baseline) {
    const p = sample.pitch * rad, r = sample.roll * rad;
    x += Math.sin(r);
    y += Math.cos(r) * Math.sin(p);
    z += Math.cos(r) * Math.cos(p);
  }
  if (Math.hypot(x,y,z) < 1e-6) return null;
  const rest = { pitch: Math.atan2(y,z) / rad, roll: Math.atan2(x,Math.hypot(y,z)) / rad };
  return samples.reduce((peak, s) => Math.max(peak, tiltBetween(rest,s)), 0);
}

/** All times here are milliseconds from the start of the same film. */
export function airValues(attempt: Attempt, air: AirSample[], place: AirPlace): Record<string, number | null> {
  const values: Record<string, number | null> = { snap: null, head: null, impact: null };
  const at = (label: string) => attempt.moments.find(m => m.label === label)?.t;
  if (place === 'hand') {
    const t = at('Release');
    if (t !== undefined) {
      const wrist = covered(air, t - 150, t + 150, s => Number.isFinite(s.turn) && s.turn >= 0);
      if (wrist.length) values.snap = Math.max(...wrist.map(s => s.turn));
    }
  } else if (place === 'ears') {
    const { frames } = attempt;
    if (frames.length) values.head = headTilt(air, frames[0].t, frames.at(-1)!.t);
    const t = at('Landing');
    if (t !== undefined && (attempt.skill === 'broadjump' || attempt.skill === 'highjump')) {
      const landing = covered(air, t - 40, t + 300, s => Number.isFinite(s.total) && s.total >= 0);
      if (landing.length) values.impact = Math.max(...landing.map(s => s.total));
    }
  }
  return values;
}
