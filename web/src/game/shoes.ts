import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Look } from './look';
import shoesUrl from './assets/shoes.glb?url';

type Finish = THREE.MeshPhysicalMaterialParameters & { bump: number };
const shade = (hex: string, k: number) => new THREE.Color(hex).multiplyScalar(k);

/** How each part of the shoe looks. The drawn detail in the texture is multiplied with these colours. */
const finish = (look: Look): Record<string, Finish> => ({
  upper: { color: look.shoe, roughness: 0.88, sheen: 0.25, sheenRoughness: 0.7, sheenColor: look.shoe, envMapIntensity: 0.75, bump: 1.1 },
  overlay: { color: shade(look.shoe, 0.94), roughness: 0.42, clearcoat: 0.18, clearcoatRoughness: 0.35, bump: 1 },
  accent: { color: look.accent, roughness: 0.4, clearcoat: 0.3, clearcoatRoughness: 0.28, bump: 1 },
  midsole: { color: look.sole, roughness: 0.74, specularIntensity: 0.6, envMapIntensity: 0.8, bump: 1 },
  outsole: { color: look.accent, roughness: 0.58, specularIntensity: 0.7, bump: 1 },
  lace: { color: look.lace, roughness: 0.84, sheen: 0.2, sheenRoughness: 0.6, sheenColor: look.lace, envMapIntensity: 0.8, bump: 1 },
  lining: { color: look.accent, roughness: 0.94, sheen: 0.3, sheenRoughness: 0.8, sheenColor: look.accent, envMapIntensity: 0.6, bump: 1 },
  sock: { color: look.sock, roughness: 0.95, sheen: 0.3, sheenRoughness: 0.85, sheenColor: look.sock, envMapIntensity: 0.7, bump: 1.2 },
});

const V3 = THREE.Vector3;
/** A place in the left shoe at rest: metres from the heel, to the outer side, and up. */
const spot = (u: number, v: number, y: number) => new V3(0.16 + 0.2759 * u + 0.9612 * v, y, -0.098 + 0.9612 * u - 0.2759 * v);
const HINGE = spot(0.165, 0.013, 0.012);
const TIP = [[0.195, -0.031, 0.002], [0.195, 0.071, 0.002], [0.225, -0.024, 0.008], [0.228, 0.052, 0.009], [0.245, -0.01, 0.013], [0.2505, 0.014, 0.0145]].map(([u, v, y]) => spot(u, v, y));

/** The athlete has no toe bones. These two bend the shoe at the ball of the foot, just enough to keep its tip out of the floor. */
class ShoeSkeleton extends THREE.Skeleton {
  toes: { bone: THREE.Bone; foot: THREE.Bone; side: number }[] = [];
  private p = new V3(); private h = new V3(); private axis = new V3(); private turn = new THREE.Matrix4();

  /** The bend, seen from the resting shoe. */
  private bend(side: number, angle: number) {
    const { h, axis } = this; h.copy(HINGE); h.x *= side; axis.set(-0.9612, 0, 0.2759 * side);
    return this.turn.makeRotationAxis(axis, angle).setPosition(h.sub(this.p.copy(h).applyAxisAngle(axis, angle)));
  }

  override update() {
    for (const { bone, foot, side } of this.toes ?? []) {
      const low = (angle: number) => {
        this.bend(side, angle);
        return Math.min(...TIP.map((t) => this.p.set(t.x * side, t.y, t.z).applyMatrix4(this.turn).applyMatrix4(foot.matrixWorld).y));
      };
      let a = 0, b = 0.75;
      if (low(0) < 0) for (let i = 0; i < 14; i++) { const m = (a + b) / 2; if (low(m) < 0) a = m; else b = m; }
      bone.matrixWorld.multiplyMatrices(foot.matrixWorld, this.bend(side, a));
    }
    super.update();
  }
}

let file: Promise<THREE.Group> | undefined;

/** Both shoes and socks, moved by the athlete's own foot and shin bones. */
export async function shoes(bones: Map<string, THREE.Bone>, look: Look): Promise<THREE.Group> {
  const scene = await (file ??= new GLTFLoader().loadAsync(shoesUrl).then((g) => g.scene));
  const group = new THREE.Group(), parts = finish(look);
  group.name = 'shoes';
  const toes = (['L', 'R'] as const).map((s) => ({ bone: new THREE.Bone(), foot: bones.get('foot.' + s)!, side: s === 'L' ? 1 : -1 }));
  let skeleton: ShoeSkeleton | undefined; // one for all parts, they share the same bones
  scene.traverse((o) => {
    if (!(o instanceof THREE.SkinnedMesh)) return;
    const src = o.material as THREE.MeshStandardMaterial, { bump, ...rest } = parts[src.name];
    for (const t of [src.map, src.normalMap]) if (t) t.anisotropy = 8;
    const m = new THREE.MeshPhysicalMaterial({ ...rest, map: src.map, normalMap: src.normalMap, normalScale: src.normalScale.clone().multiplyScalar(bump) });
    m.name = src.name;

    // The vertices already stand in the rest pose, so a bone's world matrix is all they need.
    if (!skeleton) {
      const order = o.skeleton.bones.map((b) => {
        const name = (b.userData.name as string | undefined) ?? b.name;
        if (name.startsWith('toe')) return toes[name.endsWith('L') ? 0 : 1].bone;
        return bones.get(name) ?? [...bones].find(([n]) => n.replace('.', '') === name)![1];
      });
      skeleton = new ShoeSkeleton(order, order.map(() => new THREE.Matrix4())); skeleton.toes = toes;
    }
    const mesh = new THREE.SkinnedMesh(o.geometry, m);
    mesh.name = src.name;
    mesh.bindMode = THREE.DetachedBindMode;
    mesh.bind(skeleton, new THREE.Matrix4());
    mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  });
  return group;
}
