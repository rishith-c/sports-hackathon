"""Makes the running shoes and socks. A shoe is firm: the back half belongs to the foot, the front half to the toes, and it only bends
at the ball of the foot. The shape is a closed outline of the sole that is drawn up to an opening around the ankle."""
import math

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

import paint

AROUND = 72                    # Points around the shoe. 0 is the heel, half way is the toe. Point i and point AROUND - i lie across from each other.
SOLE = 0.026                   # From the bottom of the foot to the floor.
# How wide a sole is from heel to toe, as a share of the width at the ball: outer and inner side of the foot.
ALONG = [0, 0.012, 0.05, 0.12, 0.25, 0.40, 0.55, 0.68, 0.80, 0.90, 0.955, 0.988, 1]
OUTER = [0, 0.15, 0.26, 0.325, 0.35, 0.39, 0.46, 0.50, 0.475, 0.385, 0.285, 0.155, 0]
INNER = [0, 0.15, 0.26, 0.32, 0.32, 0.305, 0.385, 0.475, 0.505, 0.455, 0.355, 0.195, 0]
# Where on the opening each part of the sole edge ends up: degrees away from the front.
OPENING = [180, 172, 160, 132, 92, 60, 44, 32, 21, 12, 7, 3, 0]
# Rows of the picture: tread, side of the sole, upper, laces, lining and sock.
TREAD, SIDE, UPPER, LACE, LINING, SOCK = (0.0, 0.08), (0.08, 0.25), (0.25, 0.70), (0.705, 0.715), (0.72, 0.745), (0.75, 1.0)


def curve(x, xs, ys):
    """A smooth line through the points, without going past them."""
    xs, ys = np.array(xs, float), np.array(ys, float)
    d = np.diff(ys) / np.diff(xs)
    m = np.concatenate([[d[0]], np.where(d[1:] * d[:-1] > 0, 2 * d[1:] * d[:-1] / (d[1:] + d[:-1] + 1e-12), 0), [d[-1]]])
    i = np.clip(np.searchsorted(xs, x, 'right') - 1, 0, len(xs) - 2)
    h = xs[i + 1] - xs[i]
    t = (x - xs[i]) / h
    return ys[i] * (1 + 2 * t) * (1 - t) ** 2 + h * m[i] * t * (1 - t) ** 2 + ys[i + 1] * t * t * (3 - 2 * t) + h * m[i + 1] * t * t * (t - 1)


