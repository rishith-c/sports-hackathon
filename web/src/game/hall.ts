import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { BALL, RIM } from './shot';
import shapesUrl from './assets/hall.glb?url';
import hdrUrl from './assets/hall.hdr?url';
import floorUrl from './assets/hall-light.webp?url';
import roomUrl from './assets/hall-room.webp?url';
import mapleUrl from './assets/maple.webp?url';
import propsUrl from './assets/basket.glb?url';

/** The arena around the shooter: court, stands, lights, ball and basket. Built in Blender by blender/arena.py and props.py. */

const V3 = THREE.Vector3;
const FT = 0.3048, HALF_L = 47 * FT, HALF_W = 25 * FT, BASE = RIM[2] + 5.25 * FT, MID = BASE - HALF_L;
/** The picture of the stands was taken from here, and starts this far below level. */
const EYE = new V3(0, 1.5, 0), LOWEST = (90 - 13) / 180;

export interface Hall {
  ball: THREE.Mesh;
  /** Opens the net round the ball. `since` is the time since the ball crossed the rim. */
  swish(since: number | null, ballY: number): void;
  /** Where the feet are, for the dark contact under them: x, height, z. */
  feet: THREE.Vector4[];
  /** How far out of focus the stands are. 0 is sharp. */
  blur: { value: number };
  /** Camera flashes in the stands, per second. */
  flashes: number;
  /** How wild the crowd is: 0 is sitting, 1 is jumping. */
  cheer: { value: number };
  clock(seconds: number): void;
  tick(dt: number): void;
}

const COURT = /* glsl */ `
uniform sampler2D maple, lit, words; uniform vec4 feet[2], ballAt; uniform vec3 around; varying vec3 vAt;
const float HL = ${HALF_L.toFixed(4)}, HW = ${HALF_W.toFixed(4)}, MID = ${MID.toFixed(4)}, BASE = ${BASE.toFixed(4)};
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float cloud(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
/** A painted line of half width w, exact even when it is thinner than a pixel. */
float line(float d, float w) { float f = max(fwidth(d), 1e-4); return (clamp(d + f * .5, -w, w) - clamp(d - f * .5, -w, w)) / f; }
float upTo(float d) { float f = max(fwidth(d), 1e-4); return clamp(.5 - d / f, 0., 1.); }
float word(vec2 uv) { vec2 k = step(vec2(0.), uv) * step(uv, vec2(1.)); return texture2D(words, uv).r * k.x * k.y; }
vec3 court(vec3 at, out float gloss) {
  float x = abs(at.x), b = HL - abs(at.z - MID); const float W = .0254;
  vec3 wood = texture2D(maple, at.xz / 2.736).rgb; wood = pow(wood, vec3(1.12)) * vec3(1.12, .97, .76); wood *= .94 + .12 * cloud(at.xz * .45); wood *= .985 + .03 * cloud(at.xz * 3.1);
  float grain = dot(wood, vec3(.4)) * 2.2; vec3 blue = vec3(.010, .040, .205) * (.72 + .5 * grain), navy = vec3(.006, .018, .078) * (.75 + .5 * grain), white = vec3(.80, .80, .77);
  float rim = length(vec2(at.x, b - 1.6002)), free_ = length(vec2(at.x, b - 5.7912)), mid = length(vec2(at.x, at.z - MID));
  float key = upTo(x - 2.4384) * upTo(b - 5.7912); vec3 c = mix(wood, blue, .96 * key); c = mix(c, blue, .96 * upTo(mid - 1.8288));
  float l = 0., side = step(x, HW);
  l = max(l, line(x - 2.413, W) * upTo(b - 5.7912)); l = max(l, line(b - 5.7658, W) * upTo(x - 2.4384));
  float dash = b > 5.79 ? 1. : step(.5, fract(atan(at.x, b - 5.7912) * 2.29 + .25)); l = max(l, line(free_ - 1.8034, W) * dash);
  l = max(l, b > 4.33 ? line(rim - 7.2136, W) : line(x - 6.6802, W));
  l = max(l, b > 1.6002 ? line(rim - 1.1938, W) : line(x - 1.1938, W) * step(1.2192, b));
  l = max(l, line(at.z - MID, W)); l = max(l, line(mid - 1.8034, W)); l = max(l, line(mid - .5842, W));
  float tick = upTo(x - 2.62) * step(2.4384, x); l = max(l, tick * max(max(line(b - 3.35, W), line(b - 4.27, W)), max(line(b - 5.18, W), line(b - 2.29, .15))));
  c = mix(c, white, l * .97);
  float outside = max(x - HW, -b); c = mix(navy, c, upTo(outside)); c = mix(c, white, line(outside - W, W) * .97);
  float w = 0.;
  for (int s = -1; s <= 1; s += 2) { float k = float(s); w = max(w, word(vec2(.5 - (at.x - k * 4.6) / 4.7, (at.z - BASE - .55) / 1.18))); w = max(w, word(vec2(.5 + (at.z - 2.2 + k * 3.6) / 4.7, (at.x - HW - .42) / 1.18))); w = max(w, word(vec2(.5 - (at.z - 2.2 + k * 3.6) / 4.7, (-at.x - HW - .42) / 1.18))); }
  c = mix(c, white, w * .92); gloss = mix(.92, 1.12, max(key, step(0., outside))); return c;
}
/** What is left of the light from all round where a shoe or the ball is close to the floor. */
float contact(vec3 at) {
  float k = 1.;
  for (int i = 0; i < 2; i++) { vec2 d = at.xz - feet[i].xz; k *= 1. - .78 * exp(-dot(d, d) / .013) * exp(-max(0., feet[i].y) * 11.); k *= 1. - .30 * exp(-dot(d, d) / .11) * exp(-max(0., feet[i].y) * 3.2); }
  vec2 d = at.xz - ballAt.xz; float h = max(.0, ballAt.y - ballAt.w); k *= 1. - .85 * exp(-dot(d, d) / (.006 + .05 * h)) / (1. + 26. * h * h);
  vec2 q = max(abs(at.xz - vec2(0., ${(RIM[2] + 4.02).toFixed(3)})) - vec2(.63, .95), 0.); return k * (1. - .8 * exp(-length(q) * 4.5));
}`;

