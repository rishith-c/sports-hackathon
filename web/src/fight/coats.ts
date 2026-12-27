import * as THREE from 'three';
import type { Avatar } from '../cloud/avatar';
import type { Figure } from '../cloud/figure';
import { finish } from '../cloud/finish';
import { BLUE, colours, RED, type Colours } from './effects';

/** What an opponent wears, and how tall he is next to the player. */
export interface Coat {
  shell: string; base: string; accent: string; /** The line on the visor. */ light: string; edge: string; etch: string; /** Roughness, metal, grain. */ feel: [number, number, number];
  head: 'none' | 'band' | 'phones' | 'cap'; shoes: 'slip' | 'runner' | 'high'; visor: 'oval' | 'wide' | 'full'; size: number; colours: Colours;
}
const SKY = colours('#0fa3f5', '#0a3fe0', '#ffffff', '#0090f0'), GREEN = colours('#00a868', '#ffc51f', '#064d36', '#00995c'), INK = colours('#17191e', '#f0142f', '#ffffff', '#14161a');
/** Rookie, Regular, Quick, Heavy, Champion. */
export const COATS: readonly Coat[] = [
  { shell: '#12a2f2', base: '#22303f', accent: '#ffffff', light: '#ffffff', edge: '#b5e6ff', etch: '#ffffff', feel: [0.38, 0.4, 0.5], head: 'none', shoes: 'runner', visor: 'oval', size: 0.97, colours: SKY },
  { shell: '#1a48f2', base: '#23262d', accent: '#17b8ff', light: '#ffffff', edge: '#86b4ff', etch: '#ffffff', feel: [0.34, 0.55, 0.5], head: 'band', shoes: 'high', visor: 'full', size: 1, colours: BLUE },
  { shell: '#00a366', base: '#17241f', accent: '#ffc51f', light: '#ffffff', edge: '#8ff0c4', etch: '#ffffff', feel: [0.32, 0.5, 0.5], head: 'band', shoes: 'runner', visor: 'wide', size: 0.98, colours: GREEN },
  { shell: '#e2182c', base: '#23262d', accent: '#ff8f1f', light: '#ffffff', edge: '#ff9b8a', etch: '#ffffff', feel: [0.36, 0.45, 0.6], head: 'none', shoes: 'high', visor: 'wide', size: 1.09, colours: RED },
  { shell: '#24272e', base: '#101114', accent: '#f0142f', light: '#ff5a66', edge: '#8d96a8', etch: '#ffffff', feel: [0.24, 0.9, 0.4], head: 'band', shoes: 'high', visor: 'full', size: 1.04, colours: INK },
];
/** The opponent of this level, in other colours when the player already wears his. */
export function coatFor(level: number, player: Avatar): Coat {
  const c = COATS[Math.min(COATS.length - 1, Math.max(0, level))], same = player.body === 'machine' && ({ cobalt: 1, jade: 2, garnet: 3, onyx: 4, graphite: 4 } as Partial<Record<Avatar['shell'], number>>)[player.shell] === COATS.indexOf(c);
  if (!same) return c;
  const other = COATS[COATS.indexOf(c) === 3 ? 1 : 3];
  return { ...c, shell: other.shell, accent: other.accent, edge: other.edge, etch: other.etch, feel: other.feel, colours: other.colours };
}

/** Dresses one body for itself. The player's colours are shared by every athlete there is, so those must not be touched. */
export class Coating {
  private own = { shell: new THREE.Color(), base: new THREE.Color(), accent: new THREE.Color(), light: new THREE.Color(), edge: new THREE.Color(), etch: new THREE.Color(), feel: new THREE.Vector3() };
  constructor(private figure: Figure) {
    // Which of the shared values a material reads is found out by asking one of each.
    const reads = (part: 'shell' | 'black' | 'accent' | 'light') => { const m = finish(part), s = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: '', fragmentShader: '' }; m.onBeforeCompile(s as never, null as never); m.dispose(); return s.uniforms.fColor; };
    const o = this.own, swap = new Map<unknown, THREE.IUniform>([[reads('shell'), { value: o.shell }], [reads('black'), { value: o.base }], [reads('accent'), { value: o.accent }], [reads('light'), { value: o.light }]]);
    const rest: Record<string, THREE.IUniform> = { fFeel: { value: o.feel }, fEdge: { value: o.edge }, fEtch: { value: o.etch }, fInlay: { value: o.shell }, fHas: { value: 0 } };
    for (const m of figure.group.children) {
      if (!(m instanceof THREE.SkinnedMesh)) continue;
      const mat = m.material as THREE.Material, first = mat.onBeforeCompile.bind(mat);
      mat.onBeforeCompile = (s, r) => { first(s, r); s.uniforms.fColor = swap.get(s.uniforms.fColor) ?? s.uniforms.fColor; for (const k of Object.keys(rest)) if (s.uniforms[k]) s.uniforms[k] = rest[k]; };
    }
  }
  wear(c: Coat) {
    const o = this.own; for (const k of ['shell', 'base', 'accent', 'light', 'edge', 'etch'] as const) o[k].set(c[k]); o.feel.set(...c.feel);
    for (const m of this.figure.group.children) { const only = (m.userData.only as string | undefined) || m.name; if (only) m.visible = only === c.visor || only === c.shoes || only === c.head; }
  }
}
