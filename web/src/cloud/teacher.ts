import { jointAngle } from '../analysis';
import { J, type PoseFrame } from '../types';
import { move } from './moves';
import type { Cast, View } from './scene';
import type { Figure } from './figure';
import type { Ground } from './ground';

type Drill = 'pushup' | 'squat';
const quiet = { hip: 0, knee: 0, elbow: 0, hand: 0 };
const samples = new Map<Drill, PoseFrame[]>();

/** Reference poses are only for drawing. They never go to the counter or grader. */
export function teacherPose(id: Drill, frame: PoseFrame) {
  const bend = (side: number) => id === 'pushup'
    ? jointAngle(frame, J.leftShoulder + side, J.leftElbow + side, J.leftWrist + side)
    : jointAngle(frame, J.leftHip + side, J.leftKnee + side, J.leftAnkle + side);
  const angles = [bend(0), bend(1)].filter(a => Number.isFinite(a) && a > 0);
  if (!angles.length) return null;
  const angle = angles.reduce((a,b) => a + b, 0) / angles.length;
  // Keep the coach moving through the same phase. It reaches full depth
  // even if the player's bend stops a little short.
  const depth = Math.min(1, Math.max(0, (165 - angle) / 62));
  let poses = samples.get(id);
  if (!poses) {
    const down = (id === 'pushup' ? 2300 : 2700) * 0.45;
    poses = Array.from({ length: 61 }, (_, i) => move(id, down * i / 60));
    samples.set(id, poses);
  }
  return poses[Math.round(depth * 60)];
}

/** Reuse the stage's renderer and one lightweight rig across sets. */
export function withTeacher(base: View, drill: () => Drill | null): View {
  let rig: Figure | undefined, feet: Ground | undefined, loading = false;
  let labels: HTMLDivElement | undefined, last: PoseFrame | undefined;
  let active = false;
  function hide(c: Cast) {
    if (!active) return;
    active = false;
    if (rig) rig.group.visible = false;
    if (labels) labels.hidden = true;
    c.hero.group.position.set(0,0,0);
    last = undefined;
  }
  function prepare() {
    if (loading) return;
    loading = true;
    void Promise.all([import('./figure'), import('./ground')]).then(async ([{ Figure }, { Ground }]) => {
      const body = await Figure.load(0);
      feet = new Ground(body);
      rig = body;
    }).catch(() => { /* The lesson and its measurements work with the player's body alone. */ });
  }
  return {
    enter(c) { base.enter?.(c); },
    leave(c) {
      hide(c);
      rig?.group.removeFromParent();
      labels?.remove();
      base.leave?.(c);
    },
    frame(dt,c) {
      const shot = base.frame(dt,c), id = drill();
      if (id) prepare();
      const pose = id && c.live && rig && feet ? teacherPose(id, c.live) : null;
      if (!pose || !rig || !feet || !c.live) { hide(c); return shot; }
      active = true;
      if (!rig.group.parent) c.scene.add(rig.group);
      if (!labels) {
        labels = document.createElement('div');
        labels.style.cssText = 'position:absolute;inset:18% 0 auto;pointer-events:none;text-align:center;font:550 16px system-ui;color:var(--text);';
        for (const text of ['You', '3D coach']) {
          const label = document.createElement('span');
          label.textContent = text;
          label.style.cssText = 'display:inline-block;width:46%;text-shadow:none;';
          labels.append(label);
        }
      }
      if (!labels.parentNode) c.host.append(labels);
      labels.hidden = false;
      rig.group.visible = true;
      if (last !== pose) { feet.pose(pose, quiet); last = pose; }
      const press = id === 'pushup', offset = press ? 1.12 : 0.88;
      shot.yaw = 0.42;
      const x = Math.cos(shot.yaw) * offset, z = -Math.sin(shot.yaw) * offset;
      const hip = (f: PoseFrame, k: number) => (f.joints[J.leftHip * 3 + k] + f.joints[J.rightHip * 3 + k]) * 0.5;
      c.hero.group.position.set(-x - hip(c.live,0),0,-z - hip(c.live,2));
      // The demo already has a planted stance. Its hips must travel
      // over the fixed feet, rather than pulling the feet along.
      rig.group.position.set(x + (press ? 0.24 : 0.16), 0, z);
      shot.at.set(0, press ? 0.46 : 0.96, 0);
      shot.wide = press ? 4.55 : 3.65;
      shot.tall = press ? 1.55 : 2.35;
      return shot;
    },
  };
}
