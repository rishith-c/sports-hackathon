import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { finish } from './finish';

/** Our own numerals: strokes of one weight, cut deep, with a bevel. A digit is 1 high, and stands on y = 0. */

type P = [number, number];
const W = 0.165, H = W / 2, R = 0.215, L = H, M = L + 2 * R, X = L + R;
const arc = (x: number, y: number, r: number, from: number, to: number, n = 48): P[] => Array.from({ length: n + 1 }, (_, i) => { const a = ((from + ((to - from) * i) / n) * Math.PI) / 180; return [x + Math.cos(a) * r, y + Math.sin(a) * r]; });

/** The outline of a stroke along a line, with square ends. It never goes under the foot line or left of the edge. */
function stroke(line: P[]): THREE.Shape {
  const side = (s: number) => line.map((p, i): P => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [Math.max(0, p[0] - ((b[1] - a[1]) / l) * H * s), Math.max(0, p[1] + ((b[0] - a[0]) / l) * H * s)];
  });
  return flat([...side(1), ...side(-1).reverse()]);
}
/** The 2 in one piece: its slope runs into its foot with no seam. */
function two(): THREE.Shape {
  const line: P[] = [...arc(X, 1 - L - R, R, 172, -32), [L + 0.03, 0.09]], n = line.length, [a, b] = [line[n - 2], line[n - 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const arch = line.slice(0, n - 1).map((p, i): [P, P] => { const q = line[Math.max(0, i - 1)], r = line[i + 1], k = Math.hypot(r[0] - q[0], r[1] - q[1]), nx = -(r[1] - q[1]) / k * H, ny = (r[0] - q[0]) / k * H; return [[p[0] + nx, p[1] + ny], [p[0] - nx, p[1] - ny]]; });
  // Where each side of the slope meets a level line.
  const meet = (s: number, y: number): P => { const o: P = [a[0] - ((b[1] - a[1]) / l) * H * s, a[1] + ((b[0] - a[0]) / l) * H * s]; return [o[0] + ((b[0] - a[0]) * (y - o[1])) / (b[1] - a[1]), y]; };
  const inner = meet(1, 0.155), outer = meet(-1, 0.13);
  return flat([...arch.map((p) => p[0]), inner, [0.6, 0.155], [0.6, 0], [0, 0], [0, 0.13], ...(outer[0] > 0.01 ? [outer] : []), ...arch.map((p) => p[1]).reverse()]);
}
const flat = (p: P[]) => new THREE.Shape(p.map(([x, y]) => new THREE.Vector2(x, y)));
const bar = (x0: number, y0: number, x1: number, y1: number) => flat([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
/** A closed ring round two half circles, one over the other. */
function ring(low: number, high: number, r = R, x = X): THREE.Shape {
  const round = (k: number) => [...arc(x, high, k, 0, 180), ...arc(x, low, k, 180, 360)];
  const s = flat(round(r + H)); s.holes.push(new THREE.Path(round(r - H).reverse().map(([a, b]) => new THREE.Vector2(a, b)))); return s;
}
const turned = (s: THREE.Shape) => {
  const spin = (p: THREE.Vector2[]) => p.map((v) => new THREE.Vector2(2 * X - v.x, 1 - v.y)), t = new THREE.Shape(spin(s.getPoints()));
  t.holes.push(...s.holes.map((h) => new THREE.Path(spin(h.getPoints())))); return t;
};
const six = () => [ring(L + R, 0.5 - H + 0.08), stroke([...arc(X, 1 - L - R, R, 38, 180), [L, 0.34]])];

const four = () => { const s = flat([[0.36, 1], [0.525, 1], [0.525, 0.365], [0.63, 0.365], [0.63, 0.21], [0.525, 0.21], [0.525, 0], [0.36, 0], [0.36, 0.21], [0, 0.21], [0, 0.35]]); s.holes.push(new THREE.Path([[0.36, 0.365], [0.178, 0.365], [0.36, 0.7]].map(([x, y]) => new THREE.Vector2(x, y)))); return s; };
const GLYPHS: Record<string, { wide: number; shapes: () => THREE.Shape[] }> = {
  0: { wide: M + H, shapes: () => [ring(L + R, 1 - L - R)] },
  1: { wide: 0.4, shapes: () => [flat([[0.235, 0], [0.4, 0], [0.4, 1], [0.255, 1], [0, 0.82], [0, 0.635], [0.235, 0.79]])] },
  2: { wide: 0.6, shapes: () => [two()] },
  3: { wide: M + H, shapes: () => [stroke(arc(X, 1 - L - 0.205, 0.205, 158, -90)), stroke(arc(X, L + 0.222, 0.222, 90, -158)), bar(0.2, 0.44, X, 0.6)] },
  4: { wide: 0.63, shapes: () => [four()] },
  5: { wide: 0.6, shapes: () => [bar(0.045, 0.845, 0.57, 1), bar(0.045, 0.43, 0.205, 1), stroke(arc(X, L + 0.232, 0.225, 138, -158))] },
  6: { wide: M + H, shapes: six },
  7: { wide: 0.57, shapes: () => [flat([[0, 1], [0.57, 1], [0.57, 0.86], [0.285, 0], [0.11, 0], [0.385, 0.845], [0, 0.845]])] },
  8: { wide: M + H, shapes: () => [ring(L + R, 0.5 - H + 0.045, R, X), ring(0.5 + H + 0.055, 1 - L - 0.195, 0.195, X)] },
  9: { wide: M + H, shapes: () => six().map(turned) },
  '±': { wide: 0.5, shapes: () => [bar(0.18, 0.34, 0.32, 0.84), bar(0, 0.52, 0.5, 0.66), bar(0, 0.06, 0.5, 0.2)] },
  '.': { wide: 0.17, shapes: () => [bar(0, 0, 0.17, 0.17)] },
};
const GAP = 0.085, BEVEL = 0.022;
const made = new Map<string, THREE.BufferGeometry>();

function glyph(c: string) {
  let g = made.get(c);
  if (!g) {
    const raw = new THREE.ExtrudeGeometry(GLYPHS[c].shapes(), { depth: 0.26, curveSegments: 1, bevelEnabled: true, bevelSize: BEVEL, bevelOffset: -BEVEL, bevelThickness: BEVEL, bevelSegments: 1 });
    raw.deleteAttribute('uv'); raw.translate(0, 0, -0.13);
    g = toCreasedNormals(raw, 0.3); raw.dispose();
    // finish.ts reads how open a spot is. Near the floor there is less light.
    const p = g.getAttribute('position'), open = new Float32Array(p.count);
    for (let i = 0; i < open.length; i++) open[i] = 0.35 + 0.65 * Math.min(1, p.getY(i) / 0.16);
    g.setAttribute('ao', new THREE.BufferAttribute(open, 1));
    made.set(c, g);
  }
  return g;
}

const TITANIUM = { value: new THREE.Color(globalThis.document?.documentElement?.dataset.look === 'dark' ? '#d2bfa6' : '#d6d9dc') }, FEEL = { value: new THREE.Vector3(0.25, 1, 0.25) }, NONE = { value: 0 };
/** Titanium as it comes off a machine: a polished front, one clean bevel that catches the light, and dark brushed sides. `lift` turns small digits further up, away from the dark floor. */
export function machined(lift = 0): THREE.Material {
  const m = finish('shell'), first = m.onBeforeCompile.bind(m);
  m.onBeforeCompile = (s, r) => {
    first(s, r);
    // Always titanium, whatever the athlete wears, and no shirt number cut into it.
    Object.assign(s.uniforms, { fColor: TITANIUM, fFeel: FEEL, fHas: NONE });
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        float mLine(float y) { float i = floor(y), f = fract(y); f = f * f * (3. - 2. * f); return mix(fract(sin(i * 12.9898) * 43758.5453), fract(sin((i + 1.) * 12.9898) * 43758.5453), f); }`)
      .replace('#include <lights_physical_fragment>', `float flat1 = smoothstep(.9, .97, abs(vfOut.z)), side1 = 1. - smoothstep(.2, .5, abs(vfOut.z));
        float wave = vfAt.z * 260., clear = 1. - smoothstep(.35, 1.2, fwidth(wave));
        // A polished plate is never quite flat. That is what lets the room's light run across it.
        vec3 bend = vec3((vfAt.x - .33) * .22, (vfAt.y + ${(lift - 0.02).toFixed(2)}) * .4, 0.) * flat1 + vec3(0., 0., (mLine(wave) - .5) * .3 * clear) * side1;
        normal = normalize(normal + vfTurn * bend);
        diffuseColor.rgb *= mix(mix(1.12, .82, flat1), .34, side1); roughnessFactor = mix(mix(.2, .24, flat1), .36, side1);
        #include <lights_physical_fragment>`);
  };
  m.customProgramCacheKey = () => `marks-machined-${lift}`;
  return m;
}

/** A number as a row of solid digits, `high` metres tall, starting at x = 0. Its children stand up one after the other. */
export function numeral(text: string, high: number, look: THREE.Material) {
  const group = new THREE.Group(), digits: THREE.Mesh[] = [];
  let x = 0;
  for (const c of text) {
    const m = new THREE.Mesh(glyph(c), look);
    m.scale.setScalar(high); m.position.x = x * high; m.castShadow = m.receiveShadow = true;
    group.add(m); digits.push(m); x += GLYPHS[c].wide + GAP;
  }
  return { group, digits, wide: Math.max(0, x - GAP) * high };
}
