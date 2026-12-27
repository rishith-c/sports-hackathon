import { Matrix4, Quaternion, Vector3 } from 'three';

/**
 * A room made with a formula, written as the .ply that SHARP writes, to test the drawer without the model: a tiled floor,
 * a patterned wall, two side walls, a box, a ball and a pole. The camera sits at 0, looks along +z, y points down.
 */
export interface RoomPlan { dots: number; eye: number; tilt: number; wall: number }
export const ROOM: RoomPlan = { dots: 1_180_000, eye: 1.3, tilt: 0.14, wall: 6.5 };

export function room({ dots, eye, tilt, wall }: RoomPlan = ROOM): ArrayBuffer {
  let seed = 7;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const width = 1536, height = 1024, focal = 1100, names = ['x', 'y', 'z', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3'];
  const head = `ply\nformat binary_little_endian 1.0\nelement vertex ${dots}\n${names.map((n) => `property float ${n}\n`).join('')}element extrinsic 16\nproperty float extrinsic\nelement intrinsic 9\nproperty float intrinsic\nelement image_size 2\nproperty uint image_size\nend_header\n`;
  const text = new TextEncoder().encode(head), file = new ArrayBuffer(text.length + dots * 56 + 64 + 36 + 8), v = new DataView(file);
  new Uint8Array(file).set(text);
  const side = 2.6, high = 2.9, out = new Vector3(0, 0, 1), q = new Quaternion(), n = new Vector3(), p = new Vector3(), d = new Vector3(), best = new Vector3(), look = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), tilt), back = look.clone().invert();
  const cols = Math.ceil(Math.sqrt((dots * width) / height)), rows = Math.ceil(dots / cols);
  // World here: x right, y up, z away from the camera, floor at 0. Every dot is the first thing its ray hits, as in a photo.
  for (let i = 0; i < dots; i++) {
    const u = ((i % cols) + rnd()) / cols, w = (Math.floor(i / cols) + rnd()) / rows;
    // Looking down by `tilt`.
    d.set((u - 0.5) * width / focal, (w - 0.5) * height / focal, 1).applyQuaternion(back); d.y = -d.y;
    let t = Infinity, c = [0.5, 0.5, 0.5];
    const hit = (k: number, nx: number, ny: number, nz: number, col: () => number[]) => { if (k > 0.05 && k < t) { t = k; n.set(nx, ny, nz); p.set(d.x * k, eye + d.y * k, d.z * k); c = col(); } };
    hit(-eye / d.y, 0, 1, 0, () => ((Math.floor(p.x / 0.5) + Math.floor(p.z / 0.5)) % 2 ? [0.55, 0.4, 0.27] : [0.66, 0.5, 0.35]));
    hit((high - eye) / d.y, 0, -1, 0, () => [0.86, 0.86, 0.84]);
    hit(wall / d.z, 0, 0, -1, () => { const r = Math.hypot(p.x - 0.9, p.y - 1.75); return r < 0.55 ? (Math.floor(r / 0.11) % 2 ? [0.85, 0.25, 0.15] : [0.96, 0.94, 0.9]) : Math.floor((p.x + p.y) / 0.3) % 2 ? [0.42, 0.52, 0.6] : [0.5, 0.6, 0.68]; });
    hit(-side / d.x, 1, 0, 0, () => (Math.abs(p.z - 4) < 0.8 && Math.abs(p.y - 1.7) < 0.6 ? [1, 1, 0.97] : [0.74, 0.71, 0.66]));
    hit(side / d.x, -1, 0, 0, () => [0.74, 0.71, 0.66]);
    // A box on the floor on the right.
    const near = (1.9 - 0) / d.z; best.set(d.x * near, eye + d.y * near, 1.9);
    if (best.x > 0.62 && best.x < 1.12 && best.y < 0.5 && best.y > 0) hit(near, 0, 0, -1, () => [0.2, 0.42, 0.3]);
    const lid = (0.5 - eye) / d.y; best.set(d.x * lid, 0.5, d.z * lid);
    if (best.x > 0.62 && best.x < 1.12 && best.z > 1.9 && best.z < 2.4) hit(lid, 0, 1, 0, () => [0.3, 0.55, 0.4]);
    // A ball at the back left.
    const b = new Vector3(1.5, eye - 0.4, -4.6), a = d.lengthSq(), h = d.x * b.x + d.y * b.y + d.z * b.z, k = h * h - a * (b.lengthSq() - 0.16);
    if (k > 0) { const s = (-h - Math.sqrt(k)) / a; hit(s, (d.x * s + b.x) / 0.4, (d.y * s + b.y) / 0.4, (d.z * s + b.z) / 0.4, () => [0.9, 0.55, 0.12]); }
    // How far apart the dots are on this surface: wider where it is seen at a slant.
    const far = Math.hypot(p.x, p.y - eye, p.z), step = (d.z ? far / Math.sqrt(d.lengthSq()) : far) / focal * Math.sqrt((width * height) / dots), slant = Math.max(0.12, Math.abs(n.dot(d)) / Math.sqrt(a));
    const s1 = 0.62 * step, s2 = Math.min(0.62 * step / slant, 0.62 * step * 5);
    // The dot's third direction is the surface's, the second runs away from the camera along it.
    const nn = new Vector3(n.x, -n.y, n.z).applyQuaternion(look), dd = new Vector3(d.x, -d.y, d.z).applyQuaternion(look);
    const long = dd.addScaledVector(nn, -dd.dot(nn)); if (long.lengthSq() < 1e-8) long.set(1, 0, 0).addScaledVector(nn, -nn.x); long.normalize();
    const x = new Vector3().crossVectors(long, nn); q.setFromRotationMatrix(basis(x, long, nn));
    const at = p.set(p.x, eye - p.y, p.z).applyQuaternion(look), shade = 0.82 + 0.18 * Math.abs(n.dot(out)) + (n.y > 0 ? 0.1 : 0);
    [at.x, at.y, at.z, ...c.map((e) => (Math.min(1, e * shade) - 0.5) / 0.28209479177387814), Math.log(0.93 / 0.07), Math.log(s1), Math.log(s2), Math.log(s1 * 0.12), q.w, q.x, q.y, q.z].forEach((e, j) => v.setFloat32(text.length + i * 56 + j * 4, e, true));
  }
  let o = text.length + dots * 56 + 64;
  for (const e of [focal, 0, width / 2, 0, focal, height / 2, 0, 0, 1]) { v.setFloat32(o, e, true); o += 4; }
  v.setUint32(o, width, true); v.setUint32(o + 4, height, true);
  return file;
}

const basis = (x: Vector3, y: Vector3, z: Vector3) => new Matrix4().makeBasis(x, y, z);
