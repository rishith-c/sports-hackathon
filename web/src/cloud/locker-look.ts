import * as THREE from 'three';
import type { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';

type Uniform = { value: unknown };
type Copies = { clone(): Copies; copy(v: unknown): unknown; equals(v: unknown): boolean };
const copies = (v: unknown): v is Copies => !!v && typeof (v as Copies).equals === 'function' && typeof (v as Copies).copy === 'function';
const keep = (v: unknown) => (copies(v) ? v.clone() : v), alike = (a: unknown, b: unknown) => a === b || (copies(a) && a.equals(b));
/** The values in our materials that a new look changes. The materials share them, so they are found by name. */
const VALUES = ['fColor', 'fFeel', 'fEdge', 'fEtch', 'fInlay', 'hair', 'style', 'hInk'];

interface Look { parts: Map<THREE.Object3D, { visible: boolean; layers: number; material: THREE.Material | null }>; colors: Map<THREE.Color, THREE.Color>; values: Map<Uniform, unknown> }

/**
 * Changes the athlete's look with a line of light instead of a switch. The same athlete is drawn twice in one picture:
 * under the line as it is now, over the line as it was. A change during a run adds a line, so it starts from what is on screen.
 */
export class Lines {
  /** The newest look first, then the ones it is replacing. */
  private looks: Look[] = [];
  private runs: { at: number; from: number; to: number; long: number; y: number }[] = [];
  private pass: { render: (...a: [THREE.WebGLRenderer, THREE.WebGLRenderTarget, THREE.WebGLRenderTarget, number, boolean]) => void };
  private plain: Lines['pass']['render'];

  /** `front` gives the height on the picture, 0 to 1, of a line at a height in the gym. */
  constructor(private body: THREE.Object3D, private renderer: THREE.WebGLRenderer, composer: EffectComposer, private front: (y: number) => number) {
    this.pass = composer.passes[0] as unknown as Lines['pass']; this.plain = this.pass.render;
    this.pass.render = (r, write, read, dt, mask) => {
      const draw = () => this.plain.call(this.pass, r, write, read, dt, mask);
      if (!this.runs.length) return draw();
      const w = read.width, h = read.height, shadows = r.shadowMap.autoUpdate; let low = 0;
      read.scissorTest = true;
      this.looks.forEach((look, i) => {
        const high = i < this.runs.length ? Math.round(Math.min(1, Math.max(0, this.front(this.runs[i].y))) * h) : h;
        if (high <= low) return;
        put(look); read.scissor.set(0, low, w, high - low); draw(); low = high; r.shadowMap.autoUpdate = false;
      });
      r.shadowMap.autoUpdate = shadows; read.scissorTest = false; read.scissor.set(0, 0, w, h); put(this.looks[0]);
    };
  }
  /** Heights in the gym of the lines that run now, the newest first, and how far each one is, 0 to 1. */
  get lines() { return this.runs.map((r) => ({ y: r.y, u: r.at / r.long })); }

  /** Call it before each picture. A look that is different from the last one starts a line from `from` to `to`. True when one started. */
  step(dt: number, from: number, to: number, long = 0.7): boolean {
    for (const r of this.runs) { r.at += dt; const u = Math.min(1, r.at / r.long); r.y = r.from + (r.to - r.from) * (0.45 * u + 0.55 * u * u * (3 - 2 * u)); }
    const over = this.runs.findIndex((r) => r.at >= r.long); if (over >= 0) { this.runs.length = over; this.looks.length = over + 1; }
    const old = this.looks[0]; if (!old) { this.looks = [read(this.body, this.renderer)]; return false; }
    const kind = differs(old, this.body, this.renderer); if (!kind) return false;
    const next = read(this.body, this.renderer), last = this.runs[0];
    if (kind === 'small') { this.looks[0] = next; return false; }
    // Clicked twice at once: the line that has just left takes the newer look along.
    if (last && last.at < 0.09) { this.looks[0] = next; return false; }
    this.looks.unshift(next); this.runs.unshift({ at: 0, from, to, long, y: from });
    if (this.runs.length > 3) { this.runs.length = 3; this.looks.length = 4; }
    return true;
  }
  /** Takes a change over at once, with no line. */
  skip() { this.runs = []; this.looks = []; }
  dispose() { if (this.looks[0]) put(this.looks[0]); this.pass.render = this.plain; }
}

/** The athlete's own parts, without the bones. */
function each(o: THREE.Object3D, does: (o: THREE.Object3D) => void) { for (const c of o.children) if (!(c as THREE.Bone).isBone) { does(c); each(c, does); } }
const materialOf = (o: THREE.Object3D) => ((o as THREE.Mesh).isMesh ? ((o as THREE.Mesh).material as THREE.Material) : null);
const colorsOf = (m: THREE.Material) => { const { color, sheenColor } = m as THREE.MeshPhysicalMaterial; return color ? (sheenColor ? [color, sheenColor] : [color]) : []; };
function valuesOf(m: THREE.Material, r: THREE.WebGLRenderer): Uniform[] {
  const all = (r.properties.get(m) as { uniforms?: Record<string, Uniform> }).uniforms; return all ? VALUES.flatMap((n) => (all[n] ? [all[n]] : [])) : [];
}
function read(body: THREE.Object3D, r: THREE.WebGLRenderer): Look {
  const look: Look = { parts: new Map(), colors: new Map(), values: new Map() };
  each(body, (o) => {
    const material = materialOf(o); look.parts.set(o, { visible: o.visible, layers: o.layers.mask, material }); if (!material) return;
    for (const c of colorsOf(material)) if (!look.colors.has(c)) look.colors.set(c, c.clone());
    for (const u of valuesOf(material, r)) if (!look.values.has(u)) look.values.set(u, keep(u.value));
  });
  return look;
}
/** 'line' when a colour or the body is another one, 'small' when only something new turned up that was not known before. */
function differs(old: Look, body: THREE.Object3D, r: THREE.WebGLRenderer): 'line' | 'small' | null {
  let line = false, small = false;
  each(body, (o) => {
    const was = old.parts.get(o), material = materialOf(o); if (!was) { small = true; if (o.visible && o.layers.mask) line = true; return; }
    if (was.visible !== o.visible || was.layers !== o.layers.mask || was.material !== material) line = true;
    if (!material) return;
    for (const c of colorsOf(material)) { const w = old.colors.get(c); if (!w) small = true; else if (!w.equals(c)) line = true; }
    for (const u of valuesOf(material, r)) if (!old.values.has(u)) small = true; else if (!alike(old.values.get(u), u.value)) line = true;
  });
  return line ? 'line' : small ? 'small' : null;
}
function put(look: Look) {
  for (const [o, was] of look.parts) { o.visible = was.visible; o.layers.mask = was.layers; if (was.material) (o as THREE.Mesh).material = was.material; }
  for (const [c, was] of look.colors) c.copy(was);
  for (const [u, was] of look.values) if (copies(u.value)) u.value.copy(was); else u.value = was;
}
