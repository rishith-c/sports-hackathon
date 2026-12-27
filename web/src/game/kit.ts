import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import kitUrl from './assets/kit.glb?url';
import klayUrl from './assets/kit-klay.bin?url';
import rayUrl from './assets/kit-ray.bin?url';
import type { Look } from './look';
import type { ShooterId } from './shot';

type Kind = 'jersey' | 'shorts';
const KINDS: Kind[] = ['jersey', 'shorts'];
/** A named edge of the flat pattern, in metres. */
interface Line { edge: string; side: 'front' | 'back'; at: [number, number][] }
interface Extras { bones: string[]; points: number; lines: Line[] }
interface Part { name: Kind; points: number; comps: number; mean: number; turn: number; place: number; coef: number; basis: number; step: number[]; coefStep: number[] }
interface Head { frames: number; fps: number; start: number; parts: Part[] }

/** Flat cloth that each texture covers, in metres, and the middle of the front and back numbers. */
const SHEET = { jersey: [1.2, 0.6], shorts: [1.7, 0.6] } as const;
const FRONT = [0.3, 0.262], BACK = [0.9, 0.285];
const BAND = 0.463, WIDE = 2048, REAL = 1.17; // height of the waistband seam, texture width, model metres to real ones

let model: Promise<Record<Kind, THREE.Mesh>> | undefined;
const lines: Partial<Record<Kind, Line[]>> = {};
const kit = () => model ??= new GLTFLoader().loadAsync(kitUrl).then(({ scene }) => {
  const get = (k: Kind) => scene.getObjectByName(k) as THREE.Mesh, both = { jersey: get('jersey'), shorts: get('shorts') };
  for (const k of KINDS) lines[k] = (both[k].userData as Extras).lines;
  return both;
});
await kit(); // the material is painted from the pattern's edges

// --- Fabric ---------------------------------------------------------------------------------------------------------
const shade = (hex: string, k: number) => '#' + new THREE.Color(hex).multiplyScalar(k).getHexString();

/** Block digits as strokes in a box 1 high and 0.62 wide, with cut corners. */
const DIGITS: Record<string, [number, number][][]> = {
  0: [[[.16, 0], [.46, 0], [.62, .16], [.62, .84], [.46, 1], [.16, 1], [0, .84], [0, .16], [.16, 0], [.46, 0]]],
  1: [[[.10, .86], [.33, 1], [.33, 0]], [[.06, 0], [.60, 0]]],
  2: [[[0, .78], [0, .84], [.16, 1], [.46, 1], [.62, .84], [.62, .62], [0, .12], [0, 0], [.62, 0]]],
  3: [[[0, .84], [.16, 1], [.46, 1], [.62, .84], [.62, .64], [.48, .52], [.22, .52]], [[.48, .52], [.62, .40], [.62, .16], [.46, 0], [.16, 0], [0, .16]]],
  4: [[[.46, 0], [.46, 1], [0, .32], [.62, .32]]],
  5: [[[.60, 1], [.02, 1], [.02, .58], [.46, .58], [.62, .44], [.62, .16], [.46, 0], [.16, 0], [0, .16]]],
  6: [[[.60, .86], [.46, 1], [.16, 1], [0, .84], [0, .16], [.16, 0], [.46, 0], [.62, .16], [.62, .42], [.46, .56], [0, .56]]],
  7: [[[0, 1], [.62, 1], [.62, .90], [.24, 0]]],
  8: [[[.16, .53], [.46, .53], [.60, .66], [.60, .86], [.46, 1], [.16, 1], [.02, .86], [.02, .66], [.16, .53], [0, .40], [0, .16], [.16, 0], [.46, 0], [.62, .16], [.62, .40], [.46, .53]]],
  9: [[[.02, .14], [.16, 0], [.46, 0], [.62, .16], [.62, .84], [.46, 1], [.16, 1], [0, .84], [0, .58], [.16, .44], [.62, .44]]],
};

