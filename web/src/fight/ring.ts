import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HIGH, Shade } from './platform';
import { PLATFORM } from './types';

const HALF = PLATFORM / 2, REAR = -1.32, FRONT = 1.02;
const WHITE = '#f9fafc', INK = '#424958', SILVER = '#bcc4ce', ORANGE = '#ff5a1f', BLUE = '#265bdc';

/** Bake the architecture once. All the canvas, pads, stitching and hardware draw together. */
class Batch {
  private parts: THREE.BufferGeometry[] = [];
  add(source: THREE.BufferGeometry, colour: string, x: number, y: number, z: number) {
    const g = source.index ? source.toNonIndexed() : source;
    g.deleteAttribute('uv');
    g.translate(x, y, z);
    const n = g.getAttribute('position').count, colors = new Float32Array(n * 3);
    const c = new THREE.Color(colour);
    for (let i = 0; i < n; i++) c.toArray(colors, 3 * i);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.parts.push(g);
  }
  box(colour: string, x: number, y: number, z: number, w: number, h: number, d: number, radius = 0) {
    this.add(radius ? new RoundedBoxGeometry(w, h, d, 2, radius) : new THREE.BoxGeometry(w, h, d), colour, x, y, z);
  }
  mesh(lit: boolean) {
    const material = lit
      ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.63, envMapIntensity: 0.46 })
      : new THREE.MeshBasicMaterial({ vertexColors: true });
    const mesh = new THREE.Mesh(mergeGeometries(this.parts), material);
    mesh.receiveShadow = lit;
    return mesh;
  }
}

/** Open on the camera side and at the two ends where the rules allow knockouts. */
export function ring() {
  const group = new THREE.Group(), shade = new Shade(), mat = new Batch(), hall = new Batch(), lights = new Batch();
  group.position.y = HIGH;
  const depth = FRONT - REAR + 0.36, z = FRONT + 0.02 - depth / 2;
  mat.box(WHITE, 0, -0.054, z, PLATFORM, 0.108, depth, 0.046);
  mat.box(INK, 0, -0.12, z, PLATFORM - 0.027, 0.036, depth - 0.025, 0.012);
  // A pale apron leaves the scores readable. Recessed plinth and two stitched seams.
  mat.box('#e1e6ea', 0, -0.37, z, PLATFORM - 0.04, 0.47, depth - 0.03, 0.045);
  mat.box('#cbd2d9', 0, -(HIGH + 0.59) / 2, z, PLATFORM - 0.27, HIGH - 0.59, depth - 0.18, 0.074);
  for (const y of [-0.19, -0.555]) mat.box(SILVER, 0, y, FRONT + 0.006, PLATFORM - 0.21, 0.008, 0.005);
  for (const [r, w, colour] of [[0.48, 0.019, INK], [0.543, 0.007, SILVER]] as const) {
    mat.add(new THREE.RingGeometry(r, r + w, 80).rotateX(-Math.PI / 2), colour, 0, 0.002, 0);
  }
  for (const s of [-1, 1]) {
    const colour = s < 0 ? ORANGE : BLUE, x = s * (HALF - 0.17);
    // Edge marks follow the game's knock-out limits.
    mat.box(colour, x, 0.001, -0.16, 0.085, 0.002, 2.21);
    mat.box(colour, x, -0.054, FRONT + 0.021, 0.085, 0.083, 0.004);
    mat.box(SILVER, x - s * 0.094, 0.001, -0.16, 0.014, 0.002, 2.21);
    mat.box(SILVER, 1.15 * s, 0.001, 0, 0.04, 0.002, 0.58);
    // Paired padded uprights, compression bands, a steel foot and four turnbuckles.
    mat.add(new THREE.CylinderGeometry(0.07, 0.07, 1.59, 20), INK, x, 0.795, REAR);
    mat.add(new THREE.CylinderGeometry(0.123, 0.136, 0.075, 20), SILVER, x, 0.0375, REAR);
    mat.box(colour, x, 0.9, REAR + 0.066, 0.24, 1.43, 0.21, 0.066);
    for (const y of [0.286, 1.497]) mat.box(WHITE, x, y, REAR + 0.066, 0.245, 0.043, 0.217, 0.02);
    for (let i = 0; i < 3; i++) {
      mat.add(new THREE.BoxGeometry(0.118, 0.024, 0.007).rotateZ(-s * 0.42), WHITE, x, 0.835 + i * 0.065, REAR + 0.172);
    }
    for (let i = 0; i < 4; i++) {
      const y = 0.355 + i * 0.316;
      mat.add(new THREE.CylinderGeometry(0.045, 0.045, 0.26, 12).rotateZ(Math.PI / 2), colour, x - 0.21 * s, y, REAR);
      mat.add(new THREE.CylinderGeometry(0.033, 0.033, 0.056, 12).rotateZ(Math.PI / 2), SILVER, x - 0.363 * s, y, REAR);
    }
    mat.box('#9ca5af', 1.22 * s, 0.796, REAR, 0.034, 1.016, 0.026);
  }
  // Slight sag between the buckles, kept behind both sets of gloves.
  for (let i = 0; i < 4; i++) {
    const y = 0.355 + i * 0.316, x = HALF - 0.54;
    const cable = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-x, y, 0), new THREE.Vector3(0, y - 0.087, 0), new THREE.Vector3(x, y, 0));
    mat.add(new THREE.TubeGeometry(cable, 24, 0.018, 8), i % 2 ? '#8e97a6' : '#c7cdd6', 0, 0, REAR);
  }

  // Daylight arena. Architectural tiers recede behind the ring, clear in the middle
  // so that a glove never disappears against the bank of strip lights.
  hall.box('#edf0f3', 0, 1, -6.9, 38, 15, 0.16);
  for (let i = 0; i < 7; i++) {
    const y = -1.65 + i * 0.29, back = -3.28 - i * 0.36;
    hall.box('#d3d9df', 0, y, back, 30, 0.32, 0.43);
    hall.box('#f9fafb', 0, y + 0.155, back + 0.023, 30, 0.055, 0.45);
  }
  for (let i = -12; i <= 12; i++) {
    const x = i * 1.18;
    hall.box('#e2e6e9', x, 2.12, -6.68, 0.07, 6.16, 0.38);
    if (Math.abs(i) < 2) continue;
    hall.box('#c0c8d1', x, 2.93, -6.23, 1.09, 0.51, 0.33, 0.042);
    for (let j = -1; j <= 1; j++) lights.box('#ffffff', x, 2.93 + j * 0.139, -6.054, 0.969, 0.096, 0.044);
  }
  group.add(hall.mesh(true), lights.mesh(false), mat.mesh(true), shade.mesh);
  return { group, shade };
}
