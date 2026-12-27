import * as THREE from 'three';
import { move } from './moves';
import type { Cast, Shot, View } from './scene';

export interface TrailStep { id: string; status: 'locked' | 'open' | 'done'; stars: 0 | 1 | 2 | 3; current: boolean; test: boolean }

/** The lesson path on the gym floor. The plates come next; this first version only holds the interface. */
export class Trail implements View {
  /** Parts of the picture covered by the page, in pixels. */
  free = { left: 0, right: 0, top: 0, bottom: 0 };
  protected steps: TrailStep[] = [];

  constructor(protected on: { pick(id: string): void; over?(id: string | null): void }) {}

  /** The unit on show, 3 to 8 steps. */
  set(steps: TrailStep[]) { this.steps = steps; }

  /** Where each name goes, in pixels in the host: the middle of its top edge. `size` is about 1 beside the athlete, and less further away. */
  labels(): { id: string; x: number; y: number; size: number; front: boolean }[] { return []; }

  frame(_: number, c: Cast): Shot {
    c.pose(move('broadjump', 0));
    return { at: new THREE.Vector3(0, 0.9, 0), yaw: 1.25, rise: 0.3, tall: 4, wide: 0.1 };
  }
}
