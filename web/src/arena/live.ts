import { J, type PoseFrame } from '../types';
import { DEMOS } from './demos';

const rest = DEMOS.hinge.pose(0);

/** A filter that is calm while you stand still and quick when you move (One Euro). Rate is in turns a second. */
const share = (dt: number, rate: number) => 1 / (1 + 1 / (2 * Math.PI * rate * dt));
/** Feet and depth shake the most in a camera, hands the least when they really move. */
const CALM = Array.from({ length: 99 }, (_, i) => { const joint = Math.floor(i / 3), foot = joint >= 27, deep = i % 3 === 2; return { least: foot ? 0.9 : deep ? 1.0 : 1.7, quick: foot ? 0.9 : deep ? 0.9 : 2.2 }; });

/** The player as the camera sees them now, made smooth: the camera gives 10 to 60 pictures a second and the gym draws 60. */
export class LiveBody {
  private seen: { t: number; x: Float64Array; v: Float64Array; foot: number } | null = null;
  /** What was drawn when the newest picture came, and that picture. */
  private a: PoseFrame | null = null;
  private b: PoseFrame | null = null;
  private lost = false;
  private came = -1e9;
  private gap = 60;
  private here = 0;
  private root = { x: 0, z: 0 };
  private last = 0;

  push(f: PoseFrame | null, now = performance.now()) {
    if (!f) { this.lost = true; return; }
    const s = this.seen, dt = s ? (f.t - s.t) / 1000 : 0;
    // A new recording may start its clock from zero. A single missed picture
    // on a continuing clock still keeps the previous filter and root.
    const reset = !s || dt > 0.6 || now - this.came >= 600 || (this.lost && dt <= 0);
    if (!reset && dt <= 0) return;
    this.lost = false;
    // FloorTracker adds the same lift to every joint. Filter it just once,
    // so the torso and shoes rise together even with different joint filters.
    const relative = (v: number, i: number) => i % 3 === 1 ? v - f.footHeight : v;
    if (reset) this.seen = { t: f.t, x: Float64Array.from(f.joints, relative), v: new Float64Array(99), foot: f.footHeight };
    else {
      const slow = share(dt, 1);
      for (let i = 0; i < 99; i++) {
        const d = relative(f.joints[i], i) - s.x[i], v = d / dt;
        s.v[i] += (v - s.v[i]) * slow;
        s.x[i] += d * share(dt, CALM[i].least + CALM[i].quick * Math.abs(s.v[i]));
      }
      s.foot += (f.footHeight - s.foot) * share(dt, 6); s.t = f.t;
    }
    this.a = this.b && !reset ? this.mixed(now) : null;
    this.gap = this.a ? Math.min(140, Math.max(16, now - this.came)) : 60;
    const { x, foot } = this.seen!;
    this.b = { t: now, joints: Array.from(x, (v, i) => i % 3 === 1 ? v + foot : v), footHeight: foot };
    this.came = now;
    if (!this.a) { this.a = this.b; const [x, z] = this.middle(this.b.joints); this.root = { x, z }; }
  }

  private middle(j: number[]) { return [(j[J.leftHip * 3] + j[J.rightHip * 3]) / 2, (j[J.leftHip * 3 + 2] + j[J.rightHip * 3 + 2]) / 2]; }
  private mixed(now: number): PoseFrame {
    const u = Math.max(0, Math.min(1, (now - this.came) / this.gap)), a = this.a!, b = this.b!;
    if (u === 1 || a === b) return b;
    return { t: now, joints: b.joints.map((v, i) => a.joints[i] + (v - a.joints[i]) * u), footHeight: a.footHeight + (b.footHeight - a.footHeight) * u };
  }

  /** The body to draw. Without a person in the picture the athlete stands and waits. */
  at(now: number): PoseFrame {
    const dt = Math.max(0, Math.min(0.1, (now - this.last) / 1000)), seen = !!this.b && now - this.came < 700; this.last = now;
    this.here += ((seen ? 1 : 0) - this.here) * (1 - Math.exp(-dt * (seen ? 10 : 4)));
    const wait = rest, breath = Math.sin(now / 1500) * 0.004;
    if (!this.b || this.here < 0.01) return { ...wait, t: now, joints: wait.joints.map((v, i) => (i % 3 === 1 && i < 75 ? v + breath : v)) };
    const { joints: j, footHeight } = this.mixed(now), [x, z] = this.middle(j), far = Math.hypot(x - this.root.x, z - this.root.z);
    // The gym follows a walk slowly and a jump hardly at all, so the player never leaves the picture.
    const k = 1 - Math.exp(-dt * (far > 1.1 ? 5 : 0.7)); this.root.x += (x - this.root.x) * k; this.root.z += (z - this.root.z) * k;
    const h = this.here > 0.99 ? 1 : this.here, out = j.map((v, i) => { const w = v - (i % 3 === 0 ? this.root.x : i % 3 === 2 ? this.root.z : 0); return h > 0.99 ? w : wait.joints[i] + (w - wait.joints[i]) * h; });
    return { t: now, joints: out, footHeight: footHeight * h };
  }
}
