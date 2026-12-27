import { J, type PoseFrame } from '../types';
import { DEMOS } from './demos';

/** A filter that is calm while you stand still and quick when you move (One Euro). Rate is in turns a second. */
const share = (dt: number, rate: number) => 1 / (1 + 1 / (2 * Math.PI * rate * dt));
/** Feet and depth shake the most in a camera, hands the least when they really move. */
const CALM = Array.from({ length: 99 }, (_, i) => { const joint = Math.floor(i / 3), foot = joint >= 27, deep = i % 3 === 2; return { least: foot ? 0.9 : deep ? 1.0 : 1.7, quick: foot ? 0.9 : deep ? 0.9 : 2.2 }; });

/** The player as the camera sees them now, made smooth: the camera gives 10 to 60 pictures a second and the gym draws 60. */
export class LiveBody {
  private seen: { t: number; x: Float64Array; v: Float64Array; foot: number } | null = null;
  /** What was drawn when the newest picture came, and that picture. */
  private a: number[] | null = null;
  private b: number[] | null = null;
  private foot = 0;
  private came = -1e9;
  private gap = 60;
  private here = 0;
  private root = { x: 0, z: 0 };
  private last = 0;

  push(f: PoseFrame | null, now = performance.now()) {
    if (!f) return;
    const s = this.seen, dt = s ? (f.t - s.t) / 1000 : 0;
    if (s && dt <= 0) return;
    if (!s || dt > 0.6) this.seen = { t: f.t, x: Float64Array.from(f.joints), v: new Float64Array(99), foot: f.footHeight };
    else {
      const slow = share(dt, 1);
      for (let i = 0; i < 99; i++) {
        const v = (f.joints[i] - s.x[i]) / dt; s.v[i] += (v - s.v[i]) * slow;
        s.x[i] += (f.joints[i] - s.x[i]) * share(dt, CALM[i].least + CALM[i].quick * Math.abs(s.v[i]));
      }
      s.foot += (f.footHeight - s.foot) * share(dt, 6); s.t = f.t;
    }
    this.a = this.b && now - this.came < 600 ? this.mixed(now) : null;
    this.gap = this.a ? Math.min(140, Math.max(16, now - this.came)) : 60;
    this.b = Array.from(this.seen!.x); this.foot = this.seen!.foot; this.came = now;
    if (!this.a) { this.a = this.b; const [x, z] = this.middle(this.b); this.root = { x, z }; }
  }

  private middle(j: number[]) { return [(j[J.leftHip * 3] + j[J.rightHip * 3]) / 2, (j[J.leftHip * 3 + 2] + j[J.rightHip * 3 + 2]) / 2]; }
  private mixed(now: number) { const u = Math.min(1, (now - this.came) / this.gap), { a, b } = this; return b!.map((v, i) => a![i] + (v - a![i]) * u); }

  /** The body to draw. Without a person in the picture the athlete stands and waits. */
  at(now: number): PoseFrame {
    const dt = Math.min(0.1, (now - this.last) / 1000), seen = !!this.b && now - this.came < 700; this.last = now;
    this.here += ((seen ? 1 : 0) - this.here) * Math.min(1, dt * (seen ? 9 : 4));
    const wait = DEMOS.hinge.pose(0), breath = Math.sin(now / 1500) * 0.004;
    if (!this.b || this.here < 0.01) return { ...wait, t: now, joints: wait.joints.map((v, i) => (i % 3 === 1 && i < 75 ? v + breath : v)) };
    const j = this.mixed(now), [x, z] = this.middle(j), far = Math.hypot(x - this.root.x, z - this.root.z);
    // The gym follows a walk slowly and a jump hardly at all, so the player never leaves the picture.
    const k = Math.min(1, dt * (far > 1.1 ? 5 : 0.7)); this.root.x += (x - this.root.x) * k; this.root.z += (z - this.root.z) * k;
    const h = this.here, out = j.map((v, i) => { const w = v - (i % 3 === 0 ? this.root.x : i % 3 === 2 ? this.root.z : 0); return h > 0.99 ? w : wait.joints[i] + (w - wait.joints[i]) * h; });
    return { t: now, joints: out, footHeight: this.foot * h };
  }
}
