import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { type Mood, wanted } from './gym';
import { LANE, marks } from './gym-look';
import { shine } from './gym-room';
import mirrorUrl from './assets/studio-mirror.jpg?url';

/** The light of the studio in one mood. `paper` makes all of it a little brighter or darker, `window` is how clear the window's light lies on it. */
interface Paper { paper: number; window: number; sun: number; edge: number; fill: number; mirror: number; lane: number }
const LOOKS: Record<Mood, Paper> = {
  home: { paper: 0, window: 0.25, sun: 2.4, edge: 0.7, fill: 0.35, mirror: 1, lane: 0 },
  play: { paper: 0.006, window: 0.6, sun: 2.4, edge: 0.7, fill: 0.5, mirror: 1.05, lane: 1 },
  replay: { paper: 0, window: 1, sun: 2.5, edge: 0.8, fill: 0.3, mirror: 1, lane: 1 },
  locker: { paper: -0.012, window: 0.4, sun: 2.2, edge: 0.9, fill: 0.4, mirror: 1.05, lane: 0 },
  win: { paper: 0.012, window: 1.3, sun: 2.8, edge: 0.9, fill: 0.4, mirror: 1.15, lane: 1 },
  bare: { paper: -0.02, window: 0, sun: 2.2, edge: 0.7, fill: 0.3, mirror: 0.95, lane: 0 },
};

/** Which way the light goes, in world directions: down from a large skylight on the left, and a weak one from behind. */
const SUN = new THREE.Vector3(0.42, -0.8, -0.43).normalize(), BACK = new THREE.Vector3(0.2, -0.45, 0.87).normalize();
const f = (v: number) => v.toFixed(4);

/** Paper has to come out of the camera curve as the colour that was meant, so the curve is undone first. Made for NeutralToneMapping at exposure 1. */
const meant = (c: number) => { const l = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; return l < 0.76 ? l + 0.04 : 0.56 + 0.0576 / (1 - l); };
const MEANT = /* glsl */ `vec3 meant(vec3 c) { c = pow((c + .055) / 1.055, vec3(2.4)); float m = max(c.r, max(c.g, c.b)); return c * (m < .76 ? 1. : (.52 + .0576 / (1. - m)) / m) + .04; }`;
/** The colour at the horizon, for the page and for what no wall covers. */
export const PAPER = '#f6f6f5';

/** One sheet: a round floor that curves up into the wall on every side, so there is no edge and no corner. */
function sheet() {
  const flat = 10, bend = 7, high = 20, line = [new THREE.Vector2(0, 0), ...Array.from({ length: 6 }, (_, i) => new THREE.Vector2(((i + 1) / 6) * flat, 0))];
  for (let i = 1; i <= 24; i++) { const a = (i / 24) * (Math.PI / 2); line.push(new THREE.Vector2(flat + Math.sin(a) * bend, bend - Math.cos(a) * bend)); }
  line.push(new THREE.Vector2(flat + bend, high));
  return new THREE.LatheGeometry(line, 96);
}

