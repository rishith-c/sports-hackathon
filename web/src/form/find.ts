import { JumpWatcher, viewOf } from '../jump';
import { countsAttempts, MoveCounter, PushupCounter, type Move } from '../moves';
import { lineOff, nearness } from '../moves/body';
import { J, sideJoints, type PoseFrame, type Side } from '../types';
import { feetSeen, Film, half, hips, lean, middle, minus, place, raised, seenAngle, SIDES, stature, type Path } from './path';
import type { Attempt, Extra, Picture } from './types';

/**
 * Finds every shot, throw, jump and repetition in a tracked film and measures it.
 * Made for one player filmed from the side. What cannot be seen from where the camera stands stays null.
 */

/** Seen from this close to the front or the back, a bend towards the camera is only the tracker's guess. */
const FROM_FRONT = 60;
/** Degrees a second. The slowest push of an arm that still sends a ball away. */
const PUSH = 200;
/** Two hands on one ball are never further apart, in metres. The hidden hand is tracked badly, so this is generous. */
const TWO_HANDS = 0.6;
/** Before a shot the hands are at least this far under the shoulders, in metres. On a pull-up bar they never are. */
const LOW = -0.1;

const known = (v: number) => (Number.isFinite(v) ? v : null);
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const later = (a: { t: number }, b: { t: number }) => a.t - b.t;
const visible = (f: Picture, ...ids: number[]) => !f.hidden?.some((i) => ids.includes(i));
const feetInView = (f: Picture) => feetSeen(f) && visible(f, J.leftAnkle, J.rightAnkle);
const fullLegs = (f: Picture) => feetInView(f) && visible(f, J.leftKnee, J.rightKnee, J.leftHip, J.rightHip);

/** Check the original pictures, never the repeated frames used to flush a finder. */
function covered(frames: PoseFrame[], from: number, to: number, check: (f: Picture) => boolean) {
  let last = from, count = 0;
  for (const f of frames) {
    if (f.t < from) continue;
    if (f.t > to) break;
    if (!check(f) || f.t - last > 150) return false;
    last = f.t;
    count++;
  }
  return count > 0 && to - last <= 150;
}

/** Every moment a number changes fastest, from `least` a second. */
function peaks(p: Path, film: Film, least: number) {
  const out: { t: number; speed: number }[] = [], step = 10;
  let a = 0, b = 0;
  for (let t = film.from; t <= film.to + step; t += step) {
    const v = p.speed(t), c = Number.isFinite(v) ? v : 0;
    if (b >= least && b >= a && b > c) out.push({ t: t - step, speed: b });
    a = b; b = c;
  }
  return out;
}
/** When the camera sees this part of the film from the front or the back. */
const fromFront = (f: PoseFrame[]) => viewOf(f).turned > FROM_FRONT;

// Jump shot

interface Push { side: Side; t: number; speed: number; bend: number; straight: number; high: number }

