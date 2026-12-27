import * as THREE from 'three';
import { AIR, air } from './air';
import { BACK, FLOOR, KEY, PANES, TUBES } from './gym-light';

const f = (v: number) => v.toFixed(4), v3 = (v: THREE.Vector3) => `vec3(${f(v.x)}, ${f(v.y)}, ${f(v.z)})`;

/** One small picture that repeats, made with formulas: red is soft clouds, green fine grain, blue pores, alpha scratches. */
export function grain(anisotropy: number): THREE.Texture {
  const n = 512, px = new Uint8Array(n * n * 4); let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const layer = (cells: number) => { // smooth noise that meets itself at the edges
    const v = Float32Array.from({ length: cells * cells }, rnd), out = new Float32Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const a = (x / n) * cells, b = (y / n) * cells, i = a | 0, j = b | 0, u = a - i, w = b - j, p = u * u * (3 - 2 * u), q = w * w * (3 - 2 * w), i1 = (i + 1) % cells, j1 = ((j + 1) % cells) * cells, j0 = j * cells;
      out[y * n + x] = (v[j0 + i] * (1 - p) + v[j0 + i1] * p) * (1 - q) + (v[j1 + i] * (1 - p) + v[j1 + i1] * p) * q;
    }
    return out;
  };
  const cloud = [4, 9, 21, 47].map(layer), fine = [128, 256, 512].map(layer), pore = new Float32Array(n * n), cut = new Float32Array(n * n);
  for (let k = 0; k < 420; k++) { const x = rnd() * n, y = rnd() * n, r = 0.7 + 2.3 * rnd() ** 3; for (let b = -4; b <= 4; b++) for (let a = -4; a <= 4; a++) { const i = (((y + b) | 0) + n) % n * n + (((x + a) | 0) + n) % n; pore[i] = Math.max(pore[i], Math.min(1, Math.max(0, r - Math.hypot(a, b)))); } }
  for (let k = 0; k < 150; k++) { // scratches: long, thin, a little bent
    let x = rnd() * n, y = rnd() * n, a = rnd() * 6.283; const long = 20 + 330 * rnd() ** 2.5, deep = 0.2 + 0.8 * rnd() ** 2, bend = (rnd() - 0.5) * 0.008;
    for (let s = 0; s < long; s += 0.5) { x += Math.cos(a) * 0.5; y += Math.sin(a) * 0.5; a += bend; const i = ((Math.floor(y) % n) + n) % n * n + ((Math.floor(x) % n) + n) % n; cut[i] = Math.max(cut[i], deep * Math.sin((Math.PI * s) / long)); }
  }
  for (let i = 0; i < n * n; i++) px.set([255 * (cloud[0][i] * 0.45 + cloud[1][i] * 0.28 + cloud[2][i] * 0.17 + cloud[3][i] * 0.1), 255 * (fine[0][i] * 0.35 + fine[1][i] * 0.35 + fine[2][i] * 0.3), 255 * pore[i], 255 * cut[i]], i * 4);
  const t = new THREE.DataTexture(px, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = anisotropy; t.needsUpdate = true;
  return t;
}

