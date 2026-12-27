import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TURN } from './hall-sky';
import type { World } from './world-now';

/** The equipment of each sport, built in code. Every sport is one or two drawings: a still part, and one that moves. */
type Part = THREE.BufferGeometry;
const paint = (g: Part, color: string): Part => { const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g.index ? g.toNonIndexed() : g; };
const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
/** A round bar from one point to another. */
const bar = (a: [number, number, number], b: [number, number, number], r: number, color: string, r2 = r) => { const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b), d = q.clone().sub(p), g = new THREE.CylinderGeometry(r2, r, d.length(), 20); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize())); const m = p.add(q).multiplyScalar(0.5); return paint(g.translate(m.x, m.y, m.z), color); };
const ball = (r: number, x: number, y: number, z: number, color: string, sy = 1) => paint(new THREE.SphereGeometry(r, 32, 20).scale(1, sy, 1).translate(x, y, z), color);
const ring = (r: number, t: number, x: number, y: number, z: number, color: string, turn: 'x' | 'y' | 'z' = 'z', arc = Math.PI * 2) => { const g = new THREE.TorusGeometry(r, t, 14, 40, arc); if (turn === 'x') g.rotateY(Math.PI / 2); if (turn === 'y') g.rotateX(Math.PI / 2); return paint(g.translate(x, y, z), color); };
/** Puts parts somewhere else, turned about their own middle. */
const put = (parts: Part[], x: number, z: number, turn = 0, y = 0) => parts.map((g) => g.rotateY(turn).translate(x, y, z));
/** A place in the hall: to the right, and toward the camera. */
const spot = (right: number, near: number): [number, number] => [right * Math.cos(TURN) + near * Math.sin(TURN), near * Math.cos(TURN) - right * Math.sin(TURN)];

const WHITE = '#f4f3f0', DARK = '#17181a', GREY = '#b9bbbf';
const hurdle = (c: string) => { const w = 0.55, h = 0.84; return [bar([-w, 0.02, 0], [-w, h, 0], 0.018, WHITE), bar([w, 0.02, 0], [w, h, 0], 0.018, WHITE), bar([-w, 0.02, -0.02], [-w, 0.02, 0.62], 0.02, DARK), bar([w, 0.02, -0.02], [w, 0.02, 0.62], 0.02, DARK), box(1.2, 0.09, 0.025, 0, h, 0, WHITE), box(0.24, 0.092, 0.027, -0.48, h, 0, c), box(0.24, 0.092, 0.027, 0.48, h, 0, c), box(0.24, 0.092, 0.027, 0, h, 0, c)]; };
const plate = (r: number, x: number, c: string) => [paint(new THREE.CylinderGeometry(r, r, 0.055, 44).rotateZ(Math.PI / 2).translate(x, 0, 0), c), paint(new THREE.CylinderGeometry(r * 0.42, r * 0.42, 0.062, 32).rotateZ(Math.PI / 2).translate(x, 0, 0), WHITE), paint(new THREE.CylinderGeometry(r * 0.13, r * 0.13, 0.07, 24).rotateZ(Math.PI / 2).translate(x, 0, 0), GREY)];
const barbell = (y: number, cs: string[]) => [bar([-1.05, y, 0], [1.05, y, 0], 0.014, GREY), ...cs.flatMap((c, i) => [-1, 1].flatMap((s) => plate(0.225 - i * 0.035, s * (0.7 + i * 0.066), c))).map((g) => g.translate(0, y, 0))];
const kettle = (k: number, c: string) => [ball(0.13 * k, 0, 0.125 * k, 0, c, 0.95), ring(0.085 * k, 0.017 * k, 0, 0.27 * k, 0, c)];

