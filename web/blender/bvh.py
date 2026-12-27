"""Reads motion capture files from the CMU database (BVH) and works out where every joint is."""
import numpy as np

METRES = 0.056444  # One CMU unit.


def turn(axis, degrees):
    a = np.radians(degrees)
    c, s, o, i = np.cos(a), np.sin(a), np.zeros_like(a), np.ones_like(a)
    rows = {'X': (i, o, o, o, c, -s, o, s, c), 'Y': (c, o, s, o, i, o, -s, o, c), 'Z': (c, -s, o, s, c, o, o, o, i)}[axis]
    return np.stack(rows, -1).reshape(*a.shape, 3, 3)


def read(path):
    """Returns names, parents, offsets, the turn of each joint in the world and its place, for every frame."""
    head, motion = open(path).read().split('MOTION')
    names, parents, offsets, channels, stack = [], [], [], [], []
    for line in head.splitlines():
        w = line.split()
        if not w:
            continue
        if w[0] in ('ROOT', 'JOINT', 'End'):
            names.append(w[1] if w[0] != 'End' else names[stack[-1]] + '.end')
            parents.append(stack[-1] if stack else -1)
            channels.append([])
            offsets.append([0, 0, 0])
        elif w[0] == '{':
            stack.append(len(names) - 1)
        elif w[0] == '}':
            stack.pop()
        elif w[0] == 'OFFSET':
            offsets[stack[-1]] = [float(v) for v in w[1:4]]
        elif w[0] == 'CHANNELS':
            channels[stack[-1]] = w[2:]
    lines = motion.strip().splitlines()
    step = float(lines[1].split()[2])
    data = np.array([[float(v) for v in l.split()] for l in lines[3:]])  # The first frame is a reference pose.
    offsets = np.array(offsets) * METRES
    turns, places, k = [], [], 0
    for j, parent in enumerate(parents):
        r = np.tile(np.eye(3), (len(data), 1, 1))
        move = np.tile(offsets[j], (len(data), 1))
        for name in channels[j]:
            v = data[:, k]
            k += 1
            if name.endswith('position'):
                move[:, 'XYZ'.index(name[0])] = v * METRES
            else:
                r = r @ turn(name[0], v)
        turns.append(r if parent < 0 else turns[parent] @ r)
        places.append(move if parent < 0 else places[parent] + np.einsum('nij,j->ni', turns[parent], offsets[j]))
    return names, parents, offsets, np.stack(turns, 1), np.stack(places, 1), step
