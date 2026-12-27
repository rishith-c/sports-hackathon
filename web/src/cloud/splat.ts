import * as THREE from 'three';

/**
 * Draws a scene made of soft 3D dots (a Gaussian splat) inside our own WebGL stage. three has one too, but only for WebGPU.
 *
 * The dots are drawn into their own picture, in linear light, from far to near. That picture goes behind the athlete, and a
 * second one with only what stands nearer than the athlete goes over them. So the athlete keeps clean edges, and the dots
 * are not drawn at the full size of the screen, which is what makes over a million of them fast enough.
 */

/** What a .ply holds. Positions as in the file: SHARP's x is right, y is down, z is forward, in about metres. */
export interface Cloud {
  count: number;
  xyz: Float32Array;
  /** Red, green, blue and how solid, 0 to 255. The colours are sRGB, as in the photo. */
  rgba: Uint8Array;
  /** The size along the dot's three own directions, in metres. */
  size: Float32Array;
  /** How the dot is turned: x, y, z, w. */
  turn: Float32Array;
  /** The photo it was made from: its size and focal length in pixels. Only SHARP writes this. */
  photo: { width: number; height: number; focal: number } | null;
}

const BYTES: Record<string, number> = { char: 1, uchar: 1, int8: 1, uint8: 1, short: 2, ushort: 2, int16: 2, uint16: 2, int: 4, uint: 4, int32: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 };
const read = (v: DataView, at: number, type: string) => {
  switch (type) {
    case 'float': case 'float32': return v.getFloat32(at, true);
    case 'double': case 'float64': return v.getFloat64(at, true);
    case 'uchar': case 'uint8': return v.getUint8(at);
    case 'char': case 'int8': return v.getInt8(at);
    case 'ushort': case 'uint16': return v.getUint16(at, true);
    case 'short': case 'int16': return v.getInt16(at, true);
    case 'uint': case 'uint32': return v.getUint32(at, true);
    default: return v.getInt32(at, true);
  }
};
/** The first colour of spherical harmonics. */
const SH = 0.28209479177387814;
/** Less solid than this cannot be seen, so it is left out. */
const FAINT = 0.004;

