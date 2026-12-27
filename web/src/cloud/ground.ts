import * as THREE from 'three';
import type { BodyView } from '../contract';
import type { Heat } from '../stage';
import rig from '../game/assets/athlete.json';
import { J, type PoseFrame } from '../types';
import type { Human, Touch } from './human';

const names = rig.bones.map((b) => b.name);
const LEFT_PINKY = 17, RIGHT_PINKY = 18;
const HANDS = [
  { bone: 'hand.L', joints: [J.leftWrist, J.leftIndex, LEFT_PINKY] },
  { bone: 'hand.R', joints: [J.rightWrist, J.rightIndex, RIGHT_PINKY] },
] as const;
const FEET = [
  { bone: 'foot.L', joints: [J.leftAnkle, J.leftHeel, J.leftFoot] },
  { bone: 'foot.R', joints: [J.rightAnkle, J.rightHeel, J.rightFoot] },
];
/** A planted hand is pressed flat below this height, in metres. */
const PRESS = 0.05;

/**
 * Keeps the body on top of the floor. A tracked joint is a point inside the body, so palms and soles end up under the
 * boards unless the real skin is checked. This moves hands and feet until the skin touches, and presses fingers flat.
 */
export class Ground {
  private points = new Map<string, { all: Touch; palm: Touch }>();
  private press = { value: new THREE.Vector2() };

