import '@fontsource-variable/saira/wdth.css';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { gym } from './arena/gym';
import { Person, PEOPLE, Moves, type PersonId, type Move } from './person';
import { pushupFrame } from './practice';
import { COLD } from './stage';

// A page for looking at the athletes. Everyone can do every motion. Push-ups are not recorded: they come from our own practice frames.
const PUSHUP = 'pushup', ALL = 'all';
const $ = (id: string) => document.getElementById(id)!;
const ask = new URLSearchParams(location.search);
const view = $('view'), ids = Object.keys(PEOPLE) as PersonId[];

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: ask.has('still') });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
view.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#0d0e10');
const key = new THREE.DirectionalLight('#fff1de', 2.3), rim = new THREE.DirectionalLight('#ffd2a1', 2.2);
key.position.set(-2.2, 5, 2.6);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.bias = -0.0004; key.shadow.normalBias = 0.012; key.shadow.radius = 5;
Object.assign(key.shadow.camera, { left: -4.5, right: 4.5, top: 4, bottom: -3, near: 0.5, far: 14 });
rim.position.set(3, 3.2, -3.5);
// A soft light from the front, so faces can be read from across a room.
const face = new THREE.DirectionalLight('#dfe8ff', 0.9);
face.position.set(1.2, 2.2, 6);
scene.add(key, key.target, rim, face);
await gym(renderer, scene);

const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 60);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.maxPolarAngle = 1.55; controls.minDistance = 0.8; controls.maxDistance = 12;

interface Actor { body: Person; moves: Moves }
const loaded = new Map<PersonId, Promise<Actor>>();
const get = (id: PersonId) => { if (!loaded.has(id)) loaded.set(id, Promise.all([Person.load(id), Moves.load(id)]).then(([body, moves]) => ({ body, moves }))); return loaded.get(id)!; };
const library = (await get('leo')).moves;
let who = ask.get('who') ?? 'leo', what = ask.get('move') ?? 'broadjump';
let shown: { body: Person; moves: Moves; move: Move | null; x: number; z: number; delay: number }[] = [];
let began = performance.now(), turn = 0;

/** A motion that is not a cycle rests for a moment and starts again. */
const again = (moves: Moves, move: Move, t: number) => (move.cycle ? t : t % (moves.length(move) + 0.6));
const frameAt = (s: { body: Person; moves: Moves; move: Move | null }, t: number) => (s.move ? s.body.play(s.moves, s.move, again(s.moves, s.move, t)) : s.body.pose(pushupFrame(t * 1000), COLD));

async function show() {
  const mine = ++turn, everyone = who === ALL;
  const bodies = await Promise.all((everyone ? ids : [who as PersonId]).map(get));
  if (mine !== turn) return;
  for (const s of shown) scene.remove(s.body.group);
  // A group shot shows eight different motions that stay in place.
  const mixed = ['jacks', 'boxing', 'run', 'highjump', 'golf', 'freethrow', 'squat', 'kneelift'];
  shown = bodies.map(({ body, moves }, i) => ({
    body, moves, move: what === PUSHUP ? null : library.find(everyone && !ask.has('same') ? mixed[i] : what), delay: everyone ? i * 0.31 : 0,
    x: everyone ? (i % 4 - 1.5) * 1.75 + (i > 3 ? 0.55 : -0.55) : 0, z: everyone ? (i > 3 ? -1.7 : 0.5) : 0,
  }));
  for (const s of shown) scene.add(s.body.group);
  $('title').textContent = everyone ? 'Everyone' : `${PEOPLE[who as PersonId].name}, ${what === PUSHUP ? 'push-up' : library.find(what).name.toLowerCase()}`;
  const far = everyone ? 7.4 : 4.6; // The gym's wall is 8 metres away.
  camera.position.set(everyone ? 0.6 : far * 0.42, everyone ? 2.2 : 1.5, far * 0.9);
  controls.target.set(0, 0.95, 0);
  began = performance.now();
  for (const b of document.querySelectorAll<HTMLButtonElement>('#bar button')) b.setAttribute('aria-pressed', String(b.dataset.id === who || b.dataset.id === what));
}

function button(into: string, id: string, label: string, pick: () => void) {
  const b = document.createElement('button');
  b.type = 'button'; b.dataset.id = id; b.textContent = label;
  b.onclick = () => { pick(); void show(); };
  $(into).appendChild(b);
}
button('who', ALL, 'Everyone', () => { who = ALL; });
for (const id of ids) button('who', id, PEOPLE[id].name, () => { who = id; });
for (const m of library.list) button('moves', m.id, m.name, () => { what = m.id; if (who === ALL) who = 'leo'; });
button('moves', PUSHUP, 'Push-up', () => { what = PUSHUP; if (who === ALL) who = 'leo'; });

function size() {
  const { clientWidth: w, clientHeight: h } = view;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.fov = w / h < 1 ? 44 : 34;
  camera.updateProjectionMatrix();
}
new ResizeObserver(size).observe(view);
size();

const follow = new THREE.Vector3();
function draw(t: number) {
  for (const s of shown) {
    frameAt(s, t + s.delay);
    s.body.group.position.set(s.x, 0, s.z);
  }
  if (shown.length === 1) {
    // Keep someone who travels in the middle of the picture.
    const at = shown[0].body.middle(), step = follow.set(at.x - controls.target.x, 0, at.z - controls.target.z).multiplyScalar(0.12);
    controls.target.add(step); camera.position.add(step);
    key.position.set(controls.target.x - 2.2, 5, controls.target.z + 2.6); key.target.position.set(controls.target.x, 0.5, controls.target.z);
  }
  controls.update();
  renderer.render(scene, camera);
}
await show();
// Test hook: draws one moment, so a script can take pictures of exact times.
Object.assign(window, { people: { draw, camera, controls, renderer, scene, shown: () => shown, show: (w: string, m: string) => { who = w; what = m; return show(); }, library } });
if (!ask.has('still')) renderer.setAnimationLoop(() => draw((performance.now() - began) / 1000));