export function findShots(frames: PoseFrame[]): Attempt[] {
  if (frames.length < 8) return [];
  const film = new Film(frames), apart = film.path((f) => visible(f, J.leftWrist, J.rightWrist) ? Math.hypot(...minus(place(f, J.leftWrist), place(f, J.rightWrist))) : null, 45), back = film.path(lean, 45), tall = stature(frames.filter(fullLegs));
  /** Hips over the feet, or on the seat of a wheelchair. Not on the floor. */
  const seat = film.path((f) => fullLegs(f) ? hips(f)[1] - Math.min(place(f, J.leftAnkle)[1], place(f, J.rightAnkle)[1]) : null, 45);
  const arm = { left: arms(film, 'left'), right: arms(film, 'right') };
  const pushes: Push[] = [];
  for (const side of SIDES) for (const p of peaks(arm[side].elbow, film, PUSH)) {
    const { elbow, up, hand } = arm[side], from = elbow.lowest(p.t - 600, p.t), to = elbow.highest(p.t, p.t + 350);
    // The arm really straightens, the hand ends up high, and it came from low: a pull-up or arms held up do not.
    if (!(to.y - from.y > 35 && to.y > 125)) continue;
    if (!(up.highest(p.t, p.t + 250).y > 0.12) || !(up.lowest(p.t - 1500, p.t).y < LOW)) continue;
    // An arm that comes down after the finish opens too, and so do the arms of someone who sinks on a pull-up bar.
    if (!(up.at(p.t + 80) - up.at(p.t - 120) > 0.06 && hand.at(p.t + 80) - hand.at(p.t - 120) > 0.08)) continue;
    if (!(back.at(p.t) < 45) || seat.at(p.t) <= tall * 0.15 || !(apart.lowest(from.t - 60, Math.max(from.t + 60, p.t - 40)).y < TWO_HANDS)) continue;
    pushes.push({ side, ...p, bend: to.y - from.y, straight: to.y, high: up.at(p.t + 250) || 0 });
  }
  // Both arms push, and the quickest one leads. A second ball needs at least a second.
  const groups: Push[][] = [];
  for (const p of pushes.sort(later)) { const g = groups.at(-1); if (g && p.t - g[0].t < 1000) g.push(p); else groups.push([p]); }

  const knee = film.path((f) => { const k = SIDES.map((s) => seenAngle(f, 'knee', s)).filter((v) => v !== null); return k.length ? mean(k) : null; }), feet = film.path((f) => (feetInView(f) ? f.footHeight : null), 24);
  return groups.flatMap((group, i): Attempt[] => {
    const push = shootingArm(group), { side } = push, { elbow, up, rise } = arm[side];
    const before = groups[i - 1]?.[0].t ?? -Infinity, next = groups[i + 1]?.[0].t ?? Infinity;
    const final = elbow.highest(push.t, push.t + 350).y;
    // The set point: the arm is up and bent the most. It can stay there for a moment before it goes.
    const lifted = up.first(Math.max(push.t - 700, before + 300), push.t, (v) => v > -0.12) ?? push.t - 300, most = elbow.lowest(lifted, push.t);
    let set = most.t, go = most.t;
    while (set > lifted && elbow.at(set - 8) < most.y + 2) set -= 8;
    while (go < push.t && elbow.at(go + 8) < most.y + 2) go += 8;
    // The ball leaves the fingers when the elbow has done four fifths of its way. In Mario's two rebuilt shots that is right to 10 ms.
    const release = elbow.first(go, push.t + 350, (v) => v > most.y + 0.8 * (final - most.y)) ?? push.t;
    const dip = knee.lowest(Math.max(release - 900, before + 250), release - 40);

    const stand = middle(frames.filter((f) => f.t > release - 1200 && f.t < release - 350 && feetInView(f)).map((f) => f.footHeight));
    const top = feet.highest(release - 250, release + 450);
    const air = covered(frames, release - 250, Math.min(film.to, release + 450), feetInView) ? top.y - stand : NaN;
    const land = air > 0.04 ? feet.first(top.t, Math.min(top.t + 700, film.to), (v) => v < stand + 0.02) : null;

    // The finish ends when the hand comes down or the elbow folds, and stays that way for a moment.
    const drop = Math.min(up.first(release, film.to, (v) => !(v > 0.1), 90) ?? Infinity, elbow.first(release + 120, film.to, (v) => !(v > 125), 90) ?? Infinity, next - 300);
    const held = (Math.min(drop, film.to) - release) / 1000, unseen = fromFront(film.cut(Number.isFinite(dip.t) ? dip.t - 200 : release - 400, release + 150));
    const dipSeen = Number.isFinite(dip.t) && dip.t > film.from + 60;
    const moments = [{ label: 'Set', t: set }, { label: 'Release', t: release }];
    if (dipSeen) moments.push({ label: 'Dip', t: dip.t });
    if (land !== null) moments.push({ label: 'Landing', t: land });
    return [{
      skill: 'shot', side, moments: moments.sort(later),
      frames: film.cut(Math.max((dipSeen ? dip.t : release) - 600, before + 400), Math.min((land ?? release) + 700, next - 500, film.to)),
      values: {
        kneeBend: unseen || !dipSeen ? null : known(dip.y), setElbow: unseen ? null : known(most.y), releaseElbow: known(final),
        armUp: unseen ? null : known(rise.at(release)), lean: unseen ? null : known(back.at(release)),
        // Still up when the film ends: then this is the least it was held, and too short a film says nothing.
        follow: drop <= film.to || held >= 0.5 ? known(held) : null,
        release: dipSeen ? known((release - dip.t) / 1000) : null,
        jump: !(film.to >= top.t + 60) || !Number.isFinite(air) ? null : Math.max(0, Math.round(air * 100)),
      },
    }];
  });
}

