import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import floorUrl from '../game/assets/arena-floor.webp?url';
import roomUrl from '../game/assets/arena-room.webp?url';
import gymUrl from '../game/assets/arena.glb?url';
import hdrUrl from '../game/assets/arena.hdr?url';
import propsUrl from '../game/assets/props.glb?url';
import { LANE, marks } from '../cloud/gym-look';
import { BALL, RIM } from '../game/shot';

/** Mario's gym from web/src/game/arena.ts, as functions other pages can use. It reads his files, so newer ones show up here too. */
export async function gym(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
  const tex = async (url: string) => { const t = await new THREE.TextureLoader().loadAsync(url); t.flipY = false; t.anisotropy = 8; return t; };
  const [glb, hdr, floor, room] = await Promise.all([new GLTFLoader().loadAsync(gymUrl), new HDRLoader().loadAsync(hdrUrl), tex(floorUrl), tex(roomUrl)]);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromEquirectangular(hdr).texture; hdr.dispose(); pmrem.dispose();
  scene.environmentIntensity = 0.9;
  glb.scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const m = new THREE.MeshBasicMaterial({ map: (o.material as THREE.Material).name === 'floor' ? floor : room });
    // The baked light is stored as a square root, so bright lamps fit in 8 bits.
    m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', 'vec3 lit = texture2D(map, vMapUv).rgb; diffuseColor.rgb = lit * lit * 7.;'); };
    o.material = m;
  });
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
  scene.add(glb.scene, shade, shine);
}

/** Thin lines on the paper floor of the white studio: the court in front of the hoop, and the measured lane for a broad jump. */
export function floorLines(anisotropy: number) {
  const ink = (opacity: number) => new THREE.MeshBasicMaterial({ color: '#2b2b2c', transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const court = new THREE.Group(), line = ink(0.3), wide = 0.05, z = RIM[2], free = z - 4.19, flat = (g: THREE.BufferGeometry, x: number, at: number) => { const m = new THREE.Mesh(g, line); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.004, at); court.add(m); };
  // The three-point line is 7.24 m from the hoop, the free-throw line 4.19 m, the lane 4.88 m wide.
  flat(new THREE.RingGeometry(7.24 - wide, 7.24, 160, 1, Math.PI * 0.2, Math.PI * 0.6), 0, z); flat(new THREE.RingGeometry(1.83 - wide, 1.83, 96), 0, free);
  flat(new THREE.PlaneGeometry(4.88, wide), 0, free); for (const x of [-2.44, 2.44]) flat(new THREE.PlaneGeometry(wide, 5.6), x, free + 2.8);
  const lane = () => {
    const g = new THREE.Group(), long = LANE.to - LANE.from, m = ink(0.85), start = new THREE.Mesh(new THREE.PlaneGeometry(0.035, LANE.half * 2), new THREE.MeshBasicMaterial({ color: '#ff7a1f', depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    m.alphaMap = marks(anisotropy);
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(long, LANE.half * 2), m); sheet.position.set((LANE.from + LANE.to) / 2, 0.004, 0); start.position.set(-0.0175, 0.005, 0);
    for (const o of [sheet, start]) { o.rotation.x = -Math.PI / 2; g.add(o); }
    g.rotation.y = -Math.PI / 2; g.visible = false; // it runs the way the athlete faces
    return g;
  };
  return { court, lanes: [lane(), lane()] };
}

/** Ball, hoop and a net that moves when the ball goes through. */
export async function hoop(scene: THREE.Scene, white = false) {
  const { scene: made } = await new GLTFLoader().loadAsync(propsUrl), part = (n: string) => made.getObjectByName(n) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  const ball = part('ball'), net = part('net'), glass = part('glass'), g = new THREE.Group();
  for (const n of ['rim', 'steel', 'paint', 'pad', 'net', 'glass']) { const m = part(n); m.castShadow = n !== 'glass'; g.add(m); }
  g.position.set(...RIM); scene.add(g, ball);
  ball.castShadow = ball.receiveShadow = true; ball.material.map!.anisotropy = ball.material.normalMap!.anisotropy = 8;
  glass.material = new THREE.MeshPhysicalMaterial({ color: white ? '#8fa0a8' : '#dfe9ee', transparent: true, opacity: white ? 0.2 : 0.12, roughness: 0.03, envMapIntensity: 1.5, depthWrite: false }) as unknown as THREE.MeshStandardMaterial;
  const at = net.geometry.getAttribute('position'), still = Float32Array.from(at.array), top = -0.0185, deep = 0.46;
  net.frustumCulled = false;
  const swish = (since: number | null, y: number) => {
    const b = y - RIM[1], gone = since === null ? -1 : since - 0.13, flick = gone < 0 ? 0 : Math.exp(-gone * 4.6) * Math.sin(gone * 17);
    for (let i = 0; i < at.count; i++) {
      const X = still[i * 3], Y = still[i * 3 + 1], Z = still[i * 3 + 2], r = Math.hypot(X, Z) || 1, down = Math.max(0, (top - Y) / deep);
      const near = since === null || b < -0.75 ? 0 : Math.sqrt(Math.max(0, (BALL + 0.012) ** 2 - (Y - b) ** 2));
      const k = (Math.max(r, near) + flick * 0.09 * down * down) / r;
      at.setXYZ(i, X * k, Y + Math.max(-0.02, flick) * 0.3 * down * down - (near > 0 ? 0.025 * down : 0), Z * k);
    }
    at.needsUpdate = true;
  };
  if (white) net.material.color.set('#8f8b84');
  return { ball, swish, stand: g };
}