/** Reads the usual 3D Gaussian .ply: x y z, f_dc_0..2, opacity, scale_0..2, rot_0..3. Anything else in it is skipped. */
export function readPly(file: ArrayBuffer): Cloud {
  const top = new TextDecoder('latin1').decode(new Uint8Array(file, 0, Math.min(file.byteLength, 65536))), stop = top.indexOf('end_header');
  if (!top.startsWith('ply') || stop < 0) throw new Error('This is not a .ply file.');
  if (!/format binary_little_endian/.test(top)) throw new Error('This .ply is stored in a way we do not read.');
  const parts: { name: string; count: number; stride: number; at: Map<string, { off: number; type: string }> }[] = [];
  for (const line of top.slice(0, stop).split(/\r?\n/)) {
    const w = line.trim().split(/\s+/);
    if (w[0] === 'element') parts.push({ name: w[1], count: Number(w[2]), stride: 0, at: new Map() });
    else if (w[0] === 'property') {
      const p = parts[parts.length - 1];
      if (!p || !BYTES[w[1]]) throw new Error('This .ply is stored in a way we do not read.');
      p.at.set(w[2], { off: p.stride, type: w[1] }); p.stride += BYTES[w[1]];
    }
  }
  const view = new DataView(file), begin = new Map<string, number>();
  let at = top.indexOf('\n', stop) + 1;
  for (const p of parts) { begin.set(p.name, at); at += p.count * p.stride; }
  if (at > file.byteLength) throw new Error('This .ply is cut off.');
  const dots = parts.find((p) => p.name === 'vertex');
  if (!dots) throw new Error('This .ply has no dots in it.');
  const col = (n: string) => { const c = dots.at.get(n); if (!c) throw new Error(`This .ply has no ${n}.`); return c; };
  const P = ['x', 'y', 'z'].map(col), C = ['f_dc_0', 'f_dc_1', 'f_dc_2'].map(col), S = ['scale_0', 'scale_1', 'scale_2'].map(col), O = col('opacity');
  // The file has w first.
  const Q = ['rot_1', 'rot_2', 'rot_3', 'rot_0'].map(col);
  const xyz = new Float32Array(dots.count * 3), rgba = new Uint8Array(dots.count * 4), size = new Float32Array(dots.count * 3), turn = new Float32Array(dots.count * 4);
  let n = 0;
  for (let i = 0, o = begin.get('vertex')!; i < dots.count; i++, o += dots.stride) {
    const get = (c: { off: number; type: string }) => read(view, o + c.off, c.type);
    const solid = 1 / (1 + Math.exp(-get(O))), x = get(P[0]), y = get(P[1]), z = get(P[2]);
    if (!(solid > FAINT) || !Number.isFinite(x + y + z)) continue;
    xyz[n * 3] = x; xyz[n * 3 + 1] = y; xyz[n * 3 + 2] = z;
    for (let k = 0; k < 3; k++) { rgba[n * 4 + k] = Math.round(255 * Math.min(1, Math.max(0, 0.5 + SH * get(C[k])))); size[n * 3 + k] = Math.exp(get(S[k])); }
    rgba[n * 4 + 3] = Math.max(1, Math.round(255 * solid));
    const q = Q.map(get), l = Math.hypot(...q) || 1;
    for (let k = 0; k < 4; k++) turn[n * 4 + k] = q[k] / l;
    n++;
  }
  const num = (name: string, i: number) => { const p = parts.find((e) => e.name === name); if (!p || i >= p.count) return NaN; const c = [...p.at.values()][0]; return read(view, begin.get(name)! + i * p.stride + c.off, c.type); };
  const width = num('image_size', 0), height = num('image_size', 1), focal = num('intrinsic', 0);
  return { count: n, xyz: xyz.slice(0, n * 3), rgba: rgba.slice(0, n * 4), size: size.slice(0, n * 3), turn: turn.slice(0, n * 4), photo: width > 0 && height > 0 && focal > 0 ? { width, height, focal } : null };
}

/**
 * Puts the dots in order from far to near. `row` is the row of the model-view matrix that gives a dot's z, which is below 0
 * in front of the camera. Steps are fine close by and coarse far away. Kept free of anything around it, because it also runs
 * as the worker. Gives back how many dots lie further away than `body` metres.
 */
export function sortFarToNear(xyz: Float32Array, row: number[], body: number, order: Uint32Array, keys: Uint16Array): number {
  const n = keys.length, [a, b, c, d] = row, NEAR = 0.05, counts = new Uint32Array(65537);
  for (let i = 0; i < n; i++) {
    const deep = -(a * xyz[i * 3] + b * xyz[i * 3 + 1] + c * xyz[i * 3 + 2] + d);
    const k = deep > NEAR ? (65535 * NEAR) / deep : 65535;
    keys[i] = 65535 * Math.sqrt(k / 65535); counts[keys[i] + 1]++;
  }
  for (let k = 0; k < 65536; k++) counts[k + 1] += counts[k];
  const near = counts[Math.min(65535, Math.floor(65535 * Math.sqrt(NEAR / Math.max(body, NEAR))))];
  for (let i = 0; i < n; i++) order[counts[keys[i]]++] = i;
  return near;
}

function sorter(xyz: Float32Array): Worker {
  const code = `const sort = ${sortFarToNear.toString()}; let xyz, keys;
    onmessage = ({ data: m }) => { if (m.xyz) { xyz = m.xyz; keys = new Uint16Array(xyz.length / 3); return; }
      const near = sort(xyz, m.row, m.body, m.order, keys); postMessage({ order: m.order, near }, [m.order.buffer]); };`;
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' })), w = new Worker(url);
  URL.revokeObjectURL(url);
  const copy = xyz.slice(); w.postMessage({ xyz: copy }, [copy.buffer]);
  return w;
}

// --- The stage's film curve, backwards -------------------------------------------------------------------------------

