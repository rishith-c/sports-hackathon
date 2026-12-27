import * as THREE from 'three';
import { BACK, KEY, OPEN, PANES, TUBES } from './gym-light';

/**
 * The air in the gym: light that falls through the windows and hangs round the lamps, and a thin haze. All of it is worked out
 * exactly along the line from the eye to what it sees, so there are no steps, no dots and no bands, and nothing moves by itself.
 * Put AIR in a fragment shader, share `air` as its uniforms, and end with `color = inAir(color, worldPlace);`
 */
export const air = {
  /** The four lights of the room, as in gym-light.ts, and the two lamps over the lane. */
  gKey: { value: new THREE.Color() }, gRim: { value: new THREE.Color() }, gLamp: { value: new THREE.Color() }, gAir: { value: new THREE.Color() }, gTop: { value: new THREE.Color() },
  /** How much the haze takes per metre, and how strongly the beams show in it. */
  gHaze: { value: 0.02 }, gBeam: { value: 1 },
};
/** The panes that were passed before each one, in metres of glass. */
const passed = (open: number[]) => open.map((_, i) => open.slice(0, i).reduce((a, b) => a + b, 0) * (PANES.every - PANES.post));
const f = (v: number) => v.toFixed(4), v3 = (v: THREE.Vector3) => `vec3(${f(v.x)}, ${f(v.y)}, ${f(v.z)})`;

export const AIR = /* glsl */ `
uniform vec3 gKey, gRim, gLamp, gAir, gTop; uniform float gHaze, gBeam;
${(['key', 'back'] as const).map((k) => { const n = k === 'key' ? 'Key' : 'Back'; return `const float gOpen${n}[7] = float[7](${OPEN[k].map(f)}), gPast${n}[7] = float[7](${passed(OPEN[k]).map(f)});`; }).join('\n')}
/** A world place in the directions of the room. */
vec3 gIn(vec3 w) { return vec3(-w.z, w.y, w.x); }
// How much of a row of panes was passed on the way to z.
float gRow(float z, float open[7], float before[7]) { float a = clamp((z - (${f(PANES.first)})) / ${f(PANES.every)}, 0., 6.9999); int i = int(a); return before[i] + open[i] * clamp((a - float(i)) * ${f(PANES.every)} - ${f(PANES.post / 2)}, 0., ${f(PANES.every - PANES.post)}); }
// Metres of the beams of one wall that lie on the line of sight.
float gShaft(vec3 o, vec3 v, float far, float wall, vec3 d, float open[7], float before[7]) {
  float k = v.x / d.x + 1e-5, s = (o.x - wall) / d.x; vec2 a = vec2(o.y - d.y * s, o.z - d.z * s), b = vec2(v.y - d.y * k, v.z - d.z * k);
  b += vec2(1e-4) * (step(0., b) * 2. - 1.);
  vec2 ty = (vec2(${f(PANES.low)}, ${f(PANES.high)}) - a.x) / b.x, tz = (vec2(${f(PANES.first)}, ${f(PANES.last)}) - a.y) / b.y;
  float t0 = max(0., max(min(ty.x, ty.y), min(tz.x, tz.y))), t1 = min(far, min(max(ty.x, ty.y), max(tz.x, tz.y)));
  if (k > 0.) t0 = max(t0, -s / k); else t1 = min(t1, -s / k); // only inside the room
  if (t1 <= t0) return 0.;
  float p = a.y + b.y * t0, q = a.y + b.y * t1, soft = .05 + .035 * abs(s + k * (t0 + t1) * .5), lo = min(p, q) - soft, hi = max(p, q) + soft;
  float mid = (p + q) * .5, streak = 1. + .16 * sin(mid * 11. + 2. * sin(mid * 4.3)); // glass is never even
  return (t1 - t0) * streak * (gRow(hi, open, before) - gRow(lo, open, before)) / (hi - lo) * exp(-.2 * (s + k * (t0 + t1) * .5));
}
float gPhase(float c) { return .64 / pow(1.36 - 1.2 * c, 1.5); }
// The glow round a long lamp: r and a are the way to the eye and the look, seen along the lamp.
float gRound(vec2 r, vec2 a, float far, out float at) {
  float m2 = dot(a, a) + 1e-5, m = sqrt(m2), b = dot(r, a); at = -b / m2;
  float h = sqrt(max(0., dot(r, r) - b * b / m2) + .012); return (atan(m * (far - at) / h) + atan(m * at / h)) / (m * h);
}
vec3 inAir(vec3 c, vec3 world) {
  vec3 o = gIn(cameraPosition), v = gIn(world) - o; float far = length(v); v /= far;
  float keep = exp(-gHaze * far); vec3 add = gAir * .35 * (1. - keep);
  add += gBeam * (.35 * gKey * gShaft(o, v, far, ${f(-PANES.wall)}, ${v3(KEY)}, gOpenKey, gPastKey) * gPhase(dot(${v3(KEY)}, -v)) + gRim * gShaft(o, v, far, ${f(PANES.wall)}, ${v3(BACK)}, gOpenBack, gPastBack) * gPhase(dot(${v3(BACK)}, -v))) * .014;
  float t, glow = 0.;
  ${TUBES.x.map((x) => `{ float g = gRound(o.xz - vec2(${f(x)}, ${f(TUBES.z)}), v.xz, far, t), y = o.y + v.y * clamp(t, 0., far); glow += g * smoothstep(${f(TUBES.low - 0.7)}, ${f(TUBES.low + 0.3)}, y) * smoothstep(${f(TUBES.high + 0.7)}, ${f(TUBES.high - 0.3)}, y); }`).join('\n  ')}
  add += gLamp * glow * .0035 * gBeam;
  if (gTop.r > .001) { float top = 0.; for (int i = 0; i < 2; i++) { float g = gRound(o.xy - vec2(float(i) * 2.1 - 1.05, 3.6), v.xy, far, t), z = o.z + v.z * clamp(t, 0., far); top += g * smoothstep(-2.2, -1.2, z) * smoothstep(2.6, 1.6, z); } add += gTop * top * .003 * gBeam; }
  return c * keep + add;
}
/** Hides the steps of an 8 bit screen in the dark. It never moves. */
vec3 gDither(vec3 c) { return max(vec3(0.), c + (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5) * .0011); }
`;
