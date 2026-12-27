import * as THREE from 'three';
import type { Lit } from './trail-plate';
import type { Eye, Mark, Spot } from './trail-shot';

/** The path in the white studio: a long-jump runway painted flat on the floor. One lesson is one metre further, and its board lies across it. */

/** Where the runway lies, half its width, and how far behind the middle of a board he stands. It runs toward -z, so the camera always sees it at the same angle. */
export const LINE = { x: 4.65, first: 2.6, half: 0.61, board: 0.1, behind: 0.3 };
const YAW = 0.85, MOST = 8;
const boardAt = (i: number) => LINE.first - i;

/** Where he stands for each lesson: just behind its board. */
export function runway(n: number): { spots: Spot[]; marks: Mark[] } {
  return { spots: Array.from({ length: n }, (_, i) => ({ x: LINE.x, z: boardAt(i) + LINE.behind })), marks: [] };
}
/** The camera goes along with him. He stands in the middle, his head at 14% and his feet at 66% of the height, and the runway runs from the lower left away to the upper right. A tall caption takes the `bottom` part of the height: then his feet stand higher and he is smaller. */
export const follow = (spot: Spot, bottom = 0): Eye => { const feet = Math.max(0.4, Math.min(0.66, 1 - bottom)), tall = ((3.46 * 0.52) / (feet - 0.14)) * (1 + 0.5 * (0.66 - feet)); return [spot.x, ((feet - 0.5) * tall) / Math.cos(0.3) + 0.0255, spot.z, YAW, 0.3, tall]; };
/** Is this place on the floor on a board, or close to one? */
export const boardUnder = (x: number, z: number, n: number) => { const i = Math.round(LINE.first - z); return Math.abs(x - LINE.x) < LINE.half + 0.1 && Math.abs(z - boardAt(i)) < 0.3 && i >= 0 && i < n ? i : -1; };
/** The end of a board: 1 is the side of the camera, where the numbers are, -1 the far side. */
export const boardEnd = (i: number, side: number): [number, number, number] => [LINE.x + side * (LINE.half + (side > 0 ? 0.52 : 0.08)), 0, boardAt(i)];

/** Numbers and one check, white on black. */
function print() {
  const c = document.createElement('canvas'), g = c.getContext('2d')!, s = 256; c.width = s * 10; c.height = s;
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, s); g.fillStyle = g.strokeStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `600 ${s * 0.8}px -apple-system, "SF Pro Display", system-ui, sans-serif`;
  for (let i = 1; i < 10; i++) g.fillText(`${i}`, s * (i + 0.5), s * 0.54);
  g.lineWidth = s * 0.13; g.lineCap = g.lineJoin = 'round'; g.beginPath(); g.moveTo(s * 0.2, s * 0.54); g.lineTo(s * 0.42, s * 0.75); g.lineTo(s * 0.8, s * 0.27); g.stroke();
  const t = new THREE.CanvasTexture(c); t.anisotropy = 16; return t;
}