const arms = (film: Film, side: Side) => {
  const s = sideJoints(side);
  return {
    elbow: film.angle('elbow', side), up: film.path((f) => visible(f, s.shoulder, s.wrist) ? raised(f, side) : null, 40),
    /** Height of the hand above the floor. */
    hand: film.path((f) => visible(f, s.wrist) ? f.joints[s.wrist * 3 + 1] : null, 40),
    /** The arm from shoulder to wrist, in degrees above level. */
    rise: film.path((f) => { if (!visible(f, s.shoulder, s.wrist)) return null; const v = minus(place(f, s.wrist), place(f, s.shoulder)), l = Math.hypot(...v); return l > 0.05 ? Math.asin(v[1] / l) * (180 / Math.PI) : null; }),
  };
};
/** The guide hand opens too, but less far, and it does not follow the ball. */
function shootingArm(group: Push[]): Push {
  const best = (side: Side) => group.filter((p) => p.side === side).sort((a, b) => b.bend - a.bend)[0], l = best('left'), r = best('right');
  if (!l || !r) return l ?? r;
  const worth = (p: Push) => p.bend + (p.straight - 150) + p.high * 60;
  return worth(l) > worth(r) ? l : r;
}

// Throw

/** Metres a second, past the body. A gentle throw of a child is about 4. */
const HAND_SPEED = 3.2;

