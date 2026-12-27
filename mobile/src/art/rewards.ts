import { c } from './colors';
import { flat, line, oval, shape, type Node } from './scene';

/** What you earn. 110 x 110, the same line as the character. */
export const REWARD = 110;
export type RewardState = 'open' | 'locked' | 'done';
/** Main colour, its shade, its light, the line, and what is white in the open one. */
interface Ink { main: string; shade: string; shine: string; line: string; white: string }
const locked: Ink = { main: c.locked, shade: c.lockedShade, shine: '#eef1fb', line: c.lockedLine, white: '#eef1fb' };
const gold: Ink = { main: c.gold, shade: c.goldShade, shine: '#ffe29a', line: c.line, white: c.white };
const red: Ink = { ...gold, main: c.red, shade: '#d92f50', shine: '#ff9db0' };
const blue: Ink = { ...gold, main: c.blue, shade: '#2f96e6', shine: '#bfe4ff' };
const W = 4.6;
const part = (d: string, fill: string, i: Ink): Node => shape(d, fill, i.line, W);
const glint = (d: string, i: Ink, w = 5): Node => line(d, i.shine, w);

const STAR = 'M55 9q5 0 7 5l10 21 23 3q11 2 4 10L82 65l4 23q1 10-8 6L55 83 32 94q-9 4-8-6l4-23L11 48q-7-8 4-10l23-3 10-21q2-5 7-5Z';
const star = (i: Ink): Node[] => [part(STAR, i.main, i), flat('M86 90q1 5-5 2L55 79 29 92q-6 3-5-3l2-9 29-14 28 14Z', i.shade), line('M44 38 41 44 32 45.500', i.shine, 6), shape(STAR, 'none', i.line, W)];

const flame = (i: Ink, inner: Ink): Node[] => [
  part('M58 6c4 17-4 25-12 34-4-3-6-7-6-13C26 38 17 50 17 66c0 22 16 37 38 37s38-15 38-37c0-14-7-24-15-33-1 6-4 10-8 13 2-17-2-31-12-40Z', i.main, i),
  flat('M22 74c3 16 16 25 33 25s31-10 34-26c1 0 1 24-34 26-28 0-35-17-33-25Z', i.shade),
  part('M56 52c1 11-18 17-18 32 0 10 8 16 17 16s17-6 17-16c0-13-10-20-16-32Z', inner.main, i), glint('M28 62q1-8 6-14', i, 5.5)];

const bolt = (i: Ink): Node[] => [part('M66 6 19 58q-4 5 3 6h23l-9 33q-1 9 6 3l49-55q4-6-3-7H65l8-28q1-8-7-4Z', i.main, i),
  flat('M42 98 90 45q2-3-1-4l-6-.5L41 88Z', i.shade), glint('M55 29 37 49', i, 6), shape('M66 6 19 58q-4 5 3 6h23l-9 33q-1 9 6 3l49-55q4-6-3-7H65l8-28q1-8-7-4Z', 'none', i.line, W)];

const trophy = (i: Ink, base: Ink): Node[] => [
  shape('M30 22H13q-3 28 22 31M80 22h17q3 28-22 31', 'none', i.line, 14), shape('M30 22H13q-3 28 22 31M80 22h17q3 28-22 31', 'none', i.main, 5.6),
  part('M46 66h18l3 20H43Z', i.shade, i), part('M27 13q28-7 56 0 2 53-28 57Q25 66 27 13Z', i.main, i),
  flat('M68 13q8 0 13 2 0 46-26 53 16-17 13-55Z', i.shade), glint('M36 24q0 15 6 24', i, 6), shape('M27 13q28-7 56 0 2 53-28 57Q25 66 27 13Z', 'none', i.line, W),
  part('M30 88q25-6 50 0l4 13q-29 5-58 0Z', base.main, i)];