function paper(anisotropy: number, now: Record<keyof Paper, THREE.IUniform<number>>, him: { value: THREE.Vector2 }) {
  return new THREE.ShaderMaterial({
    lights: true, side: THREE.DoubleSide, uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), marks: { value: marks(anisotropy) }, bright: now.paper, pane: now.window, lane: now.lane, him },
    vertexShader: `#include <common>
      #include <shadowmap_pars_vertex>
      varying vec3 at;
      void main() { vec3 transformedNormal = normalMatrix * normal; vec4 worldPosition = modelMatrix * vec4(position, 1.); at = worldPosition.xyz; gl_Position = projectionMatrix * viewMatrix * worldPosition;
      #include <shadowmap_vertex>
      }`,
    fragmentShader: `#include <common>
      #include <bsdfs>
      #include <lights_pars_begin>
      #include <shadowmap_pars_fragment>
      varying vec3 at; uniform sampler2D marks; uniform float bright, pane, lane; uniform vec2 him; ${MEANT}
      /** A large skylight throws soft edges: 16 looks at the shadow in a small round, turned a little from dot to dot. */
      float shadeAt() {
        #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
          vec3 q = vDirectionalShadowCoord[0].xyz / vDirectionalShadowCoord[0].w; if (any(lessThan(q, vec3(.01))) || any(greaterThan(q, vec3(.99)))) return 1.;
          float s = 0., turn = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
          for (int i = 0; i < 16; i++) { float r = sqrt((float(i) + .5) / 16.), b = float(i) * 2.399963 + turn; s += texture(directionalShadowMap[0], vec3(q.xy + vec2(cos(b), sin(b)) * r * .0085, q.z - .0004)); }
          return s / 16.;
        #else
          return 1.;
        #endif
      }
      void main() {
        float far = length(at.xz), side = dot(at.xz, vec2(.76, -.64)); // side grows toward the right of the picture, away from the skylight
        // A near white floor, a breath of grey where it turns into the wall, and brighter again above. No edge, no corner.
        vec3 c = mix(vec3(.984, .984, .982), vec3(.9647, .9647, .9608), smoothstep(3., 15., far)); c = mix(c, vec3(.980, .980, .978), smoothstep(3., 12., at.y));
        c -= .016 * smoothstep(-2., 13., side);
        // The light lies on the floor around him and falls off softly behind him.
        float away = length(at.xz - him); c -= .034 * smoothstep(.8, 6.5, away) * (1. - smoothstep(6., 17., away)) * exp(-at.y * .5);
        // The window: its light runs over the floor and up the wall, softer the further it goes.
        vec3 l = vec3(.60, -.36, -.71); vec2 q = at.xz - l.xz * (at.y / l.y); float along = dot(q, vec2(.645, -.764)), across = dot(q, vec2(.764, .645)), soft = .10 + .035 * max(0., along);
        vec2 g = abs(fract(vec2(across / 1.25, along / 2.6)) - .5) * vec2(1.25, 2.6);
        float w = smoothstep(-soft, soft, .625 - .05 - g.x) * smoothstep(-soft * 2., soft * 2., 1.3 - .09 - g.y) * smoothstep(-soft, soft, 2.5 - abs(across - .6)) * smoothstep(1., 2.6, along) * smoothstep(23.4, 22.4, along);
        c += (.020 * w - .006) * pane + bright;
        float shade = at.y < .5 ? shadeAt() : 1.; c *= mix(.86, 1., shade);
        // The lane: fine marks and one line where he takes off.
        if (lane > .001 && at.y < .01 && abs(at.z) < ${f(LANE.half)} && at.x > ${f(LANE.from)} && at.x < ${f(LANE.to)}) {
          vec2 u = vec2((at.x - (${f(LANE.from)})) / ${f(LANE.to - LANE.from)}, .5 - at.z / ${f(LANE.half * 2)});
          c = mix(c, vec3(.22, .22, .23), texture2D(marks, u).g * .82 * lane);
          float w1 = max(fwidth(at.x), .0004); c = mix(c, vec3(.93, .37, .06), clamp((.0175 - abs(at.x + .0175)) / w1 + .5, 0., 1.) * lane);
        }
        c += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5) / 255.; // no steps in the soft white
        gl_FragColor = vec4(meant(min(c, vec3(.992))), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** A short soft reflection of what stands on the satin floor. Only people and things are in its picture, on nothing. */
function gloss(renderer: THREE.WebGLRenderer, room: THREE.Object3D) {
  const mirror = new Reflector(new THREE.PlaneGeometry(14, 13), {
    textureWidth: 640, textureHeight: 640, multisample: 0, clipBias: 0.002,
    shader: {
      name: 'Satin', uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, deep: { value: null }, back: { value: new THREE.Matrix4() } },
      vertexShader: 'uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 at; void main() { vUv = textureMatrix * vec4(position, 1.); at = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform sampler2D tDiffuse, deep; uniform mat4 back; varying vec4 vUv; varying vec3 at;
        void main() {
          vec2 uv = vUv.xy / vUv.w; if (texture2D(tDiffuse, uv, 5.).a < .004) discard; // most of the floor mirrors nobody
          float z = 1.; for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) z = min(z, texture2D(deep, uv + vec2(x, y) * .007).r);
          vec4 p = back * vec4(vec3(uv, z) * 2. - 1., 1.); float high = max(0., p.y / p.w), level = 1.2 + 3. * min(1., high * 1.6);
          vec4 c = vec4(0.); for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) c += texture2D(tDiffuse, uv + vec2(x, y) * .0022 * level, level) / 9.;
          float up = normalize(cameraPosition - at).y, k = (.15 + .5 * pow(1. - up, 4.)) * exp(-high * 2.4);
          gl_FragColor = vec4(min(c.rgb, vec3(1.)), c.a) * k;
        }`,
    },
  });
  const target = mirror.getRenderTarget(), t = target.texture, m = mirror.material as THREE.ShaderMaterial;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; target.depthTexture = new THREE.DepthTexture(640, 640, THREE.UnsignedIntType);
  m.uniforms.deep.value = target.depthTexture; m.transparent = true; m.premultipliedAlpha = true; m.depthWrite = false; m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor;
  mirror.rotation.x = -Math.PI / 2; mirror.position.set(1.4, 0.006, 0);
  const draw = mirror.onBeforeRender, clear = new THREE.Color(), back = m.uniforms.back.value as THREE.Matrix4;
  mirror.onBeforeRender = (r, scene, camera, ...rest) => {
    const s = scene as THREE.Scene, b = s.background, a = renderer.getClearAlpha(); renderer.getClearColor(clear);
    s.background = null; room.visible = false; renderer.setClearColor(0, 0);
    draw.call(mirror, r, scene, camera, ...rest);
    s.background = b; room.visible = true; renderer.setClearColor(clear, a);
    const eye = (mirror as unknown as { getReflectionCamera(c: THREE.Camera): THREE.PerspectiveCamera }).getReflectionCamera(camera); back.copy(eye.projectionMatrix).invert().premultiply(eye.matrixWorld);
  };
  return mirror;
}

