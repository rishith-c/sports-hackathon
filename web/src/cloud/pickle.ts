import * as THREE from 'three';
import rest from '../game/assets/athlete.json';
import type { Figure } from './figure';
import { finish } from './finish';
import { BALL, HOLD, PICKLEBALL } from './pickle-moves';

/** The paddle and the ball for a pickleball lesson. Open it with import(), so that nobody else has to load it. */
export { PICKLEBALL };

const V3 = THREE.Vector3, RAD = Math.PI / 180, bone = rest.bones.findIndex((b) => b.name === 'hand.R');
// The right hand of the rest pose, as in figure.py: along the fingers, toward the thumb and out of the palm.
const WRIST = new V3(...(rest.bones[bone].from as [number, number, number])), FINGERS = new V3(...(rest.bones[bone].to as [number, number, number])).sub(WRIST).normalize();
const PALM = new V3(0.893, -0.438, -0.102).addScaledVector(FINGERS, -new V3(0.893, -0.438, -0.102).dot(FINGERS)).normalize(), THUMB = new V3().crossVectors(FINGERS, PALM);
const HAND = new THREE.Matrix4().makeBasis(FINGERS, THUMB, PALM).setPosition(WRIST);
/** From the paddle, x along it from the end of the grip, y across and z out of its face, to the hand. */
const turn = new THREE.Matrix4().makeBasis(new V3(Math.sin(HOLD.tilt * RAD), Math.cos(HOLD.tilt * RAD), 0), new V3(-Math.cos(HOLD.tilt * RAD), Math.sin(HOLD.tilt * RAD), 0), new V3(0, 0, 1));
const HELD = HAND.clone().multiply(new THREE.Matrix4().makeTranslation(HOLD.along, 0, HOLD.off)).multiply(turn).multiply(new THREE.Matrix4().makeTranslation(-HOLD.butt, 0, 0));

type P3 = [number, number, number];
/** A skin over rows of points. `round` joins each row's end to its start. */
function skin(rows: P3[][], round: boolean, cap?: 'last') {
  const n = rows[0].length, index: number[] = [], at = rows.flat(2);
  for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j < (round ? n : n - 1); j++) { const a = i * n + j, b = i * n + ((j + 1) % n); index.push(a, a + n, b, b, a + n, b + n); }
  if (cap) { // its own points, so the edge stays sharp
    const ring = rows[rows.length - 1], first = at.length / 3, mid = ring.reduce((s, p) => [s[0] + p[0] / n, s[1] + p[1] / n, s[2] + p[2] / n] as P3, [0, 0, 0] as P3);
    at.push(...ring.flat(), ...mid); for (let j = 0; j < n; j++) index.push(first + j, first + n, first + ((j + 1) % n));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setIndex(index); g.computeVertexNormals();
  // Where the strip of the grip is cut off flat, a point has no triangle to take its direction from.
  const N = g.getAttribute('normal'); for (let i = 0; i < N.count; i++) if (Math.hypot(N.getX(i), N.getY(i), N.getZ(i)) < 0.5) { const y = at[i * 3 + 1], z = at[i * 3 + 2], l = Math.hypot(y, z) || 1; N.setXYZ(i, 0, y / l, z / l); }
  return g;
}

const WIDE = 0.0965, LONG = 0.13;
/** The outline of the face and the neck that runs into the grip, as points and the way out at each. */
function outline(n: number) {
  const inside = (x: number, y: number) => {
    const face = (((Math.abs(y) / WIDE) ** 2.5 + (Math.abs(x) / LONG) ** 2.5) ** 0.4 - 1) * WIDE, neck = Math.max(Math.abs(y) - 0.0175 - 0.25 * Math.max(0, x + 0.13), -x - 0.142, x), k = 0.034;
    const h = Math.max(0, Math.min(1, 0.5 + (neck - face) / (2 * k))); return neck + (face - neck) * h - k * h * (1 - h);
  };
  const fine = Array.from({ length: 1440 }, (_, i) => { const a = (i / 1440) * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a); let lo = 0, hi = 0.2; for (let q = 0; q < 30; q++) { const m = (lo + hi) / 2; if (inside(c * m, s * m) < 0) lo = m; else hi = m; } return [c * lo, s * lo]; });
  const step = fine.map((p, i) => Math.hypot(p[0] - fine[(i + 1439) % 1440][0], p[1] - fine[(i + 1439) % 1440][1])), all = step.reduce((a, b) => a + b, 0);
  let i = 0, run = 0;
  return Array.from({ length: n }, (_, k) => {
    while (run < (k / n) * all) run += step[++i];
    const [x, y] = fine[i % 1440], e = 1e-4, dx = inside(x + e, y) - inside(x - e, y), dy = inside(x, y + e) - inside(x, y - e), l = Math.hypot(dx, dy);
    return { x: x + HOLD.face, y, dx: dx / l, dy: dy / l };
  });
}

