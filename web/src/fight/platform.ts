import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { flat } from './effects';
import { PLATFORM } from './types';

/** How far the platform floats over the floor of the studio, so that a fighter can fall past it. */
export const HIGH = 3.8;
const DEEP = 2.1;

/** Rounded oblongs, one over the other, joined into one body. Every step has its own sharp edge. */
function loft(rings: [y: number, w: number, d: number, r: number][], color: string) {
  const around = (w: number, d: number, r: number) => { const out: [number, number][] = []; for (let c = 0; c < 4; c++) for (let i = 0; i <= 10; i++) { const a = (c + i / 10) * (Math.PI / 2), sx = c === 0 || c === 3 ? 1 : -1, sz = c < 2 ? 1 : -1; out.push([sx * (w / 2 - r) + Math.cos(a) * r, sz * (d / 2 - r) + Math.sin(a) * r]); } return out; };
  const at: number[] = [], tri: number[] = [];
  for (let k = 0; k + 1 < rings.length; k++) {
    const [a, b] = [rings[k], rings[k + 1]].map(([y, w, d, r]) => around(w, d, r).map(([x, z]) => [x, y, z])), from = at.length / 3, n = a.length;
    for (const p of [...a, ...b]) at.push(...p);
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; tri.push(from + i, from + j, from + n + i, from + j, from + n + j, from + n + i); }
  }
  for (const [ring, face] of [[rings[0], 1], [rings[rings.length - 1], -1]] as const) { const p = around(ring[1], ring[2], ring[3]), from = at.length / 3; at.push(0, ring[0], 0); for (const [x, z] of p) at.push(x, ring[0], z); for (let i = 0; i < p.length; i++) { const a = from + 1 + i, b = from + 1 + ((i + 1) % p.length); if (face > 0) tri.push(from, b, a); else tri.push(from, a, b); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setIndex(tri); g.computeVertexNormals();
  return paint(g, color);
}
function paint(g: THREE.BufferGeometry, color: string) { const c = new THREE.Color(color), n = g.getAttribute('position').count, v = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(v, i * 3); g.setAttribute('color', new THREE.BufferAttribute(v, 3)); return g; }

/** Soft dark under feet, close to the platform's top. Each ball is x, height over it, z and size. */
export class Shade {
  readonly balls = Array.from({ length: 12 }, () => new THREE.Vector4(0, 9, 0, 0.001)); readonly mesh: THREE.Mesh; private n = 0;
  constructor() {
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(PLATFORM - 0.1, DEEP - 0.1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { balls: { value: this.balls } },
      vertexShader: 'varying vec2 at; void main() { at = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec2 at; uniform vec4 balls[12];
        void main() { float o = 0.; for (int i = 0; i < 12; i++) { vec3 d = vec3(balls[i].x - at.x, balls[i].y, balls[i].z - at.y); float r = balls[i].w, l = max(length(d), r); o += r * r * max(d.y, r * .5) / (l * l * l); } gl_FragColor = vec4(.05, .06, .1, (1. - exp(-o * 1.5)) * .5); }`,
    }));
    this.mesh.position.y = 0.004; this.mesh.renderOrder = 1;
  }
  clear() { this.n = 0; for (const b of this.balls) b.set(0, 9, 0, 0.001); }
  add(x: number, y: number, z: number, r: number) { if (this.n < 12) this.balls[this.n++].set(x, Math.max(r * 0.55, y), z, r); }
}

/** White on top, an orange edge all round, a grey keel below. */
export function platform(): { group: THREE.Group; shade: Shade } {
  const W = PLATFORM, group = new THREE.Group(), shade = new Shade();
  const body = mergeGeometries([
    loft([[0, W - 0.03, DEEP - 0.03, 0.36], [-0.012, W, DEEP, 0.375], [-0.07, W, DEEP, 0.375]], '#f4f4f3'),
    loft([[-0.07, W + 0.05, DEEP + 0.05, 0.4], [-0.08, W + 0.07, DEEP + 0.07, 0.41], [-0.185, W + 0.07, DEEP + 0.07, 0.41], [-0.195, W + 0.05, DEEP + 0.05, 0.4]], '#ff3d00'),
    loft([[-0.195, W - 0.34, DEEP - 0.34, 0.3], [-0.3, W - 0.34, DEEP - 0.34, 0.3], [-0.62, W - 2.1, DEEP - 1.1, 0.3], [-0.7, W - 2.3, DEEP - 1.3, 0.25]], '#c9ccd2'),
  ]);
  const solid = new THREE.Mesh(body, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0, envMapIntensity: 0.55 })); solid.castShadow = solid.receiveShadow = true;
  // What is painted on it: the middle, and where the edge begins.
  const lines = [new THREE.RingGeometry(0.5, 0.535, 72).rotateX(-Math.PI / 2)];
  for (const s of [-1, 1]) for (const [x, w] of [[W / 2 - 0.42, 0.07], [W / 2 - 0.56, 0.025]] as const) lines.push(new THREE.PlaneGeometry(w, DEEP - 0.12).rotateX(-Math.PI / 2).translate(s * x, 0, 0) as unknown as THREE.RingGeometry);
  const mark = new THREE.Mesh(mergeGeometries(lines), new THREE.MeshStandardMaterial({ color: '#ff3d00', roughness: 0.7, envMapIntensity: 0.4, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); mark.position.y = 0.0015; mark.receiveShadow = true;
  group.add(solid, mark, shade.mesh); group.position.y = HIGH;
  return { group, shade };
}

/** Large flat shapes far behind, so the picture has colour and depth. They hang still and only drift a little. */
export function backdrop(): THREE.Group {
  const g = new THREE.Group(), add = (shape: THREE.BufferGeometry, color: string, x: number, y: number, z: number) => { const m = new THREE.Mesh(shape, new THREE.MeshBasicMaterial({ color: flat(color, color === '#ffd02e' ? 0.95 : 0.88) })); m.position.set(x, y, z); m.userData = { x, y, n: g.children.length }; g.add(m); return m; };
  add(new THREE.CircleGeometry(2.7, 96), '#ffd02e', 0.5, 1.35, -7);
  add(new THREE.RingGeometry(1.05, 1.42, 80), '#17b8ff', -4.6, 2.6, -8);
  add(new THREE.CircleGeometry(0.62, 64), '#ff5a1f', 4.9, 3.1, -8.4);
  add(new THREE.CircleGeometry(1.25, 64, 0, Math.PI), '#1746ff', 5.2, 0.1, -7.6);
  g.position.y = HIGH; return g;
}

/** A big boxing glove. y runs along the fingers, x to the thumb. The cuff is white. */
export function glove(color: string): THREE.BufferGeometry {
  const mitt = new THREE.SphereGeometry(1, 30, 22), p = mitt.getAttribute('position');
  for (let i = 0; i < p.count; i++) { // broad over the knuckles, narrow at the wrist, a little flat inside
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), w = 0.8 + 0.24 * THREE.MathUtils.smoothstep(y, -0.9, 0.35);
    p.setXYZ(i, x * 0.083 * w, 0.082 + Math.sign(y) * Math.abs(y) ** 0.85 * 0.108, z * 0.078 * w * (z < 0 ? 1 : 0.86));
  }
  mitt.computeVertexNormals();
  const thumb = new THREE.CapsuleGeometry(0.031, 0.062, 6, 14).rotateZ(-0.28).translate(0.077, 0.066, 0.022), cuff = new THREE.CylinderGeometry(0.06, 0.055, 0.075, 28).translate(0, -0.04, 0), roll = new THREE.TorusGeometry(0.056, 0.011, 10, 28).rotateX(Math.PI / 2).translate(0, -0.078, 0);
  const g = mergeGeometries([paint(mitt, color), paint(thumb, color), paint(cuff, '#ffffff'), paint(roll, color)].map((x) => { x.deleteAttribute('uv'); return x; }));
  return g.scale(1.22, 1.22, 1.22);
}