export function findThrows(frames: PoseFrame[]): Attempt[] {
  if (frames.length < 8) return [];
  const film = new Film(frames), tall = stature(frames.filter(fullLegs)), back = film.path(lean, 45);
  const face = [0, 2].map((k) => film.path((f) => place(f, J.nose)[k] - half(place(f, J.leftEar), place(f, J.rightEar))[k], 60)), found: (Attempt & { speed: number; at: number })[] = [];
  for (const side of SIDES) {
    const s = sideJoints(side), reach = [0, 1, 2].map((k) => film.path((f) => visible(f, s.wrist, J.leftHip, J.rightHip) ? place(f, s.wrist)[k] - hips(f)[k] : null, 26));
    const { elbow, up } = arms(film, side), shoulder = film.angle('shoulder', side);
    const fast = (t: number) => { const v = reach.map((p) => p.speed(t)); return { v, all: Math.hypot(...v) }; };
    let last = -Infinity;
    for (let t = film.from + 100; t < film.to - 40; t += 10) {
      const now = fast(t);
      if (!(now.all > HAND_SPEED) || t < last + 700) continue;
      // The fastest moment of this swing.
      let at = t;
      for (let x = t; x < Math.min(t + 350, film.to); x += 10) if (fast(x).all > fast(at).all) at = x;
      if (!covered(frames, at - 65, at + 65, f => visible(f, s.wrist, s.elbow, s.shoulder, J.leftHip, J.rightHip))) continue;
      const { v, all } = fast(at), flat = Math.hypot(v[0], v[2]);
      if (!(flat > 0.55 * all) || !(up.at(at) > -0.2) || !(back.at(at) < 60)) continue;
      // Taking the arm back is quick too, but people look where they throw.
      if (!(face[0].at(at) * v[0] + face[1].at(at) * v[2] > 0)) continue;
      const ahead = (x: number) => { const w = (k: number) => reach[k].at(x); return (w(0) * v[0] + w(2) * v[2]) / flat; };
      let cock = at;
      for (let x = Math.max(film.from, at - 700); x < at; x += 10) if (ahead(x) < ahead(cock)) cock = x;
      // The hand was behind, near the head, comes through and ends low and in front. A shot goes up, a wave comes straight back.
      const bent = elbow.lowest(cock - 100, at), long = elbow.highest(at - 60, at + 140).y;
      if (!(back.at(cock) < 50) || !(ahead(cock) < 0.02 && ahead(at) - ahead(cock) > 0.3) || !(up.highest(cock, at).y > -0.05) || !(long - bent.y > 20)) continue;
      const low = up.first(at, Math.min(at + 700, film.to), (y) => y < -0.1);
      // Getting down on the floor also throws the hands forward.
      if (low === null || !(back.highest(at, low + 200).y < 72)) continue;
      last = at;
      const around = frames.filter((f) => f.t > cock - 300 && f.t < at + 150);
      const stride = (f: PoseFrame) => { const d = minus(place(f, J.leftAnkle), place(f, J.rightAnkle)); return Math.hypot(d[0], d[2]); };
      const step = around.length && around.every(feetInView) ? Math.max(...around.map(stride)) : NaN;
      const stepAt = around.find((f) => stride(f) > step * 0.95)?.t;
      // A thrower turns sideways, so the chest says nothing here. What counts is that the throw goes across the picture.
      const unseen = Math.abs(v[2]) > Math.abs(v[0]) * 1.73, level: number[] = [];
      for (let x = cock; x <= at; x += 10) level.push(shoulder.at(x));
      found.push({
        skill: 'throw', side, speed: all, at, frames: film.cut(cock - 700, low + 500),
        moments: [{ label: 'Arm back', t: cock }, ...(stepAt === undefined ? [] : [{ label: 'Step', t: stepAt }]), { label: 'Release', t: at }, { label: 'Finish', t: low }].sort(later),
        values: { elbowHigh: known(middle(level)), cockElbow: unseen ? null : known(bent.y), stride: unseen || !tall ? null : known(step / tall), reach: known(long), handSpeed: known(all) },
      });
    }
  }
  // One throw is one arm: the other one swings too, more slowly.
  found.sort((a, b) => a.at - b.at);
  const kept = found.filter((a) => !found.some((b) => b !== a && Math.abs(a.at - b.at) < 700 && (b.speed > a.speed || (b.speed === a.speed && b.at < a.at))));
  return kept.map(({ skill, side, frames: f, moments, values }) => ({ skill, side, frames: f, moments, values }));
}

// Jumps

// Jump distance uses both take-off toes and landing heels. A guessed toe
// can sit on the floor even after the real one has left the frame.
function jumpFeet(f: Picture) {
  return feetInView(f) && visible(f, J.leftFoot, J.rightFoot, J.leftHeel, J.rightHeel);
}

