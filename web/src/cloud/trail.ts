import * as THREE from 'three';
import type { Reflector } from 'three/addons/objects/Reflector.js';
import type { Cast, Shot, View } from './scene';
import { ease, hop, MID, mirror, part, REST, soft, standing, standsAt, times, turning } from './trail-body';
import { dark, Plates, type Lit } from './trail-plate';
import { boardEnd, boardUnder, follow, Runway, runway } from './trail-runway';
import { layout, lens, NAME, names, picture, radius, size, solve, TALL, TOP as HIGH, type Eye, type Spot } from './trail-shot';

/** In the white studio the path is painted on the floor. In the dark gym it is made of plates, and he stands a little higher. */
const WHITE = globalThis.document?.documentElement.dataset.look !== 'dark', TOP = WHITE ? 0 : HIGH;

export interface TrailStep { id: string; status: 'locked' | 'open' | 'done'; stars: 0 | 1 | 2 | 3; current: boolean; test: boolean }

/** Seconds from the start of a jump until he turns, and how long a turn takes. */
const WAIT = 0.35, TURN = 0.62;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const near = (a: number, b: number, dt: number, speed: number) => a + (b - a) * (1 - Math.exp(-dt * speed));
/** The turn that makes him face along x, z. */
const toward = (x: number, z: number) => Math.atan2(-z, x);

/** The lesson path: plates on the gym floor, and the player's athlete on the current one, who jumps to the next. */
export class Trail implements View {
  /** Parts of the picture covered by the page, in pixels. */
  free = { left: 0, right: 0, top: 0, bottom: 0 };
  private steps: TrailStep[] = [];
  private spots: Spot[] = [];
  private plates: Plates | Runway | null = null;
  private lit: Lit[] = [];
  private cast: Cast | null = null;
  /** The plate he stands on, and the one he should be on. */
  private on = 0; private goal = 0;
  private jump: { to: number; t: number; far: number; face: number; from: number } | null = null;
  /** Which way he faces, and the last turn on the spot. */
  private face = 0; private turn: { t: number; from: number; by: number } | null = null;
  private clock = 0; private shown = 0; private drawn = 0; private drew = 0; private weight = 0; private look: [number, number] = [0, 0];
  private eye: Eye | null = null; private from: Eye | null = null; private aimed = ''; private glide = 1; private way: [number, number] = [0, 0];
  private pointer: { x: number; y: number; at: number } | null = null; private over: string | null = null;
  private home: [number, number, number] | null = null; private last: number[] | null = null; private blend = 1; private wasLive = false;

  constructor(private cb: { pick(id: string): void; over?(id: string | null): void }) {}

  /** The unit on show, 3 to 8 steps. A new current step makes the athlete jump there. */
  set(steps: TrailStep[]) {
    const same = steps.length === this.steps.length && steps.every((s, i) => s.id === this.steps[i].id);
    this.steps = steps;
    const cur = steps.findIndex((s) => s.current), done = steps.filter((s) => s.status === 'done').length;
    this.goal = cur >= 0 ? cur : Math.min(steps.length - 1, Math.max(0, done - 1));
    if (same) return;
    this.on = this.goal; this.jump = null; this.turn = null; this.shown = 0; this.aimed = ''; this.eye = null;
    this.lit = steps.map(dark);
    if (this.cast) this.build(this.cast);
  }

  private build(c: Cast) {
    this.plates?.dispose(); this.plates = null;
    if (!this.steps.length) return;
    const { spots, marks } = WHITE ? runway(this.steps.length) : layout(this.steps.length);
    this.spots = spots;
    let glass: Reflector | null = null;
    c.scene.traverse((o) => { if ((o as Reflector).isReflector) glass = o as Reflector; });
    const eye = lens(this.find(c, this.on).eye, c.host.clientWidth, c.host.clientHeight).eye;
    this.plates = WHITE ? new Runway(this.steps.length) : new Plates(spots, marks, eye, glass);
    c.scene.add(this.plates.group);
    this.face = this.rest(this.on, eye);
  }

  /** The camera for a plate. Finding one takes a few frames, so each is kept. */
  private find(c: Cast, on: number) {
    const w = c.host.clientWidth || 1440, h = c.host.clientHeight || 900;
    if (WHITE) { const eye = follow(this.spots[on], (Math.round(this.free.bottom / 8) * 8) / h); return { key: [this.spots.length, w, h, on, eye[5]].join(), eye }; }
    const f = this.free, key = [this.spots.length, w, h, on, ...[f.left, f.right, f.top, f.bottom].map((v) => Math.round(v / 8))].join();
    if (this.kept.size > 40) this.kept.clear();
    let eye = this.kept.get(key);
    if (!eye) this.kept.set(key, eye = solve(this.spots, on, w, h, f).eye);
    return { key, eye };
  }
  private kept = new Map<string, Eye>();