// three's ACES curve. The numbers are the ones in its shader.
const INTO = new THREE.Matrix3().set(0.59719, 0.35458, 0.04823, 0.076, 0.90834, 0.01566, 0.0284, 0.13383, 0.83777).invert();
const OUT = new THREE.Matrix3().set(1.60475, -0.53108, -0.07367, -0.10208, 1.10813, -0.00605, -0.00327, -0.07276, 1.07602).invert();
/** Just under what the stage's bloom picks up. White paper ends up as 248 of 255. */
const TOP = 0.935;
const UNFILM = /* glsl */ `
uniform mat3 into, outof; uniform float exposure;
vec3 unfilm(vec3 c) {
  if (exposure <= 0.) return c;
  vec3 y = clamp(outof * c, 0., ${TOP}), A = 1. - .983729 * y, B = .0245786 - .4329510 * y, C = .000090537 + .238081 * y;
  return max(into * ((sqrt(B * B + 4. * A * C) - B) / (2. * A)) * .6 / exposure, 0.);
}`;
/** The light the stage must be given so that this colour of the photo, in linear light, comes out again. */
export function unfilm(c: THREE.Color, exposure: number): THREE.Color {
  const v = new THREE.Vector3(c.r, c.g, c.b).applyMatrix3(OUT);
  const back = (u: number) => { const y = Math.min(TOP, Math.max(0, u)), A = 1 - 0.983729 * y, B = 0.0245786 - 0.432951 * y, C = 0.000090537 + 0.238081 * y; return (Math.sqrt(B * B + 4 * A * C) - B) / (2 * A); };
  v.set(back(v.x), back(v.y), back(v.z)).applyMatrix3(INTO).multiplyScalar(0.6 / exposure);
  return c.setRGB(Math.max(0, v.x), Math.max(0, v.y), Math.max(0, v.z));
}

// --- Drawing ---------------------------------------------------------------------------------------------------------

/** How many dots lie in one row of a data picture. */
const WIDE = 2048;
/** Sizes are kept as 16 bits of their logarithm, from e^-14 to e^6 metres. */
const LOW = -14, SPAN = 20;

/**
 * The shape of a dot in the picture: a 2x2 spread, in pixels squared. m is the model-view matrix, axes are the dot's own
 * three directions times their sizes, and lens is half the picture in pixels times the projection's first two numbers.
 */
const SPREAD = /* glsl */ `
vec3 spread(vec3 v, mat3 axes, vec2 lens) {
  float z = -v.z;
  vec3 r = vec3(lens.x / z, 0., lens.x * v.x / (z * z)) * axes, u = vec3(0., lens.y / z, lens.y * v.y / (z * z)) * axes;
  return vec3(dot(r, r), dot(r, u), dot(u, u));
}`;
/** The same sum in plain numbers, for the tests: how wide, how tilted, how tall. */
export function spread(at: THREE.Vector3, axes: THREE.Matrix3, lens: THREE.Vector2): [number, number, number] {
  const z = -at.z, back = axes.clone().transpose();
  const r = new THREE.Vector3(lens.x / z, 0, (lens.x * at.x) / (z * z)).applyMatrix3(back), u = new THREE.Vector3(0, lens.y / z, (lens.y * at.y) / (z * z)).applyMatrix3(back);
  return [r.dot(r), r.dot(u), u.dot(u)];
}

