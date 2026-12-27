import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import propsUrl from '../game/assets/basket.glb?url';
import shapesUrl from '../game/assets/hall.glb?url';
import { RIM } from '../game/shot';
import courtUrl from './assets/hall-court.webp?url';
import crowdUrl from './assets/hall-crowd.webp?url';
import mirrorUrl from './assets/hall-mirror.webp?url';
import { type Mood, wanted } from './gym';
import { LANE, marks } from './gym-look';
import { shine } from './gym-room';
import { PICTURE } from './human';

/** The light of the hall in one mood. `room` is how bright the hall is behind the athlete, `lane` how clear the marks on the floor are. */
interface Light { room: number; floor: number; sun: number; edge: number; fill: number; mirror: number; lane: number }
const LOOKS: Record<Mood, Light> = {
  home: { room: 0.62, floor: 0.8, sun: 3.1, edge: 2.6, fill: 0.55, mirror: 0.9, lane: 0 },
  play: { room: 0.62, floor: 0.85, sun: 3.2, edge: 2.4, fill: 0.7, mirror: 0.95, lane: 1 },
  replay: { room: 0.5, floor: 0.8, sun: 3.4, edge: 3, fill: 0.5, mirror: 0.9, lane: 1 },
  locker: { room: 0.42, floor: 0.7, sun: 3, edge: 2.8, fill: 0.7, mirror: 1, lane: 0 },
  win: { room: 0.8, floor: 0.95, sun: 3.5, edge: 3, fill: 0.6, mirror: 1.05, lane: 1 },
  bare: { room: 0.03, floor: 0.06, sun: 3, edge: 3, fill: 0.25, mirror: 0.6, lane: 0 },
};
/** His players face +z, where the basket is. Here a jump runs along +x and the camera looks from the front left, so the hall turns until the basket stands in the picture. */
const TURN = 216 * THREE.MathUtils.DEG2RAD;
/** The middle and the size of the court picture, and the place and angles of the picture of the stands. All from hall-bake.ts. */
const COURT = { wide: 20.08, long: 34.6912, mid: -5.2254 }, EYE = 1.5, LOW = -0.436332, HIGH = 1.047198;
/** Which way the lamps shine, in world directions: down from over the left shoulder of the camera, and from high behind the athlete. */
const SUN = new THREE.Vector3(0.36, -0.8, -0.48).normalize(), BACK = new THREE.Vector3(-0.25, -0.62, 0.74).normalize();
const f = (v: number) => v.toFixed(5);

/** The stands from the picture, for a way to look in his directions. Softer with a higher `lod`. */
const CROWD = /* glsl */ `uniform sampler2D crowd; uniform mat3 turned;
vec3 stands(vec3 d, float lod) { d = normalize(d); return textureLod(crowd, vec2(atan(d.z, d.x) * .15915494 + .5, (asin(clamp(d.y, -1., 1.)) - (${f(LOW)})) / ${f(HIGH - LOW)}), lod).rgb; }`;
const AT = 'varying vec3 at; void main() { vec4 w = modelMatrix * vec4(position, 1.); at = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }';