  /** At rest he faces the camera, turned a little toward the next plate. */
  private rest(i: number, eye: Spot) {
    const p = this.spots[i], q = this.spots[i + 1], cam = toward(eye.x - p.x, eye.z - p.z);
    if (WHITE) return cam + Math.max(-1.2, Math.min(1.2, wrap(toward(0, -1) - cam))); // ready to jump, and still seen from the side
    return cam + (q ? Math.max(-0.5, Math.min(0.5, wrap(toward(q.x - p.x, q.z - p.z) - cam) * 0.5)) : -0.4);
  }

  private sun(c: Cast, wide: number) {
    const s = c.scene.children.find((o) => o instanceof THREE.DirectionalLight && o.castShadow) as THREE.DirectionalLight | undefined;
    if (!s) return;
    Object.assign(s.shadow.camera, { left: -wide, right: wide, top: wide, bottom: 0.2 - wide }); s.shadow.camera.updateProjectionMatrix();
  }

  enter(c: Cast) {
    this.cast = c; this.shown = this.drawn = 0; this.drew = performance.now(); this.aimed = ''; this.eye = null; this.last = null; this.home = null;
    this.sun(c, 4);
    this.build(c);
    addEventListener('pointermove', this.move); addEventListener('click', this.click); document.addEventListener('pointerleave', this.gone);
  }

  leave(c: Cast) {
    removeEventListener('pointermove', this.move); removeEventListener('click', this.click); document.removeEventListener('pointerleave', this.gone);
    this.point(null); this.plates?.dispose(); this.plates = null; this.cast = null; this.pointer = null;
    if (this.jump) { this.on = this.jump.to; this.jump = null; }
    this.sun(c, 2.6);
  }

