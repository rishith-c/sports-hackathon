import { HeadReader, listenToBridge, tiltBetween, type AirSample, type HeadStatus } from '../head';
import { HANDLES } from './handles';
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
  { id: 'pushTurn', label: 'Wrist turn at push', unit: '°/s', from: 'airpods', points: 0, good: [0, Number.MAX_VALUE] },
];

/** The bridge can switch earbuds. A jump in sensor orientation is not a turn of the player. */
function covered(air: AirSample[], from: number, to: number, valid: (s: AirSample) => boolean) {
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return [];
  const window = air.filter(s => s.t >= from && s.t <= to);
  // Older bridges give no bud id at all. Never mix a known source with an unknown one.
  if (window.some(s => s.bud !== window[0].bud)) return [];
  const samples = window.filter(valid);
  if (samples.length < 2 || samples[0].t - from > GAP_MS || to - samples.at(-1)!.t > GAP_MS) return [];
  for (let i = 1; i < samples.length; i++) {
    const gap = samples[i].t - samples[i - 1].t;
    if (gap <= 0 || gap > GAP_MS) return [];
  }
  return samples;
}

/** Peak of actual samples bracketing a camera event. Keep the peak inside the
 * window and require a trace, even if two adjacent packets fall near its centre. */
function peak(air: AirSample[], from: number, event: number, to: number, key: 'turn' | 'total') {
  const readings = covered(air, from, to, s => Number.isFinite(s[key]) && s[key] >= 0);
  if (readings.length < 3) return null;
  const first = readings[0].t, last = readings.at(-1)!.t;
  if (!(first < event && last > event) || last - first < (to - from) / 2) return null;
  return Math.max(...readings.map(s => s[key]));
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
  const handles = HANDLES.some(s => s.id === attempt.skill);
  if (handles) values.pushTurn = null;
  const { frames } = attempt;
  if (frames.length < 2) return values;
  const from = frames[0].t, to = frames[frames.length - 1].t;
  const at = (label: string) => attempt.moments.find(m => m.label === label && from <= m.t && m.t <= to)?.t;
  if (place === 'hand') {
    // A bud's left/right id says nothing about which wrist wears it. This
    // describes only that sensor during a camera-detected push, even on a crossover.
    const t = at(handles ? 'Push' : 'Release');
    if (t !== undefined && handles) values.pushTurn = peak(air, Math.max(from, t - 150), t, Math.min(to, t + 150), 'turn');
    else if (t !== undefined) values.snap = peak(air, t - 150, t, t + 150, 'turn');
  } else if (place === 'ears') {
    values.head = headTilt(air, from, to);
    const t = at('Landing');
    if (t !== undefined && (attempt.skill === 'broadjump' || attempt.skill === 'highjump')) {
      values.impact = peak(air, t - 40, t, t + 300, 'total');
    }
  }
  return values;
}
