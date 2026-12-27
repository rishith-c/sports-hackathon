import type { Landmark, NormalizedLandmark } from '@mediapipe/tasks-vision';
import { FloorTracker } from '../src/pose';
import { J, type PoseFrame } from '../src/types';
import type { Athlete } from '../../mobile/src/flow/athlete';
import type { Dice } from './flow-noise';

/**
 * What the page gets for a made-up athlete: the body as a camera sees it, tracker noise, the evening-out that MediaPipe does
 * for one person, and then the page's own FloorTracker. The noise is made up. The path through the code is the real one.
 */
export interface WebCamera {
  /** As in the real films: the body is judged along the camera's line of sight, and the toe and heel points lie inside the shoe. */
  strict?: boolean;
  fps: number;
  /** How far each joint is off in the picture and in depth, in metres, root mean square. */
  jitter: number;
  /** Share of frames that never arrive, and of frames in which nobody is found. */
  drop: number;
  /** Camera height in metres, how far it looks down in degrees, and how far it is turned away from straight side on. */
  height?: number; down?: number; turned?: number; far?: number | ((t: number) => number);
}

/** MediaPipe's filter for landmarks, a One Euro filter. The numbers are from its pose graph as I remember them. */
class Even {
  private x = NaN; private raw = 0; private dx = 0;
  constructor(private least: number, private speed: number) {}
  next(v: number, dt: number, size: number) {
    if (Number.isNaN(this.x)) { this.x = this.raw = v; return v; }
    const share = (cut: number) => 1 / (1 + 1 / (2 * Math.PI * cut * dt));
    this.dx += share(1) * ((v - this.raw) / size / dt - this.dx);
    this.raw = v;
    this.x += share(this.least + this.speed * Math.abs(this.dx)) * (v - this.x);
    return this.x;
  }
}

export function webFilm(a: Athlete, to: number, c: WebCamera, d: Dice, people = 0.95): PoseFrame[] {
  const floor = new FloorTracker(), out: PoseFrame[] = [], step = 1000 / c.fps, aspect = 16 / 9, zoom = 1.37;
  const high = c.height ?? 1, down = ((c.down ?? 0) * Math.PI) / 180, turn = ((c.turned ?? 0) * Math.PI) / 180, sd = c.jitter / Math.sqrt(3) / Math.SQRT2, keep = Math.exp(-step / 100);
  const image = Array.from({ length: 66 }, () => new Even(0.05, 80)), world = Array.from({ length: 99 }, () => new Even(0.1, 40)), drift = new Array<number>(99).fill(0);
  let last = -Infinity;
  for (let t = d.between(0, step); t < to; t += step) {
    for (let i = 0; i < 99; i++) drift[i] = drift[i] * keep + d.normal() * sd * Math.sqrt(1 - keep * keep);
    if (d.next() < c.drop) continue;
    const far = typeof c.far === 'function' ? c.far(t) : c.far ?? 3.5, j = [...a.body(t).frame.joints], seen: [number, number, number][] = [];
    // The model marks toes and heels inside the shoe: about 3 cm behind the tip and 5.5 cm in front of the back, on the films.
    if (c.strict) for (const [heel, toe] of [[J.leftHeel, J.leftFoot], [J.rightHeel, J.rightFoot]]) {
      const way = [0, 1, 2].map((k) => j[toe * 3 + k] - j[heel * 3 + k]), long = Math.hypot(...way) || 1;
      way.forEach((v, k) => { j[toe * 3 + k] -= (v / long) * 0.03; j[heel * 3 + k] += (v / long) * 0.055; });
    }
    for (let i = 0; i < 33; i++) {
      const [x0, y0, z0] = [0, 1, 2].map((k) => j[i * 3 + k] + drift[i * 3 + k] + d.normal() * sd);
      const x = (x0 - 0.6) * Math.cos(turn) + z0 * Math.sin(turn), z = far - (-(x0 - 0.6) * Math.sin(turn) + z0 * Math.cos(turn)), y = y0 - high;
      seen.push([x, y * Math.cos(down) + z * Math.sin(down), z * Math.cos(down) - y * Math.sin(down)]);
    }
    const dt = Number.isFinite(last) ? (t - last) / 1000 : step / 1000, mid = [0, 1, 2].map((k) => (seen[J.leftHip][k] + seen[J.rightHip][k]) / 2);
    last = t;
    const picture = seen.map(([x, y, z], i) => ({ x: image[i * 2].next(0.5 + (zoom * x) / z / aspect, dt, 0.6 / aspect), y: image[i * 2 + 1].next(0.5 - (zoom * y) / z, dt, 0.6) })) as NormalizedLandmark[];
    // The model sees a body along the camera's line of sight, so at the edge of the picture everyone looks turned.
    const sight = c.strict ? Math.atan(mid[0] / mid[2]) : 0, cos = Math.cos(sight), sin = Math.sin(sight);
    const metres = seen.map((p, i) => {
      const [x, y, z] = [0, 1, 2].map((k) => (p[k] - mid[k]) * people);
      return { x: world[i * 3].next(x * cos - z * sin, dt, 1), y: world[i * 3 + 1].next(-y, dt, 1), z: world[i * 3 + 2].next(x * sin + z * cos, dt, 1) };
    }) as Landmark[];
    out.push(floor.place(t, metres, picture, aspect));
  }
  return out;
}
