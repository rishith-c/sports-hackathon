"""Reads motion capture of real people and writes down what each motion is: how every bone turns, where the hips go,
when a foot stands still on the floor, and when nothing touches the floor. rehearse.mjs then works it out for each of our people.

The recordings come from the CMU Graphics Lab Motion Capture Database, mocap.cs.cmu.edu, which is free for any use.

    python blender/make_moves.py <folder with .bvh files> <work folder>
"""
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.dont_write_bytecode = True
import bvh  # noqa: E402
from moves import BONES, MOVES  # noqa: E402

FPS = 60


def smooth(x, frames):
    """A weighted average over a few frames. It takes the shake of the cameras out."""
    k = np.hanning(frames + 2)[1:-1]
    k /= k.sum()
    flat = np.pad(x.reshape(len(x), -1), ((frames // 2, frames // 2), (0, 0)), mode='edge')
    return np.stack([np.convolve(c, k, 'valid') for c in flat.T], 1).reshape(x.shape)


def quaternions(m):
    """Rotation matrices to x, y, z, w, without jumps between neighbours."""
    w = np.sqrt(np.maximum(0, 1 + m[:, 0, 0] + m[:, 1, 1] + m[:, 2, 2])) / 2
    x = np.sqrt(np.maximum(0, 1 + m[:, 0, 0] - m[:, 1, 1] - m[:, 2, 2])) / 2
    y = np.sqrt(np.maximum(0, 1 - m[:, 0, 0] + m[:, 1, 1] - m[:, 2, 2])) / 2
    z = np.sqrt(np.maximum(0, 1 - m[:, 0, 0] - m[:, 1, 1] + m[:, 2, 2])) / 2
    big = np.argmax(np.stack([x, y, z, w], 1), 1)
    a, b, c = m[:, 2, 1] - m[:, 1, 2], m[:, 0, 2] - m[:, 2, 0], m[:, 1, 0] - m[:, 0, 1]
    d, e, f = m[:, 0, 1] + m[:, 1, 0], m[:, 0, 2] + m[:, 2, 0], m[:, 1, 2] + m[:, 2, 1]
    # Start from the largest part, so nothing is divided by a value near zero.
    rows = [(x, d / (4 * x + 1e-12), e / (4 * x + 1e-12), a / (4 * x + 1e-12)), (d / (4 * y + 1e-12), y, f / (4 * y + 1e-12), b / (4 * y + 1e-12)),
            (e / (4 * z + 1e-12), f / (4 * z + 1e-12), z, c / (4 * z + 1e-12)), (a / (4 * w + 1e-12), b / (4 * w + 1e-12), c / (4 * w + 1e-12), w)]
    q = np.array([np.stack(r, 1) for r in rows])[big, np.arange(len(m))]
    q /= np.linalg.norm(q, axis=1, keepdims=True)
    return q * np.cumprod(np.concatenate([[1], np.where((q[1:] * q[:-1]).sum(1) < 0, -1, 1)]))[:, None]


def flights(places, j, step):
    """When the body falls freely. That shows in how its balance point speeds up, not in how high the feet are.
    The shares of the weight are from Winter, Biomechanics and Motor Control of Human Movement."""
    mid = lambda a, b, u=0.5: places[:, j[a]] * (1 - u) + places[:, j[b]] * u
    com = 0.497 * mid('Hips', 'Neck1') + 0.081 * places[:, j['Head']]
    for s in ('Left', 'Right'):
        com = com + 0.028 * mid(s + 'Arm', s + 'ForeArm', 0.436) + 0.022 * mid(s + 'ForeArm', s + 'Hand', 0.6) + 0.1 * mid(s + 'UpLeg', s + 'Leg', 0.433) \
            + 0.0465 * mid(s + 'Leg', s + 'Foot', 0.433) + 0.0145 * mid(s + 'Foot', s + 'ToeBase')
    up = np.gradient(np.gradient(smooth(com[:, 1:2], round(0.08 / step) | 1)[:, 0], step), step)
    air, a = np.zeros(len(places), bool), None
    for i, f in enumerate(np.append(up < -5.0, False)):
        if f and a is None:
            a = i
        if not f and a is not None:
            if (i - a) * step > 0.09 and up[a:i].min() < -8:
                air[a:i] = True
            a = None
    return air


def standing(places, j, side, step, first, last):
    """When the ball of a foot rests on the floor: low, hardly moving, and not dragged away, like the back foot in a bat swing."""
    p = smooth(places[:, j[side + 'ToeBase']], round(0.05 / step) | 1)
    speed = np.linalg.norm(np.gradient(p, step, axis=0), axis=1)
    on = (p[:, 1] < np.percentile(p[:, 1], 5) + 0.05) & (speed < 0.3)
    on[:first] = on[last + 1:] = False  # Only this part counts, or someone who stands for a minute has moved a little by the end.
    edges = np.flatnonzero(np.diff(np.concatenate([[0], on, [0]])))
    out = np.zeros(len(p), bool)
    for a, b in edges.reshape(-1, 2):
        flat = p[a:b][:, [0, 2]]
        if (b - a) * step > 0.1 and np.linalg.norm(flat - np.median(flat, 0), axis=1).max() < 0.03:
            out[a:b] = True
    return out


def flat_feet(turns, places, j, side, step):
    """How this recording holds a foot that stands flat, so that ours can be flat at the same moment. The markers on shoes sit a little differently
    for every person, and the toes can be up to 40 degrees off. Returns a turn for the foot and one for the toes."""
    ball, ankle = places[:, j[side + 'ToeBase']], places[:, j[side + 'Foot'], 1]
    speed = np.linalg.norm(np.gradient(smooth(ball, round(0.05 / step) | 1), step, axis=0), axis=1)
    rest = (speed < 0.15) & (ball[:, 1] < np.percentile(ball[:, 1], 5) + 0.04)
    flat = rest & (ankle - ball[:, 1] < np.percentile((ankle - ball[:, 1])[rest], 30) + 0.01)
    out = []
    if flat.sum() * step < 0.3:
        return flat.sum() * step, [np.eye(3)] * 2
    for bone in ('Foot', 'ToeBase'):
        m = turns[flat, j[side + bone]]
        ahead = np.arctan2(m[:, 0, 2], m[:, 2, 2])
        u, _, v = np.linalg.svd((bvh.turn('Y', -np.degrees(ahead)) @ m).mean(0))
        level = (u @ v).T
        # Markers are never this far off, so then the foot was not flat after all.
        out.append(level if np.trace(level) > 1 + 2 * np.cos(np.radians(25 if bone == 'Foot' else 50)) else np.eye(3))
    return flat.sum() * step, out


def main():
    source, out = sys.argv[1], sys.argv[2]
    data, moves, rest, at = [], [], None, 0
    for name, (label, file, start, end, cycle) in MOVES.items():
        names, _, offsets, turns, places, step = bvh.read(os.path.join(source, file + '.bvh'))
        j = {n: i for i, n in enumerate(names)}
        legs = np.linalg.norm(offsets[j['LeftLeg']]) + np.linalg.norm(offsets[j['LeftFoot']])
        i0, i1 = int(start / step), min(len(places) - 1, int(end / step))
        if cycle:
            # The end of a cycle is the later frame whose pose is closest to the first one.
            local = places - places[:, :1]
            gaps = [(np.linalg.norm(local[i] - local[i0], axis=1).mean() + np.linalg.norm(local[i + 1] - local[i] - local[i0 + 1] + local[i0], axis=1).mean() * 8, i)
                    for i in range(i0 + int(0.5 / step), i1 - 1)]
            i1 = min(gaps)[1]
        count = max(2, round((i1 - i0) * step * FPS)) + 1
        when = np.linspace(i0, i1, count)
        few = max(3, round(0.03 / step) | 1)
        # Only this part of the recording is needed, with a little room on both sides for the averages.
        room = slice(max(0, i0 - 20), min(len(places), i1 + 21))
        at_time = lambda v: np.stack([np.interp(when - room.start, np.arange(len(v)), v[:, k]) for k in range(v.shape[1])], 1)
        feet = {}
        for side in ('Left', 'Right'):
            seconds, (foot, toes) = flat_feet(turns, places, j, side, step)
            feet |= {side + 'Foot': foot, side + 'ToeBase': toes}
            tilt = [np.degrees(np.arcsin(-m[2, 1])) for m in (foot, toes)]
            print(f'    {side:5} foot flat for {seconds:5.1f} s, off by {tilt[0]:4.0f} and toes {tilt[1]:4.0f} degrees', end='')
        print()
        flags = [flights(places, j, step), standing(places, j, 'Left', step, i0, i1), standing(places, j, 'Right', step, i0, i1)]
        hips = at_time(smooth(places[room, 0], few))
        # Face the viewer at the start. A cycle faces the way it travels.
        across = places[i0, j['LeftUpLeg']] - places[i0, j['RightUpLeg']]
        ahead = hips[-1] - hips[0] if cycle else np.cross(across, [0, 1, 0])
        face = bvh.turn('Y', np.array(-np.degrees(np.arctan2(ahead[0], ahead[2]))))
        hips = (hips - [hips[0, 0], 0, hips[0, 2]]) @ face.T
        columns = [hips / legs] + [f[np.round(when).astype(int)][:, None] for f in flags]
        for copied, _ in BONES.values():
            q = at_time(smooth(quaternions(face @ turns[room, j[copied]] @ feet.get(copied, np.eye(3))), few))
            columns.append(q / np.linalg.norm(q, axis=1, keepdims=True))
        moves.append(dict(id=name, name=label, frames=count, at=at, cycle=cycle, source=file))
        data.append(np.concatenate(columns, 1).astype(np.float32))
        at += count
        if rest is None:
            rest = {b: [round(float(v), 4) for v in offsets[j[p]] / (np.linalg.norm(offsets[j[p]]) + 1e-9)] for b, (_, p) in BONES.items() if p and not b.endswith(('Hand', 'ToeBase'))}
        f = data[-1]
        print(f'{label:20} {(count - 1) / FPS:4.1f} s   in the air {f[:, 3].sum() / FPS:.2f} s   standing {f[:, 4].mean():4.0%} {f[:, 5].mean():4.0%}   goes {np.abs(hips[:, [0, 2]]).max():.2f} m', flush=True)
    os.makedirs(out, exist_ok=True)
    np.concatenate(data).tofile(os.path.join(out, 'recorded.bin'))
    with open(os.path.join(out, 'recorded.json'), 'w', encoding='utf-8', newline='\n') as f:
        json.dump(dict(fps=FPS, bones=list(BONES), points=rest, moves=moves), f, indent=1)
    print(len(MOVES), 'motions,', at, 'frames')


main()