/** Paint on the floor. It takes light away and adds none, so shadows and reflections stay on it. In `p` x goes across toward the camera, and y along in metres. */
const painted = (place: string, uniforms: Record<string, THREE.IUniform>, code: string) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, uniforms,
  vertexShader: `varying vec2 p; void main() { vec4 w = modelMatrix * vec4(position, 1.); p = ${place}; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: `varying vec2 p; uniform sampler2D sheet; const float H = ${LINE.half.toFixed(3)}, B = ${LINE.board.toFixed(3)}; const vec3 INK = vec3(.045, .046, .05), ORANGE = vec3(.80, .088, .012); float px, py;
    float thin(float d, float half1, float w) { return clamp((max(half1, .6 * w) - abs(d)) / w + .5, 0., 1.) * min(1., max(.62, 2. * half1 / w)); } // never thinner than a dot of the screen
    float letter(vec2 q, float i, vec2 dx, vec2 dy) { return q.x < 0. || q.y < 0. || q.x > 1. || q.y > 1. ? 0. : textureGrad(sheet, vec2((q.x + i) / 10., q.y), dx * vec2(.1, 1.), dy * vec2(.1, 1.)).r; }
    /** The two long lines, the line at the end, and the marks on the side of the camera: every centimetre near by, every ten further away. */
    float rails(float first, float end) {
      float ends = clamp((end - p.y) / py + .5, 0., 1.), ink = max(thin(abs(p.x) - H, .009, px), thin(p.y - end, .009, py) * step(abs(p.x), H)) * ends;
      float in1 = H - p.x, ten = (fract(p.y * 10. + .5) - .5) / 10., one = (fract(p.y * 100. + .5) - .5) / 100., half2 = (fract(p.y * 2. + .5) - .5) / 2.;
      if (in1 > 0. && p.y > first) {
        float tick = thin(ten, .0035, py) * (1. - smoothstep(.012, .03, py)) * clamp((.075 - in1) / px + .5, 0., 1.);
        tick = max(tick, thin(half2, .0045, py) * (1. - smoothstep(.05, .12, py)) * clamp((.14 - in1) / px + .5, 0., 1.));
        tick = max(tick, thin(one, .0008, py) * clamp((.025 - in1) / px + .5, 0., 1.) * (1. - smoothstep(.002, .005, py)));
        ink = max(ink, tick * .85 * ends);
      }
      return ink * .92;
    }
    /** A metre number beside the line. It stands upright for the camera, and longer than wide, as on a road: it is seen from low down. */
    float number(float i) {
      vec4 w = vec4(cameraPosition, 1.); vec2 mid = vec2(H + .38, i), up = normalize(mid - ${place}), q = p - mid, u = vec2(dot(q, vec2(up.y, -up.x)) / .5, dot(q, up) / .78) + .5;
      return letter(u, i, dFdx(u), dFdy(u));
    }
    void main() { px = max(fwidth(p.x), 1e-4); py = max(fwidth(p.y), 1e-4); vec3 c; ${code} gl_FragColor = vec4(c, 1.); }`,
});

export class Runway {
  readonly group = new THREE.Group();
  /** Only the plates light their line. The runway needs neither, but the path sets both. */
  readonly far = { value: 0 }; readonly level = { value: 1 };
  /** For each board: done, current, open and under the pointer. How far the orange is painted. */
  private state = { value: Array.from({ length: MOST }, () => new THREE.Vector4()) };
  private ring = { value: new Float32Array(MOST).fill(1) };
  private mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>; private sheet = print();

  constructor(n: number) {
    const from = 3.5, to = n + 0.7;
    // The first board lies at 1 metre.
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(3, from + to).rotateX(-Math.PI / 2), painted(`vec2(w.x - ${LINE.x.toFixed(3)}, ${(LINE.first + 1).toFixed(3)} - w.z)`, { state: this.state, ring: this.ring, sheet: { value: this.sheet } }, `
      c = mix(vec3(1.), INK, rails(-99., ${(n + 0.6).toFixed(1)}));
      int i = int(floor(p.y + .5)) - 1;
      if (i >= 0 && i < ${n}) {
        vec4 s = state[i]; float along = p.y - float(i + 1);
        c = mix(c, vec3(.075, .076, .080), number(float(i + 1)));
        float body = clamp(min((H - abs(p.x)) / px, (B - abs(along)) / py) + .5, 0., 1.);
        float rim = body * (1. - clamp(min((H - abs(p.x)) / px - max(.016 / px, 1.15), (B - abs(along)) / py - max(.016 / py, 1.15)) + .5, 0., 1.));
        c = mix(c, vec3(1.), body); c = mix(c, INK, rim * mix(.88, 1., s.z)); c *= 1. - body * .10 * s.w;
        vec2 q = vec2(p.x, along), v = vec2(dot(q, vec2(COS, SIN)) / .15, dot(q, vec2(-SIN, COS)) / .2) + .5;
        c = mix(c, mix(vec3(.030, .031, .034), vec3(1.), letter(v, 0., dFdx(v), dFdy(v))), body * s.x);
        c = mix(c, ORANGE, body * s.y * clamp((ring[i] * 2. * H * 1.02 - H - p.x) / px + .5, 0., 1.));
      }`));
    const m = this.mesh.material; m.fragmentShader = `uniform vec4 state[${MOST}]; uniform float ring[${MOST}]; const float COS = ${Math.cos(YAW).toFixed(4)}, SIN = ${Math.sin(YAW).toFixed(4)};\n` + m.fragmentShader;
    this.mesh.position.set(LINE.x, 0.0075, LINE.first + 1 + (from - to) / 2); this.mesh.renderOrder = 1; this.mesh.frustumCulled = false;
    this.group.add(this.mesh);
  }

  show(lit: Lit[]) { lit.forEach((l, i) => { if (i < MOST) { this.state.value[i].set(l.done, l.now, l.open, l.hover); this.ring.value[i] = l.ring; } }); }
  dispose() { this.sheet.dispose(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.group.removeFromParent(); }
}

/** The same runway for a real jump, along x: the orange board ends at 0, where he takes off, and a thin line runs from there to his heels. */
export class Track {
  /** The one on the studio's floor. There is only one, or its paint would lie on itself twice. */
  static floor: Track | null = null;
  /** Shown by a replay, whatever the light of the page says. */
  held = false;
  /** How much of it shows, how far the line has come, how much of the landing mark is there, and the best jump before, all in metres or 0 to 1. */
  readonly on = { value: 1 }; readonly flown = { value: 0 }; readonly land = { value: 0 }; readonly best = { value: -9 };
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>; private sheet = print();

  constructor() {
    const from = 3, metres = 4, to = metres + 0.7;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(from + to, 3).rotateX(-Math.PI / 2), painted('vec2(w.z, w.x)', { on: this.on, flown: this.flown, land: this.land, best: this.best, end: { value: metres + 0.6 }, sheet: { value: this.sheet } }, `
      c = mix(vec3(1.), INK, rails(0., end));
      float i = floor(p.y + .5); if (i > .5 && i < end) c = mix(c, vec3(.075, .076, .080), number(i));
      float line = thin(p.x, .006, px) * step(0., p.y) * clamp((flown - p.y) / py + .5, 0., 1.) * step(.001, flown);
      line = max(line, thin(p.y - flown, .008, py) * clamp((H * land - abs(p.x)) / px + .5, 0., 1.) * step(.001, land));
      line = max(line, thin(p.y - best, .004, py) * step(abs(p.x), H) * step(.5, fract(p.x * 12.)) * .7);
      c = mix(c, INK, line);
      c = mix(c, ORANGE, clamp(min((H - abs(p.x)) / px, (B - abs(p.y + B)) / py) + .5, 0., 1.));
      c = mix(vec3(1.), c, on);`));
    const m = this.mesh.material; m.fragmentShader = 'uniform float on, flown, land, best, end;\n' + m.fragmentShader;
    Track.floor = this; this.mesh.position.set((to - from) / 2, 0.0075, 0); this.mesh.renderOrder = 1; this.mesh.frustumCulled = false;
  }
  /** The line comes out to here, in metres, with the landing mark at its end. */
  roll(m: number, land = m > 0.001 ? 1 : 0) { this.flown.value = m; this.land.value = land; }
  clear() { this.held = false; this.best.value = -9; this.roll(0); }
}
