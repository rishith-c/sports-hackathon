import * as THREE from 'three';
import type { Exercise } from '../contract';
import { move } from '../cloud/moves';
import type { Cast, Shot, View } from '../cloud/scene';
import { ease, hop, MID, mirror, part, REST, soft, standing, standsAt, times, turning } from '../cloud/trail-body';
import { LINE } from '../cloud/trail-runway';
import type { Eye } from '../cloud/trail-shot';

/** The plan in the world: the runway of the home page, and every day is a board across it. He stands at today, and the goal is the line at the far end. */
export interface DayMark { n: number; done: boolean; rest: boolean }
/** A place in the picture, in pixels. `n` is the day, 0 the goal. */
export interface DayLabel { n: number; x: number; y: number; size: number; front: boolean }

/** From one day to the next in metres, where day 1 lies, and how many days the paint knows. */
const STEP = 0.5, FIRST = 3.2, MOST = 14;
/** He stands between two boards, on neither. */
const BEHIND = 0.25;
const at = (n: number) => FIRST - (n - 1) * STEP;
/** The whole plan, with room for the words at the left. The other camera stands close to him, for home. */
const WIDE: Eye = [3.7, 0.5, 1, 0.4, 0.24, 4];
const TURN = 0.5;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const near = (a: number, b: number, dt: number, speed: number) => a + (b - a) * (1 - Math.exp(-dt * speed));
const toward = (x: number, z: number) => Math.atan2(-z, x);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** One check and the numbers of the days, white on black. */
function print() {
  const s = 136, c = document.createElement('canvas'), g = c.getContext('2d')!; c.width = s * (MOST + 1); c.height = s;
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, s); g.fillStyle = g.strokeStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `600 ${s * 0.76}px -apple-system, "SF Pro Display", system-ui, sans-serif`;
  for (let i = 1; i <= MOST; i++) g.fillText(`${i}`, s * (i + 0.5), s * 0.54);
  g.lineWidth = s * 0.13; g.lineCap = g.lineJoin = 'round'; g.beginPath(); g.moveTo(s * 0.2, s * 0.54); g.lineTo(s * 0.42, s * 0.75); g.lineTo(s * 0.8, s * 0.27); g.stroke();
  const t = new THREE.CanvasTexture(c); t.anisotropy = 16; return t;
}

