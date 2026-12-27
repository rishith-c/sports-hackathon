// The baked lightmap belongs to this exact mesh. The separate arena can evolve independently.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import gymUrl from './assets/gym-source.glb?url';
import { MOODS, put } from './gym';
import { BACK, FLOOR, HEIGHT, KEY, MOST, OPEN, PANES, SHEET, SIZE, TUBES } from './gym-light';
import { mirrorOf, studioMirrorOf } from './gym-mirror';
import { KIND, sortParts } from './gym-parts';
import { GLOW, pack, roomOf, SIDE, SOFTEST } from './gym-room';

/**
 * A tool, not a part of the app: scripts/gym.mjs opens it once and saves what it makes in assets. It reads Mario's gym, sorts its
 * things, works out the light with about 900 shadow pictures, and then what the athlete's metal mirrors in the finished room.
 */
const golden = (i: number, n: number) => { const r = Math.sqrt((i + 0.5) / n), a = i * 2.399963; return [Math.cos(a) * r, Math.sin(a) * r]; };

const VERTEX = `varying vec3 at, out1; uniform float half1; attribute vec2 spot;
void main() { at = position; out1 = normal; gl_Position = vec4((spot.x * .5 + half1) * 2. - 1., spot.y * 2. - 1., 0., 1.); }`;
const FRAGMENT = `varying vec3 at, out1; uniform sampler2D depth; uniform mat4 seen; uniform vec3 from; uniform vec4 to; uniform float point, wall, power, spread, panes[7];
void main() {
  vec3 n = normalize(out1), l = point > .5 ? from - at : -from; float d = length(l); l /= d;
  float e = max(0., dot(n, l)); vec3 p = at + n * .012 + l * .012;
  if (point > .5) e *= power / (d * d + .02); else e *= power;
  if (point > 1.5) e *= max(0., dot(-l, vec3(-sign(wall), 0., 0.)));
  if (point < .5 && abs(wall) > .5) { // through the windows
    float s = (p.x - wall) / from.x; vec3 q = p - from * s; float soft = .03 + spread * s;
    float z = abs(fract((q.z - (${PANES.first.toFixed(2)})) / ${PANES.every.toFixed(2)}) - .5) * ${PANES.every.toFixed(2)}, open = ${((PANES.every - PANES.post) / 2).toFixed(3)};
     e *= panes[int(clamp(floor((q.z - (${PANES.first.toFixed(2)})) / ${PANES.every.toFixed(2)}), 0., 6.))];
    e *= smoothstep(-soft, soft, q.y - ${PANES.low.toFixed(3)}) * smoothstep(-soft, soft, ${PANES.high.toFixed(3)} - q.y) * smoothstep(-soft, soft, open - z) * step(${PANES.first.toFixed(2)}, q.z) * step(q.z, ${PANES.last.toFixed(2)}) * step(0., s);
  }
  vec4 c = seen * vec4(p, 1.); vec3 u = c.xyz / c.w * .5 + .5;
  if (c.w > 0. && all(greaterThan(u, vec3(0.))) && all(lessThan(u, vec3(1.)))) e *= step(u.z - .0002, texture2D(depth, u.xy).r);
  gl_FragColor = to * e + vec4(0., 0., 0., 1e-5);
}`;

