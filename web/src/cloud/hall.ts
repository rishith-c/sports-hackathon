import * as THREE from 'three';
import { type Mood, wanted } from './gym';
import { LANE, marks } from './gym-look';
import { shine } from './gym-room';
import { bake, clouds, dome, GATE, HALL, MIST, noise, sky, SKIES, SKY, sun, TURN } from './hall-sky';
import { things } from './hall-things';
import { veil } from './hall-words';
import { gloss, MEANT, meant, PAPER } from './studio';
import { LINE } from './trail-runway';
import { here, still, type World } from './world-now';
import mirrorUrl from './assets/studio-mirror.jpg?url';

/**
 * A white hall in the sky, in place of studio(): the same call, the same moods. On the pages with a sport the athlete stands before a round gate, and
 * behind it is the sky of that sport. At home he stands on a pier over a sea of clouds. White is where the words are, colour is behind him.
 */
interface Light { sun: number; edge: number; fill: number; mirror: number; lane: number; bright: number }
const LOOKS: Record<Mood, Light> = {
  home: { sun: 2.6, edge: 2.2, fill: 0.45, mirror: 1, lane: 0, bright: 0 }, play: { sun: 2.6, edge: 2.2, fill: 0.55, mirror: 1.05, lane: 1, bright: 0 },
  replay: { sun: 2.6, edge: 2.2, fill: 0.4, mirror: 1, lane: 1, bright: 0 }, locker: { sun: 2.2, edge: 1.4, fill: 0.45, mirror: 1.05, lane: 0, bright: 0 },
  win: { sun: 3, edge: 2.6, fill: 0.45, mirror: 1.15, lane: 1, bright: 0.008 }, bare: { sun: 2.2, edge: 0.7, fill: 0.3, mirror: 0.95, lane: 0, bright: -0.02 },
};
const KINDS: World[] = ['jump', 'pickleball', 'boxing', 'pushups', 'squats'];
const f = (v: number) => v.toFixed(4), C = Math.cos(TURN), S = Math.sin(TURN);
/** From the hall into the world. */
const out = (x: number, y: number, z: number) => new THREE.Vector3(x * C + z * S, y, z * C - x * S);
/** The way of the light in the hall: from behind the gate, down, and past the athlete to the right. */
const RAY = new THREE.Vector3(0.42, -0.44, 0.79).normalize(), SUN = out(RAY.x, RAY.y, RAY.z), RIM = out(0.62, -0.32, 0.72).normalize();