export function findJumps(frames: PoseFrame[], kind: 'broadjump' | 'highjump', { height = null, air = [], place: worn }: Extra = {}): Attempt[] {
  if (frames.length < 8) return [];
  const watcher = new JumpWatcher({ exercise: kind, bodyHeightCm: height, place: worn === 'ears' ? 'ears' : undefined }), out: Attempt[] = [], end = frames[frames.length - 1].t;
  watcher.begin(frames[0].t - 1);
  for (const s of air) if (s.t < end) watcher.air(s);
  for (const f of [...frames, ...still(frames, 1500)]) {
    const clip = watcher.push(f);
    if (!clip) continue;
    const { rep, takeoff, top, land } = clip, { side } = viewOf(clip.frames.length ? clip.frames : frames);
    const before = covered(frames, takeoff - 100, takeoff + 90, jumpFeet);
    // A watcher can still return a useful dip and take-off when the landing
    // was outside the picture. Still frames appended below cannot fill it in.
    const after = !('cut' in clip && clip.cut) && end >= land && covered(frames, land - 90, land + 100, jumpFeet);
    const up = before && after ? rep.heightCm ?? null : null;
    const far = kind === 'broadjump' && height != null && before && after
      && covered(frames, takeoff - 700, takeoff - 100, jumpFeet)
      && covered(frames, land + 70, land + 420, jumpFeet) ? rep.distanceCm ?? null : null;
    const dip = covered(frames, rep.bottom - 160, Math.min(rep.bottom + 160, takeoff - 40), fullLegs);
    const swing = covered(frames, Math.max(frames[0].t, rep.start - 150), takeoff - 40, f => {
      const j = sideJoints(side);
      return visible(f, j.hip, j.shoulder, j.elbow, j.wrist);
    });
    const moments = [{ label: 'Dip', t: rep.bottom }];
    if (before) moments.push({ label: 'Take-off', t: takeoff });
    if (before && after) moments.push({ label: 'Top', t: top });
    if (after) moments.push({ label: 'Landing', t: land });
    out.push({
      skill: kind, side, frames: clip.frames.filter((x) => x.t <= end),
      moments,
      values: {
        dip: dip ? rep.lowAngle : null, arms: swing ? rep.armSwing ?? null : null,
        legs: covered(frames, takeoff - 100, takeoff + 90, fullLegs) ? rep.extendAngle ?? null : null,
        height: up, heightError: up === null ? null : clip.heightError,
        distance: far, distanceErrorCm: far === null ? null : clip.distanceErrorCm ?? null,
        // The knees go on sinking after the feet touch down. A film that ends there did not show it.
        landing: after && end > land + 350 && covered(frames, land, Math.min(end, land + 650), fullLegs) ? rep.landAngle ?? null : null,
      },
    });
  }
  return out.filter((a) => a.frames.length > 5);
}
/** The last picture once more, for as long as the finders want to look past the end of a film. A minus holds the first one before it. */
function still(frames: PoseFrame[], ms: number): PoseFrame[] {
  const from = ms < 0 ? frames[0] : frames[frames.length - 1], out: PoseFrame[] = [];
  for (let t = 33; t <= Math.abs(ms); t += 33) out.push({ ...from, t: from.t + (ms < 0 ? ms - 33 + t : t) });
  return out;
}

// Everything the counter counts

/** A hold shorter than this is getting into place. */
const SHORTEST_HOLD = 3000;

// Preserve the original pose for replay. Mask only the counter's input:
// otherwise a knee or elbow guessed beyond a cropped frame can earn points.
function observed(f: Picture, move: Move): Picture {
  if (!f.hidden?.length) return f;
  const joints = f.joints.slice();
  for (const side of SIDES) {
    const j = sideJoints(side);
    if (seenAngle(f, move.joint, side) === null) {
      // Invalidate the measured limb without breaking posture on the other side.
      const limb = move.joint === 'knee' || move.joint === 'hip' ? j.knee : j.elbow;
      joints[limb * 3] = NaN;
    }
    if (move.straight && (f.hidden.includes(j.ankle) || f.hidden.includes(j.hip) || f.hidden.includes(j.shoulder))) joints[j.ankle * 3] = NaN;
  }
  return { ...f, joints };
}

/** Feed the same movement counter for both live coaching and film review.
 * Only flush at the real end of a film: a pause mid-rep is not a return. */
