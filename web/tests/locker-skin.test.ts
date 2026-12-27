import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { setSortBounds } from '../src/cloud/human';

function clothing() {
  // A sleeve awaiting attachment to the athlete. Bones are unavailable until bind().
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 0, -1, 1, 0], 3));
  const mesh = new THREE.SkinnedMesh(g);
  mesh.frustumCulled = false;
  return mesh;
}

describe('sorting the locker before its skeleton is ready', () => {
  it('uses a finite resting sphere without asking for any bones', () => {
    const mesh = clothing(), skin = vi.spyOn(mesh, 'applyBoneTransform');
    setSortBounds(mesh);
    expect(skin).not.toHaveBeenCalled();
    expect(mesh.boundingSphere?.center.toArray()).toEqual([0, 0.5, 0]);
    expect(mesh.boundingSphere?.radius).toBeCloseTo(Math.sqrt(1.25));
    expect(mesh.boundingSphere).not.toBe(mesh.geometry.boundingSphere);
    const first = mesh.boundingSphere;
    setSortBounds(mesh);
    expect(mesh.boundingSphere).toBe(first);
  });
  it('leaves animated bounds alone when used for visibility culling', () => {
    const mesh = clothing();
    mesh.frustumCulled = true;
    setSortBounds(mesh);
    expect(mesh.boundingSphere).toBeNull();
  });
});
