import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import gymUrl from '../game/assets/arena.glb?url';
import { air } from './air';
import { BACK, bake, FLOOR, HEIGHT, KEY } from './gym-light';
import { floorMaterial, grain, LANE, roomMaterial, WORN } from './gym-look';
import { mirrorOf } from './gym-mirror';
import { KIND, sortParts } from './gym-parts';

/** How bright each light is. key, rim, lamp, air and top light the room; sun, edge and fill light the athlete; mirror is what his metal reflects. */
export interface Light { key: number; rim: number; lamp: number; air: number; top: number; haze: number; beam: number; sun: number; edge: number; fill: number; mirror: number }
export type Mood = 'home' | 'play' | 'replay' | 'locker' | 'win' | 'bare';
/** `bare` is an empty dark room with only the athlete lit, for the start of a replay. */
export const MOODS: Record<Mood, Light> = {
  home: { key: 5, rim: 5.5, lamp: 1.4, air: 0.16, top: 0, haze: 0.03, beam: 1, sun: 3.4, edge: 3.2, fill: 0.25, mirror: 0.8 },
  play: { key: 6.5, rim: 6, lamp: 1.6, air: 0.3, top: 0.8, haze: 0.025, beam: 0.8, sun: 3.4, edge: 2.8, fill: 0.5, mirror: 0.95 },
  replay: { key: 5.5, rim: 7, lamp: 1.2, air: 0.13, top: 0, haze: 0.035, beam: 1.3, sun: 3.6, edge: 3.8, fill: 0.2, mirror: 0.8 },
  locker: { key: 4, rim: 4, lamp: 1.1, air: 0.16, top: 0.5, haze: 0.03, beam: 1, sun: 3, edge: 3.4, fill: 0.5, mirror: 1 },
  win: { key: 7, rim: 6.5, lamp: 3, air: 0.3, top: 1.6, haze: 0.035, beam: 1.4, sun: 4, edge: 4.2, fill: 0.5, mirror: 1.1 },
  bare: { key: 0, rim: 0, lamp: 0, air: 0.02, top: 0, haze: 0, beam: 0, sun: 3, edge: 3, fill: 0.15, mirror: 0.6 },
};
/** The colours of the lights: a soft white key, a cool grey light from behind, warm tubes. */
const TINT = { key: '#fff0e2', rim: '#c3d6e6', lamp: '#ffb877', air: '#aab0b8', top: '#fff0dd', fill: '#d5dbe2' };

export const blend = (a: Light, b: Light, u: number): Light => { const k = Math.min(1, Math.max(0, u)), s = k * k * (3 - 2 * k), out = { ...a }; for (const n of Object.keys(a) as (keyof Light)[]) out[n] = a[n] + (b[n] - a[n]) * s; return out; };

let now: Light = { ...MOODS.home }, from = now, to = now, began = 0, long = 0;
/** Changes the light of the gym smoothly. Call it from any view, also before the gym has loaded. */
export function mood(name: Mood, seconds = 1.2) { from = { ...now }; to = MOODS[name]; began = performance.now(); long = seconds * 1000; if (!long) now = { ...to }; }

const tint = Object.fromEntries(Object.entries(TINT).map(([k, c]) => [k, new THREE.Color(c)])) as Record<keyof typeof TINT, THREE.Color>;
function put(l: Light) {
  air.gKey.value.copy(tint.key).multiplyScalar(l.key); air.gRim.value.copy(tint.rim).multiplyScalar(l.rim); air.gLamp.value.copy(tint.lamp).multiplyScalar(l.lamp);
  air.gAir.value.copy(tint.air).multiplyScalar(l.air); air.gTop.value.copy(tint.top).multiplyScalar(l.top); air.gHaze.value = l.haze; air.gBeam.value = l.beam;
}

/** A thing of the room in world directions. */
const world = (v: THREE.Vector3) => new THREE.Vector3(v.z, v.y, -v.x);