/** What every surface shares: the light picture, the shine of the lamps, and a rough idea of the room for metal to mirror. */
const SURFACE = /* glsl */ `
uniform sampler2D light, grain;
float gShine(vec3 n, vec3 l, vec3 v, float r) { vec3 h = normalize(l + v); float a = r * r, a2 = a * a, nh = max(0., dot(n, h)), d = nh * nh * (a2 - 1.) + 1., k = .25 / max(.05, mix(max(dot(l, h), .01) * max(dot(l, h), .01), 1., .3)); return a2 / (3.1416 * d * d) * k; }
vec3 gRoom(vec3 p, vec3 r, float rough) {
  vec3 e = vec3(r.x > 0. ? 7.3 : -7.3, r.y > 0. ? 5.4 : 0., r.z > 0. ? 8.2 : -5.2), t = (e - p) / (r + 1e-5); float m = min(t.x, min(t.y, t.z)); vec3 h = p + r * m; float w = .08 + rough * rough * 2.5;
  vec3 c = gAir * (.10 + .10 * r.y);
  float band = smoothstep(${f(PANES.low)} - w, ${f(PANES.low)} + w, h.y) * smoothstep(${f(PANES.high)} + w, ${f(PANES.high)} - w, h.y) * smoothstep(1.2 + w, 0., abs(h.x - e.x));
  c += (r.x > 0. ? gRim : gKey) * band * .55;
  if (r.z < 0.) for (int i = 0; i < 4; i++) { float x = (h.x - (float(i) * 3.6 - 5.4)) / (.03 + w * .5); c += gLamp * exp(-x * x) * .5 / (.4 + w) * smoothstep(.4 - w, .6 + w, h.y) * step(abs(h.z - e.z), .3); }
  return c;
}
/** Light from the two lamps over the lane. */
float gOver(vec3 p, vec3 n) { float s = 0.; for (int i = 0; i < 2; i++) { vec3 l = vec3(float(i) * 2.1 - 1.05, 3.6, clamp(p.z, -1.5, 1.9)) - p; float d2 = dot(l, l); l /= sqrt(d2); s += max(0., dot(n, l)) * max(0., l.y) / (d2 * .35 + .4); } return s; }
`;

/** Walls, ceiling and everything that stands in the gym. */
export function roomMaterial(light: THREE.Texture, dirt: THREE.Texture) {
  return new THREE.ShaderMaterial({
    uniforms: { ...air, light: { value: light }, grain: { value: dirt } },
    vertexShader: `attribute vec3 paint, feel; varying vec3 at, world, out1, color1, feel1; varying vec2 spot;
      void main() { at = position; out1 = normal; color1 = paint; feel1 = feel; spot = vec2(uv.x * .5, uv.y); vec4 w = modelMatrix * vec4(position, 1.); world = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
        // From behind a side wall the camera looks through it.
        float eye = -cameraPosition.z; if (abs(eye) > 6.9 && position.x * sign(eye) > 6.9 && abs(position.x) < 7.39) gl_Position = vec4(0., 0., 2., 1.); }`,
    fragmentShader: `varying vec3 at, world, out1, color1, feel1; varying vec2 spot; ${AIR} ${SURFACE}
      void main() {
        float kind = floor(feel1.x + .5), rough = feel1.y, metal = feel1.z; vec3 n = normalize(out1), v = normalize(gIn(cameraPosition) - at), base = color1, c;
        vec4 l = texture2D(light, spot);
        vec2 flat1 = abs(n.x) > .6 ? at.zy : abs(n.y) > .6 ? at.xz : at.xy;
        if (kind == 4.) c = gLamp * 1.5;
        else if (kind == 6.) c = gTop * 1.2 + vec3(.004);
        else if (kind == 5.) { // frosted glass
          float lift = smoothstep(${f(PANES.low)}, ${f(PANES.high)}, at.y); float open = at.x > 0. ? gOpenBack[int(clamp((at.z - (${f(PANES.first)})) / ${f(PANES.every)}, 0., 6.))] : 1., slat = .5 + .5 * smoothstep(.1, .3, abs(fract(at.y / .12) - .5));
          c = (at.x > 0. ? gRim : gKey) * (.10 + .14 * lift) * (.85 + .3 * texture2D(grain, flat1 * .4).r) * mix(open * .9 * slat, 1., step(.5, open)) + gAir * .03 * slat;
        } else {
          vec4 big = texture2D(grain, flat1 * .11 + at.zx * .003), near = texture2D(grain, flat1 * .9 + .37);
          if (kind == 0.) { // poured concrete: clouds, grain, holes, the marks of the boards
            vec4 mid = texture2D(grain, flat1.yx * vec2(.33, .27));
            base *= (.52 + .62 * big.r + .3 * (mid.r - .5)) * (.86 + .28 * near.g) * (1. - .55 * near.b) * (1. - .16 * mid.a);
            n = normalize(n + (vec3(near.g, near.r, mid.r) - .5) * .05);
          } else if (kind == 1.) { // paint, worn to the steel in places
            float worn = smoothstep(.66, .74, near.r * .6 + big.r * .4 + near.a * .35); base = mix(base * (.8 + .4 * near.g), vec3(.36, .35, .33), worn); metal = mix(metal, 1., worn); rough = mix(rough + .2 * (near.r - .5), .38, worn);
          } else if (kind == 2.) { rough = clamp(rough + .35 * (near.r - .5) + .25 * near.a, .12, 1.); base *= .78 + .4 * near.r; }
          else { base *= .8 + .35 * near.g + .25 * near.a; rough += .15 * (near.r - .5); } // rubber and leather
          vec3 key = gKey * l.r, rim = gRim * l.g, lamp = gLamp * l.b, open = gAir * l.a, over = gTop * gOver(at, n);
          c = base * (1. - metal) * (key + rim + lamp + open + over);
          vec3 f0 = mix(vec3(.04), base, metal), r = reflect(-v, n); float edge = pow(1. - max(0., dot(n, v)), 5.), open1 = clamp(l.a * .9, 0., 1.);
          vec3 tube = vec3(clamp(floor((at.x + 7.2) / 3.6) * 3.6 - 5.4, -5.4, 5.4), clamp(at.y, .6, 4.4), ${f(TUBES.z)}) - at;
          c += f0 * (key * gShine(n, ${v3(KEY.clone().negate())}, v, rough) + rim * gShine(n, ${v3(BACK.clone().negate())}, v, rough) + lamp * gShine(n, normalize(tube), v, rough));
          c += (f0 + (max(vec3(1. - rough), f0) - f0) * edge) * gRoom(at, r, rough) * open1 * (kind == 0. ? .7 : 2.2);
        }
        gl_FragColor = vec4(gDither(inAir(c, world)), 1.);
      }`,
  });
}

