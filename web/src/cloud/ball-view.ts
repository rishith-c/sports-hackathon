import { MathUtils, Mesh, MeshStandardMaterial, SphereGeometry, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DEMOS } from '../arena/demos';
import props from '../game/assets/props.glb?url';
import { BALL, END, shotFrame, START } from '../game/shot';
import { J } from '../types';
import type { View } from './scene';

// Borrow the arena's ball geometry and textures across both basketball views.
// Neither the basket nor an extra court is ever added to the studio.
let loaded: Promise<Mesh | null> | undefined;
function basketball() {
  return loaded ??= new GLTFLoader().loadAsync(props).then(({ scene }) => {
    const mesh = scene.getObjectByName('ball');
    if (!(mesh instanceof Mesh)) return null;
    mesh.removeFromParent();
    return mesh;
  }).catch(() => null);
}

const ready = shotFrame('klay', START).pose;
/** After landing, step back one foot at a time into the stance for the next catch. */
function reset(joints: number[], t: number) {
  const u = MathUtils.smootherstep(t, 1.95, END);
  for (let i = 0; i < joints.length; i++) {
    const joint = Math.floor(i / 3), foot = joint >= J.leftAnkle;
    const step = foot ? MathUtils.smootherstep(t, joint % 2 ? 2.02 : 2.5, joint % 2 ? 2.56 : 3.04) : u;
    joints[i] = MathUtils.lerp(joints[i], ready.joints[i], step);
    if (foot && i % 3 === 1) joints[i] += 0.085 * Math.sin(Math.PI * step);
  }
}

/** A Sports preview on the same rig as the rest of the studio. All coordinates are metres, y up. */
export function ballView(skill: 'shot' | 'pound' | 'throw'): View {
  const shot = skill === 'shot', pound = skill === 'pound', demo = DEMOS[skill];
  const period = shot ? END - START : demo.long, axis = new Vector3(1, 0, 0);
  const camera = {
    at: new Vector3(0, shot ? 1.43 : pound ? 0.84 : 1.04, shot ? 0.18 : pound ? 0.02 : 0.31),
    yaw: pound ? -0.36 : -0.98, rise: 0.05, tall: shot ? 3.34 : pound ? 2.07 : 2.57, wide: 1.95,
  };
  let elapsed = 0, ball: Mesh | undefined, shared = false;
  function drop() {
    if (!ball) return;
    ball.removeFromParent();
    if (!shared) { ball.geometry.dispose(); (ball.material as MeshStandardMaterial).dispose(); }
    ball = undefined;
  }
  return {
    mood: 'play',
    enter(c) {
      drop();
      elapsed = 0; shared = false;
      const mesh = ball = new Mesh(new SphereGeometry(BALL, 32, 20), new MeshStandardMaterial({ color: skill === 'throw' ? 0xe8ded3 : 0xc75a20, roughness: 0.78 }));
      mesh.castShadow = mesh.receiveShadow = true;
      c.scene.add(mesh);
      if (skill !== 'throw' && typeof document !== 'undefined') void basketball().then(source => {
        if (ball !== mesh || !source) return;
        mesh.geometry.dispose(); mesh.material.dispose();
        ball.geometry = source.geometry; ball.material = source.material;
        shared = true;
      });
    },
    frame(dt, c) {
      elapsed = (elapsed + dt) % period;
      if (shot) {
        const t = START + elapsed, f = shotFrame('klay', t);
        if (t > 1.95) reset(f.pose.joints, t);
        c.pose(f.pose);
        if (ball) {
          // The incoming pass and follow-through leave the frame before the next shot.
          ball.visible = t > -0.7 && t < 0.93;
          ball.position.set(...f.ball);
          ball.quaternion.setFromAxisAngle(axis.set(...f.axis), f.spin);
        }
      } else {
        c.pose(demo.pose(elapsed));
        const b = demo.ball?.(elapsed);
        if (ball) {
          ball.visible = !!b && (pound || elapsed < 1.32);
          if (b) {
            ball.position.set(...b.at);
            ball.scale.setScalar(b.size);
            ball.rotation.x = pound ? elapsed / period * Math.PI * 2 : Math.max(0, elapsed - 1.03) * 35;
          }
        }
      }
      return camera;
    },
    leave: drop,
  };
}
