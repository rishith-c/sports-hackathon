import * as THREE from 'three';
import { hall } from '../game/hall';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import hdrUrl from '../game/assets/hall.hdr?url';
import { flat as dotsOf } from './gym-bake';
import { PICTURE } from './human';

/**
 * A tool, not a part of the app: open hall-bake.html to make the files hall.ts reads. It builds Mario's basketball hall with his own code,
 * and takes one picture of the stands and one of the court. Drawn live they cost 22 looks at a picture for each dot, and three shadows.
 */
const EYE = new THREE.Vector3(0, 1.5, 0), CROWD = { wide: 6144, high: 1440 }, COURT = 4096;
const renderer = new THREE.WebGLRenderer(); renderer.shadowMap.enabled = true;

/** Reads what was drawn, with the first row at the top. */
function read(t: THREE.WebGLRenderTarget) {
  const { width: w, height: h } = t, b = new Uint8Array(w * h * 4), c = document.createElement('canvas'), x = c.getContext('2d')!; renderer.readRenderTargetPixels(t, 0, 0, w, h, b); c.width = w; c.height = h;
  const d = x.createImageData(w, h); for (let y = 0; y < h; y++) d.data.set(b.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4); x.putImageData(d, 0, 0); return c;
}

/** What metal and skin mirror: his hall, in the shape gym-room.ts reads. */
async function mirror() {
  const sky = await new HDRLoader().loadAsync(hdrUrl), home = new THREE.Scene(); sky.mapping = THREE.EquirectangularReflectionMapping; home.background = sky;
  const pmrem = new THREE.PMREMGenerator(renderer); return dotsOf(renderer, pmrem.fromScene(home, 0, 0.1, 60, { size: 256 }).texture);
}

async function pictures() {
  const set = new THREE.Scene(), made = await hall(renderer, set), only = (keep: (o: THREE.Object3D) => boolean) => { for (const o of set.children) o.visible = keep(o); };
  made.blur.value = 1.5; made.ball.position.y = 60;
  const floor = set.children.find((o): o is THREE.Mesh => o instanceof THREE.Mesh && o.material instanceof THREE.MeshLambertMaterial)!, stands = set.children.find((o) => { let yes = false; o.traverse((m) => { if (m instanceof THREE.Mesh && m.material instanceof THREE.ShaderMaterial && m.material.uniforms.cheer) yes = true; }); return yes; })!;
  let crowd!: THREE.ShaderMaterial; stands.traverse((m) => { if (m instanceof THREE.Mesh) crowd = m.material as THREE.ShaderMaterial; });
  crowd.fragmentShader = crowd.fragmentShader.replace('uniform sampler2D map;', `${PICTURE}\nuniform sampler2D map;`).replace('gl_FragColor = vec4(c * gain, 1.);', 'gl_FragColor = vec4(hisPicture(c), 1.);'); crowd.needsUpdate = true;
  const cube = new THREE.WebGLCubeRenderTarget(2048), six = new THREE.CubeCamera(0.1, 200, cube); six.position.copy(EYE); only((o) => o === stands); six.update(renderer, set);
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: { cube: { value: cube.texture } }, depthTest: false,
    vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    // From 25 degrees under level to 60 above, see LOW and HIGH in hall.ts.
    fragmentShader: 'uniform samplerCube cube; varying vec2 at; void main() { float a = (at.x - .5) * 6.28318531, e = mix(-.436332, 1.047198, at.y); gl_FragColor = vec4(textureCube(cube, vec3(cos(e) * cos(a), sin(e), cos(e) * sin(a))).rgb, 1.); }' }));
  const flat = new THREE.WebGLRenderTarget(CROWD.wide, CROWD.high); renderer.setRenderTarget(flat); renderer.render(sheet, new THREE.Camera()); const seen = read(flat);

  // The court from straight above, in the light of his lamps. Left in the picture is -x, up is the end with the basket.
  const wood = floor.material as THREE.MeshLambertMaterial, his = wood.onBeforeCompile.bind(wood); wood.onBeforeCompile = (s, r) => { his(s, r); s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${PICTURE}`).replace('#include <opaque_fragment>', 'gl_FragColor = vec4(hisPicture(outgoingLight), 1.);').replace('#include <colorspace_fragment>', ''); }; wood.needsUpdate = true;
  floor.geometry.computeBoundingBox(); const size = floor.geometry.boundingBox!.getSize(new THREE.Vector3()), mid = floor.position, up = new THREE.OrthographicCamera(-size.x / 2, size.x / 2, size.y / 2, -size.y / 2, 0.1, 30);
  up.position.set(mid.x, 10, mid.z); up.up.set(0, 0, 1); up.lookAt(mid.x, 0, mid.z); only((o) => o === floor || o instanceof THREE.Light || !(o instanceof THREE.Mesh || o instanceof THREE.Group || o instanceof THREE.Points));
  const plan = new THREE.WebGLRenderTarget(Math.round((COURT * size.x) / size.y / 4) * 4, COURT, { samples: 4 }); renderer.setRenderTarget(plan); renderer.render(set, up); const court = read(plan); renderer.setRenderTarget(null);
  return { crowd: seen.toDataURL('image/webp', 0.86), court: court.toDataURL('image/webp', 0.88), size: [size.x, size.y, mid.z], mirror: await mirror() };
}
Object.assign(window, { pictures });