  private place(e: MouseEvent) { const r = this.cast!.host.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  private move = (e: PointerEvent) => { if (this.cast) { this.pointer = { ...this.place(e), at: this.clock }; this.point(this.page(e) ? null : this.hit(this.pointer)); } };
  private click = (e: MouseEvent) => { if (!this.cast || this.page(e)) return; const s = this.hit(this.place(e)); if (s && s.status !== 'locked') this.cb.pick(s.id); };
  private gone = () => { this.pointer = null; this.point(null); };
  /** A button or a field of the page lies over the gym there. */
  private page(e: Event) { return e.target instanceof Element && !!e.target.closest('button, a, input, textarea, select, label, [role=button], dialog'); }
  private point(s: TrailStep | null) {
    const id = s && s.status !== 'locked' ? s.id : null;
    if (id === this.over) return;
    this.over = id; this.cb.over?.(id);
    if (this.cast) this.cast.host.style.cursor = id ? 'pointer' : '';
  }
  /** Lights a plate from outside, for a name under the pointer or in focus. null lets go. */
  hover(id: string | null) { this.named = id; }
  private named: string | null = null;

  /** The step under a place in the picture: a plate, or the athlete for his own. */
  private hit(p: { x: number; y: number }): TrailStep | null {
    const c = this.cast!, w = c.host.clientWidth, h = c.host.clientHeight, ray = new THREE.Raycaster();
    const feet = this.see(this.spots[this.on].x, TOP, this.spots[this.on].z), head = this.see(this.spots[this.on].x, TOP + TALL, this.spots[this.on].z);
    if (!this.jump && Math.abs(p.x - feet.x) < 0.27 * feet.s && p.y > head.y && p.y < feet.y) return this.steps[this.on];
    ray.setFromCamera(new THREE.Vector2((p.x / w) * 2 - 1, 1 - (p.y / h) * 2), c.camera);
    const at = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -TOP), new THREE.Vector3());
    const i = !at ? -1 : WHITE ? boardUnder(at.x, at.z, this.steps.length) : this.spots.findIndex((s, k) => Math.hypot(at.x - s.x, at.z - s.z) < radius(k, this.spots.length) * 1.12);
    return i < 0 ? null : this.steps[i];
  }

  /** A point of the gym in the picture as it was last drawn, and the pixels in a metre there. */
  private see(x: number, y: number, z: number) {
    const c = this.cast!, w = c.host.clientWidth, h = c.host.clientHeight, v = new THREE.Vector3(x, y, z).applyMatrix4(c.camera.matrixWorldInverse), s = (h / 2 / Math.tan((c.camera.fov * Math.PI) / 360)) / Math.max(0.05, -v.z);
    v.applyMatrix4(c.camera.projectionMatrix);
    return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, s };
  }

  /** Where each name goes, in pixels in the host: the middle of its top edge, just under the plate. `size` is about 1 beside the athlete and less further away. */
  labels(): { id: string; x: number; y: number; size: number; front: boolean }[] {
    const c = this.cast;
    if (!c || !this.plates) return [];
    const eye = c.camera.position, n = this.spots.length, w = c.host.clientWidth, h = c.host.clientHeight;
    if (WHITE) return this.steps.map((s, i) => {
      // Beside its board on the side of the camera, or on the far side when it would not fit there.
      const a = this.see(...boardEnd(i, 1)), k = size(a.s), half = 72 * k, near1 = a.x + 2 * half < w - this.free.right, b = near1 ? a : this.see(...boardEnd(i, -1)), x = b.x + (near1 ? half : -half);
      // The caption stands at the bottom, in the middle. Beside it there is room.
      return { id: s.id, x, y: b.y - (NAME.high * k) / 2, size: k, front: x - half > 0 && x + half < w && b.y < h - 60 && (b.y + (NAME.high * k) / 2 < h - this.free.bottom || Math.abs(x - w / 2) - half > 320) };
    });
    return this.steps.map((s, i) => {
      // `along` moves the name along the front edge, as chosen for this camera.
      const p = this.spots[i], l = Math.hypot(eye.x - p.x, eye.z - p.z), r = radius(i, n) + 0.04, { at: along, down: ahead } = this.along[i] ?? { at: 0, down: 1 }, dx = (eye.x - p.x) / l, dz = (eye.z - p.z) / l;
      const a = this.see(p.x + (dx * ahead + dz * along) * r, 0, p.z + (dz * ahead - dx * along) * r);
      return { id: s.id, x: a.x, y: a.y + 3, size: size(a.s), front: this.low < 0.25 && a.x > this.free.left - 40 && a.x < w && a.y < h };
    });
  }
  private along: { at: number; down: number }[] = []; private places: { at: number; down: number }[] = [];

  frame(dt: number, c: Cast): Shot {
    if (this.drawn++ < 3) dt = 0; // the first pictures are slow, so he does not move yet
    const at = performance.now(), real = Math.max(dt, Math.min(0.5, (at - this.drew) / 1000)); this.drew = at;
    this.cast = c; this.clock += dt; this.shown += real;
    if (!this.plates || !this.spots.length) { c.pose({ t: 0, joints: standing(), footHeight: 0 }); return { at: new THREE.Vector3(0, 0.9, 0), yaw: 1.25, rise: 0.3, tall: 4, wide: 0.1 }; }
    if (!this.jump && this.on !== this.goal && this.shown > 0.9) this.start();
    const shot = this.camera(dt, c);
    this.body(dt, c);
    this.lights(real, c);
    return shot;
  }

  private start() {
    const to = this.on + Math.sign(this.goal - this.on), a = this.spots[this.on], b = this.spots[to];
    this.jump = { to, t: 0, far: Math.hypot(b.x - a.x, b.z - a.z), face: toward(b.x - a.x, b.z - a.z), from: this.face };
    this.turn = null;
    this.find(this.cast!, to); // now, while he still stands, and not in the middle of the jump
  }

  private camera(dt: number, c: Cast): Shot {
    const w = c.host.clientWidth, h = c.host.clientHeight, f = this.free, on = this.jump && this.jump.t > WAIT + TURN ? this.jump.to : this.on;
    const { key, eye: want } = this.find(c, on);
    if (key !== this.aimed) {
      const first = !this.eye;
      // The picture opens a little wider and settles.
      this.from = first ? (want.map((v, i) => v + [0, 0.1, 0, -0.16, 0.07, 0.8][i]) as Eye) : this.eye; this.way = [0, first ? 1.7 : 1.9]; this.glide = 0; this.aimed = key; this.want = want;
      if (!WHITE) this.places = names(picture(want, this.spots, on, w, h), on, f.left + 16, w - f.right - 8, true);
    }
    this.glide = Math.min(1, this.glide + dt / this.way[1]);
    this.along = this.places.map((v, i) => { const o = this.along[i] ?? v; return { at: near(o.at, v.at, dt, 3), down: near(o.down, v.down, dt, 3) }; });
    const u = soft(this.glide);
    this.eye = this.from!.map((v, i) => v + (this.want![i] - v) * u) as Eye;
    // The gym shifts a little with the pointer, so its depth shows.
    const p = this.pointer, sx = p ? p.x / w - 0.5 : 0, sy = p ? p.y / h - 0.5 : 0;
    this.sway[0] = near(this.sway[0], sx * -0.05, dt, 2.5); this.sway[1] = near(this.sway[1], sy * 0.03, dt, 2.5);
    const j = this.jump, m = j && times(j.far), t = j ? j.t - WAIT - TURN * 0.8 : 0;
    this.low = near(this.low, !WHITE && j && m && j.t > WAIT && t < m.sunk ? 1 : 0, dt, j ? 4.5 : 2.6);
    const l = soft(this.low), e = l > 0.001 ? this.eye.map((v, i) => v + (this.flight(c)[i] - v) * l) : this.eye;
    return { at: new THREE.Vector3(e[0], e[1], e[2]), yaw: e[3] + this.sway[0], rise: e[4] + this.sway[1], tall: e[5], wide: 0.1 };
  }
  /** 1 while the camera is down by the plates for a flight. */
  private low = 0;
  private side: Eye = [0, 0, 0, 0, 0, 0];

  /** Low and side on to the jump, going along with him. */
  private flight(c: Cast): Eye {
    const j = this.jump, f = this.free, tall = 3.5;
    if (j) {
      const a = this.spots[this.on], b = this.spots[j.to], home = this.want![3], line = Math.atan2(b.x - a.x, b.z - a.z);
      const turn = wrap(line + Math.PI / 2 - home), yaw = home + (Math.abs(turn) < Math.PI / 2 ? turn : wrap(turn + Math.PI)), m = times(j.far);
      const u = part(j.t - WAIT - TURN * 0.8, m.dip, m.land + 0.1), y = Math.min(1.5, Math.max(0.5, yaw)), off = ((f.left - f.right) / 2 / c.host.clientHeight) * tall;
      const x = a.x + (b.x - a.x) * u, z = a.z + (b.z - a.z) * u;
      this.side = [x - Math.cos(y) * off, 1.02, z + Math.sin(y) * off, y, 0.045, tall];
    }
    return this.side;
  }
  private want: Eye | null = null; private sway = [0, 0];

  /** Where he looks: the pointer while it moves, else now and then the next plate, else the camera. */
  private gaze(c: Cast): THREE.Vector3 {
    const p = this.pointer, spot = this.spots[this.on], head = new THREE.Vector3(spot.x, TOP + 1.6, spot.z);
    const next = this.spots[this.jump ? this.jump.to : this.on + 1];
    if (this.jump || (next && (!p || this.clock - p.at > 5) && (this.clock + 4) % 13 < 1.7)) return new THREE.Vector3(next!.x, 0.3, next!.z);
    if (!p || this.clock - p.at > 12) return c.camera.position.clone();
    const v = new THREE.Vector3((p.x / c.host.clientWidth) * 2 - 1, 1 - (p.y / c.host.clientHeight) * 2, 0.5).unproject(c.camera).sub(c.camera.position).normalize();
    return c.camera.position.clone().addScaledVector(v, c.camera.position.distanceTo(head) * 0.62);
  }

  private body(dt: number, c: Cast) {
    const g = c.hero.group;
    const eye = lens(this.eye!, c.host.clientWidth, c.host.clientHeight).eye;
    let joints: number[], face = this.face, calm = 1, feet: { turn: number; lift: number; ahead: number }[] = REST.map((r) => ({ ...r, lift: 0 }));
    const zero = [{ turn: 0, ahead: 0 }, { turn: 0, ahead: 0 }], j = this.jump;
    if (j) {
      const m = times(j.far), air = j.t - WAIT - TURN * 0.8;
      j.t += dt * (1 - 0.45 * part(air, m.off - 0.08, m.off + 0.08) * (1 - part(air, m.land - 0.06, m.land + 0.1))); // a little slower in the air
      const t = j.t - WAIT - TURN * 0.8, q = turning((j.t - WAIT) / TURN, wrap(j.face - j.from), REST, zero);
      face = j.from + q.body; feet = q.feet; calm = 1 - part(j.t, WAIT, WAIT + TURN);
      joints = t > 0 ? hop(t, j.far) : standing();
      if (t > m.land) this.land(j.to);
      if (t > m.end - 0.25) { // he stands again, on the new plate
        for (let i = 0; i < 99; i += 3) joints[i] -= j.far;
        this.on = j.to; this.jump = null; this.face = face = j.face;
        if (this.goal !== this.on) this.start(); else this.turn = { t: 0, from: face, by: wrap(this.rest(this.on, eye) - face) };
        calm = 0; feet = zero.map((z) => ({ ...z, lift: 0 })); this.weight = 0;
        this.ending = { t: m.end - 0.25, far: j.far };
      }
    } else {
      joints = standing();
      const e = this.ending;
      if (e) { e.t += dt; joints = hop(e.t, e.far); for (let i = 0; i < 99; i += 3) joints[i] -= e.far; if (e.t > times(e.far).end) this.ending = null; }
      const r = this.turn;
      if (r) {
        r.t += dt; const u = Math.min(1, r.t / (TURN + 0.1)), q = turning(u, r.by, zero, REST);
        face = r.from + q.body; feet = q.feet; calm = soft(u);
        if (u >= 1) { this.turn = null; this.face = face; }
      }
    }
    const here = this.spots[this.on];
    // Breath, weight and eyes.
    this.weight = near(this.weight, Math.sin(this.clock * 0.42) + 0.5 * Math.sin(this.clock * 0.19 + 1) > 0 ? 0.9 : -0.8, dt, 1.3);
    const see = this.gaze(c), dx = see.x - here.x, dz = see.z - here.z, side = wrap(toward(dx, dz) - face), up = Math.atan2(see.y - TOP - 1.6, Math.hypot(dx, dz));
    this.look[0] = near(this.look[0], Math.max(-1.15, Math.min(1.15, side)) * calm, dt, 6); this.look[1] = near(this.look[1], Math.max(-0.5, Math.min(0.35, up)) * calm, dt, 6);
    joints = ease(joints, { calm, t: this.clock, weight: this.weight, look: this.look, feet });

    const live = !this.jump && c.live;
    if (live) { // the player as in a mirror, always over the plate
      const at = standsAt(live.joints);
      this.home = this.home ? [near(this.home[0], at[0], dt, 1.5), 0, near(this.home[2], at[2], dt, 1.5)] : [at[0], 0, at[2]];
      joints = mirror(live.joints, this.home); face = Math.atan2(eye.x - here.x, eye.z - here.z);
      g.position.set(here.x, TOP, here.z);
    } else { this.home = null; g.position.set(here.x + Math.cos(face) * MID, TOP, here.z - Math.sin(face) * MID); }
    if (!!live !== this.wasLive) { this.wasLive = !!live; this.blend = 0; }
    this.blend = Math.min(1, this.blend + dt / 0.35);
    if (this.blend < 1 && this.last) joints = joints.map((v, i) => this.last![i] + (v - this.last![i]) * soft(this.blend));
    this.last = joints;
    g.rotation.set(0, face, 0);
    c.pose({ t: this.clock * 1000, joints, footHeight: live ? live.footHeight : Math.max(0, Math.min(joints[31 * 3 + 1], joints[32 * 3 + 1], joints[29 * 3 + 1], joints[30 * 3 + 1])) });
  }
  /** The last moments of a jump, while he already turns back. */
  private ending: { t: number; far: number } | null = null;

  /** His feet touch the plate: its ring closes round him. */
  private land(i: number) { const l = this.lit[i]; if (l.now < 0.5) { l.now = 1; l.ring = 0; l.flash = 1; } }

  private lights(dt: number, c: Cast) {
    const p = this.plates!, j = this.jump;
    this.steps.forEach((s, i) => {
      const l = this.lit[i], awake = this.shown > 0.25 + i * 0.11, here = i === this.goal && s.status !== 'done', stands = this.on === i && !j;
      if (here && awake && stands && l.now < 0.5) { l.now = 1; l.ring = 0; }
      if (!here) l.now = near(l.now, 0, dt, 4);
      l.done = near(l.done, awake && s.status === 'done' ? 1 : 0, dt, 5);
      l.open = near(l.open, awake && s.status === 'open' && !s.current ? 1 : 0, dt, 5);
      l.ring = Math.min(1, l.ring + dt / 0.75); l.flash = near(l.flash, 0, dt, 3.2); l.hover = near(l.hover, s.id === this.over || s.id === this.named ? 1 : 0, dt, 10);
      l.stars = l.stars.map((v, k) => near(v, l.done > 0.5 + k * 0.17 && k < s.stars ? 1 : 0, dt, 9)) as Lit['stars'];
    });
    const m = j && times(j.far), t = j ? j.t - WAIT - TURN * 0.8 : 0;
    const reach = j && m ? this.on + (j.to - this.on) * Math.min(1, Math.max(0, (t - m.off) / (m.land - m.off))) : this.on;
    p.far.value = Math.min(reach, (this.shown - 0.25) / 0.11);
    p.show(this.lit, 0.5 + 0.5 * Math.sin(this.clock * 1.65), j && m && t > m.off ? this.spots[j.to] : this.spots[this.on], c.camera.position);
  }
}