const DOT_VERTEX = /* glsl */ `
precision highp usampler2D;
uniform usampler2D order, place, shape; uniform int from; uniform vec2 half2; uniform mat4 stand; uniform bool over;
varying vec2 at; varying vec4 tint;
${SPREAD}
void main() {
  gl_Position = vec4(0., 0., 2., 1.); at = vec2(0.); tint = vec4(0.);
  int k = gl_InstanceID + from; uint id = texelFetch(order, ivec2(k % ${WIDE}, k / ${WIDE}), 0).r;
  ivec2 cell = ivec2(int(id) % ${WIDE}, int(id) / ${WIDE});
  uvec4 a = texelFetch(place, cell, 0); vec3 c = uintBitsToFloat(a.xyz), v = (modelViewMatrix * vec4(c, 1.)).xyz;
  if (v.z > -.05) return;
  // Over the athlete: only what is nearer than they are and not the floor they stand on.
  if (over && (stand * vec4(c, 1.)).y < .07) return;
  uvec4 b = texelFetch(shape, cell, 0);
  vec4 q = vec4(unpackSnorm2x16(b.x), unpackSnorm2x16(b.y)); q /= length(q);
  vec3 s = exp(vec3(unpackUnorm2x16(b.z), unpackUnorm2x16(b.w).x) * ${SPAN.toFixed(1)} + ${LOW.toFixed(1)});
  vec3 q2 = q.xyz * 2.; float xx = q.x * q2.x, yy = q.y * q2.y, zz = q.z * q2.z, xy = q.x * q2.y, xz = q.x * q2.z, yz = q.y * q2.z, wx = q.w * q2.x, wy = q.w * q2.y, wz = q.w * q2.z;
  mat3 axes = mat3(modelViewMatrix) * mat3((1. - yy - zz) * s.x, (xy + wz) * s.x, (xz - wy) * s.x, (xy - wz) * s.y, (1. - xx - zz) * s.y, (yz + wx) * s.y, (xz + wy) * s.z, (yz - wx) * s.z, (1. - xx - yy) * s.z);
  vec3 e = spread(v, axes, half2 * vec2(projectionMatrix[0][0], projectionMatrix[1][1]));
  e.xz += .05; // a dot is never thinner than a pixel can show
  float mid = (e.x + e.z) * .5, off = length(vec2((e.x - e.z) * .5, e.y)), big = mid + off, small = max(mid - off, .05);
  vec4 color = vec4(a.w & 255u, (a.w >> 8) & 255u, (a.w >> 16) & 255u, a.w >> 24) / 255.;
  // The faint rim of a faint dot cannot be seen, so its square is smaller.
  float cut = min(3., sqrt(2. * max(.02, log(color.a * 220.))));
  vec2 long1 = abs(e.y) > 1e-6 ? normalize(vec2(e.y, big - e.x)) : e.x >= e.z ? vec2(1., 0.) : vec2(0., 1.);
  vec2 w = position.xy * cut, px = long1 * min(sqrt(big), 700.) * w.x + vec2(long1.y, -long1.x) * min(sqrt(small), 700.) * w.y;
  vec4 p = projectionMatrix * vec4(v, 1.); vec2 mid2 = p.xy / p.w, reach = vec2(min(sqrt(big), 700.) * cut) / half2;
  if (any(greaterThan(abs(mid2) - reach, vec2(1.)))) return;
  gl_Position = vec4(mid2 + px / half2, 0., 1.);
  at = w; tint = vec4(mix(color.rgb / 12.92, pow((color.rgb + .055) / 1.055, vec3(2.4)), step(.04045, color.rgb)), color.a);
}`;
const DOT_FRAGMENT = /* glsl */ `
varying vec2 at; varying vec4 tint;
void main() { float d = dot(at, at); if (d > 9.) discard; float a = tint.a * exp(-.5 * d); gl_FragColor = vec4(tint.rgb * a, a); }`;

const FULL = 'varying vec2 vUv; void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, .99999, 1.); }';
/** Behind the athlete. Where no dot is, the colours around it flow in, so a gap never shows as a black hole. */
const BEHIND = /* glsl */ `
varying vec2 vUv; uniform sampler2D map; uniform float shade; ${UNFILM}
void main() {
  vec4 c = textureLod(map, vUv, 0.);
  if (c.a < .995) { vec4 f = textureLod(map, vUv, 10.); f /= max(f.a, 1e-3);
    for (float l = 8.; l > 0.; l -= 1.) { vec4 s = textureLod(map, vUv, l); f = s + (1. - s.a) * f; }
    c = c + (1. - c.a) * f; }
  gl_FragColor = vec4(unfilm(c.rgb) * shade, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const OVER = /* glsl */ `
