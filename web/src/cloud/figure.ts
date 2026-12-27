import * as THREE from 'three';
import type { BodyView } from '../contract';
import { Athlete } from '../game/athlete';
import type { Heat } from '../stage';
import type { PoseFrame } from '../types';
import type { Avatar } from './avatar';
import farBin from './assets/figure-far.bin?url';
import farMap from './assets/figure-far.json';
import nearBin from './assets/figure.bin?url';
import nearMap from './assets/figure.json';
import { dress, finish, signal, type Part } from './finish';

type Made = { look: Part; geometry: THREE.BufferGeometry }[];
const files = new Map<string, Promise<Made>>();

async function read(url: string, map: typeof nearMap): Promise<Made> {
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
    return { look: p.look as Part, geometry: g };
  });
}

/** The Somatic athlete: metal shells over black joints, made by scripts/figure.py and moved by Mario's rig. */
export class Figure implements BodyView {
  readonly group = new THREE.Group();

  /** `still` is undefined for the player, and 0 to 1 for the copies a replay leaves behind. */
  static async load(still?: number) {
    const near = still === undefined, url = near ? nearBin : farBin;
    if (!files.has(url)) files.set(url, read(url, near ? nearMap : farMap));
    const [parts, rig] = await Promise.all([files.get(url)!, Athlete.load({ shirt: '#fff', shorts: '#fff', trim: '#fff', shoe: '#fff', sole: '#fff', lace: '#fff', skin: '#fff', hair: '#fff' })]);
    return new Figure(rig, parts, still);
  }

  private constructor(private rig: Athlete, parts: Made, private still?: number) {
    const skeleton = (rig.group.children[0] as THREE.SkinnedMesh).skeleton;
    for (const { look, geometry } of parts) {
      const m = new THREE.SkinnedMesh(geometry, finish(look, still ?? 0));
      m.bindMode = THREE.DetachedBindMode; m.bind(skeleton, new THREE.Matrix4());
      m.frustumCulled = false; m.castShadow = look === 'shell' || look === 'black' || look === 'joint'; m.receiveShadow = look !== 'light';
      this.group.add(m);
    }
  }

  pose(f: PoseFrame, heat: Heat) {
    this.rig.pose(f, heat);
    if (this.still === undefined) signal.wrong.value = Math.max(heat.knee, heat.hip, heat.elbow, heat.hand);
  }
  /** Puts on the look the player chose. */
  wear(a: Avatar) { dress(a); }
  setForm() {}
  dispose() { this.rig.dispose(); for (const m of this.group.children) ((m as THREE.SkinnedMesh).material as THREE.Material).dispose(); }
}