def left_shoe(skin, at):
    """Points, faces, picture places and how much each point belongs to the toes and to the shin."""
    ankle, ball, knee = (np.array(at[b]) for b in ('LeftFoot', 'LeftToeBase', 'LeftLeg'))
    ahead = (ball - ankle) * [1, 1, 0]
    ahead /= np.linalg.norm(ahead)
    out, up = np.array([-ahead[1], ahead[0], 0]), np.array([0, 0, 1.0])  # The outer side of the left foot is at +x.
    out = out if out[0] > 0 else -out
    foot = np.array([v for v in skin[0] if v[0] > 0.02 and v[2] < 0.05]) - ankle * [1, 1, 0]
    far, wide = foot @ ahead, foot @ out
    near_ball = np.abs(far - (ball - ankle) @ ahead) < 0.02
    heel, toe = far.min() - 0.007, far.max() + 0.011
    ball_wide, middle = np.ptp(wide[near_ball]) + 0.010, (wide[near_ball].max() + wide[near_ball].min()) / 2
    heel_middle = np.median(wide[far < heel + 0.05])
    long = toe - heel
    tree = BVHTree.FromPolygons([Vector(v) for v in skin[0]], skin[1])

    half = AROUND // 2
    t = (1 - np.cos(np.linspace(0, np.pi, half + 1))) / 2  # More points at the heel and the toe, where it turns.
    t = 0.8 * t + 0.2 * np.linspace(0, 1, half + 1)
    along = np.concatenate([t, t[-2:0:-1]])
    side = np.array([1.0] * (half + 1) + [-1.0] * (half - 1))
    width = np.where(side > 0, curve(along, ALONG, OUTER), curve(along, ALONG, INNER)) * ball_wide * side
    line = heel_middle + (middle - heel_middle) * np.clip(along / 0.7, 0, 1.15)
    edge = lambda grow: ankle * [1, 1, 0] + (heel + along * long)[:, None] * ahead + line[:, None] * out + outward(grow)
    base = np.stack([along * long, width], 1)
    turn = np.roll(base, -1, 0) - np.roll(base, 1, 0)
    normal = np.stack([turn[:, 1], -turn[:, 0]], 1)
    normal /= np.linalg.norm(normal, axis=1, keepdims=True) + 1e-12
    if (normal * (base - base.mean(0))).sum() < 0:
        normal = -normal

    def outward(grow):
        return (width + normal[:, 1] * grow)[:, None] * out + (normal[:, 0] * grow)[:, None] * ahead
    lift = 0.016 * np.clip((along - 0.76) / 0.24, 0, 1) ** 2 + 0.007 * np.clip((0.07 - along) / 0.07, 0, 1) ** 2  # The toe and the heel curve up a little.
    top = curve(along, [0, 0.35, 0.7, 1], [0.013, 0.010, 0.003, 0.006])
    level = lambda z: np.asarray(z)[..., None] * up

    # The opening around the ankle: just outside the skin, low at the sides, higher at the back and at the tongue.
    a = np.radians(np.interp(along, ALONG, OPENING)) * side
    rise = curve(np.abs(np.degrees(a)), [0, 24, 45, 90, 140, 180], [0.103, 0.098, 0.082, 0.066, 0.074, 0.090])
    leg = unit(knee - ankle)

    def skin_at(angle, z, room, most=0.075):
        """The skin around the leg at this height, and a little further out."""
        way = math.cos(angle) * ahead + math.sin(angle) * out
        middle_of_leg = ankle + leg * (z - ankle[2]) / leg[2]
        hit, _, _, d = tree.ray_cast(Vector(middle_of_leg + way * 0.12), Vector(-way), 0.12)
        r = 0.12 - d if hit is not None else 0.04
        return middle_of_leg + way * (min(max(r, 0.022), most) + room)
    opening = np.array([skin_at(w, z, 0.0055) for w, z in zip(a, rise)])
    for _ in range(3):
        opening = 0.5 * opening + 0.25 * (np.roll(opening, 1, 0) + np.roll(opening, -1, 0))

    rows, places = [], []

    def ring(points, v):
        rows.append(points)
        places.append(v)
    s0, s1 = SIDE
    ring(edge(-0.004) + level(lift - SOLE), s0)
    ring(edge(0.0005) + level(lift - SOLE + 0.003), s0 + 0.12 * (s1 - s0))
    flare = 0.0035 * np.clip(1 - along * 2.2, 0, 1)
    for k in range(1, 5):
        u = k / 5
        ring(edge(0.0015 + flare * (1 - u) + 0.0022 * math.sin(math.pi * u)) + level((lift - SOLE + 0.003) * (1 - u) + (top - 0.002) * u), s0 + (0.12 + 0.75 * u) * (s1 - s0))
    ring(edge(0.0012) + level(top), s0 + 0.95 * (s1 - s0))
    ring(edge(-0.0022) + level(top + 0.0006), UPPER[0])
    # The upper, along a bent line from the sole to the opening. Over the toes it first goes up and then back.
    front = np.clip(np.cos(a), 0, 1) ** 1.5 * np.clip((along - 0.3) / 0.35, 0, 1)
    start = edge(-0.0022) + level(top + 0.0006)
    one = start + level(0.030 + 0.016 * np.clip(along * 1.5, 0, 1)) + outward(0.004) - outward(0)
    slope = ahead * 0.055 - up * 0.024
    two = opening + front[:, None] * slope * (0.4 + 0.6 * along)[:, None] + (1 - front)[:, None] * (level(np.full(len(a), -0.026)) + outward(0.003) - outward(0))
    steps = 15
    for k in range(1, steps + 1):
        u = k / steps
        ring(start * (1 - u) ** 3 + 3 * one * u * (1 - u) ** 2 + 3 * two * u * u * (1 - u) + opening * u ** 3, UPPER[0] + (UPPER[1] - UPPER[0]) * u)
    upper = (len(rows) - steps - 1, len(rows) - 1)
    # A padded edge that turns in.
    middle_of = opening.mean(0)
    into = middle_of - opening
    into[:, 2] = 0
    into /= np.linalg.norm(into, axis=1, keepdims=True)
    ring(opening + into * 0.0030 + up * 0.0022, LINING[0] + 0.004)
    ring(opening + into * 0.0058 - up * 0.0010, LINING[0] + 0.012)
    ring(opening + into * 0.0062 - up * 0.0160, LINING[1])

    points, uvs, faces = [], [], []
    n = AROUND

    def add(ring_points, v, seam=True):
        """One more point than there are around, because the picture starts again there."""
        first = len(points)
        for i in range(n + 1):
            points.append(ring_points[i % n])
            uvs.append((i / n, v))
        return first
    firsts = [add(r, v) for r, v in zip(rows, places)]
    for p, q in zip(firsts, firsts[1:]):
        faces += [(p + i, p + i + 1, q + i + 1, q + i) for i in range(n)]
    # The tread goes across from one side to the other.
    first = len(points)
    for i in range(half + 1):
        l, r = rows[0][i], rows[0][(n - i) % n]
        for k in range(5):
            points.append(l + (r - l) * k / 4)
            uvs.append((t[i], TREAD[0] + 0.004 + (TREAD[1] - TREAD[0] - 0.008) * k / 4))
    faces += [(first + i * 5 + k, first + i * 5 + k + 1, first + i * 5 + k + 6, first + i * 5 + k + 5) for i in range(half) for k in range(4)]
    shoe_points = len(points)

    # Laces: rounded bands that cross the front of the upper.
    grid = np.array(rows[upper[0]:upper[1] + 1])
    for k in range(6):
        row, reach = 0.54 + 0.078 * k, 6 - 0.3 * k
        line_points = []
        for s in np.linspace(-1, 1, 11):
            i, r = half + s * reach, (row + 0.012 * (1 - s * s) + (0.020 * s if k % 2 else -0.020 * s)) * steps
            i0, r0 = int(math.floor(i)), int(math.floor(r))
            fi, fr = i - i0, r - r0
            r1 = min(r0 + 1, steps)
            line_points.append((grid[r0, i0] * (1 - fi) + grid[r0, i0 + 1] * fi) * (1 - fr) + (grid[r1, i0] * (1 - fi) + grid[r1, i0 + 1] * fi) * fr)
        line_points = np.array(line_points)
        over = unit(np.cross(line_points[-1] - line_points[0], grid[min(steps, int(row * steps) + 1), half] - grid[int(row * steps) - 1, half]))
        over = over if over[2] > 0 else -over
        band = unit(np.cross(over, line_points[-1] - line_points[0]))
        first = len(points)
        for j, c in enumerate(line_points):
            high = 0.0030 * (1 - abs(j / 5 - 1) ** 6) - 0.0012
            for w in range(6):
                b = math.radians(60 * w)
                points.append(c + over * (high + 0.0016 * math.sin(b)) + band * 0.0034 * math.cos(b))
                uvs.append((0.1 + 0.8 * j / 10, LACE[0] + 0.002 + 0.006 * w / 5))
        faces += [(first + j * 6 + w, first + j * 6 + (w + 1) % 6, first + j * 6 + 6 + (w + 1) % 6, first + j * 6 + 6 + w) for j in range(10) for w in range(6)]
    lace_points = len(points)

    # The sock: from inside the shoe to half way up the calf, close to the skin, with a cuff.
    high = ankle[2] + 0.36 * (knee[2] - ankle[2])
    angles = np.linspace(0, 2 * np.pi, 41)[:-1]
    heights = np.concatenate([np.linspace(0.052, high, 15), [high + 0.0015, high - 0.004]])
    socks = []
    for k, z in enumerate(heights):
        room = 0.0042 + 0.0008 * (13 <= k <= 14) + (-0.0010 if k == 15 else -0.0045 if k == 16 else 0)
        socks.append([skin_at(w, min(z, high), room, 0.034 + 0.35 * max(0, z - 0.05)) + up * (z - min(z, high)) for w in angles])
    socks = np.array(socks)
    for _ in range(2):
        socks = 0.5 * socks + 0.25 * (np.roll(socks, 1, 1) + np.roll(socks, -1, 1))
    first = len(points)
    for k, r in enumerate(socks):
        for i in range(41):
            points.append(r[i % 40])
            uvs.append((i / 40, SOCK[0] + 0.005 + (SOCK[1] - SOCK[0] - 0.01) * min(1, k / 14)))
    faces += [(first + (k + 1) * 41 + i, first + (k + 1) * 41 + i + 1, first + k * 41 + i + 1, first + k * 41 + i) for k in range(len(socks) - 1) for i in range(40)]

    points = np.array(points)
    bend = (points - ball) @ ahead
    toes = paint.step(-0.010, 0.016, bend)
    shin = np.zeros(len(points))
    # The ankle turns inside the shoe, so a sock follows the foot below it and the shin above it.
    shin[lace_points:] = paint.step(ankle[2] - 0.004, ankle[2] + 0.050, points[lace_points:, 2])
    toes[lace_points:] = 0
    return points, faces, np.array(uvs), toes, shin, high