/** Titanium faces, a thin black guard round the edge, a wrapped black grip, and one orange line. */
export function paddle(): { titanium: THREE.BufferGeometry; black: THREE.BufferGeometry; orange: THREE.BufferGeometry } {
  const edge = outline(64), ring = (out: number, z: number): P3[] => edge.map((p) => [p.x + p.dx * out, p.y + p.dy * out, z]), h = HOLD.thick / 2;
  const mirror = (rows: P3[][]) => rows.map((r) => r.map(([x, y, z]) => [x, -y, -z] as P3)), oval = (x: number, ry: number, rz: number, n = 20): P3[] => Array.from({ length: n }, (_, i) => { const a = (i / n) * 2 * Math.PI; return [x, Math.cos(a) * ry, Math.sin(a) * rz]; });
  const guard = skin([[-0.006, h - 0.0006], [-0.0054, h + 0.0009], [-0.0012, h + 0.0007], [0.0012, h - 0.003], [0.0012, 0.003 - h], [-0.0012, -h - 0.0007], [-0.0054, -h - 0.0009], [-0.006, 0.0006 - h]].reverse().map(([o, z]) => ring(o, z)), true);
  const face = [ring(-0.0056, h)], line = [ring(-0.0105, h - 0.0003), ring(-0.0108, h + 0.0003), ring(-0.0144, h + 0.0003), ring(-0.0147, h - 0.0003)];
  // The grip is one flat strip wound round and round, each turn lying against the last.
  const from = 0.011, to = 0.143, pitch = 0.0265, turns = (to - from) / pitch + 1, steps = Math.round(turns * 20);
  const strip = [[0, -0.0009], [0.09, 0.0002], [0.91, 0.0005], [1, -0.0009]].map(([v, r]) => Array.from({ length: steps + 1 }, (_, i): P3 => { const a = (i / 20) * 2 * Math.PI; return [Math.min(to, Math.max(from, from + pitch * (i / 20 + v - 1))), Math.cos(a) * (0.0162 + r), Math.sin(a) * (0.0149 + r)]; }));
  const throat = [oval(0.1425, 0.0158, 0.0146), oval(0.1425, 0.0172, 0.0158), oval(0.149, 0.0172, 0.0156), oval(0.172, 0.0178, 0.0068)];
  const end = [oval(0.0125, 0.0162, 0.0149), oval(0.0112, 0.0178, 0.0165), oval(0.0035, 0.0184, 0.0171), oval(0, 0.0166, 0.0153)];
  const merge = (list: THREE.BufferGeometry[]) => {
    const at: number[] = [], nor: number[] = [], index: number[] = [];
    for (const g of list) { const k = at.length / 3; at.push(...g.getAttribute('position').array); nor.push(...g.getAttribute('normal').array); index.push(...[...g.index!.array].map((i) => i + k)); }
    const g = new THREE.BufferGeometry(), n = at.length / 3, on = new Uint8Array(n * 4), w = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { on[i * 4] = bone; w[i * 4] = 1; }
    g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('ao', new THREE.Float32BufferAttribute(new Float32Array(n).fill(1), 1));
    g.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(on, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(w, 4)); g.setIndex(index);
    return g.applyMatrix4(HELD);
  };
  const back = (rows: P3[][]) => rows.map((r) => [...r].reverse());
  return { titanium: merge([skin(face, true, 'last'), skin(mirror(face), true, 'last')]), black: merge([guard, skin(strip, false), skin(throat, true), skin(back(end), true, 'last')]), orange: merge([skin(line, true), skin(mirror(line), true)]) };
}

