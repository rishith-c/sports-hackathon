import type { HandSample } from './types';

export type HandStatus = 'searching' | 'no-airpod' | 'streaming';

interface MotionMessage { type: string; timestamp?: number; rotationRate?: { x: number; y: number; z: number }; airpodsConnected?: boolean }

/** Reads AirPod motion from the Mac bridge and keeps retrying until it is there. */
export class HandReader {
  samples: HandSample[] = [];
  private offset: number | null = null;
  private lastAt = -Infinity;
  private open = false;

  constructor(private url: string) { this.connect(); }

  get status(): HandStatus {
    if (performance.now() - this.lastAt < 1000) return 'streaming';
    return this.open ? 'no-airpod' : 'searching';
  }

  /** Samples per second over the last two seconds. */
  get rate(): number {
    const now = performance.now();
    return this.samples.filter((s) => s.t > now - 2000).length / 2;
  }

  private connect() {
    const ws = new WebSocket(this.url);
    ws.onopen = () => { this.open = true; this.offset = null; };
    ws.onmessage = (e) => this.read(String(e.data));
    ws.onclose = () => { this.open = false; setTimeout(() => this.connect(), 1500); };
  }

  read(text: string, now = performance.now()) {
    let m: MotionMessage;
    try { m = JSON.parse(text); } catch { return; }
    if (m.type !== 'motion' || !m.rotationRate || !m.timestamp) return;
    // Bluetooth delivers in bursts. The AirPod's own clock is steady, so use it, shifted by the quickest delivery seen.
    const own = m.timestamp * 1000;
    const delay = now - own;
    this.offset = this.offset === null || Math.abs(delay - this.offset) > 5000 ? delay : Math.min(this.offset + 0.01, delay);
    const { x, y, z } = m.rotationRate;
    this.add({ t: own + this.offset, speed: Math.hypot(x, y, z) * (180 / Math.PI) }, now);
  }

  add(s: HandSample, now = performance.now()) {
    this.lastAt = now;
    if (this.samples.length && s.t <= this.samples[this.samples.length - 1].t) return;
    this.samples.push(s);
    while (this.samples[0].t < s.t - 14000) this.samples.shift();
  }
}