const still: Record<World, () => Part[]> = {
  jump: () => [
    ...put(hurdle('#ff5a1f'), ...spot(-0.75, -1.9), 1.05), ...put(hurdle('#ff5a1f'), ...spot(-1.05, -2.75), 1.05), ...put(hurdle('#ff5a1f'), ...spot(-1.35, -3.6), 1.05),
    // The high jump: a mat, two posts and a bar.
    ...put([box(2.1, 0.42, 1.3, 0, 0.21, 0, '#ff6a2c'), box(2.12, 0.05, 1.32, 0, 0.42, 0, WHITE), bar([-1.25, 0, 0.8], [-1.25, 1.75, 0.8], 0.022, WHITE), bar([1.25, 0, 0.8], [1.25, 1.75, 0.8], 0.022, WHITE), box(0.3, 0.02, 0.3, -1.25, 0.01, 0.8, DARK), box(0.3, 0.02, 0.3, 1.25, 0.01, 0.8, DARK), bar([-1.25, 1.42, 0.8], [1.25, 1.42, 0.8], 0.014, '#ff5a1f')], ...spot(2.7, -2.6), TURN - 0.18),
  ],
  pickleball: () => {
    const x = 2.184, from = -3.05, to = 0.55, wide = to - from, mid = (from + to) / 2, net: Part[] = [bar([x, 0, from], [x, 0.93, from], 0.03, DARK), bar([x, 0, to], [x, 0.93, to], 0.03, DARK), box(0.02, 0.055, wide, x, 0.875, mid, WHITE)];
    for (let i = 1; i < 36; i++) net.push(box(0.004, 0.76, 0.004, x, 0.47, from + (i / 36) * wide, '#3b3f46')); for (let i = 0; i < 8; i++) net.push(box(0.004, 0.004, wide, x, 0.1 + i * 0.1, mid, '#3b3f46'));
    // A basket of balls, and some that got away.
    const balls = Array.from({ length: 16 }, (_, i) => { const a = i * 2.4, r = 0.045 * Math.sqrt(i); return ball(0.037, Math.cos(a) * r, 0.5 + 0.03 * ((i * 7) % 3) - r * 0.2, Math.sin(a) * r, '#f7d417'); });
    const basket = [ring(0.2, 0.012, 0, 0.5, 0, WHITE, 'y'), ring(0.17, 0.009, 0, 0.3, 0, WHITE, 'y'), ...Array.from({ length: 14 }, (_, i) => { const a = (i / 14) * 6.283; return bar([Math.cos(a) * 0.15, 0.26, Math.sin(a) * 0.15], [Math.cos(a) * 0.2, 0.5, Math.sin(a) * 0.2], 0.005, WHITE); }), ...[0, 2.1, 4.2].map((a) => bar([Math.cos(a) * 0.24, 0, Math.sin(a) * 0.24], [Math.cos(a) * 0.17, 0.32, Math.sin(a) * 0.17], 0.011, DARK))];
    return [...net, ...put([...basket, ...balls], ...spot(-1.5, -1.7)), ...([[-1.1, -1.1], [-1.35, -0.6], [-0.9, -2.2], [1.1, -2.6], [0.5, -1.9]] as const).map(([r, n]) => { const [px, pz] = spot(r, n); return ball(0.037, px, 0.037, pz, '#f7d417'); })];
  },
  boxing: () => {
    // The corner of a ring: posts, pads and ropes.
    const p = (r: number, n: number): [number, number] => spot(r, n), a = p(-1.95, -2.7), b = p(3.4, -3.1), rope = [0.5, 0.85, 1.2];
    const stool = [paint(new THREE.CylinderGeometry(0.17, 0.17, 0.05, 32).translate(0, 0.45, 0), '#f0324e'), ...[0, 1.57, 3.14, 4.71].map((t) => bar([Math.cos(t) * 0.2, 0, Math.sin(t) * 0.2], [Math.cos(t) * 0.11, 0.43, Math.sin(t) * 0.11], 0.012, DARK))];
    return [...[a, b].flatMap(([x, z]) => [bar([x, 0, z], [x, 1.42, z], 0.045, WHITE), box(0.17, 0.95, 0.17, x, 0.85, z, '#f0324e')]), ...rope.map((y, i) => bar([a[0], y, a[1]], [b[0], y, b[1]], 0.019, ['#f0324e', WHITE, '#f0324e'][i])), ...put(stool, ...spot(-1.3, -1.9))];
  },
  pushups: () => [
    // Low bars, bells, and a stack of mats.
    ...put([-0.28, 0.28].flatMap((x) => [bar([x, 0.36, -0.4], [x, 0.36, 0.4], 0.022, WHITE), bar([x, 0, -0.3], [x, 0.36, -0.3], 0.018, WHITE), bar([x, 0, 0.3], [x, 0.36, 0.3], 0.018, WHITE), bar([x, 0.36, -0.22], [x, 0.36, 0.22], 0.028, '#7a5cf5')]), ...spot(1.15, -2.1), 0.5),
    ...put(kettle(1.25, '#7a5cf5'), ...spot(-0.9, -2.1), 0.4), ...put(kettle(1, DARK), ...spot(-0.52, -2.3), 0.9), ...put(kettle(0.8, '#ff9dbd'), ...spot(-0.2, -2.15), 0.2),
    ...put([0, 1, 2, 3].map((i) => box(1.5, 0.09, 0.8, 0.03 * (i % 2), 0.05 + i * 0.095, 0.02 * i, ['#7a5cf5', WHITE, '#a48bff', WHITE][i])), ...spot(3.1, -3.1), TURN - 0.15),
  ],
  squats: () => [
    // A rack with a loaded bar, and plates beside it.
    ...put([...[-0.58, 0.58].flatMap((x) => [box(0.075, 2.2, 0.075, x, 1.1, -0.3, WHITE), box(0.075, 2.2, 0.075, x, 1.1, 0.55, WHITE), box(0.075, 0.075, 0.9, x, 2.2, 0.12, WHITE), box(0.075, 0.075, 1, x, 0.04, 0.12, WHITE), box(0.05, 0.05, 0.14, x, 1.36, 0.66, DARK)]), box(1.24, 0.075, 0.075, 0, 2.2, -0.3, '#27a866'), ...barbell(1.42, ['#27a866', '#ffd23a', WHITE]).map((g) => g.translate(0, 0, 0.67))], ...spot(1.2, -2.9), TURN - 0.12),
    ...put([...plate(0.225, 0, '#27a866'), ...plate(0.225, 0.07, '#ffd23a'), ...plate(0.225, 0.14, '#27a866')].map((g) => g.translate(0, 0.225, 0)), ...spot(-1.45, -2.4), TURN - 0.9),
    ...put(kettle(1.2, '#27a866'), ...spot(-1.15, -1.9), 0.4), ...put(kettle(0.95, DARK), ...spot(-0.85, -2.3), 1),
  ],
};
/** The heavy bag, round the point it hangs from. */
const bag = () => [bar([0, 0, 0], [0, -1.55, 0], 0.008, GREY), ...[0, 1.57, 3.14, 4.71].map((a) => bar([0, -1.5, 0], [Math.cos(a) * 0.15, -1.86, Math.sin(a) * 0.15], 0.006, GREY)), paint(new THREE.CapsuleGeometry(0.175, 0.85, 10, 40).translate(0, -2.42, 0), '#1b1c20'), paint(new THREE.CylinderGeometry(0.178, 0.178, 0.09, 40).translate(0, -2.0, 0), '#f0324e'), paint(new THREE.CylinderGeometry(0.178, 0.178, 0.05, 40).translate(0, -2.82, 0), '#f0324e')];

