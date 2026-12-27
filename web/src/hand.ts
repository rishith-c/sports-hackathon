import { AirClock, keepListening, perSecond } from './head';
import type { HandSample } from './types';

export type HandStatus = 'searching' | 'no-airpod' | 'streaming';

interface MotionMessage { type?: string; timestamp?: number; rotationRate?: { x: number; y: number; z: number }; airpodsConnected?: boolean }

/** Reads how fast an AirPod on the hand turns, from the Mac bridge, and keeps retrying until it is there. */
export class HandReader {
  samples: HandSample[] = [];
  private clock = new AirClock();
  private lastAt = -Infinity;
  private open = false;

  constructor(url: string) { keepListening(url, (text) => this.read(text), (open) => { this.open = open; if (!open) this.lastAt = -Infinity; }); }

  get status(): HandStatus {
    if (performance.now() - this.lastAt < 1000) return 'streaming';
    return this.open ? 'no-airpod' : 'searching';
  }

  /** Samples per second over the last two seconds, or since they began. */
  get rate(): number { return perSecond(this.samples, performance.now()); }

  read(text: string, now = performance.now()) {
    let m: MotionMessage | null;
    try { m = JSON.parse(text); } catch { return; }
    if (m?.type === 'status' && m.airpodsConnected === false) this.lastAt = -Infinity;
    if (m?.type !== 'motion' || !m.rotationRate || !Number.isFinite(m.timestamp)) return;
    const { x, y, z } = m.rotationRate, speed = Math.hypot(x, y, z) * (180 / Math.PI);
    if (Number.isFinite(speed)) this.add({ t: this.clock.at(m.timestamp!, now), speed }, now);
  }

  add(s: HandSample, now = performance.now()) {
    this.lastAt = now;
    if (this.samples.length && s.t <= this.samples[this.samples.length - 1].t) return;
    this.samples.push(s);
    while (this.samples[0].t < s.t - 14000) this.samples.shift();
  }
}