/** Mario's gym, read from his file in game/assets and lit by us: his shapes, our materials, light and air. */
export async function gym(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
  const start = performance.now(), glb = await new GLTFLoader().loadAsync(gymUrl), most = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  let shape: THREE.BufferGeometry | null = null;
  glb.scene.traverse((o) => { if (o instanceof THREE.Mesh && (o.material as THREE.Material).name === 'room') shape = o.geometry; });
  const room = sortParts(shape!); room.translate(0, HEIGHT, 0); room.setAttribute('spot', room.getAttribute('uv')); // his things stand 3 cm lower than his platform
  const ground = new THREE.PlaneGeometry(FLOOR, FLOOR).rotateX(-Math.PI / 2), p = ground.getAttribute('position');
  ground.setAttribute('spot', new THREE.Float32BufferAttribute(Array.from({ length: p.count }, (_, i) => [p.getX(i) / FLOOR + 0.5, p.getZ(i) / FLOOR + 0.5]).flat(), 2));
  // Walls, windows and lamps throw no shadow.
  const kind = room.getAttribute('feel'), index = room.index!, solid: number[] = [], clear: number[] = [KIND.concrete, KIND.tube, KIND.window, KIND.panel];
  for (let i = 0; i < index.count; i += 3) if (!clear.includes(Math.round(kind.getX(index.getX(i))))) solid.push(index.getX(i), index.getX(i + 1), index.getX(i + 2));
  const things = new THREE.BufferGeometry(); things.setAttribute('position', room.getAttribute('position')); things.setIndex(solid);
  const light = bake(renderer, room, ground, things), dirt = grain(most);
  things.dispose();

  // His players face +z. A jump runs along +x, so his room makes a quarter turn.
  const all = new THREE.Group(), floor = new THREE.Mesh(ground, floorMaterial(light, dirt, most));
  all.rotation.y = Math.PI / 2; floor.receiveShadow = true; all.add(new THREE.Mesh(room, roomMaterial(light, dirt)), floor);

  const mirror = new Reflector(new THREE.PlaneGeometry(14.6, 13.4), {
    textureWidth: 1024, textureHeight: 1024, multisample: 0, clipBias: 0.002,
    shader: {
      name: 'Shine', uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, grain: { value: null } },
      vertexShader: 'uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vAt; void main() { vUv = textureMatrix * vec4(position, 1.); vAt = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      // Polished where nobody walks, dull on the path and on the rubber. Lower parts of a thing are mirrored sharper than its top.
      fragmentShader: `uniform sampler2D tDiffuse, grain; varying vec4 vUv; varying vec3 vAt; ${WORN}
        void main() {
          vec4 g = gWear(vAt.xz); float lane = step(abs(vAt.z), ${LANE.half.toFixed(3)}) * step(${LANE.from.toFixed(3)}, vAt.x) * step(vAt.x, ${LANE.to.toFixed(3)}), rough = mix(g.z, .8, lane), scratch = texture2D(grain, vAt.xz * .9).a;
          vec2 uv = vUv.xy / vUv.w + (texture2D(grain, vAt.xz * .7).rg - .5) * .004, wide = vec2(.0035, .0085) * (rough * 1.9 + .1); vec3 c = vec3(0.); float w = 0., level = 1. + 3.2 * rough;
          for (int x = -1; x <= 1; x++) for (int y = -2; y <= 2; y++) { float k = exp(-.6 * float(x * x) - .35 * float(y * y)); c += k * min(texture2D(tDiffuse, uv + vec2(x, y) * wide, level).rgb, vec3(3.)); w += k; }
          float up = normalize(cameraPosition - vAt).y, edge = pow(1. - up, 4.); gl_FragColor = vec4(c / w * (.035 + .62 * edge) * mix(1.25, .45, rough) * (1. - .7 * g.w * (1. - lane)) * (1. - .4 * scratch), 1.); }`,
    },
  });
  // Smaller copies of the picture make the reflection soft with no dots in it.
  const seen = mirror.getRenderTarget().texture; seen.generateMipmaps = true; seen.minFilter = THREE.LinearMipmapLinearFilter;
  const gloss = mirror.material as THREE.ShaderMaterial;
  gloss.uniforms.grain.value = dirt; gloss.transparent = true; gloss.blending = THREE.AdditiveBlending; gloss.depthWrite = false;
  mirror.rotation.x = -Math.PI / 2; mirror.position.set(1.4, 0.006, 0);
  scene.add(all); put(MOODS.home);
  const shown = mirrorOf(renderer, all);
  scene.add(mirror); scene.environment = shown; // here already, or the athlete's shaders are built without it

  // Before each picture: the light of this moment, for the room and for the athlete. Only numbers change, so nothing is built again.
  const key = world(KEY), back = world(BACK);
  let inside = false;
  scene.onBeforeRender = () => {
    if (inside) return; // the mirror draws the scene a second time
    inside = true; put(now = blend(from, to, long ? (performance.now() - began) / long : 1));
    const [sun, edge, fill] = scene.children.filter((o): o is THREE.DirectionalLight => o instanceof THREE.DirectionalLight).sort((a, b) => Number(b.castShadow) - Number(a.castShadow));
    if (!sun) return;
    const set = (l: THREE.DirectionalLight | undefined, way: THREE.Vector3 | null, color: THREE.Color, power: number) => { if (!l) return; if (way) { l.position.copy(l.target.position).addScaledVector(way, -6.5); l.updateMatrixWorld(); } l.color.copy(color); l.intensity = power; };
    set(sun, key, tint.key, now.sun); set(edge, back, tint.rim, now.edge); set(fill, null, tint.fill, now.fill); scene.environment = shown; scene.environmentIntensity = now.mirror;
  };
  scene.onAfterRender = () => { inside = false; };
  performance.measure('gym', { start });
}

/** The tape that rolls out along the lane to the heel. The marks themselves are part of the lane. */
export class Strip {
  readonly group = new THREE.Group();
  private tape: THREE.Mesh;

  constructor(_anisotropy?: number) {
    this.tape = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.05).translate(0.5, 0, 0).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ff7a1f', transparent: true, depthWrite: false }));
    this.tape.position.set(0, 0.005, 0.5); this.group.add(this.tape);
    this.roll(0);
  }

  /** Length of the tape in metres. */
  roll(m: number) { this.tape.visible = m > 0.001; this.tape.scale.x = Math.max(m, 0.001); }
}