/** The paint on the floor, in the way of trail-runway.ts: it takes light away and adds none, so shadows and reflections stay on it. */
class Paint {
  /** For each day: done, today, under the pointer, and how far its orange is painted. */
  readonly days = { value: Array.from({ length: MOST }, () => new THREE.Vector4()) };
  readonly rest = { value: new Float32Array(MOST) };
  readonly count = { value: MOST };
  /** 1 on the plan. Close by, on the home page, the days behind him have no numbers and are only drawn as lines: the caption stands there. */
  readonly wide = { value: 0 }; readonly here = { value: 1 };
  private sheet = print();
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  constructor() {
    const from = 2.5, to = MOST * STEP + 0.8;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(3.4, from + to).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor,
      uniforms: { days: this.days, rest: this.rest, count: this.count, wide: this.wide, here: this.here, sheet: { value: this.sheet } },
      vertexShader: `varying vec2 p; void main() { vec4 w = modelMatrix * vec4(position, 1.); p = vec2(w.x - ${LINE.x.toFixed(3)}, ${FIRST.toFixed(3)} - w.z); gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `varying vec2 p; uniform vec4 days[${MOST}]; uniform float rest[${MOST}]; uniform float count, wide, here; uniform sampler2D sheet;
        const float H = ${LINE.half.toFixed(3)}, B = .085, S = ${STEP.toFixed(3)}; const vec3 INK = vec3(.045, .046, .05), ORANGE = vec3(.80, .088, .012);
        float thin(float d, float half1, float w) { return clamp((max(half1, .6 * w) - abs(d)) / w + .5, 0., 1.) * min(1., max(.62, 2. * half1 / w)); }
        float letter(vec2 q, float i, vec2 dx, vec2 dy) { return q.x < 0. || q.y < 0. || q.x > 1. || q.y > 1. ? 0. : textureGrad(sheet, vec2((q.x + i) / ${(MOST + 1).toFixed(1)}, q.y), dx * vec2(${(1 / (MOST + 1)).toFixed(5)}, 1.), dy * vec2(${(1 / (MOST + 1)).toFixed(5)}, 1.)).r; }
        void main() {
          float px = max(fwidth(p.x), 1e-4), py = max(fwidth(p.y), 1e-4), end = count * S; vec3 c = vec3(1.);
          // The two long lines run to the goal, which is the one thick line.
          float ends = clamp((end - p.y) / py + .5, 0., 1.);
          c = mix(c, INK, thin(abs(p.x) - H, .009, px) * ends * .92);
          c = mix(c, INK, thin(p.y - end, .032, py) * clamp((H + .16 - abs(p.x)) / px + .5, 0., 1.));
          int i = int(floor(p.y / S + .5));
          if (i >= 0 && float(i) < count) {
            vec4 s = days[i]; float along = p.y - float(i) * S, off = rest[i];
            // The number of the day beside the line, upright for the camera.
            vec2 mid = vec2(H + .27, float(i) * S), up = normalize(mid - vec2(cameraPosition.x - ${LINE.x.toFixed(3)}, ${FIRST.toFixed(3)} - cameraPosition.z)), q = p - mid, u = vec2(dot(q, vec2(up.y, -up.x)) / .27, dot(q, up) / .5) + .5;
            c = mix(c, mix(vec3(.30), vec3(.05), max(s.y, max(s.x, s.z))), letter(u, float(i) + 1., dFdx(u), dFdy(u)) * max(wide, step(here + .5, float(i) + 1.)));
            // A day of rest is only a thin line.
            c = mix(c, INK, thin(along, .006, py) * step(abs(p.x), H) * off * mix(.55, 1., s.z));
            float body = clamp(min((H - abs(p.x)) / px, (B - abs(along)) / py) + .5, 0., 1.) * (1. - off * (1. - s.y));
            float rim = body * (1. - clamp(min((H - abs(p.x)) / px - max(.014 / px, 1.1), (B - abs(along)) / py - max(.012 / py, 1.)) + .5, 0., 1.));
            c = mix(c, INK, rim * mix(.6, 1., s.z)); c *= 1. - body * .12 * s.z;
            c = mix(c, vec3(.030, .031, .034), body * s.x * wide);
            vec2 far = normalize(vec2(${LINE.x.toFixed(3)} - cameraPosition.x, 0.) + vec2(0., cameraPosition.z - ${FIRST.toFixed(3)} + float(i) * S)), k = vec2(p.x, along), v = vec2(dot(k, vec2(far.y, -far.x)) / .11, dot(k, far) / .17) + .5;
            c = mix(c, mix(vec3(.05), vec3(1.), wide), letter(v, 0., dFdx(v), dFdy(v)) * body * s.x);
            c = mix(c, ORANGE, body * s.y * clamp((s.w * 2.04 * H - H - p.x) / px + .5, 0., 1.));
          }
          gl_FragColor = vec4(c, 1.);
        }`,
    }));
    this.mesh.position.set(LINE.x, 0.0075, FIRST + (from - to) / 2); this.mesh.renderOrder = 1; this.mesh.frustumCulled = false;
  }
  dispose() { this.sheet.dispose(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh.removeFromParent(); }
}

export class PlanWorld implements View {
  /** Parts of the picture covered by the page, in pixels. */
  free = { left: 0, right: 0, top: 0, bottom: 0 };
  /** The whole plan, or close to him as on the home page. */
  wide = false;
  /** Room over his head for a jump. */
  high = false;
  private days: DayMark[] = []; private today = 1;
  private paint: Paint | null = null; private cast: Cast | null = null;
  private on = 1; private jump: { to: number; t: number; from: number; far: number; done?: () => void } | null = null;
  private ending: { t: number; far: number } | null = null; private turn: { t: number; from: number; by: number } | null = null;
  private face: number | null = null; private clock = 0; private shown = 0; private drawn = 0; private weight = 0; private look: [number, number] = [0, 0]; private sway = [0, 0];
  private eye: Eye | null = null; private from: Eye | null = null; private aimed = ''; private glide = 1; private last: number[] | null = null; private blend = 1; private kind = ''; private home: [number, number, number] | null = null;
  private pointer: { x: number; y: number; at: number } | null = null; private over: number | null = null; private named: number | null = null;
  private act: { name: Exercise; t: number } | null = null;

  constructor(private cb: { over?(n: number | null): void; pick?(n: number): void } = {}) {}

  /** The days on the runway, and the one he stands at. A new plan or a page that opens puts him there at once. */
  set(days: DayMark[], today: number) {
    const moved = today !== this.today || days.length !== this.days.length;
    this.days = days; this.today = clamp(today, 1, days.length + 1);
    if (moved && !this.jump) { this.on = this.today; this.turn = null; this.face = null; }
  }
  /** Puts him on this day at once. */
  stand(n: number) { this.finish(); this.on = this.today = n; this.act = null; this.turn = this.ending = null; this.face = null; }
  /** He shows this movement, over and over. null: he stands. */
  show(name: Exercise | null) { if (name !== (this.act?.name ?? null)) this.act = name ? { name, t: 0 } : null; }
  /** A day under the pointer or in focus. */
  hover(n: number | null) { this.named = n; }
  /** He jumps on to the next day, or over the goal line after the last one. Comes back when he has landed. */
  next(to = this.on + 1): Promise<void> {
    this.act = null; this.finish(); this.today = to;
    if (still() || !this.cast) { this.on = to; return Promise.resolve(); }
    return new Promise((done) => { this.jump = { to, t: 0, from: this.face ?? 0, far: STEP * (to - this.on), done }; this.turn = null; });
  }
  /** Ends a jump at once, where it would have ended. */
  finish() { const j = this.jump; if (!j) return; this.jump = null; this.ending = null; this.on = j.to; this.face = null; j.done?.(); }

  enter(c: Cast) {
    this.cast = c; this.shown = this.drawn = 0; this.aimed = ''; this.eye = null; this.last = null; this.home = null; this.face = null; this.act = null;
    this.paint = new Paint(); c.scene.add(this.paint.mesh); this.sun(c, 4);
    this.lights(9);
    addEventListener('pointermove', this.move); addEventListener('click', this.click); document.addEventListener('pointerleave', this.gone);
  }
  leave(c: Cast) {
    removeEventListener('pointermove', this.move); removeEventListener('click', this.click); document.removeEventListener('pointerleave', this.gone);
    this.point(null); this.paint?.dispose(); this.paint = null; this.finish(); this.cast = null; this.pointer = null; this.sun(c, 2.6);
  }
  private sun(c: Cast, wide: number) {
    const s = c.scene.children.find((o) => o instanceof THREE.DirectionalLight && o.castShadow) as THREE.DirectionalLight | undefined;
    if (s) { Object.assign(s.shadow.camera, { left: -wide, right: wide, top: wide, bottom: 0.2 - wide }); s.shadow.camera.updateProjectionMatrix(); }
  }

  private place(e: MouseEvent) { const r = this.cast!.host.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  private page = (e: Event) => e.target instanceof Element && !!e.target.closest('button, a, input, textarea, select, label, [role=button], dialog');
  private move = (e: PointerEvent) => { if (this.cast) { this.pointer = { ...this.place(e), at: this.clock }; this.point(this.wide && !this.page(e) ? this.hit(this.pointer) : null); } };
  private click = (e: MouseEvent) => { if (!this.cast || !this.wide || this.page(e)) return; const n = this.hit(this.place(e)); if (n) this.cb.pick?.(n); };
  private gone = () => { this.pointer = null; this.point(null); };
  private point(n: number | null) { if (n === this.over) return; this.over = n; this.cb.over?.(n); if (this.cast) this.cast.host.style.cursor = n ? 'pointer' : ''; }
  /** The day at a place in the picture: its board, its number, or the words beside it. */
  private hit(p: { x: number; y: number }): number | null {
    const c = this.cast!, ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((p.x / c.host.clientWidth) * 2 - 1, 1 - (p.y / c.host.clientHeight) * 2), c.camera);
    const q = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3()), n = q ? Math.round((FIRST - q.z) / STEP) + 1 : 0;
    return q && n >= 1 && n <= this.days.length && q.x > LINE.x - LINE.half - 0.05 && q.x < LINE.x + LINE.half + 0.5 ? n : null;
  }
  private see(x: number, y: number, z: number) {
    const c = this.cast!, w = c.host.clientWidth, h = c.host.clientHeight, v = new THREE.Vector3(x, y, z).applyMatrix4(c.camera.matrixWorldInverse), s = (h / 2 / Math.tan((c.camera.fov * Math.PI) / 360)) / Math.max(0.05, -v.z);
    v.applyMatrix4(c.camera.projectionMatrix); return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, s };
  }
  /** Where the words of each day go: their left edge, beside its number. The goal has n 0. */
  labels(): DayLabel[] {
    if (!this.cast || !this.paint) return [];
    const w = this.cast.host.clientWidth, h = this.cast.host.clientHeight;
    return [...this.days.map((d) => d.n), 0].map((n) => { const a = this.see(LINE.x + LINE.half + (n ? 0.47 : 0.42), 0, at(n || this.days.length + 1.5)); return { n, x: a.x, y: a.y, size: a.s, front: this.glide > 0.7 && a.x > this.free.left && a.x < w - 40 && a.y < h - this.free.bottom }; });
  }

  frame(dt: number, c: Cast): Shot {
    if (this.drawn++ < 3) dt = 0; // the first pictures are slow, so nothing moves yet
    this.cast = c; this.clock += dt; this.shown += dt;
    const shot = this.camera(dt, c);
    this.body(dt, c); this.lights(dt);
    return shot;
  }

  private camera(dt: number, c: Cast): Shot {
    const w = c.host.clientWidth || 1440, h = c.host.clientHeight || 900, f = this.free, on = this.jump ? this.jump.to : this.on;
    // Close by, his feet stand over the caption, however tall it is, and his head stays where it was.
    // Reserve the entire jump at once. Tracking a moving hand with the camera
    // would make the picture pulse on every warm-up repetition.
    const jumping = this.act?.name === 'highjump' || this.act?.name === 'broadjump';
    const foot = Math.min(0.66, 1 - f.bottom / h);
    const tall = jumping
      ? (this.act?.name === 'highjump' ? 2.85 : 2.5) / Math.max(0.16, foot - (f.top + 12) / h)
      : ((3.46 * 0.52) / Math.max(0.2, foot - (this.high ? 0.3 : 0.14))) * (1 + 0.5 * (0.66 - foot));
    const close: Eye = [LINE.x, ((foot - 0.5) * tall) / Math.cos(0.3) + 0.03, at(on) + BEHIND, 0.85, 0.3, tall];
    const want = this.wide ? WIDE : close, key = [this.wide, this.high, w, h, this.wide ? 0 : on, this.wide ? 0 : Math.round(f.bottom / 8)].join();
    if (key !== this.aimed) { const first = !this.eye; this.from = first ? (want.map((v, i) => v + (still() ? 0 : [0, 0.1, 0, -0.1, 0.05, 0.6][i])) as Eye) : this.eye; this.glide = still() ? 1 : 0; this.aimed = key; }
    this.glide = Math.min(1, this.glide + dt / 1.2);
    const u = soft(this.glide); this.eye = this.from!.map((v, i) => v + (want[i] - v) * u) as Eye;
    const p = this.pointer, k = still() ? 0 : 1; this.sway[0] = near(this.sway[0], p ? (p.x / w - 0.5) * -0.04 * k : 0, dt, 2.5); this.sway[1] = near(this.sway[1], p ? (p.y / h - 0.5) * 0.024 * k : 0, dt, 2.5);
    const e = this.eye; return { at: new THREE.Vector3(e[0], e[1], e[2]), yaw: e[3] + this.sway[0], rise: e[4] + this.sway[1], tall: e[5], wide: 0.1 };
  }

  private body(dt: number, c: Cast) {
    const here = { x: LINE.x, z: at(this.on) + BEHIND }, g = c.hero.group, eye = c.camera.position, zero = [{ turn: 0, ahead: 0 }, { turn: 0, ahead: 0 }];
    // At rest he looks down the runway, and is still seen from the side.
    const cam = toward(eye.x - here.x, eye.z - here.z), rest = cam + clamp(wrap(Math.PI / 2 - cam), -1.2, 1.2);
    if (this.face === null || (this.drawn < 5 && !this.jump)) this.face = rest; // the camera stands only after the first pictures
    let face = this.face, calm = 1, joints = standing(), feet: { turn: number; lift: number; ahead: number }[] = REST.map((r) => ({ ...r, lift: 0 })), kind = 'rest';
    const j = this.jump;
    if (j) {
      const m = times(j.far); j.t += dt; const t = j.t - TURN * 0.7, q = turning(j.t / TURN, wrap(Math.PI / 2 - j.from), REST, zero);
      face = j.from + q.body; feet = q.feet; calm = 1 - part(j.t, 0, TURN); if (t > 0) joints = hop(t, j.far); kind = 'jump';
      if (t > m.land && j.done) { j.done(); j.done = undefined; }
      if (t > m.end - 0.25) { for (let i = 0; i < 99; i += 3) joints[i] -= j.far; this.on = j.to; here.z = at(this.on) + BEHIND; this.jump = null; this.face = face = Math.PI / 2; this.turn = { t: 0, from: face, by: wrap(rest - face) }; calm = 0; feet = zero.map((z) => ({ ...z, lift: 0 })); this.ending = { t: m.end - 0.25, far: j.far }; }
    } else if (this.act) {
      face = this.face = near(face, face + wrap(rest - face), dt, 3); this.act.t += dt; const f = move(this.act.name, this.act.t * 1000); joints = f.joints; calm = 0; feet = zero.map((z) => ({ ...z, lift: 0 })); kind = this.act.name;
      // He shows it on his own mark: a broad jump does not carry him into the next days.
      if (this.act.name !== 'pushup') { const x = standsAt(joints)[0] - standsAt(standing())[0]; if (Math.abs(x) > 0.02) for (let i = 0; i < 99; i += 3) joints[i] -= x; }
    } else {
      const e = this.ending; if (e) { e.t += dt; joints = hop(e.t, e.far); for (let i = 0; i < 99; i += 3) joints[i] -= e.far; if (e.t > times(e.far).end) this.ending = null; }
      const r = this.turn; if (r) { r.t += dt; const u = Math.min(1, r.t / 0.7), q = turning(u, r.by, zero, REST); face = r.from + q.body; feet = q.feet; calm = soft(u); if (u >= 1) { this.turn = null; this.face = face; } }
      else this.face = face = near(face, face + wrap(rest - face), dt, 1.6);
    }
    this.weight = near(this.weight, Math.sin(this.clock * 0.42) + 0.5 * Math.sin(this.clock * 0.19 + 1) > 0 ? 0.9 : -0.8, dt, 1.3);
    // He looks at the day under the pointer, else at whoever sits there.
    const day = this.over ?? this.named, to = day && day !== this.on ? new THREE.Vector3(LINE.x, 0.2, at(day)) : eye, dx = to.x - here.x, dz = to.z - here.z;
    this.look[0] = near(this.look[0], clamp(wrap(toward(dx, dz) - face), -1.15, 1.15) * calm, dt, 5); this.look[1] = near(this.look[1], clamp(Math.atan2(to.y - 1.6, Math.hypot(dx, dz)), -0.5, 0.35) * calm, dt, 5);
    if (kind !== 'pushup') joints = ease(joints, { calm, t: this.clock, weight: this.weight, look: this.look, feet });

    const live = !j && !this.act && !this.wide && c.live; // the player as in a mirror
    if (live) {
      const s = standsAt(live.joints); this.home = this.home ? [near(this.home[0], s[0], dt, 1.5), 0, near(this.home[2], s[2], dt, 1.5)] : [s[0], 0, s[2]];
      joints = mirror(live.joints, this.home); face = cam; kind = 'live'; g.position.set(here.x, 0, here.z);
    } else { this.home = null; g.position.set(here.x + Math.cos(face) * MID, 0, here.z - Math.sin(face) * MID); }
    if (kind !== this.kind && !(this.kind === 'jump' && kind === 'rest') && !(this.kind === 'rest' && kind === 'jump')) this.blend = 0;
    this.kind = kind; this.blend = Math.min(1, this.blend + dt / 0.4);
    if (this.blend < 1 && this.last) joints = joints.map((v, i) => this.last![i] + (v - this.last![i]) * soft(this.blend));
    this.last = joints; g.rotation.set(0, face, 0);
    c.pose({ t: this.clock * 1000, joints, footHeight: live ? live.footHeight : Math.max(0, Math.min(joints[31 * 3 + 1], joints[32 * 3 + 1], joints[29 * 3 + 1], joints[30 * 3 + 1])) });
  }

  private lights(dt: number) {
    const p = this.paint!; p.count.value = this.days.length || MOST; p.here.value = this.on; p.wide.value = near(p.wide.value, this.wide ? 1 : 0, dt, 4);
    this.days.forEach((d, i) => {
      const v = p.days.value[i], now = d.n === this.on && !this.jump && this.on === this.today; if (!v) return;
      v.x = near(v.x, d.done && !now ? 1 : 0, dt, 5); if (now && v.y < 0.5) { v.y = 1; v.w = dt > 1 ? 1 : 0; } else if (!now) v.y = near(v.y, 0, dt, 6);
      v.w = Math.min(1, v.w + dt / 0.6); v.z = near(v.z, d.n === this.over || d.n === this.named ? 1 : 0, dt, 12); p.rest.value[i] = d.rest ? 1 : 0;
    });
  }
}