  constructor(private body: BodyView & { human?: Human }) {
    for (const { bone } of [...HANDS, ...FEET]) {
      const i = names.indexOf(bone), all: Touch = [], palm: Touch = [], r = rig.bones[i];
      const from = new THREE.Vector3(...r.from as [number, number, number]), along = new THREE.Vector3(...r.to as [number, number, number]).sub(from), long = along.lengthSq();
      for (const m of body.group.children) {
        if (!(m instanceof THREE.SkinnedMesh)) continue;
        const p = m.geometry.getAttribute('position'), si = m.geometry.getAttribute('skinIndex'), sw = m.geometry.getAttribute('skinWeight');
        const skin: number[] = [], flat: number[] = [];
        for (let v = 0; v < p.count; v++) {
          let w = 0;
          for (let k = 0; k < 4; k++) if (si.getComponent(v, k) === i) w += sw.getComponent(v, k);
          if (w < 0.8) continue;
          const q = new THREE.Vector3().fromBufferAttribute(p, v), u = q.clone().sub(from).dot(along) / long;
          skin.push(q.x, q.y, q.z); if (u < 0.85) flat.push(q.x, q.y, q.z);
        }
        if (skin.length) all.push({ mesh: m, bone: m.skeleton.bones[i], at: Float32Array.from(skin) });
        if (flat.length) palm.push({ mesh: m, bone: m.skeleton.bones[i], at: Float32Array.from(flat) });
      }
      this.points.set(bone, { all, palm: palm.length ? palm : all });
    }
    const L = names.indexOf('hand.L'), R = names.indexOf('hand.R');
    for (const m of body.group.children) {
      if (!(m instanceof THREE.SkinnedMesh)) continue;
      const mat = m.material as THREE.Material, first = mat.onBeforeCompile.bind(mat), key = mat.customProgramCacheKey.bind(mat);
      const si = m.geometry.getAttribute('skinIndex');
      let hands = false;
      for (let v = 0; v < si.count && !hands; v++) hands = si.getX(v) === L || si.getX(v) === R;
      if (!hands) continue;
      mat.onBeforeCompile = (s, r) => {
        first(s, r);
        s.uniforms.press = this.press;
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec2 press;').replace('#include <skinning_vertex>', `#include <skinning_vertex>
          { float l = 0., r = 0.; for (int i = 0; i < 4; i++) { int b = int(skinIndex[i]); if (b == ${L}) l += skinWeight[i]; if (b == ${R}) r += skinWeight[i]; }
            float d = l * press.x + r * press.y;
            if (d > 0. && transformed.y < ${PRESS}) transformed.y = max(.0006, ${PRESS} * (transformed.y + d) / (${PRESS} + d)); }`);
      };
      mat.customProgramCacheKey = () => key() + '+ground';
      mat.needsUpdate = true;
    }
  }

  /** False for a shoe or a body that is not worn now. The whole group is hidden while a copy waits, and that does not count. */
  private seen(m: THREE.Object3D) { for (let o: THREE.Object3D | null = m; o && o !== this.body.group; o = o.parent) if (!o.visible) return false; return true; }

  /** The height of the lowest point that can be seen. */
  private low(touch: Touch) {
    let y = Infinity;
    for (const { mesh, bone, at } of touch) {
      if (!this.seen(mesh)) continue;
      const e = bone.matrixWorld.elements;
      for (let i = 0; i < at.length; i += 3) y = Math.min(y, e[1] * at[i] + e[5] * at[i + 1] + e[9] * at[i + 2] + e[13]);
    }
    return y;
  }

  /** Poses the body so that nothing goes through the floor. The measured frame itself is left alone. */
  pose(f: PoseFrame, heat: Heat) {
    const human = this.body.human, alone = human?.on && !human.both;
    // Figure.pose already moves the visible human. Only a transition can put
    // the machine's shoe correction on the human before we settle its soles.
    this.body.pose(f, heat);
    if (!alone) this.settle(f, this.points, this.press, (g) => this.body.pose(g, heat));
    if (human && (human.on || human.both)) {
      if (human.both) human.pose(f, heat);
      this.settle(f, human.touch, human.press, (g) => human.pose(g, heat), (hand, flat) => human.lay(hand, flat));
    }
  }

  private settle(f: PoseFrame, points: Map<string, { all: Touch; palm: Touch }>, press: { value: THREE.Vector2 }, pose: (f: PoseFrame) => void, lay?: (hand: 'hand.L' | 'hand.R', flat: number) => void) {
    const j = [...f.joints], push = [0, 0], open = [0, 0];
    let moved = false;
    const lift = (joints: readonly number[], by: number) => { if (Math.abs(by) > 0.0004 && Number.isFinite(by)) { moved = true; for (const i of joints) j[i * 3 + 1] += by; } };
    FEET.forEach(({ bone, joints }) => {
      const y = this.low(points.get(bone)!.all);
      // Under the floor: always lift. Just above it: the foot is standing, so set it down.
      lift(joints, y < 0 ? -y : -y * (1 - THREE.MathUtils.smoothstep(y, 0.012, 0.045)));
    });
    HANDS.forEach(({ bone, joints }, k) => {
      const p = points.get(bone)!, palm = this.low(p.palm), flat = 1 - THREE.MathUtils.smoothstep(palm, 0.015, 0.05);
      if (flat) { open[k] = flat; lay?.(bone, flat); }
      const y = this.low(p.all);
      if (Math.min(y, palm) > 0.05) return;
      const up = Math.max(-y, 0) * (1 - flat) - palm * flat;
      lift(joints, up); push[k] = Math.max(0, -(y + up));
    });
    press.value.set(push[0], push[1]);
    if (!moved) return;
    pose({ ...f, joints: j });
    HANDS.forEach(({ bone }, k) => { if (open[k]) lay?.(bone, open[k]); });
  }
}

/** Soft dark where a body is close to the floor. Each ball is x, height, z and size. */
export class Contact {
  readonly mesh: THREE.Mesh;
  private balls = Array.from({ length: 48 }, () => new THREE.Vector4());
  private n = { value: 0 };

  constructor() {
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(8, 5).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { balls: { value: this.balls }, n: this.n },
      vertexShader: 'varying vec3 at; void main() { at = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.); }',
      fragmentShader: `varying vec3 at; uniform vec4 balls[48]; uniform int n;
        void main() { float o = 0.; for (int i = 0; i < 48; i++) { if (i >= n) break; vec3 d = balls[i].xyz - at; float r = balls[i].w, l = max(length(d), r); o += r * r * max(d.y, r * .5) / (l * l * l); }
          gl_FragColor = vec4(0., 0., 0., (1. - exp(-o * 1.25)) * ${globalThis.document?.documentElement.dataset.look === 'dark' ? '.86' : '.42'}); }`,
    }));
    this.mesh.position.set(1, 0.0034, 0);
  }

  clear() { this.n.value = 0; }
  add(f: PoseFrame, g: THREE.Object3D) {
    this.mesh.position.set(1 + g.position.x, 0.0034, g.position.z); // the soft dark goes along with him
    const put = (a: number, b: number, u: number, r: number) => {
      if (this.n.value >= 48) return;
      const v = (i: number) => f.joints[a * 3 + i] * (1 - u) + f.joints[b * 3 + i] * u;
      const p = new THREE.Vector3(v(0), v(1), v(2)).applyQuaternion(g.quaternion).add(g.position);
      if (p.y < 1.1) this.balls[this.n.value++].set(p.x, Math.max(p.y, r * 0.55), p.z, r);
    };
    for (const [heel, toe, wrist, index] of [[J.leftHeel, J.leftFoot, J.leftWrist, J.leftIndex], [J.rightHeel, J.rightFoot, J.rightWrist, J.rightIndex]]) { put(heel, toe, 0.12, 0.05); put(heel, toe, 0.75, 0.055); put(wrist, index, 0.6, 0.045); }
    put(J.leftHip, J.rightHip, 0.5, 0.15);
    if (f.joints[J.leftShoulder * 3 + 1] < 0.9) put(J.leftShoulder, J.rightShoulder, 0.5, 0.17);
  }
}
