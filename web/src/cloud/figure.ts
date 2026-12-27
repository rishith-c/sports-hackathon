import * as THREE from 'three';
import type { BodyView } from '../contract';
import { Athlete } from './rig';
import type { Heat } from '../stage';
import type { PoseFrame } from '../types';
import rest from '../game/assets/athlete.json';
import type { Avatar } from './avatar';
import farBin from './assets/figure-far.bin?url';
import nearBin from './assets/figure.bin?url';
import farMap from './assets/figure-far.json';
import nearMap from './assets/figure.json';
import { cut, dress, finish, signal, type Part } from './finish';
import { loadGear, type Gear } from './gear';
import { Human, setSortBounds } from './human';

/** `only` names the choice a piece belongs to: a visor, or the body's own slim shoe. Empty is always there. */
type Made = { look: Part; only: string; geometry: THREE.BufferGeometry }[];
const files = new Map<string, Promise<Made>>();

async function read(url: string, map: typeof farMap): Promise<Made> {
  const bin = await (await fetch(url)).arrayBuffer();
  return map.parts.map((p) => {
    const n = p.vertices, a = new Int16Array(bin, p.pos, n * 4), b = new Int16Array(bin, p.nor, n * 4), at = new Float32Array(n * 3), out = new Float32Array(n * 3), ao = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) { at[i * 3 + k] = (a[i * 4 + k] / 32767) * map.box; out[i * 3 + k] = b[i * 4 + k] / 32767; }
      ao[i] = a[i * 4 + 3] / 32767;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(at, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
    g.setAttribute('ao', new THREE.BufferAttribute(ao, 1));
    g.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(new Uint8Array(bin, p.idx, n * 4), 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array(bin, p.wgt, n * 4), 4, true));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(bin, p.tri, p.triangles * 3), 1));
    return { look: p.look as Part, only: p.only, geometry: g };
  });
}

const BUILD = { lean: { limb: -0.1, front: -0.08, side: -0.03 }, even: { limb: 0, front: 0, side: 0 }, strong: { limb: 0.17, front: 0.13, side: 0.035 } };
/** Where along each limb it swells: nothing at either joint, so no measured joint ever moves. */
const SWELL: Record<string, [number, number]> = { upperArm: [1.3, 1.8], foreArm: [1.8, 3.6], thigh: [1.4, 2], shin: [1.8, 3.2] };
const LIMBS = rest.bones.map((b) => {
  const at = SWELL[b.name.split('.')[0]]; if (!at) return null;
  const d = [0, 1, 2].map((k) => b.to[k] - b.from[k]), long = Math.hypot(...d);
  return { from: b.from, d: d.map((v) => v / long), long, swell: bump(...at) };
});
const TRUNK = rest.bones.map((b) => b.name === 'spine' || b.name === 'pelvis'), LOW = 1.005, HIGH = 1.4, MID = 0.004, CHEST = bump(2.2, 1.3);

/** A smooth hill from 0 to 1 whose top is 1, and its slope. */
function bump(a: number, b: number) {
  const top = (a / (a + b)) ** a * (b / (a + b)) ** b;
  return (t: number): [number, number] => { if (t <= 0 || t >= 1) return [0, 0]; const v = (t ** a * (1 - t) ** b) / top; return [v, v * (a / t - b / (1 - t))]; };
}

/** Makes limbs, chest and back thicker or thinner round their own middle. The files are shared, so each is shaped once. */
function shape(parts: Made, build: Avatar['build']) {
  const { limb, front, side } = BUILD[build];
  for (const { geometry: g } of parts) {
    if ((g.userData.build ?? 'even') === build) continue;
    const P = g.getAttribute('position'), N = g.getAttribute('normal'), I = g.getAttribute('skinIndex'), W = g.getAttribute('skinWeight');
    const from = (g.userData.from ??= { p: P.array.slice(), n: N.array.slice() }) as { p: Float32Array; n: Float32Array }, p = from.p, n = from.n;
    for (let v = 0; v < P.count; v++) {
      const o = v * 3, x = p[o], y = p[o + 1], z = p[o + 2], a = n[o], b = n[o + 1], c = n[o + 2];
      let dx = 0, dy = 0, dz = 0, nx = 0, ny = 0, nz = 0;
      for (let k = 0; k < 4; k++) {
        const w = W.getComponent(v, k); if (!w) continue;
        const i = I.getComponent(v, k), l = LIMBS[i];
        if (l) {
          const [ex, ey, ez] = l.d, qx = x - l.from[0], qy = y - l.from[1], qz = z - l.from[2], u = qx * ex + qy * ey + qz * ez;
          const [h, slope] = l.swell(u / l.long), s = 1 + limb * h, rx = qx - ex * u, ry = qy - ey * u, rz = qz - ez * u;
          const along = a * ex + b * ey + c * ez, lean = along * (1 - 1 / s) - ((limb * slope) / l.long) * ((rx * a + ry * b + rz * c) / s);
          dx += w * (s - 1) * rx; dy += w * (s - 1) * ry; dz += w * (s - 1) * rz;
          nx += w * (a / s + ex * lean); ny += w * (b / s + ey * lean); nz += w * (c / s + ez * lean);
        } else if (TRUNK[i]) {
          const [h, slope] = CHEST((y - LOW) / (HIGH - LOW)), sx = 1 + side * h, sz = 1 + front * h, m = slope / (HIGH - LOW), r = z - MID;
          dx += w * (sx - 1) * x; dz += w * (sz - 1) * r;
          nx += (w * a) / sx; ny += w * (b - (side * m * x * a) / sx - (front * m * r * c) / sz); nz += (w * c) / sz;
        } else { nx += w * a; ny += w * b; nz += w * c; }
      }
      const e = Math.hypot(nx, ny, nz) || 1;
      P.setXYZ(v, x + dx, y + dy, z + dz); N.setXYZ(v, nx / e, ny / e, nz / e);
    }
    P.needsUpdate = N.needsUpdate = true; g.userData.build = build;
  }
}

