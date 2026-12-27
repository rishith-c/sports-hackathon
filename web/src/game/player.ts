import * as THREE from 'three';
import type { BodyView } from '../contract';
import type { Heat } from '../stage';
import type { PoseFrame } from '../types';
import { Athlete, type Grip } from './body';
import { KitMotion, skinnedKit } from './kit';
import { LOOKS, type Look } from './look';
import { shoes } from './shoes';
import { grip, shotFrame, type ShooterId } from './shot';

/** A dressed player that follows any pose: live from the phone, from a move, or from a recording. Fits `stage.setBody(await Player.load())`. */
export class Player implements BodyView {
  readonly group = new THREE.Group();
  private constructor(readonly body: Athlete) { this.group.add(body.group); }

  static async load(look: Look = LOOKS.klay) {
    const p = new Player(await Athlete.load(look));
    p.group.add(...await Promise.all([skinnedKit(p.body.bones, look), shoes(p.body.bones, look)]));
    return p;
  }

  pose(f: PoseFrame, heat: Heat, hands?: { right: Grip; left: Grip }) { this.body.pose(f, heat, hands); }

  /** Real cloth and skin do not come apart, so form does not change them. */
  setForm() {}

  /** Frees what belongs to this player alone. Shapes and pictures are shared with the others. */
  dispose() {
    this.body.dispose();
    this.group.traverse((o) => { if (o instanceof THREE.Mesh) for (const m of [o.material].flat() as THREE.Material[]) m.dispose(); });
  }
}

/** Klay or Ray taking his shot, in cloth that was simulated for exactly this movement. */
export class Shooter {
  readonly group = new THREE.Group();
  private constructor(private id: ShooterId, private body: Athlete, private kit: KitMotion) { this.group.add(body.group, kit.group); }

  static async load(id: ShooterId) {
    const look = LOOKS[id], [body, kit] = await Promise.all([Athlete.load(look), KitMotion.load(id, look)]), s = new Shooter(id, body, kit);
    s.group.add(await shoes(body.bones, look));
    return s;
  }

  pose(t: number, heat: Heat) {
    const f = shotFrame(this.id, t), on = grip(this.id, t);
    this.body.pose(f.pose, heat, { right: { ball: f.ball, hold: on.right }, left: { ball: f.ball, hold: on.left } });
    this.kit.pose(t);
    return f;
  }

  /** Frees what belongs to this shooter alone. Shapes and pictures are shared with the others. */
  dispose() {
    this.body.dispose(); this.kit.dispose();
    this.group.traverse((o) => { if (o instanceof THREE.Mesh) for (const m of [o.material].flat() as THREE.Material[]) m.dispose(); });
  }
}