varying vec2 vUv; uniform sampler2D map; uniform float shade; ${UNFILM}
void main() {
  vec4 c = textureLod(map, vUv, 0.); if (c.a < .004) discard;
  gl_FragColor = vec4(unfilm(c.rgb / c.a) * shade, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * c.a, c.a);
}`;

export class Splat {
  /** Move, turn and scale this to put the scene where you want it. */
  readonly object = new THREE.Group();
  /** Dots drawn per point of the screen, along one side. */
  sharp = 1;
  /** Where the athlete stands, in the world, with the floor at y 0. Things nearer to the camera are drawn over them. null: nothing is. */
  body: THREE.Vector3 | null = null;
  /** Milliseconds from asking for an order to having it. */
  sorting = 0;
  /** 1 shows the photo as it is, less makes the place darker. */
  readonly shade = { value: 1 };

  private inner = new THREE.Scene();
  private dots: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private order: THREE.DataTexture;
  private data: THREE.DataTexture[];
  private back = target(true);
  private front = target(false);
  private worker: Worker;
  private spare: Uint32Array<ArrayBuffer>;
  private busy = false; private asked = 0;
  private last = [0, 0, 0, 0];
  private near = 0;
  private stand = new THREE.Matrix4();
  private film = { into: { value: INTO }, outof: { value: OUT }, exposure: { value: 0 }, shade: this.shade };
  private quads: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[];

  constructor(readonly cloud: Cloud) {
    const n = cloud.count, rows = Math.max(1, Math.ceil(n / WIDE)), place = new Uint32Array(WIDE * rows * 4), shape = new Uint32Array(WIDE * rows * 4);
    const f = new Float32Array(place.buffer), bytes = new Uint8Array(place.buffer), half = new Uint16Array(shape.buffer), sign = new Int16Array(shape.buffer);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) { f[i * 4 + k] = cloud.xyz[i * 3 + k]; half[i * 8 + 4 + k] = Math.round((65535 * Math.min(SPAN, Math.max(0, Math.log(cloud.size[i * 3 + k]) - LOW))) / SPAN); }
      for (let k = 0; k < 4; k++) { bytes[i * 16 + 12 + k] = cloud.rgba[i * 4 + k]; sign[i * 8 + k] = Math.round(32767 * cloud.turn[i * 4 + k]); }
    }
    const data = (a: Uint32Array<ArrayBuffer>, one: boolean) => {
      const t = new THREE.DataTexture(a, WIDE, rows, one ? THREE.RedIntegerFormat : THREE.RGBAIntegerFormat, THREE.UnsignedIntType);
      t.internalFormat = one ? 'R32UI' : 'RGBA32UI'; t.needsUpdate = true; return t;
    };
    this.data = [data(place, false), data(shape, false)];
    this.order = data(new Uint32Array(WIDE * rows), true); this.spare = new Uint32Array(WIDE * rows);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = 0;
    this.dots = new THREE.Mesh(g, new THREE.ShaderMaterial({
      vertexShader: DOT_VERTEX, fragmentShader: DOT_FRAGMENT, transparent: true, premultipliedAlpha: true, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
      uniforms: { order: { value: this.order }, place: { value: this.data[0] }, shape: { value: this.data[1] }, from: { value: 0 }, half2: { value: new THREE.Vector2() }, stand: { value: this.stand }, over: { value: false } },
    }));
    this.dots.frustumCulled = false; this.dots.matrixAutoUpdate = false; this.dots.matrixWorldAutoUpdate = false; this.inner.add(this.dots);
    this.inner.matrixWorldAutoUpdate = false;

    const whole = new THREE.BufferGeometry(); whole.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const quad = (map: THREE.Texture, fragmentShader: string, more: THREE.ShaderMaterialParameters, at: number) => {
      const m = new THREE.Mesh(whole, new THREE.ShaderMaterial({ vertexShader: FULL, fragmentShader, depthWrite: false, uniforms: { map: { value: map }, ...this.film }, ...more }));
      m.frustumCulled = false; m.renderOrder = at; this.object.add(m); return m;
    };
    // The first is drawn before everything else. The second only where something has been drawn since: on the athlete.
    this.quads = [
      quad(this.back.texture, BEHIND, { depthTest: false }, -1e4),
      quad(this.front.texture, OVER, { transparent: true, premultipliedAlpha: true, depthFunc: THREE.GreaterDepth }, 1e4),
    ];
    this.quads[0].onBeforeRender = (r, _, camera) => this.draw(r, camera as THREE.PerspectiveCamera);
    this.worker = sorter(cloud.xyz);
    this.worker.onmessage = ({ data: m }: MessageEvent<{ order: Uint32Array<ArrayBuffer>; near: number }>) => {
      this.spare = this.order.image.data as Uint32Array<ArrayBuffer>; this.order.image.data = m.order; this.order.needsUpdate = true;
      this.near = m.near; g.instanceCount = n; this.busy = false; this.sorting = performance.now() - this.asked;
    };
  }

  /** Asks for a new order when the camera has moved enough to need one. Drawing does this by itself. */
  update(camera: THREE.Camera) {
    if (this.busy) return;
    const e = new THREE.Matrix4().multiplyMatrices(camera.matrixWorldInverse, this.object.matrixWorld).elements, row = [e[2], e[6], e[10], e[14]], l = Math.hypot(row[0], row[1], row[2]);
    const turned = Math.hypot(row[0] - this.last[0], row[1] - this.last[1], row[2] - this.last[2]) / l;
    if (turned < 0.0015 && Math.abs(row[3] - this.last[3]) < 0.004 && this.dots.geometry.instanceCount) return;
    this.last = row; this.busy = true; this.asked = performance.now();
    const body = this.body ? -this.body.clone().applyMatrix4(camera.matrixWorldInverse).z - 0.05 : 0;
    this.worker.postMessage({ row, body, order: this.spare }, [this.spare.buffer]);
  }

  private draw(r: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera) {
    this.update(camera);
    const size = r.getSize(new THREE.Vector2()).multiplyScalar(this.sharp).round(), u = this.dots.material.uniforms;
    if (size.x !== this.back.width || size.y !== this.back.height) { this.back.setSize(size.x, size.y); this.front.setSize(size.x, size.y); }
    this.film.exposure.value = r.toneMapping === THREE.ACESFilmicToneMapping ? r.toneMappingExposure : 0;
    this.dots.matrixWorld.copy(this.object.matrixWorld); this.stand.copy(this.object.matrixWorld);
    (u.half2.value as THREE.Vector2).copy(size).multiplyScalar(0.5);
    const was = r.getRenderTarget(), face = r.getActiveCubeFace(), level = r.getActiveMipmapLevel(), color = r.getClearColor(new THREE.Color()), alpha = r.getClearAlpha(), shadows = r.shadowMap.autoUpdate, clear = r.autoClear;
    r.shadowMap.autoUpdate = false; r.autoClear = false; r.setClearColor(0, 0);
    const go = (to: THREE.WebGLRenderTarget, from: number) => { u.from.value = from; u.over.value = from > 0; this.dots.geometry.instanceCount = n - from; r.setRenderTarget(to); r.clear(true, false, false); r.render(this.inner, camera); };
    const n = this.dots.geometry.instanceCount, over = this.body !== null && n > 0;
    go(this.back, 0);
    this.quads[1].visible = over;
    if (over) go(this.front, Math.max(1, Math.min(n, this.near)));
    this.dots.geometry.instanceCount = n;
    r.setClearColor(color, alpha); r.autoClear = clear; r.shadowMap.autoUpdate = shadows;
    r.setRenderTarget(was, face, level);
  }

  /** The place alone, in linear light, as it was last drawn. For the tests. */
  get picture() { return this.back; }

  dispose() {
    this.worker.terminate(); this.object.removeFromParent();
    for (const t of [this.order, ...this.data, this.back, this.front]) t.dispose();
    this.dots.geometry.dispose(); this.dots.material.dispose(); this.quads[0].geometry.dispose(); for (const q of this.quads) q.material.dispose();
  }
}

function target(small: boolean) {
  return new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: small, minFilter: small ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter });
}

export async function loadSplat(url: string): Promise<Splat> {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error('The 3D place did not arrive.');
  return new Splat(readPly(await answer.arrayBuffer()));
}
