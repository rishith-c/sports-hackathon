import * as THREE from 'three';
import { playerOf } from '../form/players';
import type { Grip } from '../game/body';
import { LOOKS, type Look } from '../game/look';
import { Player, Shooter } from '../game/player';
import { PEOPLE, Person, type PersonId } from '../person';
import { COLD } from '../stage';
import type { PoseFrame } from '../types';

/** One body on the floor. `at` is given for shots of players whose cloth was simulated for exactly that shot. */
export interface Actor {
  group: THREE.Group;
  /** Gives back how far this body's shooting hand is from where the movement has it, so the ball can stay in it. */
  pose(f: PoseFrame, hands?: { right: Grip; left: Grip }, at?: number): THREE.Vector3 | void;
  dispose(): void;
}
/** Aadi's athletes (web/public/people) stand in for the women in the library, in plain colours. They are nobody's likeness. */
const BODY: Record<string, PersonId> = { caitlin: 'ana', sabrina: 'maya' };
async function person(who: PersonId, cm: number, look?: Look): Promise<Actor> {
  const p = await Person.load(who), k = cm / 100 / PEOPLE[who].height, group = new THREE.Group(), hand = new THREE.Vector3();
  p.group.scale.setScalar(k); group.add(p.group);
  if (look) p.group.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const m = o.material as THREE.MeshStandardMaterial, color = /shirt/.test(m.name) ? look.jersey : /shorts/.test(m.name) ? look.shorts : null;
    if (color) { m.map = null; m.color.set(color); m.needsUpdate = true; }
  });
  return {
    group, dispose: () => p.dispose(),
    pose(f) {
      const joints = f.joints.map((v) => v / k); p.pose({ ...f, joints, footHeight: f.footHeight / k }, COLD);
      return p.place('RightHand', hand).multiplyScalar(k).sub(new THREE.Vector3(f.joints[48], f.joints[49], f.joints[50]));
    },
  };
}

const look = (jersey: string, shorts: string, trim: string, skin: string, number: string, more: Partial<Look> = {}): Look => ({
  jersey, shorts, trim, number, shoe: '#eceae4', accent: jersey, sole: '#f1efe9', lace: '#ffffff', sock: '#f2f1ec', skin, hair: '#17100b', hairStyle: 'short', beard: false, ...more,
});
/** The player's own athlete, in Somatic's white, black and orange. */
export const YOU: Look = look('#e9e6df', '#1c1d21', '#ff7a1f', '#a67552', '', { shoe: '#e9e6df', accent: '#ff7a1f', sole: '#ff7a1f', lace: '#1c1d21' });
/** Made-up athletes for the app's own demonstrations, one for each kind of movement. */
export const DEMO_LOOKS: Record<string, { name: string; look: Look }> = {
  Shooting: { name: 'Theo', look: look('#3a3d44', '#24262b', '#cebfad', '#8d5a3c', '7', { beard: true }) },
  Handles: { name: 'Kai', look: look('#cebfad', '#1c1d21', '#1c1d21', '#c79a78', '4', { shoe: '#1c1d21', sole: '#cebfad' }) },
  Throwing: { name: 'Leo', look: look('#4b5560', '#4b5560', '#f3f1ea', '#d1a582', '9', { hair: '#4a2f1b' }) },
  Jumps: { name: 'Omar', look: look('#1c1d21', '#1c1d21', '#cebfad', '#5f3a26', '5', { hairStyle: 'shaved' }) },
  Strength: { name: 'Milo', look: look('#565a50', '#2b2d29', '#cebfad', '#b98a66', '6', { beard: true, hair: '#2a1a10' }) },
};

/** Loads a body by name: 'you', 'demo:Jumps' or 'steph:shot'. */
async function make(key: string): Promise<Actor> {
  const [who, skill] = key.split(':');
  if ((who === 'klay' || who === 'ray') && skill === 'shot') {
    const s = await Shooter.load(who);
    return { group: s.group, pose: (_f, _h, at) => { s.pose(at ?? 0, COLD); }, dispose: () => { s.group.removeFromParent(); } };
  }
  if (BODY[who]) { const p = playerOf(who)!; return person(BODY[who], p.heightCm, p.look); }
  const p = await Player.load(who.startsWith('you') ? (who === 'you2' ? { ...YOU, jersey: '#6f7278', shorts: '#2b2d31', trim: '#cebfad', accent: '#cebfad', sole: '#cebfad' } : YOU) : who === 'demo' ? (DEMO_LOOKS[skill] ?? DEMO_LOOKS.Strength).look : playerOf(who)?.look ?? LOOKS.klay);
  return { group: p.group, pose: (f, hands) => p.pose(f, COLD, hands), dispose: () => p.dispose() };
}

/** Keeps the last few bodies, because each one holds large pictures. */
export class Cast {
  private kept = new Map<string, Promise<Actor>>();
  constructor(private scene: THREE.Scene, private warm: (a: Actor) => Promise<unknown>, private most = 4) {}

  get(key: string): Promise<Actor> {
    let a = this.kept.get(key);
    if (a) this.kept.delete(key);
    else {
      a = make(key).then(async (actor) => { actor.group.visible = false; this.scene.add(actor.group); await this.warm(actor); return actor; });
      a.catch(() => this.kept.delete(key));
    }
    this.kept.set(key, a);
    return a;
  }

  /** Lets go of the oldest bodies that are not in use. */
  tidy(used: string[]) {
    for (const [key, a] of this.kept) {
      if (this.kept.size <= this.most) return;
      if (used.includes(key)) continue;
      this.kept.delete(key); void a.then((x) => { x.group.removeFromParent(); x.dispose(); }, () => {});
    }
  }

  dispose() { this.most = 0; this.tidy([]); }
}