export function repReader(move: Move, skill: string) {
  const counter = skill === 'pushup' ? new PushupCounter(move) : new MoveCounter(move, countsAttempts(skill));
  const frames: PoseFrame[] = [];
  const read = (f: Picture): Attempt | null => {
    const r = counter.push(observed(f, move)), end = frames.at(-1)!.t;
    if (!r || r.bottom > end || frames.length < 8) return null;
    const part = frames.filter(x => x.t >= r.start - 150 && x.t <= r.end + 150);
    if (part.length < 2) return null;
    const near = mean(part.map((x) => nearness(x, 'left') - nearness(x, 'right')));
    const unseen = move.view === 'side' && fromFront(part);
    const far = move.kind === 'cycle' ? 'Knee up' : move.first === 'down' ? 'Lowest' : 'Top';
    return {
      skill, side: (counter instanceof MoveCounter && counter.side) || (near >= 0 ? 'left' : 'right'), frames: part,
      ...(skill === 'pushup' ? { flaw: r.flaw } : {}),
      ...('front' in r ? { frontDepth: (r as import('../moves/front-pushup').FrontRep).front.depth } : {}),
      moments: [{ label: 'Start', t: Math.max(r.start, frames[0].t) }, { label: far, t: r.bottom }, { label: 'End', t: Math.min(r.end, end) }],
      values: { range: unseen && move.joint !== 'elbow' ? null : r.lowAngle, line: unseen ? null : r.lineOff, tempo: r.downMs === null ? null : r.downMs / 1000 },
    };
  };
  return {
    push(frame: PoseFrame) {
      if (!Number.isFinite(frame.t) || frame.t <= (frames.at(-1)?.t ?? -Infinity)) return null;
      frames.push(frame);
      if (frames.length === 1) for (const f of still(frames, -900)) read(f);
      return read(frame);
    },
    finish() {
      if (!frames.length) return [];
      return still(frames, 1300).map(read).filter((a): a is Attempt => a !== null);
    },
  };
}

export function findReps(frames: PoseFrame[], move: Move, skill: string): Attempt[] {
  if (frames.length < 8) return [];
  if (move.kind === 'hold') return findHolds(frames, move, skill);
  const reader = repReader(move, skill), reps: Attempt[] = [];
  for (const f of frames) {
    const rep = reader.push(f);
    if (rep) reps.push(rep);
  }
  reps.push(...reader.finish());
  // An unusually fast, shallow first or last rep still needs its cue.
  return countsAttempts(skill) ? reps : withoutSetup(reps);
}

/** Getting into place can look like a repetition: picking up a weight, lying down. It is the first or last one and unlike all others. */
function withoutSetup(reps: Attempt[]): Attempt[] {
  if (reps.length < 4) return reps;
  const long = (a: Attempt) => a.moments[2].t - a.moments[0].t, odd = (a: Attempt, rest: Attempt[]) => {
    const l = middle(rest.map(long)), r = middle(rest.map((x) => x.values.range ?? NaN).filter(Number.isFinite)), gap = Math.abs((a.values.range ?? r) - r);
    return (long(a) > l * 1.7 || long(a) < l / 1.7) && gap > 14;
  };
  const kept = [...reps];
  if (odd(kept[0], kept.slice(1))) kept.shift();
  if (kept.length > 2 && odd(kept[kept.length - 1], kept.slice(0, -1))) kept.pop();
  return kept;
}

function findHolds(frames: PoseFrame[], move: Move, skill: string): Attempt[] {
  const counter = new MoveCounter(move), film = new Film(frames), end = frames[frames.length - 1].t, spans: { from: number; to: number }[] = [];
  for (const f of [...frames, ...still(frames, 150)]) {
    counter.push(observed(f, move));
    if (!counter.held) continue;
    const to = Math.min(f.t, end), from = f.t - counter.held, last = spans.at(-1);
    if (last && from <= last.to + 60) last.to = to; else spans.push({ from, to });
  }
  return spans.filter((s) => s.to - s.from >= SHORTEST_HOLD).map(({ from, to }): Attempt => {
    const part = film.cut(from, to), near = mean(part.map((f) => nearness(f, 'left') - nearness(f, 'right'))), side: Side = near >= 0 ? 'left' : 'right', unseen = move.view === 'side' && fromFront(part);
    const seen = (read: (f: PoseFrame) => number | null) => part.map(read).filter((v) => v !== null).sort((a, b) => a - b), lines = seen((f) => lineOff(observed(f, move), side));
    return {
      skill, side, frames: part, moments: [{ label: 'Start', t: part[0].t }, { label: 'End', t: part[part.length - 1].t }],
      values: { range: unseen ? null : known(middle(seen((f) => seenAngle(f, move.joint, side)))), line: unseen || !move.straight || !lines.length ? null : lines[Math.floor(lines.length * 0.9)], held: (to - from) / 1000 },
    };
  });
}
