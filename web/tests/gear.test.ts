import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { HEADS, readAvatar, SHOES } from '../src/cloud/avatar';
import far from '../src/cloud/assets/gear-far.json';
import near from '../src/cloud/assets/gear.json';
import { type Gear, loadGear } from '../src/cloud/gear';

const heads = Object.keys(HEADS).filter((k) => k !== 'none'), shoes = Object.keys(SHOES).filter((k) => k !== 'slip');
const file = (name: string) => { const b = readFileSync(new URL(`../src/cloud/assets/${name}.bin`, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };

describe.each([['gear', near], ['gear-far', far]] as const)('%s', (name, map) => {
  const bin = file(name), count = (c: string) => map.parts.filter((p) => p.choice === c).reduce((n, p) => n + p.triangles, 0);
  const points = (p: (typeof map.parts)[number]) => { const a = new Int16Array(bin, p.pos, p.vertices * 4); return (i: number) => [a[i * 4], a[i * 4 + 1], a[i * 4 + 2]].map((v) => (v / 32767) * map.box); };

  it('has a piece for every choice, and stays light', () => {
    const k = name === 'gear' ? 1 : 0.45;
    for (const c of heads) { expect(count(c), c).toBeGreaterThan(500); expect(count(c), c).toBeLessThan(11500 * k); }
    for (const c of shoes) { expect(count(c), c).toBeGreaterThan(500); expect(count(c), c).toBeLessThan(17000 * k); }
  });

  it('is closed everywhere, with its outside facing out', () => {
    for (const p of map.parts) {
      const t = new Uint32Array(bin, p.tri, p.triangles * 3), edges = new Map<number, number>(), at = points(p); let volume = 0;
      for (let i = 0; i < t.length; i += 3) {
        for (let k = 0; k < 3; k++) { const a = t[i + k], b = t[i + ((k + 1) % 3)], key = Math.min(a, b) * p.vertices + Math.max(a, b); edges.set(key, (edges.get(key) ?? 0) + 1); }
        const [a, b, c] = [at(t[i]), at(t[i + 1]), at(t[i + 2])];
        volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
      }
      expect([...edges.values()].filter((n) => n % 2).length, `${p.choice} ${p.look}`).toBe(0);
      expect(volume, `${p.choice} ${p.look}`).toBeGreaterThan(0);
    }
  });

  it('stands on the floor, and hangs on the right bones', () => {
    for (const c of shoes) {
      const low = [Infinity, Infinity];
      for (const p of map.parts.filter((q) => q.choice === c)) { const at = points(p); for (let i = 0; i < p.vertices; i++) { const [x, y] = at(i); low[x > 0 ? 0 : 1] = Math.min(low[x > 0 ? 0 : 1], y); } }
      for (const y of low) expect(Math.abs(y), c).toBeLessThan(0.0003);
    }
    for (const p of map.parts) {
      const at = points(p), idx = new Uint8Array(bin, p.idx, p.vertices * 4), wgt = new Uint8Array(bin, p.wgt, p.vertices * 4), ok = new Set<string>();
      for (let i = 0; i < p.vertices; i++) {
        let sum = 0;
        for (let k = 0; k < 4; k++) { const w = wgt[i * 4 + k]; sum += w; if (w) ok.add(map.bones[idx[i * 4 + k]] + (shoes.includes(p.choice) ? (at(i)[0] > 0 ? ' L' : ' R') : '')); }
        if (sum !== 255) expect(sum).toBe(255);
      }
      const may = shoes.includes(p.choice) ? ['foot.L L', 'shin.L L', 'foot.R R', 'shin.R R'] : ['head'];
      expect([...ok].filter((b) => !may.includes(b)), `${p.choice} ${p.look}`).toEqual([]);
    }
  });
});

describe('putting it on', () => {
  let gear: Gear, meshes: THREE.SkinnedMesh[];
  beforeAll(async () => {
    vi.stubGlobal('fetch', async (url: string) => ({ arrayBuffer: async () => file(url.includes('gear-far') ? 'gear-far' : 'gear') }));
    gear = await loadGear(); meshes = gear.meshes(new THREE.Skeleton(near.bones.map(() => new THREE.Bone())));
  });
  afterAll(() => { vi.unstubAllGlobals(); });
  const seen = () => new Set(meshes.filter((m) => m.visible).map((m) => m.name));

  it('shows only what the player chose', () => {
    expect(seen().size).toBe(0);
    gear.wear(readAvatar({ head: 'cap', shoes: 'high' })); expect(seen()).toEqual(new Set(['cap', 'high']));
    gear.wear(readAvatar({ head: 'none', shoes: 'runner' })); expect(seen()).toEqual(new Set(['runner']));
    gear.wear(readAvatar({})); expect(seen().size).toBe(0);
  });

  it('knows the soles of the shoe being worn', () => {
    gear.wear(readAvatar({ shoes: 'slip' })); expect(gear.soles()).toBeNull();
    for (const c of shoes) {
      gear.wear(readAvatar({ shoes: c })); const s = gear.soles()!;
      for (const [bone, side] of [['foot.L', 1], ['foot.R', -1]] as const) { expect(s[bone].length).toBeGreaterThan(90); for (let i = 0; i < s[bone].length; i += 3) expect(s[bone][i] * side).toBeGreaterThan(0); }
    }
  });
});
