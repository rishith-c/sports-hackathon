import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { Moves, PEOPLE, Person, type PersonId } from '../src/person';

const file = (name: string) => readFileSync(new URL(`../public/people/${name}`, import.meta.url));
const PARTS: Record<string, [new (b: ArrayBuffer, o: number, n: number) => ArrayLike<number>, number]> = { 5120: [Int8Array, 1], 5126: [Float32Array, 4], 5125: [Uint32Array, 4], 5123: [Uint16Array, 2], 5121: [Uint8Array, 1] };

/** A person with the real skeleton and the real surfaces from their file. Only the pictures are left out, because they need a browser. */
export function build(id: PersonId): { person: Person; skins: THREE.SkinnedMesh[] } {
  const glb = file(`${id}.glb`), length = glb.readUInt32LE(12), about = JSON.parse(glb.subarray(20, 20 + length).toString('utf8'));
  const from = 28 + length, joints = new Set<number>(about.skins[0].joints);
  const read = (i: number, size: number) => {
    const a = about.accessors[i], view = about.bufferViews[a.bufferView], [Kind, bytes] = PARTS[a.componentType];
    const start = glb.byteOffset + from + (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const step = (view.byteStride ?? size * bytes) / bytes, all = new Kind(glb.buffer.slice(start, start + a.count * step * bytes) as ArrayBuffer, 0, a.count * step);
    if (step === size && !a.normalized) return new THREE.BufferAttribute(all as Float32Array, size);
    const top = a.normalized ? (a.componentType === 5120 ? 127 : 2 ** (bytes * 8) - 1) : 1;
    return new THREE.BufferAttribute(Float32Array.from({ length: a.count * size }, (_, k) => all[Math.floor(k / size) * step + (k % size)] / top), size);
  };
  const skins: THREE.SkinnedMesh[] = [];
  const nodes: THREE.Object3D[] = about.nodes.map((n: { name: string; mesh?: number; translation?: number[]; rotation?: number[]; scale?: number[] }, i: number) => {
    let o: THREE.Object3D;
    if (n.mesh !== undefined) {
      // Like three.js itself: one mesh for each material, and a group when there are more.
      const name = THREE.PropertyBinding.sanitizeNodeName(n.name), made = about.meshes[n.mesh].primitives.map(({ attributes: at, indices }: { attributes: Record<string, number>; indices: number }, k: number) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', read(at.POSITION, 3)); g.setAttribute('normal', read(at.NORMAL, 3));
        g.setAttribute('skinIndex', read(at.JOINTS_0, 4)); g.setAttribute('skinWeight', read(at.WEIGHTS_0, 4));
        g.setIndex(read(indices, 1));
        const mesh = new THREE.SkinnedMesh(g, new THREE.MeshStandardMaterial());
        mesh.name = k ? `${name}_${k}` : name;
        skins.push(mesh);
        return mesh;
      });
      o = made.length > 1 ? new THREE.Group().add(...made) : made[0];
    } else o = joints.has(i) ? new THREE.Bone() : new THREE.Object3D();
    o.name = THREE.PropertyBinding.sanitizeNodeName(n.name);
    if (n.translation) o.position.fromArray(n.translation);
    if (n.rotation) o.quaternion.fromArray(n.rotation);
    if (n.scale) o.scale.fromArray(n.scale);
    return o;
  });
  about.nodes.forEach((n: { children?: number[] }, i: number) => n.children?.forEach((c) => nodes[i].add(nodes[c])));
  const scene = new THREE.Group();
  for (const i of about.scenes[0].nodes) scene.add(nodes[i]);
  scene.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(about.skins[0].joints.map((i: number) => nodes[i]));
  for (const s of skins) s.bind(skeleton);
  return { person: new Person(scene), skins };
}