/** The floor: it takes the light that falls through the gate, mirrors a little of the sky, and wears the paint of the sport. */
function floorOf(anisotropy: number, now: Record<string, THREE.IUniform<number>>, him: { value: THREE.Vector2 }) {
  return new THREE.ShaderMaterial({
    lights: true, uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), ...sky, marks: { value: marks(anisotropy) }, lane: now.lane, bright: now.bright, him, turn: { value: TURN }, fresh: now.fresh },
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
      ${HALL} ${SKY} ${MEANT} uniform sampler2D marks; uniform float bright, lane, kind, fresh; uniform vec2 him; uniform vec4 page;
      float shadeAt() {
        #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
          vec3 q = vDirectionalShadowCoord[0].xyz / vDirectionalShadowCoord[0].w; if (any(lessThan(q, vec3(.01))) || any(greaterThan(q, vec3(.99)))) return 1.;
          float s = 0., turn1 = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
          for (int i = 0; i < 12; i++) { float r = sqrt((float(i) + .5) / 12.), b = float(i) * 2.399963 + turn1; s += texture(directionalShadowMap[0], vec3(q.xy + vec2(cos(b), sin(b)) * r * .0042, q.z - .0006)); }
          return s / 12.;
        #else
          return 1.;
        #endif
      }
      float gate(vec2 p, float soft) { if (kind < .5 && p.x > ${f(GATE.x + ROW / 2)}) p.x = mod(p.x - ${f(GATE.x - ROW / 2)}, ${f(ROW)}) + ${f(GATE.x - ROW / 2)}; return smoothstep(soft, -soft, length(p - vec2(${f(GATE.x)}, ${f(GATE.y)})) - ${f(GATE.r)}); }
      float rect(vec2 p, vec2 c, vec2 b, float r) { vec2 q = abs(p - c) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
      float fill(float d) { return clamp(.5 - d / max(fwidth(d), 1e-4), 0., 1.); }
      float line(float d, float h) { return fill(abs(d) - h); }
      void main() {
        vec3 h = hallOf(at), eye = hallOf(cameraPosition), v = normalize(h - eye); float away = length(at.xz - him);
        vec3 c = vec3(.984, .982, .978) - .016 * smoothstep(1., 9., away);
        float shade = shadeAt(); vec2 spot = gl_FragCoord.xy / page.xy; float words = max(page.z > 0. ? smoothstep(page.z * 1.45, page.z * .95, spot.x) : 0., smoothstep(page.w * 1.5, page.w * .55, spot.y));
        shade = mix(shade, 1., words * .75);
        if (pier < .5) {
          // Paint. It runs out toward the camera, so that the words stand on white.
          vec3 p = pal[5]; float cover = 0., lines = 0.; vec2 w = at.xz;
          if (kind < .5) { cover = fill(rect(w, vec2(1.4, 0.), vec2(2.7, ${f(LANE.half)}), .0)); p = mix(mix(pal[3], pal[2], smoothstep(4.1, 2.2, w.x)), pal[1], smoothstep(2.4, -.6, w.x)); }
          else if (kind < 1.5) { cover = fill(rect(w, vec2(1.2, 0.), vec2(7.7, 3.05), .0)); p = mix(pal[3], pal[2], step(.05, w.x)); lines = max(line(w.x - .05, .025), max(line(abs(w.y) - 3.025, .025), line(w.y, .025) * step(w.x, .05))) * cover; }
          else if (kind < 2.5) { float d = rect(w, vec2(.45, -.1), vec2(2.45), .22); cover = fill(d); p = mix(pal[2], pal[1], smoothstep(-2., 2.4, w.x)); lines = line(d + .16, .03); }
          else if (kind < 3.5) { float d = rect(w, vec2(-.32, 0.), vec2(1.35, .62), .1); cover = fill(d); p = mix(pal[3], pal[2], smoothstep(-1.4, 1., w.x)); lines = line(d + .06, .012); }
          else { float d = rect(w, vec2(0.), vec2(1.35, 1.35), .06); cover = fill(d); p = mix(pal[2], pal[3], smoothstep(-1.4, 1.4, w.y)); lines = line(d + .09, .02); }
          float grow = smoothstep(0., .22, fresh * 1.25 - length(w - him) * .16); grow *= smoothstep(3.4, 1.4, h.z) * (1. - words); cover *= grow;
          c = mix(c, p, cover * .88); c = mix(c, vec3(.985), lines * grow);
          // The light through the gate lies long over the floor, softer the further it goes.
          float t = (h.z - ${f(GATE.z)}) / ${f(RAY.z)}, soft = .05 + .085 * max(t, 0.); vec2 g = vec2(h.x - ${f(RAY.x)} * t + 1.15 + .35 * sin(time * .05), ${f(-RAY.y)} * t - .55); float in1 = gate(g, soft) * step(${f(GATE.z)}, h.z);
          vec3 warm = mix(vec3(1.), mix(pal[0], pal[1], .35), .46 * smoothstep(9., 0., t) + .05); c *= mix(mix(vec3(.970, .965, .968), vec3(1.), words), warm, in1 * (1. - words * .8)); c += .010 * in1;
          c *= mix(mix(vec3(.80, .79, .85), vec3(1.), .25 * (1. - in1)), vec3(1.), shade);
          // What a polished floor shows of the gate.
          vec3 r = vec3(v.x, -v.y, v.z); float far = (${f(GATE.z)} - h.z) / min(r.z, -.001); vec2 hit = h.xy + r.xy * far; float see = pow(1. - max(0., -v.y), 5.) * step(0., far) * step(${f(GATE.z)}, h.z), seen = gate(hit, .05 + .10 * far);
          float much = see * seen * .85 * smoothstep(6., 0., h.z); if (much > .004) c = mix(c, mix(c * .985, skyAt(normalize(vec3(r.x, r.y + .05, r.z))), .72), much);
          if (lane > .001 && abs(at.z) < ${f(LANE.half)} && at.x > ${f(LANE.from)} && at.x < ${f(LANE.to)} && kind < .5) {
            vec2 u = vec2((at.x - (${f(LANE.from)})) / ${f(LANE.to - LANE.from)}, .5 - at.z / ${f(LANE.half * 2)}); c = mix(c, vec3(.10, .09, .11), texture2D(marks, u).g * .85 * lane);
            float w1 = max(fwidth(at.x), .0004); c = mix(c, vec3(1., .353, .122), clamp((.03 - abs(at.x + .03)) / w1 + .5, 0., 1.) * lane);
          }
        } else {
          // The pier. The sea of colour throws a breath of itself on its edge.
          float edge = at.x - ${f(LINE.x - 1.5)}; c = mix(c, mix(pal[1], vec3(1.), .35), .34 * exp(-edge * 1.5)); c = mix(c, vec3(1.), .5 * line(edge - .045, .012));
          c *= mix(vec3(.80, .78, .86), vec3(1.), shade); c -= .012 * smoothstep(3., 12., away);
        }
        c += bright + (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5) / 255.;
        gl_FragColor = vec4(meant(min(c, vec3(.992))), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** From one gate to the next, where a jump goes along a whole row of them. */
const ROW = 5.75;
/** The wall with the round gate, and beside it a row of doors or more gates. Seen from behind it is not there, so a camera can fly round the athlete. */
function wall(long: boolean) {
  const s = new THREE.Shape([[-18, 0], [40, 0], [40, 13], [-18, 13]].map(([x, y]) => new THREE.Vector2(x, y))), from = Math.asin(-GATE.y / GATE.r);
  for (const x of long ? [0, 1, 2, 3, 4] : [0]) { const g = new THREE.Path(); g.absarc(GATE.x + x * ROW, GATE.y, GATE.r, from, Math.PI - from, false); s.holes.push(g); }
  for (const x of long ? [] : [5.1, 7.2, 9.3, 11.4]) { const p = new THREE.Path(); p.moveTo(x - 0.62, 0); p.lineTo(x + 0.62, 0); p.lineTo(x + 0.62, 1.85); p.absarc(x, 1.85, 0.62, 0, Math.PI, false); s.holes.push(p); }
  const geometry = new THREE.ExtrudeGeometry(s, { depth: 0.95, bevelEnabled: false, curveSegments: 72 }).translate(0, 0, GATE.z - 0.95);
  const m = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms: { ...sky }, vertexShader: 'varying vec3 p, n; void main() { p = position; n = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 p, n; ${SKY} ${MEANT} ${MIST}
      void main() {
        vec3 c; float d = length(vec2(${long ? `p.x < ${f(GATE.x)} ? p.x - ${f(GATE.x)} : mod(p.x - ${f(GATE.x - ROW / 2)}, ${f(ROW)}) - ${f(ROW / 2)}` : `p.x - ${f(GATE.x)}`}, p.y - ${f(GATE.y)})) - ${f(GATE.r)};
        if (n.z > .5) { c = vec3(.962, .960, .956) - .022 * smoothstep(1., 9., p.y); c = mix(c, mix(pal[1], vec3(1.), .5), .16 * exp(-p.y * 1.3) + .10 * exp(-max(d, 0.) * 2.2)); c = mix(c, vec3(1.), .8 * smoothstep(.022, .008, abs(d - .014))); }
        else { float in1 = smoothstep(${f(GATE.z - 0.95)}, ${f(GATE.z)}, p.z); vec3 glow = ramp(.12 + .5 * smoothstep(0., 3., p.y) + .1 * n.x); c = mix(glow, mix(glow, vec3(1.), .42), in1); }
        gl_FragColor = vec4(meant(min(mist(c), vec3(.992))), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  m.frustumCulled = false; return m;
}

/** White arches and steps that stand in the sea of clouds beside the pier. */
function islands() {
  const g: THREE.BufferGeometry[] = [], arch = (x: number, y: number, z: number, r: number, t: number, turn: number) => { const s = new THREE.Shape(); s.moveTo(-r - t, -14); s.lineTo(-r - t, 0); s.absarc(0, 0, r + t, Math.PI, 0, true); s.lineTo(r + t, -14); s.lineTo(r, -14); s.lineTo(r, 0); s.absarc(0, 0, r, 0, Math.PI, false); s.lineTo(-r, -14); g.push(new THREE.ExtrudeGeometry(s, { depth: t * 1.6, bevelEnabled: false, curveSegments: 40 }).rotateY(turn).translate(x, y, z)); };
  arch(-13.5, -4.6, -13, 1.9, 0.75, 0.55); arch(-19, -4.2, -20, 2.4, 0.9, 0.4); arch(3.4, -4.9, -17, 1.7, 0.7, -0.35); arch(9.5, -4.4, -24, 2.6, 1, -0.5);
  for (let i = 0; i < 7; i++) g.push(new THREE.BoxGeometry(2.2, 14, 0.7).translate(-4.2 + i * 0.12, -13.4 + i * 0.42, -19 - i * 0.7).toNonIndexed());
  const group = new THREE.Group(), material = new THREE.ShaderMaterial({
    uniforms: { ...sky }, vertexShader: 'varying vec3 p, n; void main() { p = position; n = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 p, n; uniform vec3 pal[6]; ${MEANT} void main() { vec3 m = normalize(n); float lit = max(0., dot(m, normalize(vec3(-.5, .7, .55)))); vec3 c = mix(mix(pal[2], vec3(1.), .52), vec3(.99, .985, .975), smoothstep(.05, .75, lit)); c = mix(c, mix(pal[1], vec3(1.), .3), .7 * smoothstep(-3.5, -8., p.y));
      gl_FragColor = vec4(meant(min(c, vec3(.992))), 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  });
  for (const x of g) { const m = new THREE.Mesh(x, material); m.frustumCulled = false; group.add(m); }
  return group;
}

/** Dust that hangs in the light. */
function dust() {
  const n = 170, at = new Float32Array(n * 3), r = (i: number, k: number) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
  for (let i = 0; i < n; i++) at.set([(r(i, 1) - 0.5) * 9, r(i, 2) * 3.4, (r(i, 3) - 0.62) * 9], i * 3);
  const m = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(at, 3)), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { ...sky, dots: { value: 1 } },
    vertexShader: 'uniform float time, dots; varying float a; void main() { vec3 p = position; float k = fract(sin(dot(position.xy, vec2(12.9, 78.2))) * 43758.5); p += vec3(sin(time * .13 + k * 40.), .5 * sin(time * .17 + k * 60.), cos(time * .11 + k * 20.)) * .45; vec4 v = modelViewMatrix * vec4(p, 1.); a = (.35 + .65 * k) * (.6 + .4 * sin(time * (.6 + k) + k * 50.)) * smoothstep(.8, 2.4, -v.z); gl_PointSize = dots * (6. + 11. * k * k) / -v.z * 2.2; gl_Position = projectionMatrix * v; }',
    fragmentShader: 'varying float a; void main() { float d = length(gl_PointCoord - .5); gl_FragColor = vec4(vec3(.98, .97, .95), a * .85 * smoothstep(.5, .12, d)); }',
  }));
  m.frustumCulled = false; return m;
}

export async function hall(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
  const start = performance.now(), him = { value: new THREE.Vector2() }, shown = await shine(mirrorUrl), first = LOOKS[wanted.name], calm = still();
  const now = { ...Object.fromEntries(Object.entries(first).map(([k, v]) => [k, { value: v }])), fresh: { value: 1 } } as Record<keyof Light | 'fresh', THREE.IUniform<number>>;
  sky.noise.value = noise(); const picture = bake(renderer), tint = Object.fromEntries(KINDS.map((k) => [k, SKIES[k].map((c) => { const v = new THREE.Color(c).getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace); return new THREE.Vector3(v.r, v.g, v.b); })])) as Record<World, THREE.Vector3[]>;
  const many: THREE.Mesh[] = [], puffs = (list: Parameters<typeof clouds>[0]) => { const m = clouds(list, picture); m.userData.count = list.length; many.push(m); return m; };
  const all = new THREE.Group(), deck = new THREE.Group(), pier = new THREE.Group(), material = floorOf(Math.min(8, renderer.capabilities.getMaxAnisotropy()), now, him);
  const flat = (x0: number, x1: number, z0: number, z1: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, (z0 + z1) / 2), material); m.receiveShadow = true; m.frustumCulled = false; return m; };
  const ground = flat(-22, 22, GATE.z - 1.1, 24), jetty = flat(LINE.x - 1.5, 26, -8.6, 16), kit = things(), specks = dust(), ball = sun(), fade = veil(calm);
  // None at the depth of the sun (-20.5 to -27.5), or it would cut them off.
  deck.add(ground, wall(false), wall(true), puffs([
    [-5, -1.1, -9, 3.6, 0, 0.05, 11], [2.6, -1.25, -8.4, 3.4, 1, 0.045, 11], [7, -1.0, -10, 4.2, 2, 0.05, 12], [-1.2, -1.5, -10.5, 4.6, 3, 0.04, 12], [-9, -1.6, -13, 6, 1, 0.05, 15], [5, -1.9, -14, 6.4, 0, 0.05, 15],
    [-3.6, 1.7, -17, 4.2, 2, 0.10, 15], [6.6, 3.4, -18.6, 4.4, 3, 0.08, 16], [-8, 4.0, -29, 6.6, 0, 0.09, 20], [1.2, -0.7, -18, 6.7, 2, 0.06, 17], [11, 0.2, -29, 8.2, 1, 0.07, 21], [3.4, 0.6, -13, 2.7, 1, 0.12, 13],
  ])); deck.rotation.y = pier.rotation.y = specks.rotation.y = TURN;
  // The other sports hang over the sea like moons.
  const moons = ([[1, -15.5, -1.9, -21, 1.5], [2, 2.0, -3.1, -21, 1.15], [3, -4.6, -5.2, -14, 0.95], [4, -10.5, -5.4, -9.5, 0.8]] as const).map(([kind, x, y, z, r]) => { const m = sun({ value: kind }); m.position.set(x, y, z); m.scale.setScalar(r); return m; });
  pier.add(...moons, islands(), puffs(Array.from({ length: 26 }, (_, i) => { const r = (k: number) => { const v = Math.sin(i * 91.7 + k * 47.3) * 43758.5; return v - Math.floor(v); }, z = 1.5 - i * 1.42; return [(r(1) - 0.62) * (22 + i * 1.3), -4.3 - 1.7 * r(2) + (i > 20 ? 0.6 : 0), z, 4 + 3.6 * r(3) + i * 0.16, i % 4, 0.07 + 0.07 * r(4), 15 + i * 0.7] as [number, number, number, number, number, number, number]; })));
  all.add(dome(), ball, deck, pier, jetty, kit.group, specks, fade); for (const w of KINDS) kit.of(w).visible = false;
  const rgb = new THREE.Color(PAPER).getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace); scene.background = new THREE.Color().setRGB(meant(rgb.r), meant(rgb.g), meant(rgb.b), THREE.LinearSRGBColorSpace);
  // His mirror picture in the floor was half of the time of a whole picture in Firefox: it is smaller now, only around him, and drawn every second time.
  const mirror = gloss(renderer, all), draw = mirror.onBeforeRender; let turn = 0; mirror.geometry.dispose(); mirror.geometry = new THREE.PlaneGeometry(5.2, 5.2); mirror.getRenderTarget().setSize(448, 448);
  mirror.onBeforeRender = (...a) => { if (turn++ % 2 === 0) draw.apply(mirror, a); };
  scene.add(all, mirror); scene.environment = shown;
  const white = new THREE.Color('#fff6ec'), rim = new THREE.Color(), soft = new THREE.Color('#ffffff'), size = new THREE.Vector2(); let inside = false, last = performance.now(), was: World | null = null, early = 3;
  scene.onBeforeRender = (_r, _s, camera) => {
    if (inside) return; // the reflection draws the scene a second time
    inside = true; const t = performance.now(), dt = Math.min(0.1, (t - last) / 1000), to = LOOKS[wanted.name], k = wanted.seconds ? 1 - Math.exp((-(t - last) / 1000 / wanted.seconds) * 3) : 1; last = t; if (!calm) sky.time.value += dt;
    for (const n of Object.keys(to) as (keyof Light)[]) now[n].value += (to[n] - now[n].value) * k;
    const [sun1, edge, fill] = scene.children.filter((o): o is THREE.DirectionalLight => o instanceof THREE.DirectionalLight).sort((a, b) => Number(b.castShadow) - Number(a.castShadow));
    if (!sun1 || !fill) return;
    const at = fill.target.position, home = Math.abs(at.x - LINE.x) < 0.05, w = home ? 'jump' : here.world, u = was ? 1 - Math.exp(-dt * 4.5) : 1;
    him.value.set(at.x, at.z); for (const l of [sun1, edge]) { l.target.position.x = at.x; l.target.position.z = at.z; l.target.updateMatrixWorld(); }
    if (w !== was) { was = w; now.fresh.value = calm ? 1 : 0; sky.kind.value = KINDS.indexOf(w); } now.fresh.value = Math.min(1, now.fresh.value + dt / 0.9);
    tint[w].forEach((c, i) => sky.pal.value[i].lerp(c, u));
    sky.pier.value = home ? 1 : 0; pier.visible = jetty.visible = home; ground.visible = !home;
    // From behind the wall a camera looks through it.
    const eye = camera.position, near = eye.x * S + eye.z * C; deck.visible = !home; deck.children[1].visible = near > GATE.z + 0.1 && w !== 'jump'; deck.children[2].visible = near > GATE.z + 0.1 && w === 'jump';
    if (home) ball.position.copy(out(-10.5, -5.6, -24)), ball.scale.setScalar(5.4); else ball.position.copy(out(3.4, 2.5, -24)), ball.scale.setScalar(3.5);
    if (!calm) { const y = sky.time.value; ball.position.y += 0.16 * Math.sin(y * 0.3); ball.rotation.set(0.25, y * 0.09, 0.2); if (home) moons.forEach((m, i) => { m.rotation.set(0.3, y * (0.16 + i * 0.04), 0.25); m.position.y += 0.0032 * Math.cos(y * (0.5 + i * 0.13) + i * 2); }); const pop = now.fresh.value; ball.scale.multiplyScalar(0.72 + 0.28 * (1 - (1 - pop) ** 3)); }
    // A slow computer gets fewer clouds and no dust: pace.ts says when.
    const slow = document.documentElement.classList.contains('so-light'); specks.visible = !slow; for (const m of many) (m.geometry as THREE.InstancedBufferGeometry).instanceCount = slow ? Math.ceil(m.userData.count * 0.6) : m.userData.count;
    const mood = wanted.name; kit.show(w, !home && here.page !== 'progress' && mood !== 'locker' && mood !== 'replay' && mood !== 'win' && mood !== 'bare', dt, sky.time.value, calm);
    renderer.getDrawingBufferSize(size); sky.page.value.set(size.x, size.y, here.page === 'sports' ? 330 / innerWidth : here.page === 'start' || here.page === 'talk' ? Math.min(0.46, 640 / innerWidth) : 0, home ? 0 : here.page === 'sports' || here.page === 'progress' ? 0.25 : 0.07);
    fade.userData.step(t, dt, home);
    (specks.material as THREE.ShaderMaterial).uniforms.dots.value = size.y / 900; specks.position.set(at.x, 0, at.z);
    mirror.position.x = at.x + 0.6; mirror.position.z = at.z + 0.6;
    // The first pictures, before the page shows any, draw every place once: then the browser has it all ready, and no sport stutters when it opens.
    if (early > 0) { early--; for (const o of [deck, ...deck.children, pier, jetty, ground, kit.group, ...kit.group.children]) o.visible = true; } else if (early === 0) { early--; for (const o of kit.group.children) o.visible = o === kit.of(w); }
    const s = sun1.shadow.camera; if (s.right < 4.4 || s.far < 16) { Object.assign(s, { left: -4.4, right: 4.4, top: 4.4, bottom: -4.2, near: 0.5, far: 18 }); s.updateProjectionMatrix(); }
    const set = (l: THREE.DirectionalLight, way: THREE.Vector3 | null, color: THREE.Color, power: number) => { if (way) { l.position.copy(l.target.position).addScaledVector(way, -8); l.updateMatrixWorld(); } l.color.copy(color); l.intensity = power; };
    const p = sky.pal.value[home ? 2 : 1]; rim.setRGB(p.x, p.y, p.z, THREE.SRGBColorSpace);
    set(sun1, SUN, white, now.sun.value); set(edge, RIM, rim, now.edge.value * 1.6); set(fill, null, soft, now.fill.value); scene.environment = shown; scene.environmentIntensity = now.mirror.value;
  };
  scene.onAfterRender = () => { inside = false; };
  performance.measure('gym', { start });
}
