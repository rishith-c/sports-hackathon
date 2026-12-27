import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import floorUrl from '../game/assets/arena-floor.webp?url';
import roomUrl from '../game/assets/arena-room.webp?url';
import gymUrl from '../game/assets/arena.glb?url';
import hdrUrl from '../game/assets/arena.hdr?url';

/**
 * The baked light is stored as a square root, so bright lamps fit in 8 bits. That leaves blocks in the dark walls, so the
 * walls are read softly and get real concrete grain, pores and trowel marks on top. Things standing in the room stay sharp.
 */
const CONCRETE = /* glsl */ `
float h3(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n3(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
vec3 surface(sampler2D t, vec2 uv, vec3 p) {
  vec3 c = texture2D(t, uv).rgb;
  vec3 n = normalize(cross(dFdx(p), dFdy(p)));
  float side = abs(n.x) > .7 ? abs(p.x) - 7.17 : abs(n.z) > .7 ? max(-5.19 - p.z, p.z - 7.9) : -1.;
  float wall = step(0., side) * step(max(c.r, max(c.g, c.b)), .6);
  if (wall > 0.) {
    // One dot is a centimetre and the blocks are 16 wide, so this looks half a metre around, but never across a seam.
    vec2 px = 7. / vec2(textureSize(t, 0)); vec3 s = c * .02; float w = .02;
    for (int x = -3; x <= 3; x++) for (int y = -3; y <= 3; y++) { vec3 q = textureLod(t, uv + vec2(x, y) * px, 2.5).rgb; float k = exp(-float(x * x + y * y) * .14) * (1. - smoothstep(.05, .13, abs(dot(q - c, vec3(.33))))); s += q * k; w += k; }
    s /= w; c = mix(c, mix(vec3(dot(s, vec3(.3, .5, .2))), s, .72), wall);
    float cloud = n3(p * 1.7) * .6 + n3(p * 4.3) * .4, grain = n3(p * 55.) * .5 + n3(p * 140.) * .5, pore = smoothstep(.83, .9, n3(p * 34. + 7.)) * .5;
    float trowel = n3(vec3(p.x * 9., p.y * 2.2, p.z * 9.));
    c *= mix(1., (.9 + .2 * cloud) * (.93 + .14 * grain) * (.96 + .08 * trowel) * (1. - .22 * pore), wall);
  }
  return c * c * 7. + (h3(vec3(gl_FragCoord.xy, 1.)) - .5) * .0012;
}
`;

/** Mario's gym, read from his files in game/assets, so a better one of his shows up here by itself. */
export async function gym(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
  const tex = async (url: string) => { const t = await new THREE.TextureLoader().loadAsync(url); t.flipY = false; t.anisotropy = 8; return t; };
  const [glb, hdr, floor, room] = await Promise.all([new GLTFLoader().loadAsync(gymUrl), new HDRLoader().loadAsync(hdrUrl), tex(floorUrl), tex(roomUrl)]);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromEquirectangular(hdr).texture; hdr.dispose(); pmrem.dispose();
  scene.environmentIntensity = 0.9;
  // His players face +z. A jump runs along +x, so his room and its light make a quarter turn.
  const turn = Math.PI / 2, all = new THREE.Group();
  scene.environmentRotation.y = turn; all.rotation.y = turn;
  glb.scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const m = new THREE.MeshBasicMaterial({ map: (o.material as THREE.Material).name === 'floor' ? floor : room });
    m.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vAt;\n${CONCRETE}`).replace('#include <map_fragment>', 'diffuseColor.rgb = surface(map, vMapUv, vAt);');
    };
    o.material = m;
  });
  all.add(glb.scene);

  const shade = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.ShadowMaterial({ opacity: 0.55 }));
  shade.rotation.x = -Math.PI / 2; shade.position.y = 0.002; shade.receiveShadow = true;
  const shine = new Reflector(new THREE.PlaneGeometry(14.6, 13.4), {
    textureWidth: 1024, textureHeight: 1024, multisample: 0, clipBias: 0.002,
    shader: {
      name: 'Shine', uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } },
      vertexShader: 'uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vAt; void main() { vUv = textureMatrix * vec4(position, 1.); vAt = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform sampler2D tDiffuse; varying vec4 vUv; varying vec3 vAt;
        void main() { vec2 uv = vUv.xy / vUv.w; vec3 c = vec3(0.); float w = 0.;
          for (int x = -2; x <= 2; x++) for (int y = -3; y <= 3; y++) { float k = exp(-.35 * float(x * x) - .18 * float(y * y)); c += k * min(texture2D(tDiffuse, uv + vec2(x, y) * vec2(.0018, .0036), 2.).rgb, vec3(3.)); w += k; }
          float up = normalize(cameraPosition - vAt).y; gl_FragColor = vec4(c / w * (.05 + .5 * pow(1. - up, 4.)), 1.); }`,
    },
  });
  // Smaller copies of the picture make the reflection soft with no dots in it.
  const seen = shine.getRenderTarget().texture; seen.generateMipmaps = true; seen.minFilter = THREE.LinearMipmapLinearFilter;
  const gloss = shine.material as THREE.ShaderMaterial;
  gloss.transparent = true; gloss.blending = THREE.AdditiveBlending; gloss.depthWrite = false;
  shine.rotation.x = -Math.PI / 2; shine.position.set(1.4, 0.006, 0);
  scene.add(all, shade, shine);
}

const LONG = 3.4, DEEP = 0.5, PX = 512;

/** The measuring strip on the floor: painted ticks every 10 cm, metres in numbers, and tape that rolls out to the heel. */
export class Strip {
  readonly group = new THREE.Group();
  private tape: THREE.Mesh;

  constructor(anisotropy: number) {
    const c = document.createElement('canvas'), g = c.getContext('2d')!;
    c.width = LONG * PX; c.height = DEEP * PX;
    g.fillStyle = '#f4f1ec'; g.textAlign = 'center'; g.textBaseline = 'top';
    g.font = `700 ${0.2 * PX}px -apple-system, "SF Pro Display", system-ui, sans-serif`;
    const edge = 0.2, x0 = 0.1;
    for (let i = 1; i <= 32; i++) {
      const x = (x0 + i / 10) * PX, m = i % 10 === 0, h = i % 5 === 0;
      g.fillRect(x - (m ? 5 : 2.5), edge * PX, m ? 10 : 5, (m ? 0.075 : h ? 0.055 : 0.032) * PX);
      if (m) g.fillText(`${i / 10} m`, x, (edge + 0.105) * PX);
    }
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = anisotropy;
    const flat = (w: number, d: number, m: THREE.MeshBasicMaterialParameters, y: number) => {
      const o = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, ...m }));
      o.rotation.x = -Math.PI / 2; o.position.y = y; this.group.add(o); return o;
    };
    const paint = flat(LONG, DEEP, { map, opacity: 0.92 }, 0.0046); paint.position.set(LONG / 2 - x0, 0.0046, 0.62 + DEEP / 2 - edge);
    // The line to jump from.
    flat(0.045, 1.24, { color: '#f4f1ec', opacity: 0.92 }, 0.0042).position.set(-0.0225, 0.0042, 0);
    this.tape = flat(1, 0.1, { color: '#ff7a1f' }, 0.005); this.tape.geometry.translate(0.5, 0, 0); this.tape.position.z = 0.56;
    this.roll(0);
  }

  /** Length of the tape in metres. */
  roll(m: number) { this.tape.visible = m > 0.001; this.tape.scale.x = Math.max(m, 0.001); }
}
