import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { COLD } from '../stage';
import { Athlete, type Look } from './athlete';
import { BALL, END, measure, RIM, shotFrame, SHOOTERS, START, through, type ShooterId } from './shot';
import gymUrl from './assets/arena.glb?url';
import hdrUrl from './assets/arena.hdr?url';
import floorUrl from './assets/arena-floor.webp?url';
import roomUrl from './assets/arena-room.webp?url';
import propsUrl from './assets/props.glb?url';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const V3 = THREE.Vector3;

const LOOKS: Record<ShooterId, Look> = {
  klay: { shirt: '#1d4fa8', shorts: '#1d4fa8', trim: '#f2b632', shoe: '#a9a8a4', sole: '#b9b7b0', lace: '#e9e6df', skin: '#b98a66', hair: '#1a120d' },
  ray: { shirt: '#0e6b43', shorts: '#0e6b43', trim: '#f1efe8', shoe: '#17181a', sole: '#a9a7a0', lace: '#e9e6df', skin: '#7b4d33', hair: '#120c09' },
};
const ABOUT: Record<ShooterId, string> = {
  klay: 'Wide base, short dip, ball set in front of his forehead. He lets go while still rising.',
  ray: 'Deep dip to the knees, ball set above his head. He lets go at the top of a high jump.',
};

const host = $('view');
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
host.append(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#0d0e10');
const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 60);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.minDistance = 1; controls.maxDistance = 9; controls.maxPolarAngle = 1.62;

// The gym's light was worked out in Blender. This adds only what moves: the player, the ball and their shadows.
const sun = new THREE.DirectionalLight('#fff1de', 2.3);
sun.position.set(-2.2, 5, 2.6); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 5; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.012;
Object.assign(sun.shadow.camera, { left: -2.2, right: 2.2, top: 2.6, bottom: -2.2, near: 1, far: 9 });
const edge = new THREE.DirectionalLight('#ffd2a1', 2.2);
edge.position.set(3, 3.2, -3.5);
scene.add(sun, sun.target, edge);

