import type { AirSample } from '../head';

/**
 * Yes or no with the head, while a question is on the screen: nod twice, or shake your head. One nod is not enough, because
 * people look down at the floor or over at a friend, and a wrong answer is worse than asking again.
 */

/** Smallest movement of the head that counts, one way, in degrees, and how quick it has to be, in milliseconds. */
const NOD = 6, SHAKE = 10, QUICK = 80, SLOW = 600;
/** There, back and there again. */
const WAYS = 3;
/** Average bounce of the body, in g, above which the player is walking or running and not answering. */
const BOUNCE = 0.12;

interface Turned { t: number; nod: number; shake: number; tip: number; up: number; bud: AirSample['bud'] }
interface Swing { size: number; from: number; to: number }

/** The last swings of an angle, newest last. The angle has to come back by `least` before a swing ends, so trembling does not count. */
function swings(s: Turned[], of: (x: Turned) => number, least: number): Swing[] {
  const out: Swing[] = [];
  let low = s[0], high = s[0], way = 0, start = s[0];
  for (const x of s) {
    if (of(x) > of(high)) high = x;
    if (of(x) < of(low)) low = x;
    if (way >= 0 && of(high) - of(x) >= least) { if (way) out.push({ size: of(high) - of(start), from: start.t, to: high.t }); way = -1; start = high; low = x; }
    else if (way <= 0 && of(x) - of(low) >= least) { if (way) out.push({ size: of(start) - of(low), from: start.t, to: low.t }); way = 1; start = low; high = x; }
  }
  const end = way > 0 ? high : low;
  if (way) out.push({ size: Math.abs(of(end) - of(start)), from: start.t, to: end.t });
  return out;
}

export class YesNo {
  private seen: Turned[] = [];
  private asked = Infinity;

  /** Call when the question appears. Readings from before it do not count. */
  begin(t: number) { this.asked = t; this.seen = []; }
  /** Call when the question goes away. */
  stop() { this.asked = Infinity; this.seen = []; }

  /** Gives the answer once, then waits for the next begin. */
  push(s: AirSample): 'yes' | 'no' | null {
    if (s.t < this.asked || !s.spin) return null;
    const last = this.seen[this.seen.length - 1];
    // Readings that stopped, or that now come from the other AirPod: somebody is taking one out.
    if (last && (s.t - last.t > 250 || (s.bud && last.bud && s.bud !== last.bud))) this.seen = [];
    const p = (s.pitch * Math.PI) / 180, r = (s.roll * Math.PI) / 180, before = this.seen[this.seen.length - 1];
    // Turning about the line of gravity is a shake, however the AirPod sits in the ear.
    const about = s.spin[0] * Math.sin(r) - s.spin[1] * Math.cos(r) * Math.sin(p) - s.spin[2] * Math.cos(r) * Math.cos(p);
    this.seen.push({ t: s.t, nod: s.pitch, tip: s.roll, shake: before ? before.shake + (about * (s.t - before.t)) / 1000 : 0, up: s.up, bud: s.bud });
    while (this.seen[0].t < s.t - 2500) this.seen.shift();
    const answer = this.made('nod', NOD) ? 'yes' : this.made('shake', SHAKE) ? 'no' : null;
    if (answer) this.stop();
    return answer;
  }

  private made(axis: 'nod' | 'shake', least: number): boolean {
    const all = swings(this.seen, (x) => x[axis], least), three = all.slice(-WAYS);
    if (three.length < WAYS || three.some((w) => w.size < least || w.size > 90 || w.to - w.from > SLOW || w.to - w.from < QUICK)) return false;
    const during = this.seen.filter((x) => x.t >= three[0].from), size = Math.min(...three.map((w) => w.size));
    const range = (of: (x: Turned) => number) => Math.max(...during.map(of)) - Math.min(...during.map(of));
    // One clear direction. A head that tips every way at once is somebody putting an AirPod in.
    const others = (['nod', 'shake', 'tip'] as const).filter((a) => a !== axis).every((a) => range((x) => x[a]) < 0.7 * size + 2);
    return others && during.reduce((a, x) => a + Math.abs(x.up), 0) / during.length < BOUNCE;
  }
}
