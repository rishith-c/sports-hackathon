import * as THREE from 'three';

/**
 * The light in the gym, worked out once when it loads. Four lights are kept apart in the four colours of one picture, so a mood
 * can turn each of them up or down later for nothing: red is the key through the windows, green the cool light from behind,
 * blue the warm tubes, alpha the light that comes from everywhere, which is dark in corners and under things.
 * All places are in Mario's own directions: world (x, y, z) is (-z, y, x) here.
 */
export const HEIGHT = 0.03;
/** The windows high in both side walls: seven panes with posts between them. */
export const PANES = { wall: 7.3, low: 3.36 + HEIGHT, high: 5.04 + HEIGHT, first: -5.3, last: 8, every: 1.9, post: 0.16 };
/** How open each pane is, along z: every light can shine through the key side, on the other side shutters cut the light into separate beams. */
export const OPEN = { key: [1, 1, 1, 1, 1, 0.6, 0.3], back: [0.05, 1, 0.05, 1, 0.05, 1, 0.05] };
export const TUBES = { x: [-5.4, -1.8, 1.8, 5.4], z: -5.09, low: 0.5 + HEIGHT, high: 4.5 + HEIGHT };
/** Which way the light travels: the key comes in low from the side, the other one steep from behind the athlete. */
export const KEY = new THREE.Vector3(0.83, -0.45, 0.36).normalize(), BACK = new THREE.Vector3(-0.67, -0.7, 0.25).normalize();
export const SIZE = 2048, FLOOR = 16;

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
export function bake(renderer: THREE.WebGLRenderer, room: THREE.BufferGeometry, floor: THREE.BufferGeometry, things: THREE.BufferGeometry): THREE.Texture {
  const make = () => new THREE.WebGLRenderTarget(SIZE * 2, SIZE, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false });
  let sum = make(), spare = make();
  const shadow = new THREE.WebGLRenderTarget(1536, 1536, { depthTexture: new THREE.DepthTexture(1536, 1536, THREE.FloatType) });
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
  beam(KEY, [1, 0, 0, 0], 0.07, -PANES.wall, 40, 1);
  beam(BACK, [0, 1, 0, 0], 0.1, PANES.wall, 40, 1);
  // The windows are also large soft lamps by themselves.
  for (const [wall, to] of [[-PANES.wall, [1, 0, 0, 0]], [PANES.wall, [0, 1, 0, 0]]] as [number, [number, number, number, number]][]) for (let i = 0; i < 21; i++) {
    const from = new THREE.Vector3(wall * 0.985, PANES.low + 0.3 + ((i * 0.618) % 1) * 1.1, PANES.first + 0.95 + (i / 21) * 12.4), open = (wall > 0 ? OPEN.back : OPEN.key)[Math.min(6, Math.floor((from.z - PANES.first) / PANES.every))]; eye.position.copy(from); eye.up.set(0, 1, 0); eye.lookAt(0, 1.6, from.z);
    add(eye, from, to, { point: 2, wall, power: (1.6 / 21) * open });
  }
  for (const x of TUBES.x) for (let i = 0; i < 9; i++) {
    const from = new THREE.Vector3(x, TUBES.low + ((i + 0.5) / 9) * (TUBES.high - TUBES.low), TUBES.z + 0.07); eye.position.copy(from); eye.lookAt(x, from.y, 4);
    add(eye, from, [0, 0, 1, 0], { point: 1, power: 1 / 9 });
  }
  for (let i = 0; i < 72; i++) { // from every side, a little more from above
    const y = 1 - ((i + 0.5) / 72) * 1.7, r = Math.sqrt(1 - y * y), d = new THREE.Vector3(Math.cos(i * 2.399963) * r, -y, Math.sin(i * 2.399963) * r);
    flat.position.copy(mid).addScaledVector(d, -20); flat.up.set(0, Math.abs(d.y) > 0.95 ? 0 : 1, Math.abs(d.y) > 0.95 ? 1 : 0); flat.lookAt(mid); flat.up.set(0, 1, 0);
    add(flat, d, [0, 0, 0, 1], { power: ((0.75 + 0.45 * y) * 2.6) / 72 });
  }
  // Dots at the edge of a piece were not drawn. They take the light of their neighbours, so no dark seams show.
  const grow = new THREE.ShaderMaterial({ uniforms: { t: { value: sum.texture } }, depthTest: false, depthWrite: false, vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `uniform sampler2D t; void main() { ivec2 p = ivec2(gl_FragCoord.xy); vec4 c = texelFetch(t, p, 0); if (c.a > 0.) { gl_FragColor = c; return; }
      vec4 s = vec4(0.); float w = 0.; for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) { vec4 q = texelFetch(t, clamp(p + ivec2(x, y), ivec2(0), textureSize(t, 0) - 1), 0); if (q.a > 0.) { s += q; w += 1.; } } gl_FragColor = w > 0. ? s / w : vec4(0.); }` });
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), grow); sheet.frustumCulled = false;
  const page = new THREE.Scene(); page.add(sheet);
  for (let i = 0; i < 4; i++) { grow.uniforms.t.value = sum.texture; renderer.setRenderTarget(spare); renderer.clear(); renderer.render(page, flat); [sum, spare] = [spare, sum]; }
  renderer.setRenderTarget(was.target); renderer.autoClear = was.auto; renderer.setClearColor(was.color, was.alpha);
  spare.dispose(); shadow.dispose(); shadow.depthTexture!.dispose(); plain.dispose(); grow.dispose(); sheet.geometry.dispose();
  for (const o of paper.children) ((o as THREE.Mesh).material as THREE.Material).dispose();
  return sum.texture;
}
