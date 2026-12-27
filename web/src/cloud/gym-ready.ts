import * as THREE from 'three';
import type { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';

/**
 * Builds every shader before the first picture, side by side and without holding up the page. A shader depends on where it draws to,
 * so this has to happen with the composer's own picture as the target. With the screen as the target all of them are built twice.
 */
export async function ready(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, composer: EffectComposer) {
  const sheets = new THREE.Scene(), flat = new THREE.PlaneGeometry(2, 2), seen = new Set<THREE.Material>();
  for (const pass of composer.passes) for (const v of Object.values(pass).flat()) if (v instanceof THREE.Material && !seen.has(v)) { seen.add(v); sheets.add(new THREE.Mesh(flat, v)); }
  const was = renderer.getRenderTarget();
  renderer.setRenderTarget(composer.renderTarget1);
  const built = [renderer.compileAsync(scene, camera), renderer.compileAsync(sheets, camera)];
  renderer.setRenderTarget(was);
  await Promise.all(built); flat.dispose();
}