def unit(v):
    return v / (np.linalg.norm(v) + 1e-12)


def make(body, rig, name, bone, at):
    """Both shoes with their socks, as one object. Returns it and how high the socks reach."""
    group = body.vertex_groups['body'].index
    good = [group in [g.group for g in v.groups] for v in body.data.vertices]
    skin = ([tuple(v.co) for v in body.data.vertices], [tuple(f.vertices) for f in body.data.polygons if all(good[i] for i in f.vertices)])
    used = {i for f in skin[1] for i in f}
    skin = ([p if i in used else (0, 0, 9) for i, p in enumerate(skin[0])], skin[1])
    points, faces, uvs, toes, shin, high = left_shoe(skin, at)
    n = len(points)
    mesh = bpy.data.meshes.new(name)
    both = np.concatenate([points, points * [-1, 1, 1]])
    # Which way the faces look follows from the tread, which has to look down.
    normal = np.cross(points[faces[200][1]] - points[faces[200][0]], points[faces[200][2]] - points[faces[200][0]])
    outward = normal @ (points[list(faces[200])].mean(0) - points[: (AROUND + 1) * 8].mean(0)) > 0
    left = faces if outward else [f[::-1] for f in faces]
    mesh.from_pydata([tuple(p) for p in both], [], [tuple(f) for f in left] + [tuple(i + n for i in f[::-1]) for f in left])
    layer = mesh.uv_layers.new(name='UVMap')
    for loop in mesh.loops:
        u, v = uvs[loop.vertex_index % n]
        layer.data[loop.index].uv = (u if loop.vertex_index < n else 1 - u, v)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for k, s in enumerate(('Left', 'Right')):
        for part, share in (('Foot', (1 - toes) * (1 - shin)), ('ToeBase', toes * (1 - shin)), ('Leg', shin)):
            g = obj.vertex_groups.new(name=bone + s + part)
            for i in np.flatnonzero(share > 0.004):
                g.add([int(i) + k * n], float(share[i]), 'REPLACE')
    obj.parent = rig
    obj.modifiers.new('Armature', 'ARMATURE').object = rig
    for f in mesh.polygons:
        f.use_smooth = True
    mesh.validate()
    return obj, high