function painter(kind: Kind) {
  const [w, h] = SHEET[kind], c = document.createElement('canvas'); c.width = WIDE; c.height = Math.round(WIDE * h / w);
  const g = c.getContext('2d')!, k = WIDE / w; g.scale(k, -k); g.translate(0, -h); g.lineJoin = 'round';
  const fill = (color: string) => { g.fillStyle = color; g.fillRect(0, 0, w, h); };
  const trace = (points: readonly (readonly [number, number])[]) => { g.beginPath(); points.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); };
  /** Draws along pattern edges. The outer half of a line falls off the cloth. */
  const edge = (names: string[], width: number, color: string, dash: number[] = []) => {
    g.strokeStyle = color; g.lineWidth = width; g.setLineDash(dash); g.lineCap = dash.length ? 'butt' : 'round';
    for (const l of lines[kind]!) if (names.includes(l.edge)) { trace(l.at); g.stroke(); }
    g.setLineDash([]);
  };
  const number = (text: string, [x, y]: number[], tall: number, color: string, extra: number) => {
    const slim = tall > 0.12 ? 0.8 : 1, stem = tall * 0.2 * slim, box = tall - stem, wide = box * 0.62 * slim, step = wide + stem * 1.45, from = x - (step * (text.length - 1) + wide) / 2;
    g.strokeStyle = color; g.lineWidth = stem + extra * 2; g.lineJoin = 'miter'; g.miterLimit = 3; g.lineCap = 'butt';
    [...text].forEach((d, i) => { for (const s of DIGITS[d] ?? []) {
      const pts = s.map(([a, b]) => [from + step * i + a * box * slim, y - box / 2 + b * box] as [number, number]);
      // Open strokes get square ends, and the outline goes round them too.
      const a = pts[0], b = pts[1], y1 = pts[pts.length - 1], y0 = pts[pts.length - 2], e = extra;
      const push = (p: [number, number], q: [number, number]): [number, number] => { const l = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1; return [p[0] + (p[0] - q[0]) / l * e, p[1] + (p[1] - q[1]) / l * e]; };
      trace([push(a, b), ...pts.slice(1, -1), push(y1, y0)]); g.stroke();
    } });
    g.lineJoin = 'round';
  };
  const texture = (color: boolean) => {
    const t = new THREE.CanvasTexture(c); t.repeat.set(1 / w, 1 / h); t.anisotropy = 8; if (color) t.colorSpace = THREE.SRGBColorSpace; return t;
  };
  return { g, w, h, fill, edge, number, texture };
}

/** Colours of the cloth, as cut and sewn. */
function colors(kind: Kind, look: Look) {
  const p = painter(kind), base = look[kind], { trim } = look;
  p.fill(base);
  if (kind === 'jersey') {
    p.edge(['side'], 0.084, shade(trim, 0.55)); p.edge(['side'], 0.080, trim); p.edge(['side'], 0.052, shade(base, 0.62));
    p.edge(['neck', 'hole'], 0.037, shade(base, 0.45)); p.edge(['neck', 'hole'], 0.034, trim); p.edge(['neck', 'hole'], 0.0135, base);
    p.edge(['side', 'shoulder'], 0.0022, shade(base, 0.35));
    for (const [at, tall, line] of [[FRONT, 0.1, 0.0045], [BACK, 0.2, 0.007]] as const) { p.number(look.number, at as number[], tall / REAL, trim, line); p.number(look.number, at as number[], tall / REAL, trim === '#f3f1ea' ? '#fbfaf5' : '#f7f5ee', 0); }
  } else {
    p.edge(['side', 'slit'], 0.084, shade(trim, 0.55)); p.edge(['side', 'slit'], 0.080, trim); p.edge(['side', 'slit'], 0.052, shade(base, 0.62));
    p.edge(['hem'], 0.037, shade(base, 0.45)); p.edge(['hem'], 0.034, trim); p.edge(['hem'], 0.0135, base);
    p.g.fillStyle = base; p.g.fillRect(0, BAND, p.w, 1); p.g.fillStyle = trim; p.g.fillRect(0, BAND + 0.013, p.w, 0.012); p.g.fillStyle = shade(base, 0.4); p.g.fillRect(0, BAND - 0.001, p.w, 0.002);
    p.edge(['side', 'inseam', 'rise'], 0.0022, shade(base, 0.35));
  }
  return p.texture(true);
}