/** The motions that were worked out for this person. */
export function movesOf(id: PersonId): Moves {
  const raw = file(`${id}.moves`);
  return Moves.from(JSON.parse(file('moves.json').toString('utf8')), raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
}
export const ids = Object.keys(PEOPLE) as PersonId[];

export type Group = 'armL' | 'armR' | 'legL' | 'legR' | 'trunk' | 'head';
const groupOf = (bone: string): Group | null => {
  const n = bone.replace(/^mixamorig:?/, ''), side = n.startsWith('Left') ? 'L' : 'R';
  if (/(ForeArm|Hand)/.test(n)) return `arm${side}`;
  if (/(UpLeg|Leg|Foot|Toe)/.test(n)) return `leg${side}`;
  if (/Arm$/.test(n)) return null; // The upper arm always touches the chest at the armpit. It is looked at separately.
  return /Head/.test(n) ? 'head' : 'trunk';
};

interface Cloud { at: Float32Array; out: Float32Array; far: Float32Array }

/** The surfaces of a person as points that move with the skeleton, to see where one part goes into another. */
export class Surfaces {
  private points: { skin: THREE.SkinnedMesh; i: number; group: Group; far: number }[] = [];
  constructor(private skins: THREE.SkinnedMesh[], every = 3) {
    const bones = skins[0].skeleton.bones, rest = bones.map((b) => b.getWorldPosition(new THREE.Vector3()));
    for (const skin of skins) {
      if (/eyes|eyebrows|eyelashes|hair/.test(skin.name)) continue; // Hair is soft.
      const { position: p, skinIndex: si, skinWeight: sw } = skin.geometry.attributes, v = new THREE.Vector3();
      for (let i = 0; i < p.count; i += every) {
        let best = 0;
        for (let k = 1; k < 4; k++) if (sw.getComponent(i, k) > sw.getComponent(i, best)) best = k;
        const bone = si.getComponent(i, best), group = groupOf(bones[bone].name);
        // `far` is how far a point is from the hip or shoulder. Shins, feet, forearms and hands count as far away.
        if (group) this.points.push({ skin, i, group, far: /UpLeg/.test(bones[bone].name) ? v.fromBufferAttribute(p, i).applyMatrix4(skin.matrixWorld).distanceTo(rest[bone]) : 1 });
      }
    }
  }

  now(): Record<Group, Cloud> {
    const m = new THREE.Matrix4(), out = new THREE.Matrix4(), v = new THREE.Vector3(), n = new THREE.Vector3(), w = new THREE.Vector3(), s = this.skins[0].skeleton;
    const mats = s.bones.map((b, i) => new THREE.Matrix4().multiplyMatrices(b.matrixWorld, s.boneInverses[i]));
    const lists = { armL: [], armR: [], legL: [], legR: [], trunk: [], head: [] } as Record<Group, number[][]>;
    for (const p of this.points) {
      const { position, normal, skinIndex: si, skinWeight: sw } = p.skin.geometry.attributes;
      m.elements.fill(0);
      for (let k = 0; k < 4; k++) { const g = sw.getComponent(p.i, k), e = mats[si.getComponent(p.i, k)].elements; for (let j = 0; j < 16; j++) m.elements[j] += e[j] * g; }
      out.multiplyMatrices(m, p.skin.bindMatrix);
      v.fromBufferAttribute(position, p.i).applyMatrix4(out);
      n.fromBufferAttribute(normal, p.i).add(w.fromBufferAttribute(position, p.i)).applyMatrix4(out).sub(v).normalize();
      lists[p.group].push([v.x, v.y, v.z, n.x, n.y, n.z, p.far]);
    }
    const pack = (l: number[][]): Cloud => ({ at: Float32Array.from(l.flatMap((p) => p.slice(0, 3))), out: Float32Array.from(l.flatMap((p) => p.slice(3, 6))), far: Float32Array.from(l.map((p) => p[6])) });
    return Object.fromEntries(Object.entries(lists).map(([k, l]) => [k, pack(l)])) as Record<Group, Cloud>;
  }
}

/** How deep the deepest point of `a` is inside `b`, in metres. A point is inside when it is behind the closest surface. */
export function depth(a: Cloud, b: Cloud, skip = 0): number {
  const CELL = 0.07, key = (x: number, y: number, z: number) => (x + 512) * 1048576 + (y + 512) * 1024 + z + 512, grid = new Map<number, number[]>();
  const c = (v: number) => Math.floor(v / CELL);
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < b.at.length; i += 3) {
    const k = key(c(b.at[i]), c(b.at[i + 1]), c(b.at[i + 2])), g = grid.get(k);
    if (g) g.push(i); else grid.set(k, [i]);
    lo = lo.map((v, j) => Math.min(v, b.at[i + j])); hi = hi.map((v, j) => Math.max(v, b.at[i + j]));
  }
  const inside: number[] = [];
  for (let i = 0; i < a.at.length; i += 3) {
    if (a.far[i / 3] < skip) continue;
    const x = a.at[i], y = a.at[i + 1], z = a.at[i + 2];
    if (x < lo[0] || y < lo[1] || z < lo[2] || x > hi[0] || y > hi[1] || z > hi[2]) continue;
    let near = CELL * CELL, at = -1;
    for (let dx = -1; dx < 2; dx++) for (let dy = -1; dy < 2; dy++) for (let dz = -1; dz < 2; dz++) for (const j of grid.get(key(c(x) + dx, c(y) + dy, c(z) + dz)) ?? []) {
      const d = (b.at[j] - x) ** 2 + (b.at[j + 1] - y) ** 2 + (b.at[j + 2] - z) ** 2;
      if (d < near) { near = d; at = j; }
    }
    if (at < 0) continue;
    // Along the open edge of a shoe or a sleeve, the outside and the lining are at the same spot. Then the side that faces this point counts.
    const edge = (Math.sqrt(near) + 0.001) ** 2;
    let faces = false;
    for (let dx = -1; dx < 2; dx++) for (let dy = -1; dy < 2; dy++) for (let dz = -1; dz < 2; dz++) for (const j of grid.get(key(c(x) + dx, c(y) + dy, c(z) + dz)) ?? []) {
      const u = x - b.at[j], v = y - b.at[j + 1], w = z - b.at[j + 2];
      if (u * u + v * v + w * w <= edge && u * b.out[j] + v * b.out[j + 1] + w * b.out[j + 2] > 0) faces = true;
    }
    if (faces) continue;
    const behind = (b.at[at] - x) * b.out[at] + (b.at[at + 1] - y) * b.out[at + 1] + (b.at[at + 2] - z) * b.out[at + 2];
    // Nearly straight behind the surface. Sideways points belong to an open edge, such as a sleeve.
    if (behind > 0.6 * Math.sqrt(near)) inside.push(behind);
  }
  inside.sort((p, q) => q - p);
  return inside[2] ?? 0; // Ignore up to two stray points.
}