/** Switches a material to the shader that can be cut, and back. Both are kept. */
export function cutting(m: THREE.Material, on: boolean) { const d = { ...m.defines }; if (on) d.CUT = ''; else delete d.CUT; m.defines = d; m.needsUpdate = true; }

/** The Somatic athlete: metal shells over black joints, made by scripts/figure.py and moved by Mario's rig. */
export class Figure implements BodyView {
  readonly group = new THREE.Group();
  /** The realistic body, once the player has chosen it. It hides the machine and follows the same poses. */
  readonly human: Human;

  /** `still` is undefined for the player, and 0 to 1 for the copies a replay leaves behind. */
  static async load(still?: number, fine = false) {
    // The light file starts the page: 2 MB instead of 10. The fine one is for the close pictures of the avatar maker.
    const url = fine ? nearBin : farBin;
    if (!files.has(url)) files.set(url, read(url, fine ? nearMap : farMap));
    const [parts, gear, rig] = await Promise.all([files.get(url)!, loadGear(fine), Athlete.load({ shirt: '#fff', shorts: '#fff', trim: '#fff', shoe: '#fff', sole: '#fff', lace: '#fff', skin: '#fff', hair: '#fff' })]);
    return new Figure(rig, parts, gear, still);
  }

  private constructor(private rig: Athlete, private parts: Made, private gear: Gear, private still?: number) {
    this.human = new Human(this.group, still);
    const skeleton = (rig.group.children[0] as THREE.SkinnedMesh).skeleton;
    for (const { look, only, geometry } of parts) {
      const m = new THREE.SkinnedMesh(geometry, finish(look, still ?? 0));
      m.bindMode = THREE.DetachedBindMode; m.bind(skeleton, new THREE.Matrix4());
      m.userData.only = only; m.visible = !only || only === 'oval' || only === 'slip';
      m.frustumCulled = false; m.castShadow = look === 'shell' || look === 'black' || look === 'joint'; m.receiveShadow = look !== 'light';
      this.group.add(m);
    }
    for (const m of gear.meshes(skeleton, still)) this.group.add(m);
    for (const m of this.group.children) if (m instanceof THREE.SkinnedMesh) setSortBounds(m);
  }

  pose(f: PoseFrame, heat: Heat) {
    this.rig.pose(f, heat); this.human.pose(f, heat); this.seen = this.human.on;
    if (this.still === undefined) signal.wrong.value = Math.max(heat.knee, heat.hip, heat.elbow, heat.hand);
  }
  /** Puts on the look the player chose. */
  wear(a: Avatar) {
    dress(a); shape(this.parts, a.build); this.gear.wear(a);
    for (const m of this.group.children) if (m.userData.only) m.visible = m.userData.only === a.visor || m.userData.only === a.shoes;
    this.human.wear(a);
  }
  /** Whether the human was on show when the body was last posed, and whether the line now running changes that. */
  private seen = false; private turned = false; private lined = false;
  /**
   * A line of light on the body at `y`, a height in the world. When it has just been given the other body, the new one is
   * below the line and the old one above. Null ends it. `glow` is how bright the line is. Call it
   * in the frame of the change, before the body is posed again, and wait for human.prepare() first.
   */
  change(y: number | null, glow = 1) {
    const on = y !== null; if (on && this.human.on !== this.seen) this.turned = true;
    const both = this.human.share(on && this.turned), side = !both ? 0 : this.human.on ? 1 : -1;
    if (on !== this.lined) this.group.traverse((o) => { if (o instanceof THREE.SkinnedMesh) cutting(o.material as THREE.Material, on); });
    this.lined = on;
    if (on) { cut.human.value.set(y, side, glow); cut.machine.value.set(y, -side, glow); } else this.turned = false;
  }
  setForm() {}
  dispose() { this.rig.dispose(); this.human.dispose(); for (const m of this.group.children) if (m instanceof THREE.SkinnedMesh) (m.material as THREE.Material).dispose(); }
}