// Each digit in the open hand of figure.py: where it starts, its three bones, its thickness, how it already bends and spreads. Then how
// much further each joint bends to close on the grip, in degrees, and how far the thumb first moves toward the fingers.
const DIGITS: [number, number, number[], number, number[], number, number[], number][] = [
  [0.093, 0.029, [0.04, 0.026, 0.019], 0.0086, [0.1, 0.16, 0.12], 0.05, [19, 75, 33], 0], [0.096, 0.0098, [0.044, 0.029, 0.02], 0.009, [0.12, 0.18, 0.13], 0, [45, 88, 10], 0],
  [0.094, -0.0094, [0.041, 0.027, 0.019], 0.0086, [0.14, 0.2, 0.14], -0.03, [70, 65, 26], 0], [0.088, -0.028, [0.032, 0.021, 0.017], 0.0077, [0.17, 0.22, 0.15], -0.08, [82, 14, 56], 0],
  [0.034, 0.034, [0.036, 0.03, 0.024], 0.0108, [0.18, 0.06, 0.04], 0.75, [22, 0, 8], -12],
];
/** The bones of a digit in the open hand, and what closing the hand does to each. */
const CHAINS = DIGITS.map(([f, s, long, r, bent, spread, close, side]) => {
  const at = new V3(f, s, 0), move = new THREE.Matrix4(); let angle = 0;
  return { r, bones: long.map((l, i) => {
    angle += bent[i]; const d = new V3(Math.cos(angle), spread, Math.sin(angle)).normalize(), from = at.clone(), spin = new THREE.Matrix4().makeRotationAxis(d.clone().cross(new V3(0, 0, 1)).normalize(), close[i] * RAD);
    if (!i) spin.premultiply(new THREE.Matrix4().makeRotationZ(side * RAD));
    move.multiply(new THREE.Matrix4().makeTranslation(from)).multiply(spin).multiply(new THREE.Matrix4().makeTranslation(from.clone().negate())); at.addScaledVector(d, l);
    return { from, d, l, move: move.clone() };
  }) };
});

/** A copy of part of the body with the right hand closed, or null when it has no fingers in it. The body's own shape stays as it is. */
export function closed(g: THREE.BufferGeometry): THREE.BufferGeometry | null {
  const P = g.getAttribute('position'), N = g.getAttribute('normal'), on = g.getAttribute('skinIndex'), w = g.getAttribute('skinWeight'), open = HAND.clone().invert();
  let at: Float32Array | null = null, nor: Float32Array | null = null;
  const p = new V3(), n = new V3(), v = new V3(), a = new V3(), b = new V3(), m = new V3();
  for (let i = 0; i < P.count; i++) {
    if (on.getX(i) !== bone || w.getX(i) < 0.5) continue;
    p.fromBufferAttribute(P, i).applyMatrix4(open); let near = 0.0045, hit: { bones: (typeof CHAINS)[number]['bones']; k: number; t: number } | null = null;
    for (const { r, bones } of CHAINS) bones.forEach((q, k) => { const t = v.copy(p).sub(q.from).dot(q.d), d = v.addScaledVector(q.d, -Math.max(0, Math.min(q.l, t))).length() - r; if (d < near) { near = d; hit = { bones, k, t }; } });
    if (!hit) continue;
    const { bones, k, t } = hit as { bones: (typeof CHAINS)[number]['bones']; k: number; t: number };
    // Close to a joint a point goes half with one bone and half with the next.
    const here = k && t < 0.004 ? THREE.MathUtils.smoothstep(t, -0.004, 0.004) : !k ? THREE.MathUtils.smoothstep(t, -0.004, 0.004) : 1, on1 = k < 2 && t > bones[k].l - 0.004 ? THREE.MathUtils.smoothstep(t, bones[k].l - 0.004, bones[k].l + 0.004) : 0;
    if (!k && !here) continue;
    n.fromBufferAttribute(N, i).transformDirection(open); a.set(0, 0, 0); b.set(0, 0, 0);
    for (const [move, s] of [[k ? bones[k - 1].move : null, 1 - here], [bones[k].move, here - on1], [bones[k + 1]?.move, on1]] as const) {
      if (!s) continue;
      a.addScaledVector(move ? m.copy(p).applyMatrix4(move) : p, s); b.addScaledVector(move ? m.copy(n).transformDirection(move) : n, s);
    }
    at ??= Float32Array.from(P.array); nor ??= Float32Array.from(N.array);
    a.applyMatrix4(HAND).toArray(at, i * 3); b.transformDirection(HAND).toArray(nor, i * 3);
  }
  if (!at || !nor) return null;
  const out = new THREE.BufferGeometry();
  for (const [k, q] of Object.entries(g.attributes)) out.setAttribute(k, q);
  out.setAttribute('position', new THREE.BufferAttribute(at, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); out.setIndex(g.index);
  return out;
}

const HOLES = 32, YELLOW = '#dfe84a', ORANGE = '#ff7a1f';
/** A light plastic ball with round holes you can see through. */
export function pickleball(): THREE.Mesh {
  const m = new THREE.MeshPhysicalMaterial({ color: YELLOW, roughness: 0.5, side: THREE.DoubleSide });
  const holes = Array.from({ length: HOLES }, (_, i) => { const y = 1 - (2 * i + 1) / HOLES, r = Math.sqrt(1 - y * y), a = i * Math.PI * (3 - Math.sqrt(5)); return new V3(Math.cos(a) * r, y, Math.sin(a) * r); });
  m.onBeforeCompile = (s) => {
    s.uniforms.holes = { value: holes };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBall;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBall = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vBall; uniform vec3 holes[${HOLES}];`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float near = 0.; vec3 out1 = normalize(vBall); for (int i = 0; i < ${HOLES}; i++) near = max(near, dot(out1, holes[i]));
        float rim = acos(min(near, 1.)) * ${BALL.toFixed(4)}; if (rim < .0047) discard;
        diffuseColor.rgb *= (gl_FrontFacing ? 1. : .4) * mix(.55, 1., smoothstep(.0047, .0060, rim));`);
  };
  const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(BALL, 7), m);
  ball.castShadow = true; ball.name = 'pickleball';
  return ball;
}

