import { describe, expect, it, vi } from 'vitest';
import { type Material, Mesh, PerspectiveCamera, Scene, Vector3 } from 'three';
import { ballView } from '../src/cloud/ball-view';
import type { Cast } from '../src/cloud/scene';
import { BALL, END, START } from '../src/game/shot';
import { DEMOS } from '../src/arena/demos';
import { J, type PoseFrame } from '../src/types';

function preview(skill: 'shot' | 'pound' | 'throw') {
  let pose!: PoseFrame;
  const view = ballView(skill), scene = new Scene();
  const cast = { scene, pose: (f: PoseFrame) => { pose = f; } } as Cast;
  view.enter!(cast);
  const mesh = scene.children[0] as Mesh;
  const frame = (dt: number) => ({ camera: view.frame(dt, cast), pose });
  return { frame, scene, mesh, leave: () => view.leave!(cast) };
}
const at = (f: PoseFrame, i: number) => new Vector3().fromArray(f.joints, i * 3);

describe('Sports ball previews', () => {
  for (const id of ['shot', 'pound', 'throw'] as const) {
    it(id + ' keeps the athlete in frame and closes the loop without a jump', () => {
      const { frame, leave } = preview(id);
      const first = frame(0), period = id === 'shot' ? END - START : DEMOS[id].long;
      const { at: centre, rise, yaw, tall } = first.camera;
      // Same 30° vertical lens as CourtStage, with the sports page's insets.
      const camera = new PerspectiveCamera(30, 1.6, .05, 60);
      const d = tall / (2 * Math.tan(Math.PI / 12));
      camera.position.copy(centre).addScaledVector(new Vector3(Math.sin(yaw) * Math.cos(rise), Math.sin(rise), Math.cos(yaw) * Math.cos(rise)), d);
      camera.lookAt(centre); camera.updateMatrixWorld();
      let last = first.pose, worst = 0;
      for (let i = 1; i < 120; i++) {
        const f = frame(period / 120).pose;
        for (const joint of Object.values(J)) {
          const p = at(f, joint).project(camera);
          worst = Math.max(worst, Math.abs(p.x), Math.abs(p.y));
        }
        last = f;
      }
      expect(worst).toBeLessThan(1);
      expect(at(first.pose, J.nose).y).toBeGreaterThan(at(first.pose, J.leftHip).y);
      for (const joint of Object.values(J)) expect(at(last, joint).distanceTo(at(first.pose, joint))).toBeLessThan(.07);
      leave();
    });
    it(id + ' shares the correct wrist position at contact and cleans up on a switch', () => {
      const { frame, scene, mesh, leave } = preview(id);
      const f = frame(id === 'shot' ? -START : id === 'throw' ? .85 : .06).pose;
      expect(mesh.visible).toBe(true);
      const d = at(f, J.rightWrist).distanceTo(mesh.position);
      expect(d).toBeGreaterThan(BALL * mesh.scale.x);
      expect(d).toBeLessThan(.235);
      const geo = vi.spyOn(mesh.geometry, 'dispose'), mat = vi.spyOn(mesh.material as Material, 'dispose');
      leave(); leave();
      expect(scene.children).toHaveLength(0);
      expect(geo).toHaveBeenCalledOnce(); expect(mat).toHaveBeenCalledOnce();
    });
  }
  it('bounces at the floor, detaches from the palm, then returns', () => {
    const { frame, mesh, leave } = preview('pound');
    let low = Infinity, far = 0;
    for (let i = 0; i < 60; i++) {
      const f = frame(DEMOS.pound.long / 60).pose;
      low = Math.min(low, mesh.position.y);
      far = Math.max(far, at(f, J.rightWrist).distanceTo(mesh.position));
    }
    expect(low).toBeGreaterThanOrEqual(BALL); expect(low).toBeLessThan(BALL + .04);
    expect(far).toBeGreaterThan(.3);
    leave();
  });
});