def look(colour, dark, size=1024):
    """The picture of a shoe with its sock: colour, normal and roughness."""
    v, u = (np.mgrid[0:size, 0:size] + 0.5) / size
    front = 1 - np.abs(u - 0.5) * 2                     # 1 at the toe, 0 at the heel.
    main, deep, white = paint.rgb(colour), paint.rgb(dark), np.array([0.90, 0.90, 0.88], np.float32)
    color, height, rough = np.zeros((size, size, 3), np.float32), np.zeros((size, size), np.float32), np.full((size, size), 0.7, np.float32)
    flat = np.stack([u, v, 0 * u], -1).reshape(-1, 3).astype(np.float32)
    grain = paint.noise(flat, 0.004, 5).reshape(size, size)

    def fill(where, c, r):
        w = np.asarray(where, np.float32)[..., None]
        color[:] = color * (1 - w) + np.asarray(c, np.float32) * w
        rough[:] = rough * (1 - w[..., 0]) + r * w[..., 0]
    part = lambda rows: (v >= rows[0]) & (v < rows[1])
    inside = lambda rows: np.clip((v - rows[0]) / (rows[1] - rows[0]), 0, 1)
    # Tread: dark rubber with grooves across.
    fill(part((0, TREAD[1])), np.array([0.07, 0.07, 0.075]), 0.85)
    groove = paint.step(0.40, 0.47, np.abs((u * 22 + 0.6 * np.abs(inside(TREAD) - 0.5) * 2) % 1 - 0.5))
    height -= 0.0012 * groove * part((0, TREAD[1]))
    # Side of the sole: dark rubber below, white foam above, one line of colour.
    s = inside(SIDE)
    fill(part(SIDE), white * (0.96 + 0.05 * grain[..., None]), 0.62)
    fill(part(SIDE) & (s < 0.20 + 0.10 * front ** 6), np.array([0.075, 0.075, 0.08]), 0.85)
    fill(part(SIDE) & (np.abs(s - 0.80) < 0.045), main * 0.9, 0.55)
    height -= 0.0009 * part(SIDE) * np.exp(-((s - 0.46 - 0.10 * np.cos(front * 9)) / 0.045) ** 2)
    # Upper: knitted cloth, a firm toe cap and heel, two bars on the side.
    w = inside(UPPER)
    up = part((UPPER[0], LACE[0]))
    knit = np.sin(u * 2 * np.pi * 150) * np.sin(w * 2 * np.pi * 62)
    fill(up, main * (0.94 + 0.10 * grain + 0.05 * knit)[..., None], 0.72)
    height += 0.00022 * knit * up
    line = np.zeros_like(u)
    toe = 0.40 - 2.6 * (1 - front) ** 1.35              # The edge of each firm part, as a height on the upper.
    heel_part = 0.92 - 6.5 * front ** 1.5
    band = 0.12 + 0.03 * np.cos(front * 7)
    for edge, c, r in ((toe, deep, 0.50), (heel_part, deep, 0.50), (band, main * 0.72, 0.45)):
        fill(up * paint.step(-0.006, 0.006, edge - w), c * (0.97 + 0.05 * grain[..., None]), r)
        height += 0.0007 * up * paint.step(-0.010, 0.010, edge - w)
        line = np.maximum(line, np.exp(-((edge - w - 0.030) / 0.0055) ** 2) * (np.sin(u * 2 * np.pi * 130) > -0.2))
    lean = front * 1.0 - 0.32 * w
    for middle in (0.275, 0.375):
        bar = up * paint.step(0.030, 0.024, np.abs(lean - middle)) * paint.step(0.10, 0.13, w) * paint.step(0.80, 0.76, w)
        fill(bar, white, 0.45)
        height += 0.0006 * bar
    tongue = up * paint.step(0.846, 0.860, front) * paint.step(0.46, 0.49, w)
    fill(tongue, deep * 0.85, 0.75)
    height -= 0.0010 * tongue
    fill(up * line * 0.75 * (1 - tongue), white * 0.9, 0.7)
    fill(part((LACE[0], LACE[1])), white * (0.90 + 0.12 * (np.sin(u * 2 * np.pi * 90) > 0))[..., None], 0.8)
    fill(part((LACE[1], SOCK[0])), deep * 0.55, 0.9)
    # Sock: ribs, and a cuff with two lines of the shoe's colour.
    k = inside(SOCK)
    rib = np.abs(np.sin(u * np.pi * 44))
    fill(part(SOCK), white * (0.86 + 0.10 * rib + 0.05 * grain)[..., None], 0.9)
    fill(part(SOCK) & ((np.abs(k - 0.86) < 0.018) | (np.abs(k - 0.79) < 0.018)), main * 0.95, 0.9)
    height += 0.0007 * rib * part(SOCK)
    n = paint.bumps(height, 0.0006)
    return np.clip(color, 0, 1), n, np.clip(rough, 0.3, 0.95)
