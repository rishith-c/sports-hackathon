import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import { color, hue, size } from './theme';

/** The small solid signs of the app: a flame for days in a row, a bolt for XP, a star for a lesson done well. */

export function Flame({ at = size.icon, lit = true }: { at?: number; lit?: boolean }) {
  return (
    <Svg width={at} height={at} viewBox="0 0 24 24">
      <Path d="M12.6 1.2c.6 3.2-.7 4.9-2.3 6.6C8 10.2 4 11.5 4 15.7 4 20.1 7.5 23 12 23s8-2.9 8-7.3c0-3.2-1.6-5.5-3.3-7.2-.3 1.3-.9 2.1-1.9 2.6.4-4-.3-7.3-2.2-9.9Z" fill={lit ? hue.red.fill : color.lockedEdge} />
      <Path d="M12.3 11.6c-.2 2.1-3.9 2.9-3.9 6.2 0 2.1 1.6 3.4 3.6 3.4s3.6-1.3 3.6-3.4c0-2.4-2-3.9-3.3-6.2Z" fill={lit ? hue.gold.fill : color.locked} />
    </Svg>
  );
}

export function Bolt({ at = size.icon }: { at?: number }) {
  return (
    <Svg width={at} height={at} viewBox="0 0 24 24">
      <Path d="M14.3 1.8 4.3 13.2c-.6.7-.1 1.7.8 1.7h5l-1.7 6.7c-.2 1 1 1.6 1.7.8l9.7-11.9c.6-.7.1-1.7-.8-1.7h-4.9l1.8-6.2c.3-1-1-1.6-1.6-.8Z" fill={hue.gold.fill} />
      <Path d="M14.3 1.8 4.3 13.2c-.6.7-.1 1.7.8 1.7h2.5l7.9-13c-.4-.4-.9-.4-1.2-.1Z" fill={hue.gold.shine} />
    </Svg>
  );
}

const STAR = 'M12 1.9c.5 0 .9.3 1.1.7l2.5 5.1 5.7.8c1.1.2 1.5 1.4.7 2.2l-4.1 4 1 5.6c.2 1.1-1 1.9-1.9 1.4L12 19l-5 2.7c-1 .5-2.1-.3-1.9-1.4l1-5.6-4.1-4c-.8-.8-.4-2 .7-2.2l5.7-.8 2.5-5.1c.2-.4.6-.7 1.1-.7Z';
/** `outline` gives it the ink line of the mascot, for the big ones. */
export function Star({ at = size.star, won, outline = false }: { at?: number; won: boolean; outline?: boolean }) {
  return (
    <Svg width={at} height={at} viewBox="-1 -1 26 26">
      <Path d={STAR} fill={won ? hue.gold.fill : color.locked} stroke={outline ? (won ? color.ink : color.lockedEdge) : undefined} strokeWidth={outline ? 1.5 : 0} strokeLinejoin="round" />
      {won && <Path d="M11.8 5.2 10 8.9l-3.9.6" stroke={hue.gold.shine} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" fill="none" />}
    </Svg>
  );
}

/** Three concentric lanes of a running track, turning around a corner of the page. It is the only decoration there is. */
export function Lanes({ width, corner }: { width: number; corner: 'top' | 'bottom' }) {
  const r = width * 0.62;
  return (
    <Svg width={width} height={width * 0.6} style={{ position: 'absolute', [corner]: 0, left: 0 }} pointerEvents="none">
      <G x={corner === 'top' ? width * 1.12 : width * -0.12} y={corner === 'top' ? -width * 0.2 : width * 0.8}>
        {[0, 1, 2, 3].map((i) => <Circle key={i} cx={0} cy={0} r={r - i * width * 0.07} stroke={color.lane} strokeWidth={size.line} fill="none" />)}
      </G>
    </Svg>
  );
}

/** Two rows of a chequered finish line. */
export function Finish({ width, cell }: { width: number; cell: number }) {
  const n = Math.round(width / cell);
  return (
    <Svg width={n * cell} height={cell * 2}>
      <Rect width={n * cell} height={cell * 2} fill={color.paper} />
      {Array.from({ length: n * 2 }, (_, i) => ((i % n) + Math.floor(i / n)) % 2 === 0 && <Rect key={i} x={(i % n) * cell} y={Math.floor(i / n) * cell} width={cell} height={cell} fill={color.ink} />)}
    </Svg>
  );
}