/** Lights the room and the floor. `room` needs its own spread-out uv. `things` is what throws shadows: all but the walls. */
function bake(renderer: THREE.WebGLRenderer, room: THREE.BufferGeometry, floor: THREE.BufferGeometry, things: THREE.BufferGeometry): THREE.WebGLRenderTarget {
  const make = () => new THREE.WebGLRenderTarget(SIZE * 2, SIZE, { type: THREE.FloatType, depthBuffer: false, generateMipmaps: false });
  let sum = make(), spare = make();
  const shadow = new THREE.WebGLRenderTarget(3072, 3072, { depthTexture: new THREE.DepthTexture(3072, 3072, THREE.FloatType) });
  shadow.depthTexture!.minFilter = shadow.depthTexture!.magFilter = THREE.NearestFilter;
  const u = { depth: { value: shadow.depthTexture }, seen: { value: new THREE.Matrix4() }, from: { value: new THREE.Vector3() }, to: { value: new THREE.Vector4() }, point: { value: 0 }, wall: { value: 0 }, power: { value: 1 }, spread: { value: 0 }, panes: { value: OPEN.key } };
  const lit = (g: THREE.BufferGeometry, half1: number) => {
    const o = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { ...u, half1: { value: half1 } }, vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }));
    o.frustumCulled = false; return o;
  };
  const paper = new THREE.Scene(); paper.add(lit(room, 0), lit(floor, 0.5));
  const plain = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false }), solid = new THREE.Scene(), body = new THREE.Mesh(things, plain);
  body.frustumCulled = false; solid.add(body);
  const was = { target: renderer.getRenderTarget(), auto: renderer.autoClear, color: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha() };
  renderer.setClearColor(0, 0); renderer.autoClear = false;
  renderer.setRenderTarget(sum); renderer.clear();
  const flat = new THREE.OrthographicCamera(-11, 11, 11, -11, 0.1, 40), eye = new THREE.PerspectiveCamera(150, 1, 0.12, 24), mid = new THREE.Vector3(0, 2.4, 1.4);
  const add = (cam: THREE.Camera, from: THREE.Vector3, to: [number, number, number, number], o: { point?: number; wall?: number; power: number; spread?: number }) => {
    cam.updateMatrixWorld();
    renderer.setRenderTarget(shadow); renderer.clear(); renderer.render(solid, cam);
    u.seen.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); u.from.value.copy(from); u.to.value.set(...to); u.point.value = o.point ?? 0; u.wall.value = o.wall ?? 0; u.panes.value = (o.wall ?? 0) > 0 ? OPEN.back : OPEN.key; u.power.value = o.power; u.spread.value = o.spread ?? 0;
    renderer.setRenderTarget(sum); renderer.render(paper, cam);
  };
  const beam = (way: THREE.Vector3, to: [number, number, number, number], wide: number, wall: number, n: number, power: number) => {
    const x = new THREE.Vector3(0, 1, 0).cross(way).normalize(), y = way.clone().cross(x);
    for (let i = 0; i < n; i++) {
      const [p, q] = golden(i, n), d = way.clone().addScaledVector(x, p * wide).addScaledVector(y, q * wide).normalize();
      flat.position.copy(mid).addScaledVector(d, -20); flat.lookAt(mid); add(flat, d, to, { wall, power: power / n, spread: wide / Math.sqrt(n) });
    }
  };
  beam(KEY, [1, 0, 0, 0], 0.07, -PANES.wall, 160, 1);
  beam(BACK, [0, 1, 0, 0], 0.1, PANES.wall, 160, 1);
  // The windows are also large soft lamps by themselves.
  for (const [wall, to] of [[-PANES.wall, [1, 0, 0, 0]], [PANES.wall, [0, 1, 0, 0]]] as [number, [number, number, number, number]][]) for (let i = 0; i < 84; i++) {
    const from = new THREE.Vector3(wall * 0.985, PANES.low + 0.3 + ((i * 0.618) % 1) * 1.1, PANES.first + 0.95 + (i / 84) * 12.4), open = (wall > 0 ? OPEN.back : OPEN.key)[Math.min(6, Math.floor((from.z - PANES.first) / PANES.every))]; eye.position.copy(from); eye.up.set(0, 1, 0); eye.lookAt(0, 1.6, from.z);
    add(eye, from, to, { point: 2, wall, power: (1.6 / 84) * open });
  }
  for (const x of TUBES.x) for (let i = 0; i < 27; i++) {
    const from = new THREE.Vector3(x, TUBES.low + ((i + 0.5) / 27) * (TUBES.high - TUBES.low), TUBES.z + 0.07); eye.position.copy(from); eye.lookAt(x, from.y, 4);
    add(eye, from, [0, 0, 1, 0], { point: 1, power: 1 / 27 });
  }
  for (let i = 0; i < 288; i++) { // from every side, a little more from above
    const y = 1 - ((i + 0.5) / 288) * 1.7, r = Math.sqrt(1 - y * y), d = new THREE.Vector3(Math.cos(i * 2.399963) * r, -y, Math.sin(i * 2.399963) * r);
    flat.position.copy(mid).addScaledVector(d, -20); flat.up.set(0, Math.abs(d.y) > 0.95 ? 0 : 1, Math.abs(d.y) > 0.95 ? 1 : 0); flat.lookAt(mid); flat.up.set(0, 1, 0);
    add(flat, d, [0, 0, 0, 1], { power: ((0.75 + 0.45 * y) * 2.6) / 288 });
  }
  // Dots at the edge of a piece were not drawn. They take the light of their neighbours, so no dark seams show.
  const grow = new THREE.ShaderMaterial({ uniforms: { t: { value: sum.texture } }, depthTest: false, depthWrite: false, vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `uniform sampler2D t; void main() { ivec2 p = ivec2(gl_FragCoord.xy); vec4 c = texelFetch(t, p, 0); if (c.a > 0.) { gl_FragColor = c; return; }
      vec4 s = vec4(0.); float w = 0.; for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) { vec4 q = texelFetch(t, clamp(p + ivec2(x, y), ivec2(0), textureSize(t, 0) - 1), 0); if (q.a > 0.) { s += q; w += 1.; } } gl_FragColor = w > 0. ? s / w : vec4(0.); }` });
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), grow); sheet.frustumCulled = false;
  const page = new THREE.Scene(); page.add(sheet);
  for (let i = 0; i < 24; i++) { grow.uniforms.t.value = sum.texture; renderer.setRenderTarget(spare); renderer.clear(); renderer.render(page, flat); [sum, spare] = [spare, sum]; }
  renderer.setRenderTarget(was.target); renderer.autoClear = was.auto; renderer.setClearColor(was.color, was.alpha);
  spare.dispose(); shadow.dispose(); shadow.depthTexture!.dispose(); plain.dispose(); grow.dispose(); sheet.geometry.dispose();
  for (const o of paper.children) ((o as THREE.Mesh).material as THREE.Material).dispose();
  return sum;
}

