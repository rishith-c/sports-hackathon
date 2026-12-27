import * as THREE from 'three';
import { MEANT } from './studio';
import type { World } from './world-now';

/** The hall is turned like this in the world: its own z comes toward the camera, its own x goes to the right of the picture. */
export const TURN = 0.78;
/** The round gate in the wall: its middle, its radius, and how far behind the athlete the wall stands. */
export const GATE = { x: 0.3, y: 0.05, r: 2.58, z: -4.2 };

/** Five colours of each sky, from the horizon up, then the paint on its floor. */
export const SKIES: Record<World, [string, string, string, string, string, string]> = {
  jump: ['#ffd98a', '#ff9d4a', '#ff6f91', '#b48cf5', '#d9ccff', '#ff5a1f'],
  pickleball: ['#fff6cf', '#c9ecff', '#7cc9fb', '#4aaef6', '#9ad4fb', '#2f9bf0'],
  boxing: ['#ffc48a', '#ff7a5c', '#ff4f7b', '#e0559f', '#ffb3cf', '#f0324e'],
  pushups: ['#ffd0a6', '#ff9dbd', '#c98bff', '#8f7bff', '#c6c2ff', '#7a5cf5'],
  squats: ['#fff2a0', '#d5ec7e', '#86d68c', '#5cc6b8', '#bdeed8', '#27a866'],
};

export const sky = {
  pal: { value: Array.from({ length: 6 }, () => new THREE.Vector3(1, 1, 1)) }, time: { value: 0 }, pier: { value: 0 }, noise: { value: null as THREE.Texture | null }, kind: { value: 0 },
  /** The picture's size in dots, then how far the words reach from the left and from the bottom, in parts of it. */
  page: { value: new THREE.Vector4(1, 1, 0, 0) },
};