/** Red: height of seams, ribs and print. Green: solid cloth, without holes. Blue: printed ink. */
function relief(kind: Kind, look: Look) {
  const p = painter(kind); p.fill('rgb(120,0,0)');
  const rib = (names: string[]) => { p.edge(names, 0.038, 'rgb(60,140,0)'); p.edge(names, 0.034, 'rgb(200,255,0)'); p.edge(names, 0.032, 'rgb(130,255,0)', [0.0013, 0.0015]); };
  const seam = (names: string[]) => { p.edge(names, 0.012, 'rgb(150,90,0)'); p.edge(names, 0.0028, 'rgb(20,200,0)'); };
  if (kind === 'jersey') {
    seam(['side', 'shoulder']); rib(['neck', 'hole']);
    for (const [at, tall, line] of [[FRONT, 0.1, 0.0045], [BACK, 0.2, 0.007]] as const) p.number(look.number, at as number[], tall / REAL, 'rgb(165,150,255)', line);
  } else {
    seam(['side', 'inseam', 'rise']); rib(['hem', 'slit']);
    p.g.fillStyle = 'rgb(190,255,0)'; p.g.fillRect(0, BAND, p.w, 1); p.g.fillStyle = 'rgb(70,255,0)'; for (let x = 0; x < p.w; x += 0.0052) p.g.fillRect(x, BAND, 0.0022, 1); // gathered elastic
    p.g.fillStyle = 'rgb(10,255,0)'; p.g.fillRect(0, BAND - 0.0015, p.w, 0.003);
  }
  return p.texture(false);
}

let knitTile: THREE.DataTexture | undefined;
/** One repeat of the perforated knit, 4.6 by 4 mm. Red and green: slope. Blue: hole. */
function knit() {
  if (knitTile) return knitTile;
  const n = 64, h = new Float32Array(n * n), hole = new Float32Array(n * n), data = new Uint8Array(n * n * 4), W = 4.6, H = 4;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const X = (x / n) * W, Y = (y / n) * H; let near = 9;
    for (const [a, b] of [[0, 0], [W, 0], [0, H], [W, H], [W / 2, H / 2]]) near = Math.min(near, Math.hypot(X - a, Y - b));
    const o = 1 - THREE.MathUtils.smoothstep(near, 0.4, 0.78), i = y * n + x; hole[i] = o;
    h[i] = -0.34 * o + 0.045 * Math.sin((X / W) * Math.PI * 16) * Math.sin((Y / H) * Math.PI * 12 + Math.cos((X / W) * Math.PI * 16)); // stitches between the holes
  }
  const at = (x: number, y: number) => h[((y + n) % n) * n + ((x + n) % n)];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x, a = -(at(x + 1, y) - at(x - 1, y)) * n / (2 * W), b = -(at(x, y + 1) - at(x, y - 1)) * n / (2 * H), l = Math.hypot(a, b, 1);
    data.set([127.5 + 127 * a / l, 127.5 + 127 * b / l, 255 * hole[i], 255], i * 4);
  }
  const t = new THREE.DataTexture(data, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1000 / W, 1000 / H);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return knitTile = t;
}