/** A white photo studio, in place of gym(): the same call, the same moods. */
export async function studio(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
  const start = performance.now(), him = { value: new THREE.Vector2() }, shown = await shine(mirrorUrl), now = Object.fromEntries(Object.entries(LOOKS[wanted.name]).map(([k, v]) => [k, { value: v }])) as Record<keyof Paper, THREE.IUniform<number>>;
  const room = new THREE.Mesh(sheet(), paper(Math.min(8, renderer.capabilities.getMaxAnisotropy()), now, him)); room.receiveShadow = true; room.frustumCulled = false;
  room.scale.set(1.5, 1, 1.5); // the camera may stand in the corners of the old gym, which lie outside a smaller round sheet: then nothing but its back was seen
  const rgb = new THREE.Color(PAPER).getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
  scene.background = new THREE.Color().setRGB(meant(rgb.r), meant(rgb.g), meant(rgb.b), THREE.LinearSRGBColorSpace);
  scene.add(room, gloss(renderer, room)); scene.environment = shown;
  const white = new THREE.Color('#ffffff'), cool = new THREE.Color('#f2f6fa'), soft = new THREE.Color('#ffffff'); let inside = false, last = performance.now();
  scene.onBeforeRender = () => {
    if (inside) return; // the reflection draws the scene a second time
    inside = true; const t = performance.now(), to = LOOKS[wanted.name], k = wanted.seconds ? 1 - Math.exp((-(t - last) / 1000 / wanted.seconds) * 3) : 1; last = t;
    for (const n of Object.keys(to) as (keyof Paper)[]) now[n].value += (to[n] - now[n].value) * k;
    const [sun, edge, fill] = scene.children.filter((o): o is THREE.DirectionalLight => o instanceof THREE.DirectionalLight).sort((a, b) => Number(b.castShadow) - Number(a.castShadow));
    if (!sun) return;
    // The runway is long, so the light and its shadow go along with what the camera looks at. That is where the light by the camera points.
    if (fill) { const at = fill.target.position; him.value.set(at.x, at.z); for (const l of [sun, edge]) if (l) { l.target.position.x = at.x; l.target.position.z = at.z; l.target.updateMatrixWorld(); } }
    const set = (l: THREE.DirectionalLight | undefined, way: THREE.Vector3 | null, color: THREE.Color, power: number) => { if (!l) return; if (way) { l.position.copy(l.target.position).addScaledVector(way, -6.5); l.updateMatrixWorld(); } l.color.copy(color); l.intensity = power; };
    set(sun, SUN, white, now.sun.value); set(edge, BACK, cool, now.edge.value); set(fill, null, soft, now.fill.value); scene.environment = shown; scene.environmentIntensity = now.mirror.value;
  };
  scene.onAfterRender = () => { inside = false; };
  performance.measure('gym', { start });
}
