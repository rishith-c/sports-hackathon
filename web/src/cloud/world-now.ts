import type { Exercise } from '../contract';

/** Which world lies behind the page, and how the camera breathes in it. Small and without three, so that the page can say it at any time. */
export type World = 'jump' | 'pickleball' | 'boxing' | 'pushups' | 'squats';
const OF: Partial<Record<Exercise, World>> = { broadjump: 'jump', highjump: 'jump', dink: 'pickleball', punch: 'boxing', pushup: 'pushups', squat: 'squats' };
export const here: { world: World; page: string } = { world: 'jump', page: 'home' };
export function world(e: Exercise | null | undefined, page: string | null) { here.world = (e && OF[e]) || 'jump'; here.page = page ?? 'home'; }

export const still = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const eye = { x: 0, y: 0, sx: 0, sy: 0, t: 0, since: 9 };
globalThis.addEventListener?.('pointermove', (e) => { eye.x = (e as PointerEvent).clientX / innerWidth - 0.5; eye.y = (e as PointerEvent).clientY / innerHeight - 0.5; });

/** What the camera adds to where a view wants it: a slow breath, a little toward the pointer, and after a change of place the end of one long move. */
export function drift(dt: number, cut: boolean, fixed: boolean) {
  if (cut) eye.since = 0;
  eye.t += dt; eye.since += dt;
  if (fixed || still()) return { yaw: 0, rise: 0, tall: 1 };
  const k = 1 - Math.exp(-dt * 2.2), home = here.page === 'home'; // home follows the pointer by itself
  eye.sx += ((home ? 0 : eye.x) - eye.sx) * k; eye.sy += ((home ? 0 : eye.y) - eye.sy) * k;
  const on = Math.exp(-eye.since * 2.1);
  return { yaw: 0.022 * Math.sin(eye.t * 0.23) - 0.09 * eye.sx + 0.2 * on, rise: 0.008 * Math.sin(eye.t * 0.31 + 1) + 0.035 * eye.sy + 0.03 * on, tall: 1 + 0.012 * Math.sin(eye.t * 0.19) + 0.16 * on };
}