const crown = (i: Ink, gem: Ink): Node[] => {
  const d = 'M15 38q-1-8 6-4l17 15 13-31q4-7 8 0l13 31 17-15q7-4 6 4l-9 47H24Z';
  return [part(d, i.main, i), flat('M23 74q32 7 64 0l-2 11H25Z', i.shade), shape(d, 'none', i.line, W), glint('M27 50l3 16', i, 5),
    part('M20 84q35-6 70 0l1 13q-36 5-72 0Z', i.main, i), { tag: 'ellipse', a: { cx: 55, cy: 62, rx: 7, ry: 8.5, fill: gem.main, stroke: i.line, strokeWidth: W } },
    ...[[15, 32], [55, 14], [95, 32]].map(([cx, cy]): Node => ({ tag: 'ellipse', a: { cx: cx!, cy: cy!, rx: 6.5, ry: 6.5, fill: gem.main, stroke: i.line, strokeWidth: W } }))];
};

const lock = (i: Ink, open: boolean): Node[] => [
  ...(open ? [line('M34 52V34a20 20 0 0 1 39-7', i.line, 18), line('M34 52V34a20 20 0 0 1 39-7', i.white, 9)]
    : [line('M34 52V36a21 21 0 0 1 42 0V52', i.line, 18), line('M34 52V36a21 21 0 0 1 42 0V52', i.white, 9)]),
  part('M21 50q34-7 68 0 7 25 0 48-34 7-68 0-7-24 0-48Z', i.main, i), flat('M20 84q35 9 70 0l-2 13q-33 6-66 0Z', i.shade), glint('M30 59q-1 8 0 13', i, 5.5),
  oval(55, 69, 7, 7, i.line), line('M55 70v14', i.line, 7)];

const chest = (i: Ink, trim: Ink, open: boolean): Node[] => open ? [
  part('M12 44Q8 12 30 10h50q22 2 18 34Z', i.shade, i), flat('M20 42Q17 18 32 17h46q15 1 12 25Z', i.line),
  part('M24 58q0-20 14-20 5-14 17-8 14-8 18 7 14-1 13 21Z', gold.main, i), oval(42, 47, 4, 4, gold.shine), oval(62, 42, 4, 4, gold.shine),
  part('M10 52h90l-4 44q-41 7-82 0Z', i.main, i), flat('M13 82q42 8 84 0l-1.500 13q-40 6-81 0Z', i.shade), part('M10 52h90l-1 12H11Z', trim.main, i),
  part('M45 58h20v18q-10 8-20 0Z', trim.main, i), oval(55, 69, 4, 4, i.line), line('M20 28 9 17M55 5V-2M90 28l11-11', c.tick, 6),
] : [
  part('M10 52Q8 18 32 16h46q24 2 22 36Z', i.main, i), glint('M22 40q2-13 12-14', i, 6),
  part('M10 50h90l-3 45q-42 7-84 0Z', i.main, i), flat('M13 82q42 8 84 0l-1 12q-41 6-82 0Z', i.shade), part('M9 46h92v13H9Z', trim.main, i),
  part('M44 42h22v25q-11 9-22 0Z', trim.main, i), oval(55, 57, 4.5, 4.5, i.line), line('M55 58v7', i.line, 4.5)];

/** A green tick on a white rim, for what is done. */
const tick: Node[] = [{ tag: 'ellipse', a: { cx: 87, cy: 87, rx: 19, ry: 19, fill: c.green, stroke: c.white, strokeWidth: 5 } }, line('m78 87 7 7 12-14', c.white, 6.5)];

export const REWARDS = ['chest', 'star', 'flame', 'bolt', 'trophy', 'lock', 'crown'] as const;
export type RewardName = (typeof REWARDS)[number];
export function reward(name: RewardName, state: RewardState): Node[] {
  const off = state === 'locked', done = state === 'done', pick = (i: Ink) => (off ? locked : i), g = pick(gold);
  const paper: Ink = off ? locked : { ...gold, main: c.white };
  if (name === 'chest') return chest(pick(red), g, done);
  if (name === 'lock') return lock(off ? locked : gold, state !== 'locked');
  const drawn = name === 'star' ? star(g) : name === 'flame' ? flame(pick(red), g) : name === 'bolt' ? bolt(g)
    : name === 'trophy' ? trophy(g, pick(blue)) : crown(g, off ? paper : red);
  return done ? [...drawn, ...tick] : drawn;
}