const root = (v: number, most: number) => Math.round(255 * Math.cbrt(Math.min(1, Math.max(0, v / most))));
const text = (b: Uint8Array<ArrayBuffer>) => new Promise<string>((done) => { const r = new FileReader(); r.onload = () => done((r.result as string).split(',')[1]); r.readAsDataURL(new Blob([b])); });

/** The shapes in one small file, and the light as red, green and blue dots. */
async function light(renderer: THREE.WebGLRenderer) {
  const glb = await new GLTFLoader().loadAsync(gymUrl); let shape: THREE.BufferGeometry | null = null;
  glb.scene.traverse((o) => { if (o instanceof THREE.Mesh && (o.material as THREE.Material).name === 'room') shape = o.geometry; });
  const room = sortParts(shape!); room.translate(0, HEIGHT, 0); room.setAttribute('spot', room.getAttribute('uv')); // his things stand 3 cm lower than his platform
  const ground = new THREE.PlaneGeometry(FLOOR, FLOOR).rotateX(-Math.PI / 2), p = ground.getAttribute('position');
  ground.setAttribute('spot', new THREE.Float32BufferAttribute(Array.from({ length: p.count }, (_, i) => [p.getX(i) / FLOOR + 0.5, p.getZ(i) / FLOOR + 0.5]).flat(), 2));
  // Walls, windows and lamps throw no shadow.
  const kind = room.getAttribute('feel'), index = room.index!, solid: number[] = [], clear: number[] = [KIND.concrete, KIND.tube, KIND.window, KIND.panel];
  for (let i = 0; i < index.count; i += 3) if (!clear.includes(Math.round(kind.getX(index.getX(i))))) solid.push(index.getX(i), index.getX(i + 1), index.getX(i + 2));
  const things = new THREE.BufferGeometry(); things.setAttribute('position', room.getAttribute('position')); things.setIndex(solid);
  const lit = bake(renderer, room, ground, things), n = SIZE, wide = SHEET.wide, dots = new Uint8Array(wide * n * 3), row = new Float32Array(n * 2 * 4), most = [0, 0, 0, 0], over = [0, 0, 0, 0];
  const set = (x: number, y: number, r: number, g: number, b: number) => { const i = (y * wide + x) * 3; dots[i] = r; dots[i + 1] = g; dots[i + 2] = b; };
  const soft = new Float32Array((n / 2) * (n / 2) * 4);
  for (let y = 0; y < n; y++) {
    renderer.readRenderTargetPixels(lit, 0, y, n * 2, 1, row);
    for (let x = 0; x < n; x++) { const v = row.subarray(x * 4, x * 4 + 4), e = MOST.map((m, k) => { most[k] = Math.max(most[k], v[k]); if (v[k] > m) over[k]++; return root(v[k], m); }); set(x, y, e[0], e[1], e[2]); set(n + x, y, e[3], e[3], e[3]); }
    for (let x = 0; x < n; x++) for (let k = 0; k < 4; k++) soft[((y >> 1) * (n / 2) + (x >> 1)) * 4 + k] += row[(n + x) * 4 + k] / 4;
  }
  for (let y = 0; y < n / 2; y++) for (let x = 0; x < n / 2; x++) { const e = MOST.map((m, k) => root(soft[(y * (n / 2) + x) * 4 + k], m)); set(2 * n + x, y, e[0], e[1], e[2]); set(2 * n + x, n / 2 + y, e[3], e[3], e[3]); }
  return { shapes: await text(await pack(room)), dots: await text(dots), wide, high: n, note: `brightest ${most.map((v) => v.toFixed(2))}, cut ${over}` };
}

