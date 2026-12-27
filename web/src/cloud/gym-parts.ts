import * as THREE from 'three';

/** What a thing in the gym is made of. The surface shader reads the number. */
export const KIND = { concrete: 0, paint: 1, steel: 2, rubber: 3, tube: 4, window: 5, panel: 6 } as const;
type Look = [kind: number, color: string, rough: number, metal: number];

const CONCRETE: Look = [KIND.concrete, '#6f6b66', 0.86, 0], CEILING: Look = [KIND.concrete, '#33312f', 0.95, 0];
const PAINT: Look = [KIND.paint, '#1d1e20', 0.5, 0.35], BEAM: Look = [KIND.paint, '#2a2a2c', 0.7, 0.2], HOLE: Look = [KIND.rubber, '#040404', 1, 0];
const STEEL: Look = [KIND.steel, '#9d9a94', 0.34, 1], IRON: Look = [KIND.steel, '#4a4845', 0.52, 0.9], RUBBER: Look = [KIND.rubber, '#1b1b1c', 0.78, 0];
/** The only two colours in the room, both dull: old leather and sand. */
const LEATHER: Look = [KIND.rubber, '#4b3424', 0.6, 0], SAND: Look = [KIND.rubber, '#7d6d54', 0.85, 0];
const TUBE: Look = [KIND.tube, '#ffffff', 1, 0], WINDOW: Look = [KIND.window, '#ffffff', 1, 0], PANEL: Look = [KIND.panel, '#ffffff', 1, 0];

/** Mario's room is one mesh. Each thing in it is known by its middle and its size, in metres, in his own directions. */
export function lookOf(c: THREE.Vector3, s: THREE.Vector3): Look {
  const near = (a: number, b: number, by = 0.012) => Math.abs(a - b) < by, side = Math.abs(c.x);
  if (s.x > 14) return c.y > 5 ? (s.y > 0.3 ? BEAM : CEILING) : CONCRETE;
  if (s.z > 13) return BEAM; // pipes under the ceiling
  if (side > 7.2) return s.y > 3 ? CONCRETE : near(s.x, 0.05) ? WINDOW : BEAM;
  if (near(s.x, 1.782)) return CONCRETE;
  if (near(s.y, 4, 0.02)) return TUBE;
  if (near(s.z, 3.3, 0.02)) return PANEL;
  if (s.y > 1.6 && s.x < 0.12 && s.z < 0.08 && c.y > 2.4) return BEAM; // behind the tubes, and the wires
  if (c.x < -5.4) return c.y > 0.6 ? [KIND.rubber, '#2c2a28', 0.7, 0] : [KIND.rubber, '#201f1f', 0.75, 0]; // jump boxes
  if (c.x > 5.5) return c.x > 6.1 ? LEATHER : RUBBER; // balls
  const round = near(s.x, s.y, 0.02) || near(s.y, s.z, 0.004);
  if (c.z < -4.9) return s.z < 0.05 ? STEEL : c.x > 0.92 ? SAND : RUBBER; // plates against the wall
  if (near(c.z, -3.45)) return s.y > 0.125 && s.z > 0.12 ? RUBBER : IRON; // kettlebells: body, then handle
  if (c.x > 2) return near(s.x, 0.03) ? STEEL : near(s.z, 0.09) ? RUBBER : PAINT; // dumbbells and their rack
  if (s.x < 0.03 && s.z < 0.01) return HOLE;
  if (near(c.y, 1.42) && near(c.z, -2.45)) return s.y > 0.4 ? RUBBER : s.y > 0.3 ? SAND : STEEL; // the bar and its plates
  if (near(s.y, 0.032, 0.003) || near(s.x, 0.05) && near(s.y, 0.05) && s.z > 1) return STEEL; // pull-up bar, safety bars
  if (near(s.x, 1.25)) return LEATHER; // the seat of the bench
  return round && s.y < 0.03 ? STEEL : PAINT;
}

/** Finds the separate things in the room and writes on every corner what it is made of. */
export function sortParts(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = g.getAttribute('position'), index = g.index!, n = p.count, first = new Map<string, number>(), up = new Int32Array(n);
  const top = (i: number) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(p.getX(i) * 2000)},${Math.round(p.getY(i) * 2000)},${Math.round(p.getZ(i) * 2000)}`, f = first.get(k);
    if (f === undefined) first.set(k, i);
    up[i] = f ?? i;
  }
  for (let i = 0; i < index.count; i += 3) { const a = top(index.getX(i)); up[top(index.getX(i + 1))] = a; up[top(index.getX(i + 2))] = a; }
  const boxes = new Map<number, THREE.Box3>(), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) { const t = top(i); let b = boxes.get(t); if (!b) boxes.set(t, b = new THREE.Box3()); b.expandByPoint(v.fromBufferAttribute(p, i)); }
  const looks = new Map([...boxes].map(([k, b]) => [k, lookOf(b.getCenter(new THREE.Vector3()), b.getSize(new THREE.Vector3()))]));
  // Some walls of the big box face outward, so from inside one looked through them. Turn those round.
  const out = g.getAttribute('normal'), mid = new THREE.Vector3(0, 2.7, 1.5), at = [0, 1, 2].map(() => new THREE.Vector3());
  const shell = (i: number) => boxes.get(top(i))!.getSize(v).x > 14;
  if (out) for (let i = 0; i < n; i++) if (shell(i) && at[0].fromBufferAttribute(out, i).dot(at[1].fromBufferAttribute(p, i).sub(mid)) > 0) out.setXYZ(i, -out.getX(i), -out.getY(i), -out.getZ(i));
  for (let i = 0; i < index.count; i += 3) if (shell(index.getX(i))) {
    const [a, b, c] = at.map((q, k) => q.fromBufferAttribute(p, index.getX(i + k))), way = v.subVectors(mid, a);
    if (b.sub(a).cross(c.sub(a)).dot(way) < 0) { const k = index.getX(i + 1); index.setX(i + 1, index.getX(i + 2)); index.setX(i + 2, k); }
  }
  // The slabs of the side walls: up to the windows, and a 6 mm joint in place of 2 cm, through which one saw black.
  for (let i = 0; i < n; i++) { const b = boxes.get(top(i))!; b.getSize(v); if (v.y > 3 && v.x < 0.3 && v.z > 1.8 && b.max.y < 3.3) p.setXYZ(i, p.getX(i), p.getY(i) > 3 ? 3.34 : p.getY(i), p.getZ(i) + 0.007 * Math.sign(p.getZ(i) - (b.min.z + b.max.z) / 2)); }
  const paint = new Float32Array(n * 3), feel = new Float32Array(n * 3), c = new THREE.Color();
  for (let i = 0; i < n; i++) { const [kind, color, rough, metal] = looks.get(top(i))!; c.set(color).toArray(paint, i * 3); feel.set([kind, rough, metal], i * 3); }
  g.setAttribute('paint', new THREE.BufferAttribute(paint, 3)); g.setAttribute('feel', new THREE.BufferAttribute(feel, 3));
  return g;
}
