import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { blend, MOODS, type Light } from '../src/cloud/gym';
import { HEIGHT } from '../src/cloud/gym-light';
import { KIND, lookOf, sortParts } from '../src/cloud/gym-parts';
import { unpack } from '../src/cloud/gym-room';

/** The room of Mario's file, read without a browser. */
function room() {
  const b = readFileSync(new URL('../src/cloud/assets/gym-source.glb', import.meta.url)), n = b.readUInt32LE(12), j = JSON.parse(b.toString('utf8', 20, 20 + n)), bin = b.subarray(28 + n);
  const p = j.meshes.find((m: any) => j.materials[m.primitives[0].material].name === 'room').primitives[0];
  const read = (i: number, size: number) => { const a = j.accessors[i], v = j.bufferViews[a.bufferView], at = (v.byteOffset ?? 0) + (a.byteOffset ?? 0), raw = new Uint8Array(bin.subarray(at, at + a.count * size * (a.componentType === 5123 ? 2 : 4))).buffer; return a.componentType === 5126 ? new Float32Array(raw) : a.componentType === 5123 ? new Uint16Array(raw) : new Uint32Array(raw); };
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(read(p.attributes.POSITION, 3), 3)); g.setIndex(new THREE.BufferAttribute(read(p.indices, 1), 1));
  return g;
}

describe('the gym', () => {
  it('finds the lamps, the windows and the things in the room', () => {
    const g = sortParts(room()), feel = g.getAttribute('feel'), paint = g.getAttribute('paint'), count = new Map<number, number>();
    for (let i = 0; i < feel.count; i++) count.set(feel.getX(i), (count.get(feel.getX(i)) ?? 0) + 1);
    expect(count.get(KIND.tube)).toBe(4 * 24); expect(count.get(KIND.window)).toBe(14 * 24); expect(count.get(KIND.panel)).toBe(2 * 24);
    // No toy colours: the red, blue and yellow of before were at 0.4 and more.
    for (let i = 0; i < paint.count; i++) { const c = [paint.getX(i), paint.getY(i), paint.getZ(i)]; expect(Math.max(...c) - Math.min(...c)).toBeLessThan(0.13); }
  });
  it('has a saved room that is still the room in gym-source.glb', async () => {
    // Fails after a change to gym-source.glb or gym-parts.ts: run node scripts/gym.mjs again.
    const g = sortParts(room()), saved = await unpack(new Uint8Array(readFileSync(new URL('../src/cloud/assets/gym-room.bin', import.meta.url))));
    expect(saved.index!.count).toBe(g.index!.count); let worst = 0;
    for (const [name, up] of [['position', HEIGHT], ['paint', 0], ['feel', 0]] as const) {
      const a = g.getAttribute(name), b = saved.getAttribute(name); expect(b.count).toBe(a.count);
      for (let i = 0; i < a.count; i++) worst = Math.max(worst, Math.abs(a.getX(i) - b.getX(i)), Math.abs(a.getY(i) + up - b.getY(i)), Math.abs(a.getZ(i) - b.getZ(i)));
    }
    expect(worst).toBeLessThan(0.0005);
  });
  it('knows a ball from a wall', () => {
    expect(lookOf(new THREE.Vector3(5.75, 0.15, -2.9), new THREE.Vector3(0.36, 0.36, 0.36))[0]).toBe(KIND.rubber);
    expect(lookOf(new THREE.Vector3(-7.3, 1.58, 1.35), new THREE.Vector3(0.2, 3.23, 1.88))[0]).toBe(KIND.concrete);
  });
  it('goes from one mood to another without a jump', () => {
    const a = MOODS.home, b = MOODS.win; let was = blend(a, b, 0);
    expect(was).toEqual(a); expect(blend(a, b, 1)).toEqual(b); expect(blend(a, b, 7)).toEqual(b);
    for (let u = 0.01; u <= 1; u += 0.01) { const x = blend(a, b, u); for (const k of Object.keys(a) as (keyof Light)[]) expect(Math.abs(x[k] - was[k])).toBeLessThanOrEqual(Math.abs(b[k] - a[k]) * 0.016 + 1e-9); was = x; }
  });
});