/** The lane where jumps are measured, in world metres: x runs along the jump and the start line is at 0. */
export const LANE = { from: -1.3, to: 4.1, half: 0.61 };

/** Marks on the lane: a fine line every 10 cm, longer at 50, a number at each metre. */
function marks(anisotropy: number) {
  const px = 400, c = document.createElement('canvas'), g = c.getContext('2d')!, wide = LANE.to - LANE.from; c.width = wide * px; c.height = LANE.half * 2 * px;
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.font = `600 ${0.13 * px}px -apple-system, "SF Pro Display", system-ui, sans-serif`;
  for (let i = 1; i <= 38; i++) {
    const x = (i / 10 - LANE.from) * px, m = i % 10 === 0, long = m ? 0.2 : i % 5 === 0 ? 0.12 : 0.06, w = m ? 0.008 : 0.004;
    for (const top of [0.035, LANE.half * 2 - 0.035 - long]) g.fillRect(x - (w * px) / 2, top * px, w * px, long * px);
    if (m) g.fillText(`${i / 10}`, x, (LANE.half * 2 - 0.27) * px);
  }
  const t = new THREE.CanvasTexture(c); t.anisotropy = anisotropy; return t;
}

/** The floor: dark polished concrete in slabs, worn where people walk, and the black rubber lane set in it. */
export function floorMaterial(light: THREE.Texture, dirt: THREE.Texture, anisotropy: number) {
  return new THREE.ShaderMaterial({
    lights: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), ...air, light: { value: light }, grain: { value: dirt }, marks: { value: marks(anisotropy) } },
    vertexShader: `#include <common>
      #include <shadowmap_pars_vertex>
      varying vec3 at, world;
      void main() { vec3 transformedNormal = normalMatrix * normal; vec4 worldPosition = modelMatrix * vec4(position, 1.); at = position; world = worldPosition.xyz; gl_Position = projectionMatrix * viewMatrix * worldPosition;
      #include <shadowmap_vertex>
      }`,
    fragmentShader: `#include <common>
      #include <bsdfs>
      #include <lights_pars_begin>
      #include <shadowmap_pars_fragment>
      #include <shadowmask_pars_fragment>
      varying vec3 at, world; uniform sampler2D marks; ${AIR} ${SURFACE} ${WORN}
      void main() {
        vec3 v = normalize(gIn(cameraPosition) - at), n = vec3(0., 1., 0.); vec2 p = world.xz; vec4 l = texture2D(light, vec2(.5 + (at.x / ${f(FLOOR)} + .5) * .5, at.z / ${f(FLOOR)} + .5));
        vec4 w = gWear(p); vec4 near = texture2D(grain, p * .9), fine = texture2D(grain, p * 2.7 + .2);
        vec3 base = vec3(.044, .043, .042) * (.45 + 1.1 * w.x) * (.84 + .32 * fine.g) * (1. - .5 * near.b) + vec3(.05) * near.a * .5 * w.y; float rough = w.z;
        base *= 1. - .75 * w.w;
        // Chalk and shoe marks where people take off and land.
        float dust = smoothstep(.46, .72, near.r * .55 + fine.r * .45) * (exp(-(p.x + .35) * (p.x + .35) * 5. - p.y * p.y * 2.6) + .5 * exp(-(p.x - 2.1) * (p.x - 2.1) * 2. - p.y * p.y * 2.6));
        base += vec3(.05, .048, .045) * dust;
        // The lane: black rubber with fine grooves, a hair higher than the floor, so its edge catches light and has a dark gap beside it.
        float deep1 = min(${f(LANE.half)} - abs(p.y), min(p.x - (${f(LANE.from)}), ${f(LANE.to)} - p.x)), px = max(fwidth(deep1), .0004), lane = clamp(deep1 / px + .5, 0., 1.);
        base *= mix(1., .3, clamp((deep1 + .011) / px + .5, 0., 1.) * min(1., .011 / px));
        vec2 u = vec2((p.x - (${f(LANE.from)})) / ${f(LANE.to - LANE.from)}, .5 - p.y / ${f(LANE.half * 2)}); float mark = texture2D(marks, u).g, groove = smoothstep(.32, .5, abs(fract(p.y / .02) - .5)) * (1. - smoothstep(.002, .008, fwidth(p.y)));
        vec3 rubber = vec3(.0125, .0125, .013) * (.65 + .6 * fine.g) * (.7 + .6 * near.r) * (1. - .55 * groove) + vec3(.02) * near.a * .4 + vec3(.022, .021, .02) * dust;
        rubber = mix(rubber, vec3(.42, .40, .36) * (.7 + .45 * fine.g) * (1. - .5 * near.b), mark * .8);
        float start = clamp((.0225 - abs(p.x + .0225)) / max(fwidth(p.x), .0004) + .5, 0., 1.); rubber = mix(rubber, vec3(.50, .38, .24) * (.6 + .6 * near.r) * (1. - .4 * near.a), start * .92);
        rubber += vec3(.05) * clamp((.007 - deep1) / px + .5, 0., 1.) * min(1., .007 / px);
        base = mix(base, rubber, lane); rough = mix(rough, .72, lane);
        float shade = getShadowMask();
        vec3 key = gKey * l.r * mix(.12, 1., shade), rim = gRim * l.g, lamp = gLamp * l.b, open = gAir * l.a, over = gTop * gOver(at, n);
        vec3 c = base * (key + rim + lamp + open + over);
        c += .04 * (1. + 5. * near.a * (1. - lane)) * (key * gShine(n, ${v3(KEY.clone().negate())}, v, rough) + rim * gShine(n, ${v3(BACK.clone().negate())}, v, rough));
        gl_FragColor = vec4(gDither(inAir(c, world)), 1.);
      }`,
  });
}

/** Wear of the floor at a world place: x how light it is, y scratches, z how rough, w the gap between slabs. */
export const WORN = /* glsl */ `
vec4 gWear(vec2 p) {
  float a = texture2D(grain, p * .13 + .1).r, b = texture2D(grain, p.yx * .37 + .6).r, path = exp(-p.y * p.y * .5) * .5; // people walk along the lane
  float worn = smoothstep(.40, .66, a * .6 + b * .4 + path * .16); vec2 q = abs(fract(p / 1.5 + .5) - .5) * 1.5, w = max(fwidth(p), vec2(.0005)), gap = clamp((.0025 + w * .5 - q) / w, 0., 1.) * min(vec2(1.), .005 / w);
  return vec4(a * .6 + b * .4, worn, mix(.16, .68, worn), max(gap.x, gap.y));
}`;