/** Mario's basketball hall, in place of gym(): the same call, the same moods. The crowd and the court are pictures that hall-bake.ts took of his own hall, so it costs one look at a picture for each dot. */
export async function hall(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
  const start = performance.now(), most = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const picture = async (url: string) => { const t = await new THREE.TextureLoader().loadAsync(url); t.anisotropy = most; return t; };
  const [shapes, crowd, court, shown] = await Promise.all([new GLTFLoader().loadAsync(shapesUrl), picture(crowdUrl), picture(courtUrl), shine(mirrorUrl)]);
  crowd.wrapS = THREE.RepeatWrapping; crowd.anisotropy = 1;
  const now = Object.fromEntries(Object.entries(LOOKS[wanted.name]).map(([k, v]) => [k, { value: v }])) as Record<keyof Light, THREE.IUniform<number>>;
  const group = new THREE.Group(), turned = { value: new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationY(-TURN)) }; group.rotation.y = TURN;

  // On a computer without a graphics chip the page is in its light dress: then the hall leaves out the film curve, the varnish and all but one look at the shadow.
  const easy = { value: 0 };
  const seats = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { easy, crowd: { value: crowd }, turned, bright: now.room, hDim: { value: 1 } }, vertexShader: AT,
    // The angle jumps once around the hall, and there the graphics chip would pick the smallest copy of the picture. So the copy is chosen here.
    fragmentShader: `varying vec3 at; uniform float bright, easy; ${PICTURE}\n${CROWD} void main() { vec3 c = stands(turned * at - vec3(0., ${f(EYE)}, 0.), .4); gl_FragColor = vec4((easy > .5 ? c * c * .85 : forAces(c)) * bright, 1.); }` });
  shapes.scene.traverse((o) => { if (o instanceof THREE.Mesh) { o.material = seats; o.frustumCulled = false; } });

  const wood = new THREE.ShaderMaterial({ lights: true, uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), easy, court: { value: court }, marks: { value: marks(most) }, crowd: { value: crowd }, turned, bright: now.floor, room: now.room, lane: now.lane, hDim: { value: 1 } },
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
      varying vec3 at; uniform sampler2D court, marks; uniform float bright, room, lane, easy; ${PICTURE}\n${CROWD}
      /** Lamps in long rows throw soft edges: 8 looks at the shadow in a small round, turned a little from dot to dot. */
      float shadeAt() {
        #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
          vec3 q = vDirectionalShadowCoord[0].xyz / vDirectionalShadowCoord[0].w; if (any(lessThan(q, vec3(.01))) || any(greaterThan(q, vec3(.99)))) return 1.;
          if (easy > .5) return texture(directionalShadowMap[0], vec3(q.xy, q.z - .0004));
          float s = 0., turn = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
          for (int i = 0; i < 8; i++) { float r = sqrt((float(i) + .5) / 8.), b = float(i) * 2.399963 + turn; s += texture(directionalShadowMap[0], vec3(q.xy + vec2(cos(b), sin(b)) * r * .0065, q.z - .0004)); }
          return s / 8.;
        #else
          return 1.;
        #endif
      }
      void main() {
        vec3 p = turned * at, ray = at - cameraPosition, d = normalize(ray); vec3 c = texture2D(court, vec2(.5 - p.x / ${f(COURT.wide)}, .5 + (p.z - (${f(COURT.mid)})) / ${f(COURT.long)})).rgb;
        if (lane > .001 && abs(at.z) < ${f(LANE.half)} && at.x > ${f(LANE.from)} && at.x < ${f(LANE.to)}) {
          vec2 u = vec2((at.x - (${f(LANE.from)})) / ${f(LANE.to - LANE.from)}, .5 - at.z / ${f(LANE.half * 2)}); c = mix(c, c * vec3(.16, .17, .2), .82 * lane);
          c = mix(c, vec3(.94), texture2D(marks, u).g * lane); float w1 = max(fwidth(at.x), .0004); c = mix(c, vec3(.95, .48, .13), clamp((.0175 - abs(at.x + .0175)) / w1 + .5, 0., 1.) * lane);
        }
        if (easy > .5) { gl_FragColor = vec4(c * c * .85 * bright * mix(.36, 1., shadeAt()), 1.); return; }
        c = forAces(c) * bright * mix(.36, 1., shadeAt());
        // Varnish: the stands stand on their head in it, clearer the flatter one looks.
        vec3 r = turned * vec3(d.x, -d.y, d.z); float flat_ = pow(1. + d.y, 4.);
        c += forAces(stands(p + r * 13. - vec3(0., ${f(EYE)}, 0.), 3.2)) * room * (.03 + .4 * flat_);
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(COURT.wide, COURT.long).rotateX(-Math.PI / 2), wood); floor.position.z = COURT.mid; floor.receiveShadow = true;
  group.add(shapes.scene, floor); scene.add(group); scene.background = new THREE.Color('#07080a');
  scene.environment = shown; scene.environmentRotation.y = TURN;

  // The basket comes after the first picture: nobody waits for it.
  void new GLTFLoader().loadAsync(propsUrl).then(async ({ scene: made }) => {
    const part = (n: string) => made.getObjectByName(n) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>, basket = new THREE.Group(), steel = part('steel').material, glass = part('glass');
    steel.metalness = 0.3; steel.roughness = 0.5; steel.color.set('#2b3039'); // painted, as in his own hall
    for (const n of ['rim', 'steel', 'cover', 'paint', 'pad', 'net', 'glass']) { const m = part(n); m.castShadow = m.receiveShadow = false; m.material.envMapIntensity = 0.8; basket.add(m); }
    glass.material = new THREE.MeshPhysicalMaterial({ color: '#dfe9ee', transparent: true, opacity: 0.1, roughness: 0.04, envMapIntensity: 1.2, depthWrite: false }) as unknown as THREE.MeshStandardMaterial;
    // His ball stays away: lying behind the athlete it looked as if they were dribbling.
    basket.position.set(...RIM); group.add(basket);
  }).catch((e) => console.warn('basket', e));

  const warm = new THREE.Color('#fff3e2'), cool = new THREE.Color('#eaf1ff'), soft = new THREE.Color('#f2f1ee'); let last = performance.now(), inside = false;
  scene.onBeforeRender = () => {
    if (inside) return;
    inside = true; easy.value = document.documentElement.classList.contains('so-light') ? 1 : 0; const t = performance.now(), to = LOOKS[wanted.name], k = wanted.seconds ? 1 - Math.exp((-(t - last) / 1000 / wanted.seconds) * 3) : 1; last = t;
    for (const n of Object.keys(to) as (keyof Light)[]) now[n].value += (to[n] - now[n].value) * k;
    const [sun, edge, fill] = scene.children.filter((o): o is THREE.DirectionalLight => o instanceof THREE.DirectionalLight).sort((a, b) => Number(b.castShadow) - Number(a.castShadow));
    if (!sun) return;
    if (fill) for (const l of [sun, edge]) if (l) { l.target.position.x = fill.target.position.x; l.target.position.z = fill.target.position.z; l.target.updateMatrixWorld(); }
    const set = (l: THREE.DirectionalLight | undefined, way: THREE.Vector3 | null, color: THREE.Color, power: number) => { if (!l) return; if (way) { l.position.copy(l.target.position).addScaledVector(way, -6.5); l.updateMatrixWorld(); } l.color.copy(color); l.intensity = power; };
    set(sun, SUN, warm, now.sun.value); set(edge, BACK, cool, now.edge.value); set(fill, null, soft, now.fill.value); scene.environment = shown; scene.environmentIntensity = now.mirror.value;
  };
  scene.onAfterRender = () => { inside = false; };
  performance.measure('gym', { start });
}