export function things() {
  const group = new THREE.Group(), made = new Map<World, THREE.Group>(), material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0 });
  const mesh = (parts: Part[]) => { const m = new THREE.Mesh(mergeGeometries(parts.map((g) => { g.deleteAttribute('uv'); return g; })), material); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; return m; };
  let on: World | null = null, up = 0, hang: THREE.Mesh | null = null;
  const of = (w: World) => { let g = made.get(w); if (!g) { g = new THREE.Group(); g.add(mesh(still[w]())); if (w === 'boxing') { hang = mesh(bag()); hang.position.set(1.02, 3.75, -0.12); g.add(hang); } made.set(w, g); group.add(g); } return g; };
  /** They come up out of the floor when a sport is chosen. */
  const show = (w: World, seen: boolean, dt: number, t: number, still1: boolean) => {
    group.visible = seen; if (!seen) return;
    if (w !== on) { on = w; up = 0; of(w); for (const [k, g] of made) g.visible = k === w; }
    up = still1 ? 1 : Math.min(1, up + dt / 0.75); const k = 1 - (1 - up) ** 3, g = made.get(w)!; g.scale.y = Math.max(0.001, k + 0.07 * Math.sin(up * Math.PI) * up); g.position.y = 0;
    if (hang) hang.rotation.z = still1 ? 0 : 0.035 * Math.sin(t * 1.9) + 0.02 * Math.sin(t * 3.1), hang.rotation.x = still1 ? 0 : 0.02 * Math.sin(t * 1.4 + 1);
  };
  return { group, show, of };
}
