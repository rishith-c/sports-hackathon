import { playerOf } from '../form/players';
import { grip, landing, SHOOTERS, shotFrame, START, through, type ShooterId, type V } from '../game/shot';

/**
 * More jump shots in the manner of well known players. Klay's and Ray's come from film, frame by frame, in game/shot.ts.
 * These start from one of the two and change what is known in public: height, timing, jump, arc, where the ball is set.
 * The angles in between are estimates, and the library says so.
 */
type Style = (typeof SHOOTERS)['klay'];
type Keys = Style['lift'];
interface Change {
  from: 'klay' | 'ray';
  /** Seconds from the dip to the release. */
  release: number;
  jump: number; launch: number; feet: number;
  /** Degrees added to the upper arm from the set point to the release: a higher ball. */
  higher?: number;
  /** Degrees added to the elbow at the set point: less than 0 brings the ball back over the head. */
  fold?: number;
  /** Degrees the back leans in the air: less than 0 is away from the basket. */
  away?: number;
  knee?: number; stance?: number; drift?: number; kick?: number; headTilt?: number;
}

const STYLES: Record<string, Change> = {
  // 0.4 s, one motion, feet barely off the floor, about ten degrees more arc, let go in front of the face.
  steph: { from: 'klay', release: 0.4, jump: 0.2, launch: 55, feet: 22, higher: -4, knee: 114, stance: 0.42, drift: 0.3, kick: 0.2 },
  // Very tall, ball over the head, quick dip.
  kd: { from: 'klay', release: 0.5, jump: 0.28, launch: 50, feet: 14, higher: 12, fold: -6, knee: 116, stance: 0.4, drift: 0.16, kick: 0.12 },
  // Tilted back in the air, one leg stretched out, elbow in place.
  kobe: { from: 'ray', release: 0.68, jump: 0.42, launch: 49, feet: 12, higher: 6, away: -9, drift: -0.12, kick: 0.26 },
  // Worked on letting go higher. Shoots from very far.
  dame: { from: 'klay', release: 0.45, jump: 0.3, launch: 52, feet: 18, higher: 5, knee: 106, stance: 0.46, drift: 0.34 },
  // Square to the basket, lets go near the top of the jump.
  book: { from: 'ray', release: 0.66, jump: 0.36, launch: 50, feet: 5, higher: 2, drift: 0.12 },
  // Ball far back beside the head, hip turned to the basket, a small jump.
  bird: { from: 'ray', release: 0.72, jump: 0.17, launch: 50, feet: 26, higher: 8, fold: -24, knee: 122, drift: 0.1, headTilt: 5 },
  // Quick, steady at the top of the jump, very long range.
  caitlin: { from: 'klay', release: 0.45, jump: 0.24, launch: 52, feet: 18, higher: 0, knee: 104, stance: 0.42, drift: 0.32 },
  sabrina: { from: 'klay', release: 0.46, jump: 0.2, launch: 51, feet: 16, higher: -2, knee: 108, stance: 0.44, drift: 0.24 },
};

function styled(c: Change, name: string, height: number): Style {
  const b = SHOOTERS[c.from], k = c.release / b.at.release, set = b.at.set, off = b.at.release;
  const time = (keys: Keys): Keys => keys.map(([t, v, m]) => (m === undefined ? [t * k, v] : [t * k, v, m / k]));
  /** Adds degrees around the set point, all of it from there to the release, nothing during the dip and after the landing. */
  const lift = (keys: Keys, add: number, only = false): Keys => time(keys).map(([t, v, m], i) => {
    const at = keys[i][0], w = at < set * 0.55 ? 0 : at <= off * (only ? 0.93 : 1.001) ? 1 : only ? 0 : at < off + 0.95 ? 0.5 : 0;
    return m === undefined ? [t, v + add * w] : [t, v + add * w, m];
  });
  return {
    ...b, name, height, at: Object.fromEntries(Object.entries(b.at).map(([n, t]) => [n, t * k])) as Style['at'],
    knee: c.knee ?? b.knee, jump: c.jump, stance: c.stance ?? b.stance, drift: c.drift ?? b.drift, kick: c.kick ?? b.kick, back: Math.max(0.02, b.back), launch: c.launch, headTilt: c.headTilt ?? b.headTilt,
    feet: c.feet, hips: time(b.hips).map(([t, v]) => [t, v + c.feet - b.feet]), shoulders: time(b.shoulders).map(([t, v]) => [t, v + c.feet - b.feet]),
    lean: time(b.lean).map(([t, v], i) => [t, v + (b.lean[i][0] >= b.at.takeoff && b.lean[i][0] < off + 0.3 ? c.away ?? 0 : 0)]),
    lift: lift(b.lift, c.higher ?? 0), elbow: lift(b.elbow, c.fold ?? 0, true), cock: time(b.cock), aim: time(b.aim), tilt: time(b.tilt), roll: time(b.roll),
  };
}

for (const [id, c] of Object.entries(STYLES)) {
  const p = playerOf(id);
  (SHOOTERS as Record<string, Style>)[id] = styled(c, p?.name ?? id, (p?.heightCm ?? 190) / 100);
}

/** Everyone with a jump shot of their own. */
export const shooters = () => Object.keys(SHOOTERS);
export const hasShot = (id: string): id is ShooterId => id in SHOOTERS;

/** One shot on the bar at the bottom: seconds from START to a moment after the ball went in. */
export function shotOf(id: string) {
  const who = (hasShot(id) ? id : 'klay') as ShooterId, s = SHOOTERS[who], end = through(who) + 0.95;
  return {
    from: START, to: end, release: s.at.release,
    moments: [{ label: 'Dip', t: s.at.low }, { label: 'Set', t: s.at.set }, { label: 'Release', t: s.at.release }, { label: 'Landing', t: landing(who) }, { label: 'Rim', t: through(who) }].sort((a, b) => a.t - b.t),
    at(t: number) {
      const f = shotFrame(who, t), on = grip(who, t), ball = f.ball as V;
      return { ...f, hands: { right: { ball, hold: on.right }, left: { ball, hold: on.left } } };
    },
  };
}
