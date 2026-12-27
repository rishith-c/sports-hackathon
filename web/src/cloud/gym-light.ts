import * as THREE from 'three';

/**
 * The light in the gym, worked out beforehand by scripts/gym.mjs and kept in assets/gym-light.jpg. Four lights are kept apart, so a
 * mood can turn each of them up or down for nothing: red is the key through the windows, green the cool light from behind, blue the
 * warm tubes. Beside them, in grey, is the light that comes from everywhere, which is dark in corners and under things.
 * All places are in Mario's own directions: world (x, y, z) is (-z, y, x) here.
 */
export const HEIGHT = 0.03;
/** The windows high in both side walls: seven panes with posts between them. */
export const PANES = { wall: 7.3, low: 3.36 + HEIGHT, high: 5.04 + HEIGHT, first: -5.3, last: 8, every: 1.9, post: 0.16 };
/** How open each pane is, along z: every light can shine through the key side, on the other side shutters cut the light into separate beams. */
export const OPEN = { key: [1, 1, 1, 1, 1, 0.6, 0.3], back: [0.05, 1, 0.05, 1, 0.05, 1, 0.05] };
export const TUBES = { x: [-5.4, -1.8, 1.8, 5.4], z: -5.09, low: 0.5 + HEIGHT, high: 4.5 + HEIGHT };
/** Which way the light travels: the key comes in low from the side, the other one steep from behind the athlete. */
export const KEY = new THREE.Vector3(0.83, -0.45, 0.36).normalize(), BACK = new THREE.Vector3(-0.67, -0.7, 0.25).normalize();
export const SIZE = 2048, FLOOR = 16;
/** The picture has the room's lights, the room's grey light, and in a last narrow column the floor's lights under its grey light. It holds the third root of the light, so dark places keep fine steps. */
export const SHEET = { wide: SIZE * 2.5, high: SIZE }, MOST = [1, 0.75, 2.5, 0.85];
const g = (v: number) => v.toFixed(6);
export const LIGHT = /* glsl */ `uniform sampler2D light;
vec4 gLit(vec2 a, vec2 b) { vec4 e = vec4(texture2D(light, a).rgb, texture2D(light, b).g); return e * e * e * vec4(${MOST.map(g).join()}); }
vec4 gRoomLight(vec2 u) { return gLit(vec2(u.x * .4, u.y), vec2(u.x * .4 + .4, u.y)); }
vec4 gFloorLight(vec2 u) { u = clamp(u, .001, .999); return gLit(vec2(.8 + u.x * .2, u.y * .5), vec2(.8 + u.x * .2, u.y * .5 + .5)); }`;