/**
 * Puts the paddle in the athlete's right hand. Call `set` after every pose, with where the ball is or null for no ball, in the
 * same places as the joints. `dispose` gives the athlete the open hand back.
 */
export function holdPaddle(hero: Figure) {
  const body = hero.group.children.filter((o): o is THREE.SkinnedMesh => o instanceof THREE.SkinnedMesh), skeleton = body[0].skeleton, made = paddle(), ball = pickleball();
  const paint = (color: string, metal = 0, rough = 0.6) => { const m = finish('rubber') as THREE.MeshPhysicalMaterial; m.color.set(color); m.metalness = metal; m.roughness = rough; if (color === ORANGE) m.emissive.set(ORANGE).multiplyScalar(0.4); return m; };
  const parts = ([[made.titanium, paint('#a89a88', 0.8, 0.42)], [made.black, paint('#1b1c1f')], [made.orange, paint(ORANGE)]] as const).map(([g, m]) => {
    const mesh = new THREE.SkinnedMesh(g, m); mesh.bindMode = THREE.DetachedBindMode; mesh.bind(skeleton, new THREE.Matrix4());
    mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; mesh.name = 'paddle'; return mesh;
  });
  const open = new Map<THREE.SkinnedMesh, THREE.BufferGeometry>();
  for (const m of body) { const g = closed(m.geometry); if (g) { open.set(m, m.geometry); m.geometry = g; } }
  hero.group.add(...parts, ball); ball.visible = false;
  return {
    ball,
    set(at: readonly number[] | null) {
      ball.visible = !!at; if (at) { ball.position.set(at[0], at[1], at[2]); ball.rotation.set(at[1] * 3, at[1], -at[0] * 5); }
      for (const m of [...parts, ball]) m.layers.mask = 1; // the human hides everything of the machine's, but not these
    },
    dispose() {
      for (const [m, g] of open) { // only what is its own: the rest is still used by the body
        const own = m.geometry; m.geometry = g; own.setIndex(null);
        for (const k of Object.keys(own.attributes)) if (own.getAttribute(k) === g.getAttribute(k)) own.deleteAttribute(k);
        own.dispose();
      }
      for (const m of [...parts, ball]) { hero.group.remove(m); m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
    },
  };
}