/** What the metal mirrors: six sides next to each other, and under them softer and smaller ones, just as three keeps them. Run it when the files of light() are saved. */
async function mirror(renderer: THREE.WebGLRenderer) {
  const home = new THREE.Scene(), all = await roomOf(8); home.add(all.group); put(MOODS.home);
  return flat(renderer, mirrorOf(renderer, all.group).texture);
}
export async function flat(renderer: THREE.WebGLRenderer, map: THREE.Texture) {
  const w = SIDE * 6, h = SIDE * 2 - SOFTEST, to = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: { map: { value: map } }, depthTest: false, vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: `uniform samplerCube map; void main() {
    float size = ${SIDE}., y = gl_FragCoord.y, level = 0.; for (int i = 0; i < 8; i++) if (y > size) { y -= size; size *= .5; level += 1.; }
    float side = floor(gl_FragCoord.x / size); vec2 p = vec2(mod(gl_FragCoord.x, size), y) / size * 2. - 1.; if (side > 5.) { gl_FragColor = vec4(0.); return; }
    vec3 d = side < .5 ? vec3(1., -p.y, -p.x) : side < 1.5 ? vec3(-1., -p.y, p.x) : side < 2.5 ? vec3(p.x, 1., p.y) : side < 3.5 ? vec3(p.x, -1., -p.y) : side < 4.5 ? vec3(p.x, -p.y, 1.) : vec3(-p.x, -p.y, -1.);
    gl_FragColor = textureLod(map, d, level); }` }));
  sheet.frustumCulled = false; renderer.setRenderTarget(to); renderer.render(sheet, new THREE.Camera());
  const px = new Uint16Array(w * h * 4), dots = new Uint8Array(w * h * 3); let most = 0;
  renderer.readRenderTargetPixels(to, 0, 0, w, h, px);
  for (let i = 0; i < w * h; i++) for (let k = 0; k < 3; k++) { const v = THREE.DataUtils.fromHalfFloat(px[i * 4 + k]); most = Math.max(most, v); dots[i * 3 + k] = root(v, GLOW); }
  return { dots: await text(dots), wide: w, high: h, note: `brightest ${most.toFixed(2)}, levels ${map.mipmaps?.length}, side ${(map.mipmaps?.[0] as { width: number }).width}` };
}

const renderer = new THREE.WebGLRenderer();
Object.assign(window, { light: () => light(renderer), mirror: () => mirror(renderer), studio: () => flat(renderer, studioMirrorOf(renderer).texture) });