/** Perforated performance mesh with ribbed trim, seams and printed numbers. UVs are the flat pattern in metres. */
export function kitMaterial(kind: Kind, look: Look): THREE.Material {
  const mask = relief(kind, look), [w, h] = SHEET[kind], base = new THREE.Color(look[kind]);
  const m = new THREE.MeshPhysicalMaterial({
    map: colors(kind, look), normalMap: knit(), normalScale: new THREE.Vector2(0.8, 0.8), side: THREE.DoubleSide, roughness: 0.68, specularIntensity: 0.55, envMapIntensity: 0.8,
    sheen: 0.45, sheenRoughness: 0.4, sheenColor: base.clone().lerp(new THREE.Color('#ffffff'), 0.08).multiplyScalar(0.6),
  });
  m.onBeforeCompile = (s) => {
    s.uniforms.maskMap = { value: mask };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float fold; varying float vFold;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFold = fold;')
      // Cloth lies on skin: it wins where the two are within 8 mm, so no skin shows through at the edges.
      .replace('#include <project_vertex>', '#include <project_vertex>\n{ vec4 near = projectionMatrix * (mvPosition + vec4(0., 0., .008, 0.)); gl_Position.z = near.z / near.w * gl_Position.w; }');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D maskMap; vec3 kitMask; varying float vFold;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        kitMask = texture2D(maskMap, vMapUv).rgb; float solid = max(kitMask.g, kitMask.b);
        diffuseColor.rgb *= 1. - .5 * texture2D(normalMap, vNormalMapUv).b * (1. - solid * .9);
        diffuseColor.rgb *= mix(.82, 1.06, smoothstep(.1, .75, kitMask.r));
        if (!gl_FrontFacing) diffuseColor.rgb *= .4;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .5, kitMask.b);')
      .replace('#include <normal_fragment_maps>', `
        vec2 px = vec2(${(1 / WIDE).toFixed(7)}, ${(w / h / WIDE).toFixed(7)});
        vec2 slope = vec2(texture2D(maskMap, vMapUv + vec2(px.x, 0.)).r - texture2D(maskMap, vMapUv - vec2(px.x, 0.)).r, texture2D(maskMap, vMapUv + vec2(0., px.y)).r - texture2D(maskMap, vMapUv - vec2(0., px.y)).r);
        vec2 weave = (texture2D(normalMap, vNormalMapUv).xy * 2. - 1.) * normalScale * (1. - solid * .8);
        vec2 tilt = weave - slope * 1.5; normal = normalize(tbn * vec3(tilt, 1.));`)
      // Folds hide their bottoms from the room, and a little from the lamps.
      .replace('#include <aomap_fragment>', `float open = 1. - (gl_FrontFacing ? vFold : -vFold) * .75; reflectedLight.indirectDiffuse *= open; reflectedLight.indirectSpecular *= open; reflectedLight.directDiffuse *= mix(1., open, .4);`);
  };
  m.customProgramCacheKey = () => 'kit-' + kind;
  m.addEventListener('dispose', () => { m.map?.dispose(); mask.dispose(); });
  return m;
}

// --- Worn by a live pose ----------------------------------------------------------------------------------------------
/** The kit in its resting shape, bent by the body's bones. */
export async function skinnedKit(bones: Map<string, THREE.Bone>, look: Look): Promise<THREE.Group> {
  const both = await kit(), group = new THREE.Group();
  for (const k of KINDS) {
    const { bones: names } = both[k].userData as Extras, lost = names.filter((n) => !bones.has(n));
    if (lost.length) throw new Error('The body has no bone for the kit: ' + lost.join(', '));
    const mesh = new THREE.SkinnedMesh(both[k].geometry, kitMaterial(k, look));
    mesh.bindMode = THREE.DetachedBindMode; mesh.bind(new THREE.Skeleton(names.map((n) => bones.get(n)!), names.map(() => new THREE.Matrix4())), new THREE.Matrix4());
    mesh.name = k; mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; group.add(mesh);
  }
  return group;
}

// --- Baked cloth ------------------------------------------------------------------------------------------------------
interface Track { part: Part; mesh: THREE.Mesh; mean: Float32Array; turn: Float32Array; place: Float32Array; coef: Int16Array; basis: Float32Array; info: Float32Array; tri: Uint16Array; at: Float32Array; normal: Float32Array; now: Float32Array; fold: Float32Array }
const files = new Map<string, Promise<{ head: Head; data: ArrayBuffer }>>();
const read = (url: string) => {
  if (!files.has(url)) files.set(url, fetch(url).then(async (r) => {
    const raw = await new Response(r.body!.pipeThrough(new DecompressionStream('deflate'))).arrayBuffer(), n = new DataView(raw).getUint32(0, true);
    return { head: JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, n))) as Head, data: raw.slice(4 + n) };
  }));
  return files.get(url)!;
};

/** How much a frame's neighbours bend the path. Small, because the knees stop dead at take-off and the cloth must not swing past them. */
const SOFT = 0.25;

/** Plays one player's simulated kit in world space. */
export class KitMotion {
  readonly group = new THREE.Group();
  private tracks: Track[] = [];
  private last = NaN;

  static async load(id: ShooterId, look: Look): Promise<KitMotion> {
    const [both, file] = await Promise.all([kit(), read(id === 'klay' ? klayUrl : rayUrl)]);
    return new KitMotion(both, file.head, file.data, look);
  }

