import * as THREE from 'three';
import type { Avatar } from './avatar';
import farBin from './assets/gear-far.bin?url';
import nearBin from './assets/gear.bin?url';
import farMap from './assets/gear-far.json';
import nearMap from './assets/gear.json';
import { finish } from './finish';

/** A warm off-white, for foam and laces. */
const BONE = '#d8d1c5';
const paint = (m: THREE.Material, color: string) => { (m as THREE.MeshPhysicalMaterial).color.set(color); return m; };
/** What each look in gear.py is made of. */
const LOOKS: Record<string, (ghost: number) => THREE.Material> = {
  shell: (g) => finish('shell', g), black: (g) => finish('black', g), joint: (g) => finish('joint', g), metal: (g) => finish('metal', g), accent: (g) => finish('accent', g),
  foam: (g) => paint(finish('foam', g), BONE), cloth: (g) => finish('knit', g, 'accent'), cotton: (g) => paint(finish('rubber', g), BONE), tread: (g) => finish('rubber', g, 'accent'),
};

type Piece = { choice: string; look: string; geometry: THREE.BufferGeometry };
const files = new Map<string, Promise<Piece[]>>();

async function read(url: string, map: typeof farMap): Promise<Piece[]> {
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
    return { choice: p.choice, look: p.look, geometry: g };
  });
}

/** Everything the athlete can put on, made by scripts/gear.py. The meshes ride on the same rig as the body. */
export class Gear {
  private worn: { choice: string; mesh: THREE.SkinnedMesh }[] = [];
  private shoes = 'slip';
  private head = 'none';

  constructor(private near: Piece[], private far: Piece[]) {}

  /** All pieces for one athlete, to add next to its body. `still` is 0 to 1 for the copies a replay leaves behind, and gives the light version. */
  meshes(skeleton: THREE.Skeleton, still?: number): THREE.SkinnedMesh[] {
    return (still === undefined ? this.near : this.far).map(({ choice, look, geometry }) => {
      const m = new THREE.SkinnedMesh(geometry, LOOKS[look](still ?? 0));
      m.bindMode = THREE.DetachedBindMode; m.bind(skeleton, new THREE.Matrix4());
      m.frustumCulled = false; m.castShadow = m.receiveShadow = true; m.name = choice;
      m.visible = choice === this.head || choice === this.shoes;
      this.worn.push({ choice, mesh: m });
      return m;
    });
  }

  /** Shows only the pieces the player chose, on every athlete. */
  wear(a: Avatar) {
    this.head = a.head; this.shoes = a.shoes;
    for (const { choice, mesh } of this.worn) mesh.visible = choice === a.head || choice === a.shoes;
  }

  /** The points under the shoes being worn, in the rest pose, to keep them on the floor. Null for the body's own shoe. */
  soles(): Record<'foot.L' | 'foot.R', Float32Array> | null {
    const left: number[] = [], right: number[] = [];
    for (const { choice, geometry } of this.far) {
      if (choice !== this.shoes) continue;
      const p = geometry.getAttribute('position');
      for (let i = 0; i < p.count; i++) if (p.getY(i) < 0.035) (p.getX(i) > 0 ? left : right).push(p.getX(i), p.getY(i), p.getZ(i));
    }
    return left.length ? { 'foot.L': Float32Array.from(left), 'foot.R': Float32Array.from(right) } : null;
  }
}

const once = (url: string, map: typeof farMap) => { if (!files.has(url)) files.set(url, read(url, map)); return files.get(url)!; };
/** Reads the files once, however often it is called. */
export async function loadGear(fine = false): Promise<Gear> { const g = await (fine ? once(nearBin, nearMap) : once(farBin, farMap)); return new Gear(g, g); }
