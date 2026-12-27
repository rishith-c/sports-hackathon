import { c } from './colors';
import { cuffed, line, shoeRight, LINE, type Node } from './scene';
import type { Skill } from './skills';

/** The skills at the size of a finger: one part of the character, cut large. 110 x 110, the same line as his. */
export const ICON = 110;
const limb = (d: string): Node => line(d, c.line, 16);
/** A shoe with its ankle at x, y, turned by deg. */
const shoe = (x: number, y: number, deg = 0, s = 1): Node => {
  const r = (deg * Math.PI) / 180, a = s * Math.cos(r), b = s * Math.sin(r);
  return { tag: 'g', at: [a, b, -b, a, x - a * 131 + b * 166, y - b * 131 - a * 166], kids: shoeRight };
};
/** A glove with its wrist at x, y, turned by deg. */
const glove = (x: number, y: number, deg: number): Node => {
  const r = (deg * Math.PI) / 180, a = Math.cos(r), b = Math.sin(r);
  return { tag: 'g', at: [a, b, -b, a, x - a * 40 + b * 88, y - b * 40 - a * 88], kids: cuffed };
};
const G = 8;
const arrow = (d: string, tip: string): Node[] => [line(d, c.line, G + LINE * 1.7), line(tip, c.line, G + LINE * 1.7), line(d, c.gold, G), line(tip, c.gold, G)];

const swing = (big: boolean): Node[] => [
  ...(big ? arrow('M16 58A50 50 0 0 0 97 66', 'M80 66 98 63 103 81') : arrow('M34 92Q58 104 82 92', 'M70 84 83 91 78 104')),
  ...(big ? [limb('M78 14Q64 34 42 40'), glove(38, 41, -104)] : [limb('M56 8Q60 28 54 40'), glove(54, 44, 182)]),
];
const leg = (hip: string, knee: string, x: number, y: number, deg = 0): Node[] => [limb(`M${hip}L${knee}L${x} ${y}`), shoe(x, y + 2, deg)];
const ground = line('M10 103H100', c.line, LINE);

export const skillIcon: Record<Skill, Node[]> = {
  swing: swing(true), 'swing-small': swing(false),
  dip: [...leg('22 34', '66 44', 40, 78), ...arrow('M92 12V48', 'M79 36 92 49 105 36')],
  'dip-small': [...leg('36 14', '48 46', 40, 78), ...arrow('M88 26V42', 'M76 32 88 44 100 32')],
  straight: [...leg('32 6', '37 36', 42, 66, 38), ...arrow('M90 88V26', 'M77 38 90 25 103 38')],
  bent: [...leg('24 20', '60 40', 42, 68, 38), ...arrow('M92 80V56', 'M80 66 92 54 104 66')],
  soft: [line('M12 80Q6 94 12 104M100 80Q106 94 100 104', c.blue, G), ...leg('26 22', '64 38', 42, 76)],
  stiff: [line('M14 74 4 66M12 92H2M98 74l10-8M100 92h10', c.blue, G), ...leg('46 6', '45 40', 44, 78)],
  forward: [...arrow('M10 72Q30 14 78 20', 'M66 8 80 20 68 34'), ...leg('24 62', '46 60', 58, 72, -18)],
  up: [...leg('26 8', '30 26', 34, 48, 42), ...arrow('M88 92V22', 'M74 36 88 21 102 36'), ground],
  squat: [...leg('16 48', '64 44', 40, 78), ...arrow('M92 12V48', 'M79 36 92 49 105 36')],
  pushup: [limb('M34 22Q70 30 60 62'), glove(60, 60, 190), ground],
};