/** Soft clouds of noise that repeat, in four sizes. */
export function noise() {
  const n = 256, px = new Uint8Array(n * n * 4); let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  [4, 9, 19, 41].forEach((cells, k) => {
    const v = Float32Array.from({ length: cells * cells }, rnd);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const a = (x / n) * cells, b = (y / n) * cells, i = a | 0, j = b | 0, u = a - i, w = b - j, p = u * u * (3 - 2 * u), q = w * w * (3 - 2 * w), i1 = (i + 1) % cells, j1 = ((j + 1) % cells) * cells, j0 = j * cells;
      px[(y * n + x) * 4 + k] = 255 * ((v[j0 + i] * (1 - p) + v[j0 + i1] * p) * (1 - q) + (v[j1 + i] * (1 - p) + v[j1 + i1] * p) * q);
    }
  });
  const t = new THREE.DataTexture(px, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

/** The colour of the sky in a direction of the hall. Through the gate it rises from the horizon. Off the pier it lies under the horizon, and the horizon itself is white, because the menu stands there. */
export const SKY = /* glsl */ `uniform vec3 pal[6]; uniform float time, pier; uniform sampler2D noise;
  vec3 ramp(float t) { t = clamp(t, 0., 1.) * 4.; vec3 c = mix(pal[0], pal[1], smoothstep(0., 1., t)); c = mix(c, pal[2], smoothstep(1., 2., t)); c = mix(c, pal[3], smoothstep(2., 3., t)); return mix(c, pal[4], smoothstep(3., 4., t)); }
  vec3 skyAt(vec3 d) {
    float e = degrees(asin(clamp(d.y, -1., 1.))), a = atan(d.x, -d.z);
    float n = texture2D(noise, vec2(a * .22 + time * .0045, e * .012 - time * .003)).r - .5, m = texture2D(noise, vec2(a * .3 - time * .006 + .4, e * .02 + time * .002)).g - .5;
    float t = mix((e + 8.) / 17., (-e - 1.5) / 21., pier) + n * .75 + m * .3;
    vec3 c = ramp(t);
    return mix(c, vec3(.972, .968, .962), max(pier * smoothstep(-7., -.5, e), smoothstep(13., 24., abs(e)) * (1. - pier)));
  }`;

/** Under the menu every colour goes over into the white of the wall, at any size of the window. */
export const MIST = /* glsl */ `uniform vec4 page; vec3 mist(vec3 c) { return mix(c, vec3(.962, .960, .956), smoothstep(page.y - page.x * .085, page.y - page.x * .046, gl_FragCoord.y)); }`;

const V = 'varying vec3 at; uniform float turn; vec3 hallOf(vec3 v) { float c = cos(turn), s = sin(turn); return vec3(v.x * c - v.z * s, v.y, v.x * s + v.z * c); }';
export const HALL = V;

export function dome() {
  const m = new THREE.Mesh(new THREE.SphereGeometry(48, 32, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { ...sky, turn: { value: TURN } },
    vertexShader: 'varying vec3 at; void main() { at = position; gl_Position = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.); gl_Position.z = gl_Position.w * .999999; }',
    fragmentShader: `${V} ${SKY} ${MEANT} ${MIST} void main() { vec3 c = mist(skyAt(normalize(hallOf(at)))); c += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5) / 255.;
      gl_FragColor = vec4(meant(min(c, vec3(.992))), 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  }));
  m.frustumCulled = false; m.renderOrder = 5; return m; // after all that is solid: only where nothing stands before it is its colour worked out
}

/** What hangs in each sky as its sun: a sun, a pickleball, a leather ball, a kettle-heavy moon, a weight plate. */
export function sun(kind: { value: number } = sky.kind) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 48), new THREE.ShaderMaterial({
    uniforms: { ...sky, kind }, depthWrite: true,
    vertexShader: 'varying vec3 p, n, v; void main() { p = position; n = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.); v = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `varying vec3 p, n, v; uniform vec3 pal[6]; uniform float kind; ${MEANT} ${MIST}
      void main() {
        vec3 q = normalize(p), m = normalize(n); float f = 1. - max(0., dot(m, normalize(v))), up = m.y * .5 + .5, lit = max(0., dot(m, normalize(vec3(-.25, .75, .6))));
        vec3 c;
        if (kind < .5) c = mix(mix(vec3(1., .30, .13), vec3(1., .43, .48), smoothstep(.55, 0., up)), vec3(1., .74, .34), smoothstep(.45, 1., up)) + .05 * lit; // the sun: flat and warm
        else if (kind < 1.5) { // a pickleball, with its holes
          c = mix(vec3(.93, .74, .05), vec3(1., .93, .25), smoothstep(-.2, .9, lit)); float d = 9.;
          for (int i = 0; i < 40; i++) { float y = 1. - (float(i) + .5) / 20., r = sqrt(1. - y * y), a = float(i) * 2.399963; d = min(d, distance(q, vec3(cos(a) * r, y, sin(a) * r))); }
          float w = fwidth(d); c = mix(c, mix(vec3(.62, .45, .02), vec3(.80, .62, .04), up), 1. - smoothstep(.115 - w, .115 + w, d)); c *= 1. - .10 * (1. - smoothstep(.115, .15, d));
        } else if (kind < 2.5) { // a leather speed ball, with its seams
          c = mix(vec3(.78, .05, .14), vec3(1., .27, .25), smoothstep(-.1, .95, lit)); float a = atan(q.z, q.x) / 6.2832 * 6., s = abs(fract(a) - .5) * sqrt(1. - q.y * q.y); c *= 1. - .35 * (1. - smoothstep(.0, .035, s)); c += .45 * pow(max(0., lit), 24.);
        } else if (kind < 3.5) c = mix(mix(vec3(.42, .26, .93), vec3(.70, .50, 1.), smoothstep(-.1, .9, lit)), vec3(1., .70, .83), smoothstep(.45, 1., f)) + .35 * pow(max(0., lit), 20.);
        else { // a bumper plate that looks at the camera
          float r = length(cross(normalize(v), m)), w = fwidth(r); c = mix(vec3(.10, .62, .36), vec3(.22, .78, .45), up); c = mix(c, vec3(.05, .47, .27), smoothstep(.80 - w, .80 + w, r) - smoothstep(.83 - w, .83 + w, r)); c = mix(c, vec3(.95), 1. - smoothstep(.40 - w, .40 + w, r)); c = mix(c, vec3(.80, .82, .82), 1. - smoothstep(.30 - w, .30 + w, r)); c = mix(c, vec3(.16), 1. - smoothstep(.11 - w, .11 + w, r));
        }
        gl_FragColor = vec4(meant(min(mist(c), vec3(.985))), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  m.frustumCulled = false; return m;
}

/** Four clouds, worked out once when the page opens: light goes through a real cloud of noise, and each is kept as a picture. Red is the light on it, green how high, alpha how dense. */
export function bake(renderer: THREE.WebGLRenderer) {
  const n = 384, to = new THREE.WebGLRenderTarget(n * 2, n * 2, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, depthBuffer: false });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, uniforms: { cell: { value: 0 } }, vertexShader: 'varying vec2 u; void main() { u = position.xy; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `varying vec2 u; uniform float cell;
      float h(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
      float n3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mix(h(i), h(i + vec3(1,0,0)), f.x), mix(h(i + vec3(0,1,0)), h(i + vec3(1,1,0)), f.x), f.y), mix(mix(h(i + vec3(0,0,1)), h(i + vec3(1,0,1)), f.x), mix(h(i + vec3(0,1,1)), h(i + vec3(1,1,1)), f.x), f.y), f.z); }
      float fbm(vec3 p) { return n3(p) * .5 + n3(p * 2.1 + 7.) * .26 + n3(p * 4.3 + 3.) * .14 + n3(p * 8.7) * .08; }
      float dens(vec3 p) {
        float d = 9.; for (int i = 0; i < 9; i++) { float k = float(i) + cell * 17.; float x = (float(i) / 8. - .5) * 1.25, big = 1. - abs(x) * 1.15; vec3 c = vec3(x, -.30 + .34 * h(vec3(k, 1., 2.)) * big, (h(vec3(k, 5., 9.)) - .5) * .35); d = min(d, length(p - c) - (.13 + .25 * h(vec3(k, 3., 4.)) * big + .10 * big)); }
        return clamp((-d + (fbm(p * 3.1 + cell * 11.) - .49) * .62) * 6., 0., 1.) * smoothstep(-.62, -.34, p.y);
      }
      void main() {
        vec3 l = normalize(vec3(.45, .80, -.10)); float t = 1., lit = 0., high = 0., all = 0., go = h(vec3(gl_FragCoord.xy, 1.));
        for (int i = 0; i < 44; i++) {
          vec3 p = vec3(u, .85 - (float(i) + go) * .039); float d = dens(p); if (d < .01) continue;
          float s = 0.; for (int j = 1; j < 6; j++) s += dens(p + l * float(j) * .075);
          float a = 1. - exp(-d * .42), in1 = exp(-s * .62) * .8 + .2 * exp(-s * .14); lit += t * a * in1; high += t * a * clamp(p.y * .8 + .6, 0., 1.); all += t * a; t *= 1. - a; if (t < .02) break;
        }
        float edge = smoothstep(.96, .80, abs(u.x)) * smoothstep(.64, .54, abs(u.y)); // nothing is left outside of .96 by .64: clouds() draws only that much
         gl_FragColor = vec4(lit / max(all, .001), high / max(all, .001), 0., all * edge);
      }`,
  }));
  const s = new THREE.Scene(), c = new THREE.Camera(), was = renderer.getRenderTarget(), auto = renderer.autoClear; s.add(quad);
  for (let i = 0; i < 4; i++) { (quad.material as THREE.ShaderMaterial).uniforms.cell.value = i; to.viewport.set((i % 2) * n, (i >> 1) * n, n, n); to.scissor.copy(to.viewport); to.scissorTest = true; to.texture.generateMipmaps = i === 3; renderer.setRenderTarget(to); renderer.autoClear = false; renderer.render(s, c); }
  renderer.setRenderTarget(was); renderer.autoClear = auto; quad.geometry.dispose(); (quad.material as THREE.Material).dispose();
  return to.texture;
}

/** One cloud: where in the hall, how wide, which picture, how fast it goes, and how far to each side before it comes back. */
type Cloud = [x: number, y: number, z: number, size: number, cell: number, speed: number, span: number];
export function clouds(list: Cloud[], picture: THREE.Texture) {
  const g = new THREE.InstancedBufferGeometry(), sorted = [...list].sort((a, b) => a[2] - b[2]); g.index = new THREE.PlaneGeometry(2, 2).index; g.setAttribute('position', new THREE.PlaneGeometry(2, 2).attributes.position); g.instanceCount = list.length;
  g.setAttribute('where', new THREE.InstancedBufferAttribute(new Float32Array(sorted.flatMap((c) => c.slice(0, 4))), 4));
  g.setAttribute('how', new THREE.InstancedBufferAttribute(new Float32Array(sorted.flatMap((c, i) => [c[4], c[5], c[6], i % 2 ? 1 : -1])), 4));
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { ...sky, picture: { value: picture } },
    vertexShader: `attribute vec4 where, how; uniform float time; varying vec2 u; varying float fade, far;
      void main() { vec2 q = position.xy * vec2(.96, .64); float x = mod(where.x + time * how.y + how.z, how.z * 2.) - how.z; fade = smoothstep(how.z, how.z * .8, abs(x)); vec4 v = viewMatrix * modelMatrix * vec4(x, where.y + .06 * where.w * sin(time * .16 + where.z), where.z, 1.); far = -v.z;
        v.xy += q * vec2(1., .92) * where.w * .5; gl_Position = projectionMatrix * v; u = (vec2(q.x * how.w, q.y) * .496 + .5 + vec2(mod(how.x, 2.), floor(how.x / 2.))) * .5; }`,
    fragmentShader: `varying vec2 u; varying float fade, far; uniform sampler2D picture; uniform vec3 pal[6]; uniform float pier; ${MEANT} ${MIST}
      void main() { vec4 c = texture2D(picture, u); float a = c.a * fade; if (a < .006) discard;
        vec3 deep = mix(mix(pal[2], pal[3], c.g), vec3(1.), .30), s = mix(deep, vec3(1., .992, .98), smoothstep(.16, .74, c.r)); s = mix(s, mix(pal[1], vec3(1.), .45), (1. - c.g) * .35); s = mix(s, vec3(.975, .97, .965), smoothstep(26., 58., far) * .7 * pier);
        gl_FragColor = vec4(meant(min(mist(s), vec3(.99))), a * .97);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  m.frustumCulled = false; return m;
}