  private constructor(both: Record<Kind, THREE.Mesh>, private head: Head, data: ArrayBuffer, look: Look) {
    for (const part of head.parts) {
      const src = both[part.name].geometry, geometry = new THREE.BufferGeometry(), N = part.points * 3, K = part.comps, count = src.getAttribute('position').count;
      const info = src.getAttribute('_sim').array as Float32Array, index = src.index!, bytes = new Uint8Array(data, part.basis, N * K * 2), basis = new Float32Array(N * K);
      for (let k = 0; k < K; k++) { const s = part.step[k] * part.coefStep[k]; for (let i = 0, a = k * N; i < N; i++, a++) basis[a] = ((bytes[a] | bytes[a + N * K] << 8) << 16 >> 16) * s; }
      for (const name of ['position', 'normal']) geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
      geometry.setAttribute('fold', new THREE.BufferAttribute(new Float32Array(count), 1).setUsage(THREE.DynamicDrawUsage));
      geometry.setAttribute('uv', src.getAttribute('uv')); geometry.setIndex(index);
      const tri: number[] = []; // cloth triangles by cloth point, without the folded lips
      for (let i = 0; i < index.count; i += 3) if (info[index.getX(i) * 4 + 1] < 0) for (let q = 0; q < 3; q++) tri.push(info[index.getX(i + q) * 4]);
      const mesh = new THREE.Mesh(geometry, kitMaterial(part.name, look)); mesh.name = part.name; mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; this.group.add(mesh);
      this.tracks.push({ part, mesh, basis, info, tri: new Uint16Array(tri), mean: new Float32Array(data, part.mean, N), turn: new Float32Array(data, part.turn, head.frames * 4), place: new Float32Array(data, part.place, head.frames * 3),
        coef: new Int16Array(data, part.coef, head.frames * K), at: new Float32Array(N), normal: new Float32Array(N), now: new Float32Array(K), fold: new Float32Array(part.points * 4) });
    }
    this.pose(head.start);
  }

  /** Shows the cloth at a time in the shot. Between frames it follows a smooth curve through the four nearest ones. */
  pose(t: number) {
    if (t === this.last) return;
    this.last = t;
    const { frames, fps, start } = this.head, f = THREE.MathUtils.clamp((t - start) * fps, 0, frames - 1), i = Math.min(Math.floor(f), frames - 2), u = f - i, u2 = u * u, u3 = u2 * u;
    const at = [Math.max(i - 1, 0), i, i + 1, Math.min(i + 2, frames - 1)], a = (u3 - 2 * u2 + u) * SOFT, b = (u3 - u2) * SOFT, c = [-a, 2 * u3 - 3 * u2 + 1 - b, 3 * u2 - 2 * u3 + a, b];
    for (const { part, mesh, mean, turn, place, coef, basis, info, tri, at: P, normal: M, now, fold } of this.tracks) {
      const N = part.points * 3, K = part.comps, blend = (a: ArrayLike<number>, w: number, k: number) => c[0] * a[at[0] * w + k] + c[1] * a[at[1] * w + k] + c[2] * a[at[2] * w + k] + c[3] * a[at[3] * w + k];
      mesh.quaternion.set(blend(turn, 4, 0), blend(turn, 4, 1), blend(turn, 4, 2), blend(turn, 4, 3)).normalize(); mesh.position.set(blend(place, 3, 0), blend(place, 3, 1), blend(place, 3, 2));
      for (let k = 0; k < K; k++) now[k] = blend(coef, K, k);
      P.set(mean); mix(P, basis, now, N, K); shadeNormals(P, M, tri); valleys(P, M, tri, fold);
      const pos = mesh.geometry.getAttribute('position'), nor = mesh.geometry.getAttribute('normal'), dip = mesh.geometry.getAttribute('fold'); dress(P, M, info, pos.array as Float32Array, nor.array as Float32Array);
      for (let v = 0; v < dip.count; v++) dip.array[v] = fold[info[v * 4]];
      pos.needsUpdate = nor.needsUpdate = dip.needsUpdate = true;
    }
  }

  dispose() { for (const { mesh } of this.tracks) { mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose(); } }
}

