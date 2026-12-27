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

let file: Promise<THREE.Group> | undefined;

/** Both shoes and socks, moved by the athlete's own foot and shin bones. */
export async function shoes(bones: Map<string, THREE.Bone>, look: Look): Promise<THREE.Group> {
  const scene = await (file ??= new GLTFLoader().loadAsync(shoesUrl).then((g) => g.scene));
  const group = new THREE.Group(), parts = finish(look);
  group.name = 'shoes';
  scene.traverse((o) => {
    if (!(o instanceof THREE.SkinnedMesh)) return;
    const src = o.material as THREE.MeshStandardMaterial, { bump, ...rest } = parts[src.name];
    for (const t of [src.map, src.normalMap]) if (t) t.anisotropy = 8;
    const m = new THREE.MeshPhysicalMaterial({ ...rest, map: src.map, normalMap: src.normalMap, normalScale: src.normalScale.clone().multiplyScalar(bump) });
    m.name = src.name;

    // The vertices already stand in the rest pose, so a bone's world matrix is all they need.
    const order = o.skeleton.bones.map((b) => {
      const name = (b.userData.name as string | undefined) ?? b.name;
      return bones.get(name) ?? [...bones].find(([n]) => n.replace('.', '') === name)![1];
    });
    const mesh = new THREE.SkinnedMesh(o.geometry, m);
    mesh.name = src.name;
    mesh.bindMode = THREE.DetachedBindMode;
    mesh.bind(new THREE.Skeleton(order, order.map(() => new THREE.Matrix4())), new THREE.Matrix4());
    mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  });
  return group;
}
