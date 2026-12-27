import * as THREE from 'three';
import lightUrl from './assets/gym-light.jpg?url';
import mirrorUrl from './assets/gym-mirror.jpg?url';
import roomUrl from './assets/gym-room.bin?url';
import { FLOOR } from './gym-light';
import { floorMaterial, grain, roomMaterial } from './gym-look';

/** The brightest thing in the mirror map. */
export const GLOW = 14;
/** Its sides in dots, and those of the softest copy. */
export const SIDE = 256, SOFTEST = 8;
/** The room fits in a box of this half size, in metres. */
const REACH = 9;

const zip = async (b: Uint8Array<ArrayBuffer>, way: CompressionStream | DecompressionStream) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(way)).arrayBuffer());

/** Writes the room small: whole numbers, each kind of number together, and one byte for what a corner is made of. */
export async function pack(g: THREE.BufferGeometry) {
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), u = g.getAttribute('uv'), paint = g.getAttribute('paint'), feel = g.getAttribute('feel'), c = p.count, index = Uint16Array.from(g.index!.array);
  const looks: number[][] = [], known = new Map<string, number>(), place = new Int16Array(c * 3), spot = new Uint16Array(c * 2), way = new Int8Array(c * 3), look = new Uint8Array(c);
  for (let i = 0; i < c; i++) {
    for (let k = 0; k < 3; k++) { place[k * c + i] = Math.round((p.getComponent(i, k) / REACH) * 32767); way[k * c + i] = Math.round(n.getComponent(i, k) * 127); }
    for (let k = 0; k < 2; k++) spot[k * c + i] = Math.round(u.getComponent(i, k) * 65535);
    const of = [paint.getX(i), paint.getY(i), paint.getZ(i), feel.getX(i), feel.getY(i), feel.getZ(i)], key = of.join(); if (!known.has(key)) { known.set(key, looks.length); looks.push(of); } look[i] = known.get(key)!;
  }
  const parts = [new Uint32Array([c, index.length, looks.length]), Float32Array.from(looks.flat()), place, spot, index, way, look].map((a) => new Uint8Array(a.buffer)), all = new Uint8Array(parts.reduce((s, a) => s + a.length, 0)); let at = 0;
  for (const a of parts) { all.set(a, at); at += a.length; }
  return zip(all, new CompressionStream('gzip'));
}

/** Reads what pack() wrote. */
export async function unpack(b: Uint8Array<ArrayBuffer>) {
  const { buffer } = await zip(b, new DecompressionStream('gzip')), [c, many, kinds] = new Uint32Array(buffer, 0, 3); let at = 12;
  const take = <T>(A: { new (b: ArrayBuffer, at: number, n: number): T; BYTES_PER_ELEMENT: number }, n: number) => { const a = new A(buffer, at, n); at += n * A.BYTES_PER_ELEMENT; return a; };
  const looks = take(Float32Array, kinds * 6), place = take(Int16Array, c * 3), spot = take(Uint16Array, c * 2), index = take(Uint16Array, many), way = take(Int8Array, c * 3), look = take(Uint8Array, c), g = new THREE.BufferGeometry();
  const weave = (from: ArrayLike<number>, size: number, by: number) => { const out = new Float32Array(c * size); for (let k = 0; k < size; k++) for (let i = 0; i < c; i++) out[i * size + k] = from[k * c + i] * by; return new THREE.BufferAttribute(out, size); };
  const made = (first: number) => { const out = new Float32Array(c * 3); for (let i = 0; i < c; i++) for (let k = 0; k < 3; k++) out[i * 3 + k] = looks[look[i] * 6 + first + k]; return new THREE.BufferAttribute(out, 3); };
  g.setAttribute('position', weave(place, 3, REACH / 32767)); g.setAttribute('normal', weave(way, 3, 1 / 127)); g.setAttribute('uv', weave(spot, 2, 1 / 65535)); g.setAttribute('paint', made(0)); g.setAttribute('feel', made(3));
  g.setIndex(new THREE.BufferAttribute(index, 1)); return g;
}

/** A picture whose dots are numbers and not colours. It is unpacked beside the page, not in its way. */
const picture = async (url: string) => createImageBitmap(await (await fetch(url)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });

/** Mario's room with our materials and the light worked out beforehand, in world directions. */
export async function roomOf(anisotropy: number) {
  const [shape, lit] = await Promise.all([fetch(roomUrl).then(async (r) => unpack(new Uint8Array(await r.arrayBuffer()))), picture(lightUrl)]);
  const light = new THREE.Texture(lit); light.flipY = false; light.generateMipmaps = false; light.minFilter = light.magFilter = THREE.LinearFilter; light.needsUpdate = true;
  const dirt = grain(anisotropy), group = new THREE.Group(), floor = new THREE.Mesh(new THREE.PlaneGeometry(FLOOR, FLOOR).rotateX(-Math.PI / 2), floorMaterial(light, dirt, anisotropy));
  // His players face +z. A jump runs along +x, so his room makes a quarter turn.
  group.rotation.y = Math.PI / 2; floor.receiveShadow = true; group.add(new THREE.Mesh(shape, roomMaterial(light, dirt)), floor);
  return { group, dirt };
}

/** What the athlete's metal mirrors: a cube of six sides, with softer copies for rougher metal, ready for three. */
export async function shine(url = mirrorUrl) {
  const b = await picture(url), c = new OffscreenCanvas(b.width, b.height).getContext('2d', { willReadFrequently: true })!; c.drawImage(b, 0, 0); b.close();
  const from = c.getImageData(0, 0, c.canvas.width, c.canvas.height).data, wide = c.canvas.width, half = Uint16Array.from({ length: 256 }, (_, i) => THREE.DataUtils.toHalfFloat((i / 255) ** 3 * GLOW)), one = THREE.DataUtils.toHalfFloat(1);
  const sides = Array.from({ length: 6 }, (_, side) => {
    const mipmaps: { data: Uint16Array; width: number; height: number }[] = [];
    for (let n = SIDE, top = 0; n >= SOFTEST; top += n, n /= 2) {
      const data = new Uint16Array(n * n * 4);
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = ((top + y) * wide + side * n + x) * 4, j = (y * n + x) * 4; data[j] = half[from[i]]; data[j + 1] = half[from[i + 1]]; data[j + 2] = half[from[i + 2]]; data[j + 3] = one; }
      mipmaps.push({ data, width: n, height: n });
    }
    return { width: SIDE, height: SIDE, mipmaps };
  });
  // Three takes finished softer copies only from the class for packed pictures. The numbers in it are plain half floats.
  const t = new THREE.CompressedCubeTexture(sides as never, THREE.RGBAFormat as never, THREE.HalfFloatType);
  t.mipmaps = sides[0].mipmaps as never; t.isPMREMTexture = true; t.colorSpace = THREE.LinearSRGBColorSpace; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true;
  return t;
}