/** Adds the weighted folds, four at a time. */
function mix(P: Float32Array, B: Float32Array, w: Float32Array, N: number, K: number) {
  for (let k = 0; k < K; k += 4) {
    const a = w[k], b = k + 1 < K ? w[k + 1] : 0, c = k + 2 < K ? w[k + 2] : 0, d = k + 3 < K ? w[k + 3] : 0, A = k * N, C = Math.min(k + 1, K - 1) * N, D = Math.min(k + 2, K - 1) * N, E = Math.min(k + 3, K - 1) * N;
    for (let i = 0; i < N; i++) P[i] += a * B[A + i] + b * B[C + i] + c * B[D + i] + d * B[E + i];
  }
}

function shadeNormals(P: Float32Array, M: Float32Array, tri: Uint16Array) {
  M.fill(0);
  for (let i = 0; i < tri.length; i += 3) {
    const a = tri[i] * 3, b = tri[i + 1] * 3, c = tri[i + 2] * 3, x = P[a], y = P[a + 1], z = P[a + 2];
    const ux = P[b] - x, uy = P[b + 1] - y, uz = P[b + 2] - z, vx = P[c] - x, vy = P[c + 1] - y, vz = P[c + 2] - z, nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    M[a] += nx; M[a + 1] += ny; M[a + 2] += nz; M[b] += nx; M[b + 1] += ny; M[b + 2] += nz; M[c] += nx; M[c + 1] += ny; M[c + 2] += nz;
  }
  for (let i = 0; i < M.length; i += 3) { const l = 1 / (Math.sqrt(M[i] * M[i] + M[i + 1] * M[i + 1] + M[i + 2] * M[i + 2]) || 1); M[i] *= l; M[i + 1] *= l; M[i + 2] *= l; }
}

/** How deep each point lies in a fold: 0 on a flat or a ridge, near 1 at the bottom of a sharp valley. Uses f[0..n] and three scratch lanes. */
function valleys(P: Float32Array, M: Float32Array, tri: Uint16Array, f: Float32Array) {
  const n = P.length / 3, S = n, C = 2 * n; f.fill(0);
  for (let i = 0; i < tri.length; i += 3) {
    const a = tri[i], b = tri[i + 1], c = tri[i + 2], x = P[a * 3] + P[b * 3] + P[c * 3], y = P[a * 3 + 1] + P[b * 3 + 1] + P[c * 3 + 1], z = P[a * 3 + 2] + P[b * 3 + 2] + P[c * 3 + 2];
    for (let q = 0; q < 3; q++) { const v = tri[i + q], o = v * 3; f[S + v] += (x / 3 - P[o]) * M[o] + (y / 3 - P[o + 1]) * M[o + 1] + (z / 3 - P[o + 2]) * M[o + 2]; f[C + v]++; }
  }
  for (let v = 0; v < n; v++) f[S + v] = f[S + v] / (f[C + v] || 1) * 900;
  for (let i = 0; i < tri.length; i += 3) { const a = tri[i], b = tri[i + 1], c = tri[i + 2], m = f[S + a] + f[S + b] + f[S + c]; f[a] += m; f[b] += m; f[c] += m; }
  for (let v = 0; v < n; v++) f[v] = Math.min(1, Math.max(-0.5, f[v] / (3 * f[C + v] || 1)));
}

/** Copies cloth points to drawn points. Points of a folded lip sit a little under the cloth and face out from its edge. */
function dress(P: Float32Array, M: Float32Array, info: Float32Array, pos: Float32Array, nor: Float32Array) {
  for (let i = 0, o = 0; o < pos.length; i += 4, o += 3) {
    const s = info[i] * 3, a = info[i + 1] * 3, b = info[i + 2] * 3, lift = info[i + 3] * REAL; let x = M[s], y = M[s + 1], z = M[s + 2];
    pos[o] = P[s] + x * lift; pos[o + 1] = P[s + 1] + y * lift; pos[o + 2] = P[s + 2] + z * lift;
    if (a >= 0) {
      const tx = P[b] - P[a], ty = P[b + 1] - P[a + 1], tz = P[b + 2] - P[a + 2], cx = ty * z - tz * y, cy = tz * x - tx * z, cz = tx * y - ty * x, l = 1 / (Math.sqrt(cx * cx + cy * cy + cz * cz) || 1);
      x = cx * l; y = cy * l; z = cz * l;
    }
    nor[o] = x; nor[o + 1] = y; nor[o + 2] = z;
  }
}