async function text(word: string) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 256;
  await document.fonts.load('800 200px "Saira Variable"').catch(() => null);
  const x = c.getContext('2d')!; x.fillStyle = '#000'; x.fillRect(0, 0, 1024, 256); x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = '800 210px "Saira Variable", system-ui, sans-serif'; x.letterSpacing = '10px'; x.fillText(word, 517, 138, 990);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; return t;
}

export async function hall(renderer: THREE.WebGLRenderer, scene: THREE.Scene): Promise<Hall> {
  const loadTexture = async (url: string, colour = false) => { const t = await new THREE.TextureLoader().loadAsync(url); t.anisotropy = 16; if (colour) t.colorSpace = THREE.SRGBColorSpace; return t; };
  const [shapes, hdr, lit, room, maple, made, words] = await Promise.all([new GLTFLoader().loadAsync(shapesUrl), new HDRLoader().loadAsync(hdrUrl), loadTexture(floorUrl), loadTexture(roomUrl), loadTexture(mapleUrl, true), new GLTFLoader().loadAsync(propsUrl), text('SOMATIC')]);
  maple.wrapS = maple.wrapT = room.wrapS = THREE.RepeatWrapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromEquirectangular(hdr).texture; hdr.dispose(); pmrem.dispose();

  // Lamps hang in long rows over both sides of an arena, so every player has several soft shadows and bright edges.
  const lamp = (x: number, y: number, z: number, power: number, colour: string, shadow: boolean) => {
    const l = new THREE.DirectionalLight(colour, power), c = new V3(0, 1.1, 0.15);
    l.position.set(x, y, z).normalize().multiplyScalar(9).add(c); l.target.position.copy(c); l.castShadow = shadow;
    if (shadow) { l.shadow.mapSize.set(2048, 2048); l.shadow.radius = 3.2; l.shadow.bias = -0.0003; l.shadow.normalBias = 0.009; Object.assign(l.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2, near: 4, far: 14 }); }
    scene.add(l, l.target);
  };
  lamp(-0.62, 0.78, 0.42, 3.0, '#fff3e2', true); lamp(0.66, 0.74, 0.3, 1.15, '#eaf1ff', true); lamp(0.52, 0.62, -0.72, 2.3, '#fff6ea', true); lamp(-0.5, 0.55, -0.78, 1.5, '#e6efff', false);

  // --- Stands: one picture, laid over simple shapes so that it shifts the way a real room does when the camera moves.
  const blur = { value: 0.6 }, now = { value: 0 }, cheer = { value: 0 };
  const stands = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { map: { value: room }, eye: { value: EYE }, blur, gain: { value: 1 }, time: now, cheer },
    vertexShader: 'varying vec3 vAt; void main() { vec4 w = modelMatrix * vec4(position, 1.); vAt = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform sampler2D map; uniform vec3 eye; uniform float blur, gain, time, cheer; varying vec3 vAt;
      float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float cloud(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
      // How high one seat jumps, and the same blended over the seats around, so that no seat ends in a hard edge.
      float jump(vec2 i) { float own = h21(i); return abs(sin(time * (4.2 + 2.4 * own) + own * 40.)); }
      float jumps(vec2 p) { p -= .5; vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(jump(i), jump(i + vec2(1, 0)), f.x), mix(jump(i + vec2(0, 1)), jump(i + vec2(1, 1)), f.x), f.y); }
      vec3 look(vec2 uv, float lod) { vec3 c = textureLod(map, uv, lod).rgb; return c * c * c * 3.; }
      void main() { vec3 d = normalize(vAt - eye); vec2 uv = vec2(atan(d.z, d.x) * .15915494 + .5, asin(clamp(d.y, -1., 1.)) * .31830989 + .5); uv.y = (uv.y - ${LOWEST.toFixed(5)}) / ${(1 - LOWEST).toFixed(5)};
        // People shift in their seats, and jump up when the ball goes in. Boards, suites and roof stay still.
        float people = smoothstep(1.5, 2.1, vAt.y) * (1. - smoothstep(9.2, 9.8, vAt.y) * (1. - smoothstep(15.4, 16., vAt.y))) * (1. - smoothstep(23., 24., vAt.y)); vec2 seat = uv * vec2(260., 60.);
        float hop = cheer > .001 ? jumps(seat) * cheer : 0.;
        uv += people * vec2((cloud(seat + vec2(time * .5, 0.)) - .5) * .0011, (cloud(seat * 1.3 + vec2(7., time * .7)) - .5) * .0022 - hop * .0042);
        // A round lens blur: bright spots turn into discs, as they do in a photo.
        vec2 px = vec2(1. / 6144., 1. / 1758.) * exp2(blur) * 2.1; vec3 c = vec3(0.); float w = 0.;
        for (int i = 0; i < 22; i++) { float r = sqrt((float(i) + .5) / 22.), a = float(i) * 2.39996; vec3 s = look(uv + vec2(cos(a), sin(a)) * r * px, max(0., blur - 1.1)); float k = 1. + 3. * dot(s, vec3(.33)); c += s * k; w += k; }
        c /= w; float l = dot(c, vec3(.2126, .7152, .0722)), lamp = smoothstep(.5, 1.6, l);
        c = mix(vec3(l), c, mix(.74, 1., lamp)) * mix(.66, 1., lamp); // the crowd sits in the dark, the court does not
        // Steel and haze under the roof, as a camera sees them when it looks up.
        float high = smoothstep(24., 27.5, vAt.y); c = c * (1. + 5.5 * high * (1. - lamp)) + high * vec3(.0050, .0060, .0085);
        gl_FragColor = vec4(c * gain, 1.); }`,
  });
  const spots: THREE.Vector3[] = [];
  shapes.scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.material = stands; o.frustumCulled = false;
    const p = (o.geometry as THREE.BufferGeometry).getAttribute('position'), index = o.geometry.index!;
    for (let k = 0; k < 40000 && spots.length < 700; k++) { // places in the stands where a camera can flash
      const f = Math.floor(Math.random() * (index.count / 3)) * 3, [a, b, c] = [0, 1, 2].map((i) => new V3().fromBufferAttribute(p, index.getX(f + i))), u = Math.sqrt(Math.random()), v = Math.random();
      const at = a.multiplyScalar(1 - u).addScaledVector(b, u * (1 - v)).addScaledVector(c, u * v), out = Math.hypot(at.x, at.z - MID);
      if (at.y > 1.6 && at.y < 24 && !(at.y > 10 && at.y < 15.4) && out > 10) spots.push(at.multiplyScalar(0.985));
    }
  });
  scene.add(shapes.scene);

  // --- Court
  const feet = [new THREE.Vector4(0, 9, 0, 0), new THREE.Vector4(0, 9, 0, 0)], ballAt = { value: new THREE.Vector4(0, 9, 0, BALL) };
  const wood = new THREE.MeshLambertMaterial();
  wood.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { maple: { value: maple }, lit: { value: lit }, words: { value: words }, feet: { value: feet }, ballAt, around: { value: new THREE.Color(0.36, 0.37, 0.41) } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = (modelMatrix * vec4(position, 1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + COURT)
      .replace('#include <map_fragment>', `float gloss; diffuseColor.rgb = court(vAt, gloss);
        vec2 at = vec2(.5 + vAt.x / (2. * HW), .5 - (vAt.z - MID) / (2. * HL)); float pool = texture2D(lit, clamp(at, .01, .99)).g; diffuseColor.rgb *= mix(.55, 1.12, smoothstep(.45, 1., pool));`)
      .replace('#include <aomap_fragment>', 'float near_ = contact(vAt); reflectedLight.directDiffuse *= mix(1., near_, .55); reflectedLight.indirectDiffuse += around * near_ * diffuseColor.rgb;');
  };
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(2 * (HALF_W + 2.42), 2 * (HALF_L + 3.02)), wood);
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, MID); floor.receiveShadow = true;

  const shine = new Reflector(new THREE.PlaneGeometry(2 * (HALF_W + 2.42), 2 * (HALF_L + 3.02)), {
    textureWidth: 1280, textureHeight: 1280, multisample: 4, clipBias: 0.001,
    shader: {
      name: 'Shine', uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } },
      vertexShader: 'uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vAt; void main() { vUv = textureMatrix * vec4(position, 1.); vAt = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform sampler2D tDiffuse; varying vec4 vUv; varying vec3 vAt;
        float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        void main() { vec2 uv = vUv.xy / vUv.w; vec3 c = vec3(0.); float w = 0.; float plank = h21(floor(vec2(vAt.x / .057, vAt.z / .9))) - .5; uv.x += plank * .0016; // boards are never perfectly level
          for (int x = -2; x <= 2; x++) for (int y = -6; y <= 6; y++) { float k = exp(-.30 * float(x * x) - .055 * float(y * y)); c += k * min(texture2D(tDiffuse, uv + vec2(x, y) * vec2(.0013, .0046)).rgb, vec3(3.)); w += k; }
          float up = normalize(cameraPosition - vAt).y; gl_FragColor = vec4(c / w * (.04 + .46 * pow(1. - up, 4.2)), 1.); }`,
    },
  });
  const gloss = shine.material as THREE.ShaderMaterial;
  gloss.transparent = true; gloss.blending = THREE.AdditiveBlending; gloss.depthWrite = false;
  shine.rotation.x = -Math.PI / 2; shine.position.set(0, 0.002, MID);
  scene.add(floor, shine);

  // --- Ball and basket
  const part = (n: string) => made.scene.getObjectByName(n) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  const ball = part('ball'), net = part('net'), glass = part('glass'), steel = part('steel').material, basket = new THREE.Group();
  steel.metalness = 0.3; steel.roughness = 0.5; steel.color.set('#2b3039'); // painted, so it does not turn wood-brown
  for (const n of ['rim', 'steel', 'cover', 'paint', 'pad', 'net', 'glass']) { const m = part(n); m.receiveShadow = false; m.material.envMapIntensity = 1.1; basket.add(m); }
  basket.position.set(...RIM); scene.add(basket, ball);
  ball.castShadow = ball.receiveShadow = true; ball.material.map!.anisotropy = ball.material.normalMap!.anisotropy = 16;
  glass.material = new THREE.MeshPhysicalMaterial({ color: '#dfe9ee', transparent: true, opacity: 0.1, roughness: 0.04, envMapIntensity: 1.7, depthWrite: false });
  const screen = document.createElement('canvas'); screen.width = 256; screen.height = 144;
  const digits = new THREE.CanvasTexture(screen); digits.colorSpace = THREE.SRGBColorSpace;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.45), new THREE.MeshBasicMaterial({ map: digits, color: new THREE.Color(2.4, 2.4, 2.4) })); face.position.set(0, 1.274, 0.508); face.rotation.y = Math.PI; basket.add(face);
  let shown = '';

  const at = net.geometry.getAttribute('position'), still = Float32Array.from(at.array), top = -0.0185, deep = 0.46;
  net.frustumCulled = false;

  // --- Camera flashes
  const born = new Float32Array(spots.length).fill(-9), geo = new THREE.BufferGeometry().setFromPoints(spots); geo.setAttribute('born', new THREE.BufferAttribute(born, 1));
  const size = { value: 1 };
  const sparks = new THREE.Points(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { now, size },
    vertexShader: 'attribute float born; uniform float now, size; varying float k; void main() { float a = now - born; k = a < 0. ? 0. : exp(-a * 17.); gl_Position = k < .02 ? vec4(2., 2., 2., 1.) : projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_PointSize = size * (10. + 26. * k); }',
    fragmentShader: 'varying float k; void main() { float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vec3(.82, .9, 1.) * k * (6. * smoothstep(.3, .0, r) + .9 * pow(max(0., 1. - r), 2.)), 1.); }',
  }));
  sparks.frustumCulled = false; scene.add(sparks);

  const hall: Hall = {
    ball, feet, blur, cheer, flashes: 0,
    swish(since, y) {
      const b = y - RIM[1], ox = ball.position.x - RIM[0], oz = ball.position.z - RIM[2], gone = since === null ? -1 : since - 0.12, flick = gone < 0 ? 0 : Math.exp(-gone * 4.2) * Math.sin(gone * 16.5);
      for (let i = 0; i < at.count; i++) {
        const X = still[i * 3], Y = still[i * 3 + 1], Z = still[i * 3 + 2], r = Math.hypot(X, Z) || 1, down = Math.max(0, (top - Y) / deep);
        const side = (ox * Z - oz * X) / r, near = since === null || b < -0.8 ? 0 : (ox * X + oz * Z) / r + Math.sqrt(Math.max(0, (BALL + 0.012) ** 2 - (Y - b) ** 2 - side * side));
        const want = Math.max(r, near) + flick * 0.1 * down * down * (1 + 0.25 * Math.sin(Math.atan2(Z, X) * 3 + gone * 9)), k = want / r;
        at.setXYZ(i, X * k, Y + Math.max(-0.03, flick) * 0.36 * down * down - (near > 0 ? 0.03 * down : 0), Z * k);
      }
      at.needsUpdate = true;
    },
    clock(seconds) {
      const s = seconds < 5 ? seconds.toFixed(1) : String(Math.ceil(seconds)); if (s === shown) return; shown = s;
      const x = screen.getContext('2d')!; x.fillStyle = '#050506'; x.fillRect(0, 0, 256, 144); x.fillStyle = '#ff2a1c'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '700 128px ui-monospace, "SF Mono", Menlo, monospace'; x.fillText(s, 128, 78, 236); digits.needsUpdate = true;
    },
    tick(dt) {
      now.value += dt; size.value = renderer.getPixelRatio() * Math.min(1.3, renderer.domElement.clientHeight / 900); ballAt.value.set(ball.position.x, ball.position.y, ball.position.z, BALL);
      if (Math.random() < dt * hall.flashes) { born[Math.floor(Math.random() * born.length)] = now.value; geo.getAttribute('born').needsUpdate = true; }
    },
  };
  return hall;
}