async function gym() {
  const tex = async (url: string) => { const t = await new THREE.TextureLoader().loadAsync(url); t.flipY = false; t.anisotropy = 8; return t; };
  const [glb, hdr, floor, room] = await Promise.all([new GLTFLoader().loadAsync(gymUrl), new HDRLoader().loadAsync(hdrUrl), tex(floorUrl), tex(roomUrl)]);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromEquirectangular(hdr).texture; hdr.dispose(); pmrem.dispose();
  scene.environmentIntensity = 0.9;
  glb.scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const m = new THREE.MeshBasicMaterial({ map: (o.material as THREE.Material).name === 'floor' ? floor : room });
    // The baked light is stored as a square root of a quarter, so bright lamps fit in 8 bits.
    m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', 'vec3 lit = texture2D(map, vMapUv).rgb; diffuseColor.rgb = lit * lit * 7.;'); };
    o.material = m;
  });
  scene.add(glb.scene);

  const shade = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.ShadowMaterial({ opacity: 0.5 }));
  shade.rotation.x = -Math.PI / 2; shade.position.y = 0.002; shade.receiveShadow = true;
  const shine = new Reflector(new THREE.PlaneGeometry(14.6, 13.4), {
    textureWidth: 1024, textureHeight: 1024, multisample: 0, clipBias: 0.002,
    shader: {
      name: 'Shine', uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } },
      vertexShader: 'uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vAt; void main() { vUv = textureMatrix * vec4(position, 1.); vAt = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform sampler2D tDiffuse; varying vec4 vUv; varying vec3 vAt;
        void main() { vec2 uv = vUv.xy / vUv.w; vec3 c = vec3(0.); float w = 0.;
          for (int x = -2; x <= 2; x++) for (int y = -3; y <= 3; y++) { float k = exp(-.35 * float(x * x) - .18 * float(y * y)); c += k * min(texture2D(tDiffuse, uv + vec2(x, y) * vec2(.0016, .0034)).rgb, vec3(3.)); w += k; }
          float up = normalize(cameraPosition - vAt).y; gl_FragColor = vec4(c / w * (.05 + .5 * pow(1. - up, 4.)), 1.); }`,
    },
  });
  const gloss = shine.material as THREE.ShaderMaterial;
  gloss.transparent = true; gloss.blending = THREE.AdditiveBlending; gloss.depthWrite = false;
  shine.rotation.x = -Math.PI / 2; shine.position.set(0, 0.003, 1.4);
  scene.add(shade, shine);
}

/** The ball and hoop made in Blender at regulation size. */
async function props() {
  const { scene: made } = await new GLTFLoader().loadAsync(propsUrl), part = (n: string) => made.getObjectByName(n) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  const ball = part('ball'), net = part('net'), glass = part('glass'), g = new THREE.Group();
  for (const n of ['rim', 'steel', 'paint', 'pad', 'net', 'glass']) { const m = part(n); m.castShadow = n !== 'glass'; g.add(m); }
  g.position.set(...RIM); scene.add(g, ball);
  ball.castShadow = ball.receiveShadow = true; ball.material.map!.anisotropy = ball.material.normalMap!.anisotropy = 8;
  glass.material = new THREE.MeshPhysicalMaterial({ color: '#dfe9ee', transparent: true, opacity: 0.12, roughness: 0.03, envMapIntensity: 1.5, depthWrite: false });
  const at = net.geometry.getAttribute('position'), still = Float32Array.from(at.array), top = -0.0185, deep = 0.46;
  net.frustumCulled = false;
  /** The net opens round the ball, is dragged down by it, then snaps up and settles. */
  const swish = (since: number | null, y: number) => {
    const b = y - RIM[1], gone = since === null ? -1 : since - 0.13, flick = gone < 0 ? 0 : Math.exp(-gone * 4.6) * Math.sin(gone * 17);
    for (let i = 0; i < at.count; i++) {
      const X = still[i * 3], Y = still[i * 3 + 1], Z = still[i * 3 + 2], r = Math.hypot(X, Z) || 1, down = Math.max(0, (top - Y) / deep);
      const near = since === null || b < -0.75 ? 0 : Math.sqrt(Math.max(0, (BALL + 0.012) ** 2 - (Y - b) ** 2));
      const want = Math.max(r, near) + flick * 0.09 * down * down, k = want / r;
      at.setXYZ(i, X * k, Y + Math.max(-0.02, flick) * 0.3 * down * down - (near > 0 ? 0.025 * down : 0), Z * k);
    }
    at.needsUpdate = true;
  };
  return { ball, swish };
}

const [bodies, { ball, swish }] = await Promise.all([Promise.all((['klay', 'ray'] as const).map((k) => Athlete.load(LOOKS[k]))), props(), gym()]);
const cast = { klay: bodies[0], ray: bodies[1] };
for (const c of Object.values(cast)) scene.add(c.group);

const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.22, 0.5, 1.1));
composer.addPass(new OutputPass());
new ResizeObserver(() => {
  const { clientWidth: w, clientHeight: h } = host;
  camera.aspect = w / h; camera.fov = w < h ? 56 : 38; camera.updateProjectionMatrix();
  renderer.setSize(w, h, false); composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h);
}).observe(host);

const q = new URLSearchParams(location.search);
const state = { who: (q.get('who') === 'ray' ? 'ray' : 'klay') as ShooterId, t: q.has('t') ? Number(q.get('t')) : START, playing: !q.has('t'), speed: q.get('speed') ?? 'slow', cam: q.get('cam') ?? 'auto' };
const VIEWS: Record<string, [THREE.Vector3, THREE.Vector3]> = {
  side: [new V3(-4.4, 1.45, 0.5), new V3(0, 1.32, 0.2)], front: [new V3(-1.5, 1.5, 4.3), new V3(0, 1.32, 0)], back: [new V3(-1.5, 1.9, -4.1), new V3(0, 1.75, 1.6)],
  start: [new V3(-3.5, 1.35, 2.7), new V3(0, 1.28, 0.1)], score: [new V3(-2.3, 2.1, -3.6), new V3(0, 2.2, 3)],
};
let mine = false; // the viewer took the camera
controls.addEventListener('start', () => { mine = true; });

function aim(snap = false) {
  if (mine) return;
  const at = SHOOTERS[state.who].at, late = state.t > at.release + 0.08 && state.t < END - 0.25;
  const [from, to] = VIEWS[state.cam] ?? VIEWS[late ? 'score' : 'start'], k = snap ? 1 : 0.045;
  camera.position.lerp(from, k); controls.target.lerp(to, k);
}

const time = $<HTMLInputElement>('time'), bar = $('bar');
time.min = String(START); time.max = String(END);
const marks: { el: HTMLElement; t: number }[] = [];
function choose() {
  const s = SHOOTERS[state.who], u = (t: number) => `calc(8px + (100% - 16px) * ${(t - START) / (END - START)})`;
  $('name').textContent = s.name; $('about').textContent = ABOUT[state.who];
  for (const m of marks.splice(0)) m.el.remove();
  for (const [label, t] of [['Dip', 0], ['Set', s.at.set], ['Release', s.at.release], ['Rim', through(state.who)]] as const) {
    const el = document.createElement('i'); el.textContent = label; el.style.left = u(t); bar.append(el); marks.push({ el, t });
  }
  for (const k of ['klay', 'ray'] as const) cast[k].group.visible = k === state.who;
  for (const id of ['who', 'speed', 'cam'] as const) for (const b of $(id).querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.v === state[id]));
}
for (const id of ['who', 'speed', 'cam'] as const) $(id).addEventListener('click', (e) => {
  const v = (e.target as HTMLElement).closest('button')?.dataset.v;
  if (!v) return;
  if (id === 'who') { state.who = v as ShooterId; state.t = START; state.playing = true; } else state[id] = v;
  if (id === 'cam') mine = false;
  choose();
});
const toggle = () => { state.playing = !state.playing; };
$('play').addEventListener('click', toggle);
time.addEventListener('input', () => { state.playing = false; state.t = Number(time.value); });
addEventListener('keydown', (e) => { if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); toggle(); } });

function draw() {
  const f = shotFrame(state.who, state.t), { at } = SHOOTERS[state.who], c = cast[state.who], m = measure(f.pose);
  c.pose(f.pose, COLD);
  ball.position.set(...f.ball); ball.quaternion.setFromAxisAngle(new V3(...f.axis), f.spin);
  swish(f.scored, f.ball[1]);
  $('clock').textContent = `${Math.min(at.clear, Math.max(0, state.t)).toFixed(2)} s`;
  $('knee').textContent = `${m.knee.toFixed(0)}°`; $('elbow').textContent = `${m.elbow.toFixed(0)}°`; $('air').textContent = `${(f.pose.footHeight * 100).toFixed(0)} cm`;
  $('play').textContent = state.playing ? 'Pause' : 'Play';
  time.value = String(state.t);
  for (const k of marks) k.el.classList.toggle('on', state.t >= k.t);
}

choose(); aim(true);
let last = performance.now();
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (state.playing) {
    const { at } = SHOOTERS[state.who], inShot = state.t > -0.15 && state.t < at.release + 0.15;
    state.t += dt * (state.speed === 'slow' ? (inShot ? 0.2 : 0.7) : 1);
    if (state.t > END) state.t = START;
  }
  draw(); aim(); controls.update(); composer.render();
});
