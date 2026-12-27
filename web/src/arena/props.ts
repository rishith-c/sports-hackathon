import * as THREE from 'three';
import type { PoseFrame } from '../types';
import { BAR, RAILS, WALL, type Prop } from './demos';

const steel = () => new THREE.MeshStandardMaterial({ color: '#2a2c31', roughness: 0.38, metalness: 0.85 });
const rod = (long: number, r: number, m: THREE.Material) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, long, 20), m); o.castShadow = o.receiveShadow = true; return o; };

/** Bar, rails, wall and weights for the movements that need them. One body can use them at a time, or two side by side. */
export class Props {
  readonly group = new THREE.Group();
  private parts: Record<Prop, THREE.Group>;
  private bells: THREE.Group[] = [];

  constructor() {
    const m = steel(), grip = new THREE.MeshStandardMaterial({ color: '#cebfad', roughness: 0.5, metalness: 0.5 }), part = () => { const g = new THREE.Group(); g.visible = false; this.group.add(g); return g; };
    const bar = part(), rails = part(), wall = part(), dumbbells = part();
    const across = rod(1.7, 0.016, grip); across.rotation.z = Math.PI / 2; across.position.y = BAR; bar.add(across);
    for (const x of [-0.85, 0.85]) { const post = rod(BAR + 0.12, 0.032, m); post.position.set(x, (BAR + 0.12) / 2, 0); const base = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.03, 0.9), m); base.position.set(x, 0.015, 0); base.castShadow = true; bar.add(post, base); }
    for (const x of [-0.29, 0.29]) {
      const rail = rod(1.1, 0.019, grip); rail.rotation.x = Math.PI / 2; rail.position.set(x, RAILS, 0); rails.add(rail);
      for (const z of [-0.5, 0.5]) { const post = rod(RAILS, 0.024, m); post.position.set(x, RAILS / 2, z); rails.add(post); }
    }
    const slab = new THREE.Mesh(new THREE.BoxGeometry(1.7, 2.3, 0.1), new THREE.MeshStandardMaterial({ color: '#24262b', roughness: 0.85 })); slab.position.set(0, 1.15, WALL - 0.05); slab.castShadow = slab.receiveShadow = true; wall.add(slab);
    for (let i = 0; i < 2; i++) {
      const g = new THREE.Group(), h = rod(0.13, 0.014, grip); g.add(h);
      for (const y of [-0.095, 0.095]) { const w = rod(0.075, 0.052, m); w.position.y = y; g.add(w); }
      this.bells.push(g); dumbbells.add(g);
    }
    this.parts = { bar, rails, wall, dumbbells };
  }

  show(which: Prop[] = []) { for (const [k, g] of Object.entries(this.parts)) g.visible = which.includes(k as Prop); }

  /** The weights lie across both palms. */
  follow(f: PoseFrame) {
    if (!this.parts.dumbbells.visible) return;
    const at = (i: number) => new THREE.Vector3(f.joints[i * 3], f.joints[i * 3 + 1], f.joints[i * 3 + 2]);
    [[15, 19, 17], [16, 20, 18]].forEach(([wrist, index, pinky], i) => {
      const across = at(index).sub(at(pinky)).normalize(), tip = at(index).lerp(at(pinky), 0.5), bell = this.bells[i];
      bell.position.copy(at(wrist).lerp(tip, 0.72)); bell.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), across);
    });
  }
}
