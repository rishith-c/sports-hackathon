"""Sews a basketball jersey and shorts from flat patterns, lets them hang and move on the shooting body, and packs the result.

blender -b --factory-startup -P kit.py -- sew  <work folder>
blender -b --factory-startup -P kit.py -- sim  <work folder> <player>
blender -b --factory-startup -P kit.py -- pack <work folder> <assets folder>

The work folder holds athlete.blend, rig.npz (if the body has one) and kit/bones.txt, the bone matrices bake-kit.sh reads from the page.
Axes are those of three.js: x is the player's left, y is up, z is forward. Metres. Bone names come from the data.
"""
import bpy, base64, json, os, re, struct, subprocess, sys, zlib
import numpy as np
from mathutils import Vector, geometry
from mathutils.bvhtree import BVHTree

ARGS = sys.argv[sys.argv.index('--') + 1:]
STAGE, WORK = ARGS[0], ARGS[1]
KIT = os.path.join(WORK, 'kit')
GAP = .011                      # space between cloth points
FPS, REST, MOVE, HOLD = 200, 250, 100, 68   # both take-offs fall exactly on a frame at 200 a second. Frames: hang at rest, move to the first pose, settle there
ARM = re.compile(r'arm|hand|finger|thumb|wrist|elbow', re.I)

# Heights on the undressed body.
BAND_TOP, BAND = 1.026, .04     # waistband of the shorts
TUCK = 1.004                    # where the jersey is held, behind the band
rng = np.random.default_rng(3)


# --- Body -----------------------------------------------------------------------------------------------------------
def load_bones():
    raw = json.loads(json.loads(open(os.path.join(KIT, 'bones.txt')).readline().split(' ', 1)[1]))
    out = {}
    for who, b in raw.items():
        m = np.frombuffer(base64.b64decode(b['data']), '<f4').reshape(b['frames'], len(b['names']), 4, 4).transpose(0, 1, 3, 2).astype(np.float64)
        out[who] = (b['names'], m)
    return out


def load_body(names):
    """Points, triangles and bone weights of the undressed body. The better rig is used once the page has all its bones."""
    p = os.path.join(WORK, 'rig.npz')
    if os.path.exists(p):
        r = np.load(p); mine = [str(n) for n in r['names']]
        if set(mine) <= set(names):
            co = r['rest'].astype(np.float64)
            if np.ptp(co[:, 2]) > np.ptp(co[:, 1]): co = np.stack([co[:, 0], co[:, 2], -co[:, 1]], 1)
            W = np.zeros((len(co), len(names)))
            for i, n in enumerate(mine): W[:, names.index(n)] = r['W'][:, i]
            print('body: rig.npz,', len(mine), 'bones'); return co, r['tris'].astype(np.int32), W / W.sum(1, keepdims=True)
        print('body: rig.npz has bones the page lacks:', sorted(set(mine) - set(names))[:8])
    bpy.ops.wm.open_mainfile(filepath=os.path.join(WORK, 'athlete.blend'), load_ui=False, use_scripts=False)
    o = bpy.data.objects['donor']; me = o.data; me.calc_loop_triangles(); n = len(me.vertices)
    co = np.zeros(n * 3); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3); co = np.stack([co[:, 0], co[:, 2], -co[:, 1]], 1)
    tris = np.zeros(len(me.loop_triangles) * 3, np.int32); me.loop_triangles.foreach_get('vertices', tris); tris = tris.reshape(-1, 3)
    e = np.zeros(len(me.edges) * 2, np.int32); me.edges.foreach_get('vertices', e); a, b = e.reshape(-1, 2).T
    W = np.zeros((n, len(names))); to = {g.index: names.index(g.name) for g in o.vertex_groups}
    for v in me.vertices:
        for g in v.groups: W[v.index, to[g.group]] = g.weight
    W[W.sum(1) < 1e-4, 0] = 1
    deg = np.bincount(np.r_[a, b], minlength=n)[:, None]
    for _ in range(3): W = .5 * W + .5 * np.stack([np.bincount(a, W[b, k], n) + np.bincount(b, W[a, k], n) for k in range(W.shape[1])], 1) / deg
    print('body: donor'); return co, tris, W / W.sum(1, keepdims=True)


def skin(co, W, M):
    """Rest points moved by bone matrices, the same sum the page's shader does."""
    B = np.einsum('vb,bij->vij', W, M[:, :3, :]); return np.einsum('vij,vj->vi', B[:, :, :3], co) + B[:, :, 3]


def nearest(co, tris, W, pts):
    """Weights of the closest body point."""
    tree = BVHTree.FromPolygons([Vector(c) for c in co], [tuple(map(int, t)) for t in tris]); out = np.zeros((len(pts), W.shape[1])); dist = np.zeros(len(pts))
    for i, p in enumerate(pts):
        hit, _, f, dist[i] = tree.find_nearest(Vector(p)); t = tris[f]; A, B, C = co[t]; v0, v1, v2 = B - A, C - A, np.array(hit) - A
        d00, d01, d11, d20, d21 = v0 @ v0, v0 @ v1, v1 @ v1, v2 @ v0, v2 @ v1; den = d00 * d11 - d01 * d01 or 1e-12
        v = (d11 * d20 - d01 * d21) / den; w = (d00 * d21 - d01 * d20) / den; out[i] = np.clip([1 - v - w, v, w], 0, 1) @ W[t]
    return out / out.sum(1, keepdims=True), dist


# --- Patterns -------------------------------------------------------------------------------------------------------
def bez(*p, n=60):
    p = np.array(p, float); t = np.linspace(0, 1, n)[:, None]
    while len(p.shape) == 2 and len(p) > 1 and p.shape[0] <= 4 and n:
        q = [np.repeat(c[None], n, 0) for c in p]
        while len(q) > 1: q = [a * (1 - t) + b * t for a, b in zip(q, q[1:])]
        return q[0]
    return p


def resample(line, n):
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))]; at = np.linspace(0, s[-1], n + 1)
    return np.stack([np.interp(at, s, line[:, k]) for k in (0, 1)], 1)


def length(line): return np.linalg.norm(np.diff(line, axis=0), axis=1).sum()


def panel(edges, counts):
    """Fills an outline with even triangles. Returns points, triangles, and the point numbers along each named edge."""
    pts, idx = [], {}
    for name, line in edges:
        n = counts.get(name) or max(2, round(length(line) / GAP)); q = resample(line, n); start = len(pts); pts += list(q[:-1]); idx[name] = list(range(start, start + n + 1))
    last = edges[-1][0]; idx[last][-1] = 0; rim = np.array(pts); n = len(rim)
    lo, hi = rim.min(0), rim.max(0); row = GAP * .866; grid = []
    for j, v in enumerate(np.arange(lo[1] + row, hi[1], row)):
        for u in np.arange(lo[0] + GAP * (.5 + .5 * (j % 2)), hi[0], GAP): grid.append((u, v))
    grid = np.array(grid) + rng.uniform(-.09, .09, (len(grid), 2)) * GAP
    a, b = rim, np.roll(rim, -1, 0); inside = np.zeros(len(grid), bool); far = np.full(len(grid), 9.)
    for p, q in zip(a, b):
        up = (p[1] > grid[:, 1]) != (q[1] > grid[:, 1]); x = (q[0] - p[0]) * (grid[:, 1] - p[1]) / (q[1] - p[1] + 1e-12) + p[0]; inside ^= up & (grid[:, 0] < x)
        d = q - p; t = np.clip(((grid - p) @ d) / (d @ d), 0, 1); far = np.minimum(far, np.linalg.norm(grid - p - t[:, None] * d, axis=1))
    grid = grid[inside & (far > GAP * .62)]; pts = np.r_[rim, grid]
    out = geometry.delaunay_2d_cdt([Vector(p) for p in pts], [], [list(range(n))], 1, 1e-6)
    assert len(out[0]) == len(pts), (len(out[0]), len(pts)); back = [o[0] for o in out[3]]
    return pts, np.array([[back[i] for i in f] for f in out[2]], np.int32), idx


JB, JH = .270, .264                 # half widths at the armpit and at the tuck
JPIT = .218                         # length from the tuck to the armpit, with some to spare for the bulge over the band


def jersey_half(front):
    so, si, top = (.155, .452), (.088, .475), (0, .360 if front else .438)
    if not front: so, si = (.155, .467), (.088, .490)
    hem = np.array([(0, 0), (JH, 0)]); side = np.array([(JH, 0), (JB, JPIT)])
    dip = .138 if front else .148
    hole = np.r_[bez((JB, JPIT), (JB - .045, JPIT + .012), (dip + .004, JPIT + .055), (dip + .003, JPIT + .115)), bez((dip + .003, JPIT + .115), (dip + .003, JPIT + .15), (so[0] - .012, so[1] - .04), so)[1:]]
    if front: neck = np.r_[bez(si, (.080, si[1] - .045), (.050, top[1] + .034), (.017, top[1] + .0055)), bez((.017, top[1] + .0055), (.010, top[1] + .0008), (0, top[1]))[1:]]
    else: neck = bez(si, (.074, top[1] + .012), (.045, top[1]), top)
    return [('hem', hem), ('side', side), ('hole', hole), ('shoulder', np.array([so, si])), ('neck', neck), ('centre', np.array([top, (0, 0)]))]


VT, VC = .503, .231                 # shorts: top of the band and height of the crotch above the hem
SLIT = .062


def shorts_leg(front):
    ext, wide, out = (.048, .335, .012) if front else (.082, .352, .004)
    hip, waist = (.272, .238) if front else (.278, .238); inner = -ext + .014; hem_out = inner + wide
    hem = np.array([(inner, 0), (hem_out, 0)]); k = hem_out - .001
    slit = np.array([(hem_out, 0), (k, SLIT)])
    side = np.r_[bez((k, SLIT), (k - .004, .20), (hip + .012, .28), (hip, .36)), bez((hip, .36), (hip - .008, .43), (waist + .004, VT - BAND - .02), (waist, VT - BAND))[1:], [(waist, VT)]]
    top = np.array([(waist, VT), (0, VT)])
    rise = np.r_[[(0, VT)], bez((0, VC + ext * 1.5 + .02), (0, VC + ext * .55), (-ext * .35, VC + out), (-ext, VC))]
    leg = np.array([(-ext, VC), (inner, 0)])
    return [('hem', hem), ('slit', slit), ('side', side), ('waist', top), ('rise', rise), ('inseam', leg)], ext


# --- Wrapping the pieces round the body --------------------------------------------------------------------------------
class Rings:
    """Outline of half the body at any height, as a path from the middle of the front (or the inside of the leg) to the side."""
    def __init__(self, co, tris, free):
        t = tris[free[tris].all(1)]; self.e = np.unique(np.sort(np.r_[t[:, :2], t[:, 1:], t[:, [0, 2]]], 1), axis=0); self.co = co; self.memo = {}

    def hull(self, y):
        a, b = self.co[self.e[:, 0]], self.co[self.e[:, 1]]; m = (a[:, 1] > y) != (b[:, 1] > y); a, b = a[m], b[m]
        p = a + (b - a) * ((y - a[:, 1]) / (b[:, 1] - a[:, 1]))[:, None]; p = p[p[:, 0] > -.03][:, [0, 2]]; p[:, 0] = np.maximum(p[:, 0], 0)
        pts, h = sorted(map(tuple, p)), []
        for line in (pts, pts[::-1]):
            part = []
            for q in line:
                while len(part) > 1 and (part[-1][0] - part[-2][0]) * (q[1] - part[-2][1]) - (part[-1][1] - part[-2][1]) * (q[0] - part[-2][0]) <= 0: part.pop()
                part.append(q)
            h += part[:-1]
        return np.array(h)  # counter-clockwise in (x, z)

    def path(self, y, front, off):
        """From the inside middle, past the corner of the front or back, to the outermost point, pushed out by off."""
        key = (round(y, 4), front)
        if key not in self.memo:
            h = self.hull(y); n = len(h); i = int(h[:, 0].argmin()); s = int(h[:, 0].argmax()); near = h[h[:, 0] < h[:, 0].min() + .004]
            zmid = h[s, 1] * .5 + .25 * (h[:, 1].max() + h[:, 1].min()); m = np.array([h[:, 0].min(), .5 * (near[:, 1].max() + near[:, 1].min())])
            up = [h[(s + k) % n] for k in range(n) if h[(s + k) % n, 1] > min(h[s, 1], m[1])]
            pts = h[h[:, 1] > np.interp(h[:, 0], [m[0], h[s, 0]], [m[1], h[s, 1]])] if front else h[h[:, 1] < np.interp(h[:, 0], [m[0], h[s, 0]], [m[1], h[s, 1]])]
            ang = np.arctan2(pts[:, 1] - zmid, pts[:, 0] - h[s, 0] * .5); ang = np.where(front, ang, -ang); pts = pts[np.argsort(-np.where(ang < -1.6, ang + 2 * np.pi, ang))]
            line = np.r_[m[None], pts, h[s][None]]; d = np.gradient(line, axis=0); nrm = np.stack([-d[:, 1], d[:, 0]], 1) * (1 if front else -1)
            nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-9); nrm[-1] = (1, 0)
            corner = line[1:][np.argmin(line[1:, 0] - (line[1:, 1] if front else -line[1:, 1]) * .3)]
            self.memo[key] = line, nrm, corner
        line, nrm, corner = self.memo[key]; q = line + nrm * off; s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]
        c = s[int(np.argmin(np.linalg.norm(line - corner, axis=1)))]
        return q, s, c


def at(q, s, d): return np.array([np.interp(d, s, q[:, 0]), np.interp(d, s, q[:, 1])])


def sew():
    bones = load_bones(); names = next(iter(bones.values()))[0]; co, tris, W = load_body(names)
    arm = np.array([bool(ARM.search(n)) for n in names]); is_arm = W[:, arm].sum(1) > .5
    ring = Rings(co, tris, ~is_arm); tree = BVHTree.FromPolygons([Vector(c) for c in co], [tuple(map(int, t)) for t in tris])
    P, UV, T, garment, pin, off, names_of = [], [], [], [], [], [], []   # per render point (one per pattern point)
    weld = {}; parent = []

    def find(i):
        while parent[i] != i: i = parent[i]
        return i

    def join(i, j):
        i, j = find(i), find(j)
        if i != j: parent[max(i, j)] = min(i, j)

    def add(pts, uv, tri, g, pins):
        base = len(parent); parent.extend(range(base, base + len(pts))); P.append(pts); UV.append(uv); T.append(tri + base); garment.append(np.full(len(pts), g)); pin.append(pins); return base

    ridge = {}
    def ridge_at(x):
        k = round(x, 3)
        if k not in ridge:
            best = max(((tree.ray_cast(Vector((k, 1.47, z)), Vector((0, -1, 0)))[0] or Vector((0, 0, 0))) for z in np.linspace(-.07, .03, 41)), key=lambda h: h.y); ridge[k] = (best.y, best.z)
        return ridge[k]

    lines = {'jersey': [], 'shorts': []}
    # Jersey
    sides = {}
    for front in (True, False):
        e = jersey_half(front); pts, tri, idx = panel(e, {'side': round(JPIT / GAP), 'shoulder': 6}); xyz = np.zeros((len(pts), 3)); held = pts[:, 1] < .016
        vtop = lambda u: np.interp(u, [.088, .155], [e[3][1][1][1], e[3][1][0][1]])
        for i, (u, v) in enumerate(pts):
            half = np.interp(v, [0, JPIT], [JH, JB]); y = TUCK + v * (1.192 - TUCK) / JPIT if v < JPIT else 1.192
            slack = 0.0025 if held[i] else .004 + .020 * min(1, max(0, v - .016) / .03)
            q, s, c = ring.path(y, front, slack); d = at(q, s, c + (s[-1] - c) * min(1, u / half)); x, z = d
            if v > JPIT:
                f = min(1, (v - JPIT) / (vtop(u) - JPIT)); ry, rz = ridge_at(max(u, .07)); y = 1.192 + (ry + .006 - 1.192) * f ** .92; b = min(1, f / .35)
                x = x * (1 - b) + u * b; hit = tree.ray_cast(Vector((x, y, .5 if front else -.5)), Vector((0, 0, -1 if front else 1)))[0]
                zs = (hit.z if hit else rz) + (.012 if front else -.012); z = z * (1 - b) + zs * b; k = max(0, (f - .8) / .2) ** 2; z = z * (1 - k) + rz * k
            xyz[i] = (x, y, z)
        xyz[idx['centre'], 0] = 0
        for m in (1, -1):
            c = .30 if front else .90; uv = np.stack([c + pts[:, 0] * m * (1 if front else -1), pts[:, 1]], 1)
            base = add(xyz * [m, 1, 1], uv, tri, 0, held.astype(float)); sides[front, m] = (base, idx)
            for name in idx: lines['jersey'].append((name, 'front' if front else 'back', uv[idx[name]].round(4).tolist()))
        a, b = sides[front, 1], sides[front, -1]
        for i in idx['centre']: join(a[0] + i, b[0] + i)
    for m in (1, -1):
        (a, ia), (b, ib) = sides[True, m], sides[False, m]
        for name in ('side', 'shoulder'):
            for i, j in zip(ia[name], ib[name]): join(a + i, b + j)
    # Shorts
    legs = {}; hem_y = BAND_TOP - VT
    for front in (True, False):
        e, ext = shorts_leg(front); n = {'side': round(length(shorts_leg(True)[0][2][1]) / GAP), 'slit': 6, 'inseam': round(VC / GAP), 'rise': 0, 'waist': round(.238 / GAP)}
        pts, tri, idx = panel(e, n); xyz = np.zeros((len(pts), 3)); held = pts[:, 1] > VT - BAND - 1e-4
        rise = e[4][1][::-1]; outer = np.r_[e[1][1], e[2][1][1:]]
        for i, (u, v) in enumerate(pts):
            y = hem_y + v; right = np.interp(v, outer[:, 1], outer[:, 0])
            left = np.interp(v, rise[:, 1], rise[:, 0]) if v >= VC else np.interp(v, [0, VC], [e[0][1][0][0], -ext])
            q, s, c = ring.path(y, front, 0); turn = np.pi / 2 if v > VC + .06 else np.pi * .8
            slack = .0065 if held[i] else float(np.clip(((right - left) - s[-1] + (c if left > -1e-6 else 0)) / turn, .010, .045)); q, s, c = ring.path(y, front, slack)
            start = c * (1 + left / ext) if v >= VC else 0; x, z = at(q, s, start + (s[-1] - start) * np.clip((u - left) / (right - left), 0, 1)); xyz[i] = (max(x, .004), y, z)
        xyz[idx['rise'], 0] = 0
        for m in (1, -1):
            shift = (.050 if front else .088); c = .42 if front else 1.26; uv = np.stack([c + (pts[:, 0] + shift) * m * (1 if front else -1), pts[:, 1]], 1)
            base = add(xyz * [m, 1, 1], uv, tri, 1, held.astype(float)); legs[front, m] = (base, idx)
            for name in idx: lines['shorts'].append((name, 'front' if front else 'back', uv[idx[name]].round(4).tolist()))
        a, b = legs[front, 1], legs[front, -1]
        for i in idx['rise']: join(a[0] + i, b[0] + i)
    for m in (1, -1):
        (a, ia), (b, ib) = legs[True, m], legs[False, m]
        for name in ('side', 'inseam'):
            for i, j in zip(ia[name], ib[name]): join(a + i, b + j)

    P, UV, T, garment, pin = np.concatenate(P), np.concatenate(UV), np.concatenate(T), np.concatenate(garment), np.concatenate(pin)
    root = np.array([find(i) for i in range(len(parent))]); keep, sim = np.unique(root, return_inverse=True); n = len(keep)
    cnt = np.bincount(sim); X = np.stack([np.bincount(sim, P[:, k]) / cnt for k in range(3)], 1); held = np.bincount(sim, pin) / cnt > .5
    F = sim[T]; g = garment[keep]
    # Every triangle faces out of the body.
    fn = np.cross(X[F[:, 1]] - X[F[:, 0]], X[F[:, 2]] - X[F[:, 0]]); mid = X[F].mean(1); axis = np.stack([np.where((garment[T[:, 0]] == 1) & (mid[:, 1] < BAND_TOP - VT + VC), np.sign(mid[:, 0]) * .115, 0), mid[:, 1], np.zeros(len(F))], 1)
    # The flat drawing tells the winding: fronts run anti-clockwise, and backs are drawn mirrored, so they do too.
    a, b, c = UV[T[:, 0]], UV[T[:, 1]], UV[T[:, 2]]; area = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0]); flip = area < 0
    T[flip] = T[flip][:, [0, 2, 1]]; F = sim[T]; fn = np.cross(X[F[:, 1]] - X[F[:, 0]], X[F[:, 2]] - X[F[:, 0]]); print('faces out', ((fn * (mid - axis)).sum(1) > 0).mean().round(3))

    # Springs. Lengths are those of the flat cloth.
    rest = {}; opp = {}
    for t, f in zip(T, F):
        for k in range(3):
            i, j, o = t[k], t[(k + 1) % 3], t[(k + 2) % 3]; key = (min(sim[i], sim[j]), max(sim[i], sim[j])); d = np.linalg.norm(UV[i] - UV[j])
            rest.setdefault(key, []).append(d); opp.setdefault(key, []).append((o, i, j))
    E = np.array(list(rest)); L0 = np.array([np.mean(v) for v in rest.values()])
    bend = []
    cot = lambda p, q: (p @ q) / max(1e-9, abs(p[0] * q[1] - p[1] * q[0]))
    for key, s in opp.items():
        if len(s) != 2: continue
        w = np.zeros(4); area = 0; who = [key[0], key[1], sim[s[0][0]], sim[s[1][0]]]
        for q, (o, i, j) in enumerate(s):
            if sim[i] != key[0]: i, j = j, i
            a, b, c = UV[i], UV[j], UV[o]; ca, cb = cot(b - a, c - a), cot(a - b, c - b); w[0] += cb; w[1] += ca; w[2 + q] -= ca + cb; area += .5 * abs((b - a)[0] * (c - a)[1] - (b - a)[1] * (c - a)[0])
        bend.append((*who, *w, area))
    mass = np.zeros(n)
    for t, f in zip(T, F):
        a, b, c = UV[t]; mass[f] += abs((b - a)[0] * (c - a)[1] - (b - a)[1] * (c - a)[0]) / 6
    mass = np.maximum(mass, .6 * np.median(mass))  # a corner point with almost no weight would whip about
    # The held rows follow the body under them, evenly.
    HW, _ = nearest(co, tris, W * ~arm + 1e-9, X[held]); hw = np.zeros((n, len(names))); hw[held] = HW; m = held[E].all(1); a, b = E[m].T; deg = np.maximum(1, np.bincount(np.r_[a, b], minlength=n))[:, None]
    for _ in range(25): hw = .5 * hw + .5 * np.stack([np.bincount(a, hw[b, k], n) + np.bincount(b, hw[a, k], n) for k in range(hw.shape[1])], 1) / deg
    hw[held] /= hw[held].sum(1, keepdims=True)
    np.savez(os.path.join(KIT, 'sew.npz'), P=P, UV=UV, T=T, F=F, sim=sim, X=X, g=g, gr=garment, held=held, hw=hw, E=E, L0=L0, bend=np.array(bend), mass=mass, co=co, tris=tris, W=W, is_arm=is_arm, names=np.array(names))
    json.dump(lines, open(os.path.join(KIT, 'lines.json'), 'w'))
    for k, nme in enumerate(('jersey', 'shorts')): print(nme, 'sim points', int((g == k).sum()), 'drawn', int((garment == k).sum()), 'triangles', int((garment[T[:, 0]] == k).sum()))
    d = np.linalg.norm(X[E[:, 0]] - X[E[:, 1]], axis=1) / L0; print('stretch at the start', np.percentile(d, [1, 25, 50, 75, 99]).round(2))


# --- Cloth solver ------------------------------------------------------------------------------------------------------
# Small steps of position based dynamics with real units (XPBD). C, because it runs thousands of steps on ten thousand points.
SOLVER = r'''
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
typedef struct { float x, y, z; } V;
static V sub(V a, V b) { return (V){a.x-b.x, a.y-b.y, a.z-b.z}; } static V add(V a, V b) { return (V){a.x+b.x, a.y+b.y, a.z+b.z}; }
static V mul(V a, float k) { return (V){a.x*k, a.y*k, a.z*k}; } static float dot(V a, V b) { return a.x*b.x+a.y*b.y+a.z*b.z; }
static V cross(V a, V b) { return (V){a.y*b.z-a.z*b.y, a.z*b.x-a.x*b.z, a.x*b.y-a.y*b.x}; } static V mix(V a, V b, float t) { return add(mul(a,1-t), mul(b,t)); }
static V unit(V a) { float l = sqrtf(dot(a,a)); return l > 1e-12f ? mul(a,1/l) : (V){0,1,0}; }
static FILE *in; static void *rd(size_t s, size_t n) { void *p = malloc(s*n+1); if (fread(p,s,n,in)!=n) { puts("short file"); exit(1);} return p; }
static V nearestOn(V p, V a, V b, V c, float *u, float *v) { /* closest point of a triangle */
  V ab=sub(b,a), ac=sub(c,a), ap=sub(p,a); float d1=dot(ab,ap), d2=dot(ac,ap); if (d1<=0&&d2<=0) { *u=*v=0; return a; }
  V bp=sub(p,b); float d3=dot(ab,bp), d4=dot(ac,bp); if (d3>=0&&d4<=d3) { *u=1; *v=0; return b; }
  float vc=d1*d4-d3*d2; if (vc<=0&&d1>=0&&d3<=0) { *u=d1/(d1-d3); *v=0; return add(a,mul(ab,*u)); }
  V cp=sub(p,c); float d5=dot(ab,cp), d6=dot(ac,cp); if (d6>=0&&d5<=d6) { *u=0; *v=1; return c; }
  float vb=d5*d2-d1*d6; if (vb<=0&&d2>=0&&d6<=0) { *u=0; *v=d2/(d2-d6); return add(a,mul(ac,*v)); }
  float va=d3*d6-d5*d4; if (va<=0&&(d4-d3)>=0&&(d5-d6)>=0) { *v=(d4-d3)/((d4-d3)+(d5-d6)); *u=1-*v; return add(b,mul(sub(c,b),*v)); }
  float k=1/(va+vb+vc); *u=vb*k; *v=vc*k; return add(a,add(mul(ab,*u),mul(ac,*v))); }
#define HN 65536
static unsigned hsh(int x, int y, int z) { return ((unsigned)(x*73856093) ^ (unsigned)(y*19349663) ^ (unsigned)(z*83492791)) & (HN-1); }
int main(int argc, char **argv) {
  in = fopen(argv[1], "rb"); int *H = rd(4,10); int n=H[0], ne=H[1], nb=H[2], nt=H[3], bn=H[4], bt=H[5], nf=H[6], rest=H[7], first=H[8], sub_=H[9];
  float *A = rd(4,16); float S=A[0], stretch=A[1], squash=A[2], B=A[3], rho=A[4], air=A[5], thick=A[6], self=A[7], mu=A[8], visc=A[9], drag=A[10], mu2=A[11];
  V *x=rd(12,n); float *w=rd(4,n); int *g=rd(4,n), *E=rd(8,ne); float *L=rd(4,ne); int *Q=rd(16,nb); float *K=rd(20,nb); int *T=rd(12,nt), *BT=rd(12,bt), *cls=rd(4,bt);
  int *held=rd(4,n); float *area=rd(4,n); V *body=rd(12,(size_t)nf*bn), *pins=rd(12,(size_t)nf*n); float *leash=rd(4,n); fclose(in);
  V *v=calloc(n,12), *p=malloc(n*12), *nor=calloc(n,12), *dv=calloc(n,12); float *dw=calloc(n,4);
  V *n0=calloc(bn,12), *n1=calloc(bn,12); int *hit=malloc(n*8); FILE *out=fopen(argv[2],"wb");
  int *head=malloc(HN*4), *nxt=NULL, *item=NULL; size_t cap=0; int *ph=malloc(HN*4), *pn=malloc(n*4); int *pair=malloc(n*64*8); int np=0;
  /* neighbours within two edges never push each other apart */
  int *deg=calloc(n+1,4); for (int i=0;i<ne;i++) { deg[E[2*i]+1]++; deg[E[2*i+1]+1]++; } for (int i=0;i<n;i++) deg[i+1]+=deg[i]; int *adj=malloc(8*ne), *fil=calloc(n,4);
  for (int i=0;i<ne;i++) { int a=E[2*i], b=E[2*i+1]; adj[deg[a]+fil[a]++]=b; adj[deg[b]+fil[b]++]=a; }
  float fps=A[12], dt=1.f/fps/sub_, a1=stretch/(dt*dt), a2=squash/(dt*dt); int *seen=malloc(n*4); memset(seen,255,n*4);
  double worst=0;
  for (int f=0; f<nf; f++) {
    V *b0=body+(size_t)(f?f-1:0)*bn, *b1=body+(size_t)f*bn, *q0=pins+(size_t)(f?f-1:0)*n, *q1=pins+(size_t)f*n; int arms = f > rest*0.45f; float calm = f < rest*0.4f ? .985f : 1.f;
    memcpy(n0,n1,bn*12); memset(n1,0,bn*12);
    for (int i=0;i<bt;i++) { int *t=BT+3*i; V m=cross(sub(b1[t[1]],b1[t[0]]),sub(b1[t[2]],b1[t[0]])); for (int k=0;k<3;k++) n1[t[k]]=add(n1[t[k]],m); }
    for (int i=0;i<bn;i++) n1[i]=unit(n1[i]); if (!f) memcpy(n0,n1,bn*12);
    V wind={0,0,0}; for (int i=0;i<n;i++) if (held[i]) wind=add(wind,sub(q1[i],q0[i])); { int c=0; for (int i=0;i<n;i++) c+=held[i]; wind=mul(wind,air*fps/c); }
    /* closest body triangle for every point: one for trunk and legs, one for arms */
    float R=.06f, cell=.05f; V lo={9,9,9}, hi={-9,-9,-9}; for (int i=0;i<n;i++) { V a=x[i]; if(a.x<lo.x)lo.x=a.x; if(a.y<lo.y)lo.y=a.y; if(a.z<lo.z)lo.z=a.z; if(a.x>hi.x)hi.x=a.x; if(a.y>hi.y)hi.y=a.y; if(a.z>hi.z)hi.z=a.z; }
    memset(head,255,HN*4); int used=0;
    for (int i=0;i<bt;i++) { V a=b1[BT[3*i]], b=b1[BT[3*i+1]], c=b1[BT[3*i+2]]; float mn[3]={fminf(a.x,fminf(b.x,c.x))-R,fminf(a.y,fminf(b.y,c.y))-R,fminf(a.z,fminf(b.z,c.z))-R}, mx[3]={fmaxf(a.x,fmaxf(b.x,c.x))+R,fmaxf(a.y,fmaxf(b.y,c.y))+R,fmaxf(a.z,fmaxf(b.z,c.z))+R};
      if (mx[0]<lo.x||mx[1]<lo.y||mx[2]<lo.z||mn[0]>hi.x||mn[1]>hi.y||mn[2]>hi.z) continue;
      for (int X=(int)floorf(mn[0]/cell);X<=(int)floorf(mx[0]/cell);X++) for (int Y=(int)floorf(mn[1]/cell);Y<=(int)floorf(mx[1]/cell);Y++) for (int Z=(int)floorf(mn[2]/cell);Z<=(int)floorf(mx[2]/cell);Z++) {
        if ((size_t)used>=cap) { cap=cap?cap*2:1<<20; nxt=realloc(nxt,cap*4); item=realloc(item,cap*4); } unsigned h=hsh(X,Y,Z); item[used]=i; nxt[used]=head[h]; head[h]=used++; } }
    for (int i=0;i<n;i++) { float best[2]={R*R,R*R}; hit[2*i]=hit[2*i+1]=-1; if (held[i]) continue; V a=add(x[i],mul(v[i],1/fps));
      for (int k=head[hsh((int)floorf(a.x/cell),(int)floorf(a.y/cell),(int)floorf(a.z/cell))];k>=0;k=nxt[k]) { int t=item[k], c=cls[t]; int *q=BT+3*t; V m=sub(b1[q[0]],a); if (dot(m,m)>(R+.05f)*(R+.05f)) continue;
        float u,s; V c0=nearestOn(a,b1[q[0]],b1[q[1]],b1[q[2]],&u,&s), d=sub(a,c0); float dd=dot(d,d); if (dd<best[c]) { best[c]=dd; hit[2*i+c]=t; } } }
    /* cloth points close to each other */
    float sr=self*1.7f; memset(ph,255,HN*4); np=0; for (int i=0;i<n;i++) { unsigned h=hsh((int)floorf(x[i].x/sr),(int)floorf(x[i].y/sr),(int)floorf(x[i].z/sr)); pn[i]=ph[h]; ph[h]=i; }
    for (int i=0;i<n;i++) { if (held[i]&&g[i]==0) continue; seen[i]=i; for (int a=deg[i];a<deg[i+1];a++) { seen[adj[a]]=i; for (int b=deg[adj[a]];b<deg[adj[a]+1];b++) seen[adj[b]]=i; }
      int X=(int)floorf(x[i].x/sr), Y=(int)floorf(x[i].y/sr), Z=(int)floorf(x[i].z/sr);
      for (int o=0;o<27;o++) { int xx=X+o%3-1, yy=Y+o/3%3-1, zz=Z+o/9-1; for (int j=ph[hsh(xx,yy,zz)];j>=0;j=pn[j]) { if (j<=i||seen[j]==i||(held[i]&&held[j])||(held[j]&&g[j]==0)) continue;
        if ((int)floorf(x[j].x/sr)!=xx||(int)floorf(x[j].y/sr)!=yy||(int)floorf(x[j].z/sr)!=zz) continue; V d=sub(x[i],x[j]); if (dot(d,d)<sr*sr && np<n*60) { pair[2*np]=i; pair[2*np+1]=j; np++; } } } }
    memset(nor,0,n*12); for (int i=0;i<nt;i++) { int *t=T+3*i; V m=cross(sub(x[t[1]],x[t[0]]),sub(x[t[2]],x[t[0]])); for (int k=0;k<3;k++) nor[t[k]]=add(nor[t[k]],m); } for (int i=0;i<n;i++) nor[i]=unit(nor[i]);
    for (int s=0;s<sub_;s++) { float t0=(float)s/sub_, t1=(float)(s+1)/sub_;
      for (int i=0;i<n;i++) { p[i]=x[i]; if (held[i]) { x[i]=mix(q0[i],q1[i],t1); continue; }
        v[i].y-=9.81f*dt; V r=sub(v[i],wind); float c=dot(r,nor[i]), k=.5f*rho*area[i]*fabsf(c)*w[i]*dt; v[i]=sub(v[i],mul(nor[i],c*k/(1+k))); v[i]=add(wind,mul(sub(v[i],wind),1-drag*dt)); v[i]=mul(v[i],calm); x[i]=add(x[i],mul(v[i],dt)); }
      for (int e=0;e<ne;e++) { int k=(s&1)?ne-1-e:e, a=E[2*k], b=E[2*k+1]; float ww=w[a]+w[b]; if (ww==0) continue; V d=sub(x[a],x[b]); float l=sqrtf(dot(d,d)), C=l-L[k]; if (l<1e-9f) continue; float q=-C/((ww+(C>0?a1:a2))*l);
        x[a]=add(x[a],mul(d,q*w[a])); x[b]=sub(x[b],mul(d,q*w[b])); }
      for (int e=0;e<nb;e++) { int k=(s&1)?nb-1-e:e; int *q=Q+4*k; float *c=K+5*k; V d=add(add(mul(x[q[0]],c[0]),mul(x[q[1]],c[1])),add(mul(x[q[2]],c[2]),mul(x[q[3]],c[3]))); float sum=0; for (int j=0;j<4;j++) sum+=w[q[j]]*c[j]*c[j]; float a=c[4]/(3*B)/(dt*dt), l=-1/(sum+a);
        for (int j=0;j<4;j++) x[q[j]]=add(x[q[j]],mul(d,l*w[q[j]]*c[j])); }
      for (int k=0;k<np;k++) { int a=pair[2*k], b=pair[2*k+1]; V d=sub(x[a],x[b]); float l2=dot(d,d); if (l2>=self*self||l2<1e-12f) continue; float l=sqrtf(l2), ww=w[a]+w[b]; if (ww==0) continue; float q=(self-l)/l/ww*.6f; x[a]=add(x[a],mul(d,q*w[a])); x[b]=sub(x[b],mul(d,q*w[b]));
        V r=sub(sub(x[a],p[a]),sub(x[b],p[b])); r=sub(r,mul(d,dot(r,d)/l2)); float m=mu2/ww; x[a]=sub(x[a],mul(r,m*w[a])); x[b]=add(x[b],mul(r,m*w[b])); }
      /* straps and chest stay near their place on the trunk */
      for (int i=0;i<n;i++) if (leash[i]>0) { V q=mix(q0[i],q1[i],t1), d=sub(x[i],q); float l=sqrtf(dot(d,d)); if (l>leash[i]) x[i]=sub(x[i],mul(d,fminf(.3f*(l-leash[i]),.0015f)/l)); }
      for (int c=1;c>=0;c--) if (c==0||arms) for (int i=0;i<n;i++) { int t=hit[2*i+c]; if (t<0) continue; int *q=BT+3*t; float u,z; V a=mix(b0[q[0]],b1[q[0]],t1), b=mix(b0[q[1]],b1[q[1]],t1), e=mix(b0[q[2]],b1[q[2]],t1);
        V h=nearestOn(x[i],a,b,e,&u,&z); float y=1-u-z; V m=unit(add(add(mul(mix(n0[q[0]],n1[q[0]],t1),y),mul(mix(n0[q[1]],n1[q[1]],t1),u)),mul(mix(n0[q[2]],n1[q[2]],t1),z))); V away=sub(x[i],h); float d=dot(away,m), push=thick-d; if (push<=0||dot(away,away)-d*d>(d<0?d*d+1e-4f:1e-4f)) continue; /* beside the triangle, not over it */
        if (push>.01f) push=.01f; /* deep points come out over a few steps, not in one jump */
        x[i]=add(x[i],mul(m,push)); V was=add(add(mul(mix(b0[q[0]],b1[q[0]],t0),y),mul(mix(b0[q[1]],b1[q[1]],t0),u)),mul(mix(b0[q[2]],b1[q[2]],t0),z)); V r=sub(sub(x[i],p[i]),sub(h,was)); r=sub(r,mul(m,dot(r,m))); float l=sqrtf(dot(r,r)); if (l>1e-9f) x[i]=sub(x[i],mul(r,fminf(1,(c?.25f*mu:g[i]?mu:2.2f*mu)*push/l))); }
      for (int i=0;i<n;i++) { v[i]=mul(sub(x[i],p[i]),1/dt); float l=dot(v[i],v[i]); if (l>144) v[i]=mul(v[i],12/sqrtf(l)); }
    }
    /* inner friction of the cloth: neighbours share a little speed, which stops shaking */
    for (int r=0;r<2;r++) { memset(dv,0,n*12); memset(dw,0,n*4); for (int e=0;e<ne;e++) { int a=E[2*e], b=E[2*e+1]; dv[a]=add(dv[a],v[b]); dv[b]=add(dv[b],v[a]); dw[a]++; dw[b]++; } for (int i=0;i<n;i++) if (!held[i]) v[i]=mix(v[i],mul(dv[i],1/dw[i]),visc); }
    if (f==rest-1||f>=first) fwrite(x,12,n,out);
    double m=0, st=0; for (int i=0;i<n;i++) { float l=dot(v[i],v[i]); if (l>m) m=l; } for (int e=0;e<ne;e++) { V d=sub(x[E[2*e]],x[E[2*e+1]]); double l=sqrtf(dot(d,d))/L[e]; if (l>st) st=l; } if (f%100==0||f==rest-1) printf("frame %d fastest %.2f m/s most stretch %.2f pairs %d\n", f, sqrt(m), st, np); if (st>worst&&f>=first) worst=st;
  }
  printf("worst stretch in the shot %.2f\n", worst); fclose(out); return 0; }
'''
CLOTH = dict(stretch=1.5e-3, squash=9e-3, bend=1.6e-5, air_density=.8, air_follow=.45, thick=.0045, self=.0098, rub=.30, inner=.03, drag=.35, rub2=.06)
WEIGHT = .15                    # kg per square metre
STEPS = 10
LEASH = (1.06, 1.12, 1.19, 1.27, 1.36), (.100, .060, .035, .020, .012)  # height on the body, and how far the jersey may slide there


def quat(R):
    from mathutils import Matrix
    return Matrix(R.tolist()).to_quaternion()


def sim(who):
    d = np.load(os.path.join(KIT, 'sew.npz')); names, M = load_bones()[who]; co, W = d['co'], d['W']; used = W.sum(0) > 1e-6
    pel = int(np.argmax(W[np.argmin(np.linalg.norm(co - [0, .95, .1], axis=1))])); S = float(np.cbrt(np.linalg.det(M[0, pel, :3, :3])))
    print(who, 'size', round(S, 4)); n = len(d['X'])
    # Start from the rest pose, then walk every bone to the first frame of the shot.
    home = np.zeros((len(names), 4, 4)); home[:, 3, 3] = 1; home[:, :3, :3] = np.eye(3) * S; mid = (co * W[:, [pel]]).sum(0) / W[:, pel].sum()
    goal = M[0, pel, :3, :3] @ mid + M[0, pel, :3, 3]; home[:, :3, 3] = np.array([goal[0], 0, goal[2]]) - np.array([mid[0], 0, mid[2]]) * S
    path = []
    for f in range(REST + MOVE + HOLD):
        t = np.clip((f - REST) / MOVE, 0, 1); t = t * t * t * (t * (6 * t - 15) + 10); m = home.copy()
        if t > 0:
            for b in np.where(used)[0]:
                c = (co * W[:, [b]]).sum(0) / W[:, b].sum(); G = M[0, b]; U, D, Vt = np.linalg.svd(G[:3, :3]); R = U @ Vt; K = R.T @ G[:3, :3]
                r = np.array(quat(np.eye(3)).slerp(quat(R), t).to_matrix()); m[b, :3, :3] = r @ (np.eye(3) * S * (1 - t) + K * t)
                m[b, :3, 3] = (home[b, :3, :3] @ c + home[b, :3, 3]) * (1 - t) + (G[:3, :3] @ c + G[:3, 3]) * t - m[b, :3, :3] @ c
        path.append(m)
    path = np.concatenate([np.array(path), M]); nf = len(path)
    body = np.stack([skin(co, W, m) for m in path]).astype('<f4'); held = d['held']; pins = np.zeros((nf, n, 3), '<f4'); hx, hw = d['X'][held], d['hw'][held]
    for f, m in enumerate(path): pins[f, held] = skin(hx, hw, m)
    # The upper jersey may slide only so far from its place on the trunk: little at the straps, more toward the waist, freely below.
    trunk = np.array([str(b) in ('pelvis', 'spine', 'neck') or str(b).startswith('clavicle') for b in names]); y = d['X'][:, 1]; on = (d['g'] == 0) & (y > LEASH[0][0]) & ~held
    keep = (W[:, trunk].sum(1) > .3)[d['tris']].all(1); LW = np.zeros((n, len(names))); LW[on], _ = nearest(co, d['tris'][keep], W * trunk + 1e-9, d['X'][on]); m = on[d['E']].all(1); a, b = d['E'][m].T; deg = np.maximum(1, np.bincount(np.r_[a, b], minlength=n))[:, None]
    for _ in range(25): LW = .5 * LW + .5 * np.stack([np.bincount(a, LW[b, k], n) + np.bincount(b, LW[a, k], n) for k in range(LW.shape[1])], 1) / deg
    LW = LW[on] / LW[on].sum(1, keepdims=True); leash = np.where(on, np.interp(y, *LEASH) * S, 0)
    for f, m in enumerate(path): pins[f, on] = skin(d['X'][on], LW, m)
    x0 = d['X'] * S + home[pel, :3, 3]; area = d['mass'] * S * S; w = np.where(held, 0, 1 / (area * WEIGHT)); E, L0, Q = d['E'], d['L0'], d['bend']; order = np.random.default_rng(1).permutation(len(E)); E, L0 = E[order], L0[order]
    Q = Q[np.random.default_rng(2).permutation(len(Q))]; bt = d['tris']; cls = (d['is_arm'][bt].sum(1) > 1).astype('<i4')
    c = CLOTH; head = np.array([n, len(E), len(Q), len(d['F']), len(co), len(bt), nf, REST, REST + MOVE + HOLD, STEPS], '<i4')
    par = np.array([S, c['stretch'], c['squash'], c['bend'], c['air_density'], c['air_follow'], c['thick'], c['self'] * S, c['rub'], c['inner'], c['drag'], c['rub2'], FPS, 0, 0, 0], '<f4')
    K = np.concatenate([Q[:, 4:8], Q[:, 8:9] * S * S], 1).astype('<f4'); path_in, path_out = os.path.join(KIT, who + '.in'), os.path.join(KIT, who + '.out')
    with open(path_in, 'wb') as o:
        for a in (head, par, x0.astype('<f4'), w.astype('<f4'), d['g'].astype('<i4'), E.astype('<i4'), (L0 * S).astype('<f4'), Q[:, :4].astype('<i4'), K, d['F'].astype('<i4'), bt.astype('<i4'), cls, held.astype('<i4'), area.astype('<f4'), body, pins, leash.astype('<f4')): o.write(np.ascontiguousarray(a).tobytes())
    print(subprocess.run([os.path.join(KIT, 'cloth'), path_in, path_out], capture_output=True, text=True).stdout); os.remove(path_in)
    X = np.fromfile(path_out, '<f4').reshape(-1, n, 3); os.remove(path_out); np.savez(os.path.join(KIT, who + '.npz'), rest=(X[0] - home[pel, :3, 3]) / S, shot=X[1:], S=S)


# --- Files ---------------------------------------------------------------------------------------------------------------
def glb(path, meshes):
    """A small GLB writer that keeps the point order, so kit.glb and the .bin files agree."""
    blob, views, acc, out, nodes = b'', [], [], [], []

    def put(a, kind, target, bounds=False):
        nonlocal blob
        blob += b'\0' * (-len(blob) % 4); views.append(dict(buffer=0, byteOffset=len(blob), byteLength=a.nbytes, target=target)); blob += a.tobytes()
        e = dict(bufferView=len(views) - 1, componentType={'f': 5126, 'H': 5123, 'B': 5121}[a.dtype.char], count=len(a), type=kind)
        if a.dtype.char == 'B' and kind == 'VEC4' and bounds is None: e['normalized'] = True
        if bounds: e['min'], e['max'] = a.min(0).tolist(), a.max(0).tolist()
        acc.append(e); return len(acc) - 1

    for m in meshes:
        at = dict(POSITION=put(m['p'].astype('<f4'), 'VEC3', 34962, True), NORMAL=put(m['n'].astype('<f4'), 'VEC3', 34962), TEXCOORD_0=put(m['uv'].astype('<f4'), 'VEC2', 34962), JOINTS_0=put(m['j'].astype('B'), 'VEC4', 34962),
                  WEIGHTS_0=put(m['w'].astype('<f4'), 'VEC4', 34962), _SIM=put(m['sim'].astype('<f4'), 'VEC4', 34962))
        out.append(dict(name=m['name'], primitives=[dict(attributes=at, indices=put(m['tri'].astype('<u2').ravel(), 'SCALAR', 34963))], extras=m['extras'])); nodes.append(dict(name=m['name'], mesh=len(out) - 1))
    blob += b'\0' * (-len(blob) % 4)
    js = json.dumps(dict(asset=dict(version='2.0', generator='kit.py'), scene=0, scenes=[dict(nodes=list(range(len(nodes))))], nodes=nodes, meshes=out, accessors=acc, bufferViews=views, buffers=[dict(byteLength=len(blob))]), separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    with open(path, 'wb') as f: f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(blob)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(blob), 0x004E4942) + blob)


def normals(X, F):
    n = np.zeros_like(X); m = np.cross(X[F[:, 1]] - X[F[:, 0]], X[F[:, 2]] - X[F[:, 0]])
    for k in range(3): np.add.at(n, F[:, k], m)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


LIP = .0022                     # thickness of the folded hems


def pack(out):
    d = np.load(os.path.join(KIT, 'sew.npz')); names = [str(n) for n in d['names']]; lines = json.load(open(os.path.join(KIT, 'lines.json')))
    rest = np.load(os.path.join(KIT, 'klay.npz'))['rest'].astype(np.float64); g, gr, sim_, T, F, UV, E = d['g'], d['gr'], d['sim'], d['T'], d['F'], d['UV'], d['E']; nor = normals(rest, F)
    keep = ~d['is_arm'][d['tris']].all(1); W, _ = nearest(d['co'], d['tris'][keep], d['W'], rest)
    # On the chest and back the jersey follows the skin. The top of the straps hangs from the collar bones: following the upper arm would crumple it.
    trunk = np.array([n in ('pelvis', 'spine', 'neck') or n.startswith('clavicle') for n in names]); on = trunk[d['W'].argmax(1)][d['tris']].any(1) & keep
    top_ = g == 0; WT, _ = nearest(d['co'], d['tris'][on], d['W'] * trunk + 1e-9, rest[top_]); up = np.clip((rest[top_][:, 1] - 1.31) / .08, 0, 1)[:, None]; W[top_] += up * (WT / WT.sum(1, keepdims=True) - W[top_])
    a, b = E.T; deg = np.bincount(np.r_[a, b], minlength=len(g))[:, None]
    for _ in range(14): W = .5 * W + .5 * np.stack([np.bincount(a, W[b, k], len(g)) + np.bincount(b, W[a, k], len(g)) for k in range(W.shape[1])], 1) / deg
    W[d['held']] = d['hw'][d['held']]; top = np.argsort(-W, 1)[:, :4]; tw = np.take_along_axis(W, top, 1); tw /= tw.sum(1, keepdims=True); used = np.unique(top[tw > .002]); to = np.zeros(len(names), int); to[used] = np.arange(len(used)); tj = np.where(tw > .002, to[top], 0); tw = np.where(tw > .002, tw, 0); tw /= tw.sum(1, keepdims=True)
    meshes, first = [], [0, int((g == 0).sum())]
    for k, name in enumerate(('jersey', 'shorts')):
        m = gr == k; base = int(np.argmax(m)); s = sim_[m]; tri = T[gr[T[:, 0]] == k] - base; uv = UV[m]
        # Edges that belong to one triangle only are the hems. Each gets a thin lip, so the cloth has a thickness.
        side = {}
        for t in tri:
            for q in range(3):
                i, j = t[q], t[(q + 1) % 3]; key = (min(s[i], s[j]), max(s[i], s[j])); side.setdefault(key, []).append((i, j))
        edge = [v[0] for v in side.values() if len(v) == 1]; nxt = {s[i]: s[j] for i, j in edge}; prv = {s[j]: s[i] for i, j in edge}; extra, ntri, know = [], [], {}
        def lip(i, low):
            if (i, low) not in know: know[i, low] = len(s) + len(extra); extra.append((s[i], prv.get(s[i], s[i]), nxt.get(s[i], s[i]), -LIP if low else 0, uv[i]))
            return know[i, low]
        for i, j in edge:
            if d['held'][s[i]] and k == 0: continue
            p, q, r, o = lip(i, 0), lip(j, 0), lip(j, 1), lip(i, 1); ntri += [(q, p, o), (q, o, r)]
        local = lambda v: v - first[k]
        info = np.r_[np.stack([local(s), np.full(len(s), -1), np.full(len(s), -1), np.zeros(len(s))], 1), np.array([(local(e[0]), local(e[1]), local(e[2]), e[3]) for e in extra])]
        S0 = info[:, 0].astype(int) + first[k]; P = rest[S0] + nor[S0] * info[:, 3:4]; N = nor[S0].copy(); L = info[:, 1] >= 0
        tan = rest[info[L, 2].astype(int) + first[k]] - rest[info[L, 1].astype(int) + first[k]]; c = np.cross(tan, N[L]); N[L] = c / np.maximum(np.linalg.norm(c, axis=1, keepdims=True), 1e-9)
        ext = dict(bones=[names[i] for i in used], points=int((g == k).sum()), lines=[dict(edge=a, side=b, at=c) for a, b, c in lines[name]])
        meshes.append(dict(name=name, p=P + nor[S0] * .003, n=N, uv=np.r_[uv, np.array([e[4] for e in extra])], j=tj[S0], w=tw[S0], sim=info, tri=np.r_[tri, np.array(ntri)], extras=ext)); print(name, 'drawn points', len(P), 'triangles', len(meshes[-1]['tri']))
    glb(os.path.join(out, 'kit.glb'), meshes)

    for who in ('klay', 'ray'):
        X = np.load(os.path.join(KIT, who + '.npz'))['shot'].astype(np.float64); nf = len(X); head, body = dict(frames=nf, fps=FPS, start=-.9, parts=[]), b''

        def put(a):
            nonlocal body
            body += b'\0' * (-len(body) % 4); at = len(body); body += np.ascontiguousarray(a).tobytes(); return at
        for k, name in enumerate(('jersey', 'shorts')):
            Y = X[:, g == k]; ref = Y[0] - Y[0].mean(0); Rs = np.tile(np.eye(3), (nf, 1, 1)); C = Y.mean(1)
            for _ in range(4):   # the turn and place of the whole garment are kept apart from its folds
                H = np.einsum('fvi,vj->fij', Y - C[:, None], ref); U, _, Vt = np.linalg.svd(H); D = np.tile(np.eye(3), (nf, 1, 1)); D[:, 2, 2] = np.linalg.det(U @ Vt); Rs = U @ D @ Vt; Z = np.einsum('fji,fvj->fvi', Rs, Y - C[:, None]); ref = Z.mean(0)
            A = (Z - ref).reshape(nf, -1); u, s, vt = np.linalg.svd(A, full_matrices=False); n = COMPS[k]; coef, B = u[:, :n] * s[:n], vt[:n]
            big = np.abs(coef).max(0); cs = big / 32767; cq = np.round(coef / cs); step = np.maximum(ERR / big, np.abs(B).max(1) / 32767); q = np.round(B / step[:, None])  # the same small error from every component, so the weak ones pack to almost nothing
            back = (cq * cs) @ (q * step[:, None]) + ref.ravel(); err = np.linalg.norm((back - Z.reshape(nf, -1)).reshape(nf, -1, 3), axis=2) * 1000
            print(who, name, n, 'components, error mm: rms %.2f, 99%% %.2f, worst %.2f' % (np.sqrt((err ** 2).mean()), np.percentile(err, 99), err.max()))
            quats = np.array([tuple(quat(r)) for r in Rs])[:, [1, 2, 3, 0]]
            for f in range(1, nf): quats[f] *= np.sign(quats[f] @ quats[f - 1])
            head['parts'].append(dict(name=name, points=Y.shape[1], comps=n, mean=put(ref.astype('<f4')), turn=put(quats.astype('<f4')), place=put(C.astype('<f4')), step=(step * 1).tolist(), coefStep=cs.tolist(),
                                      coef=put(cq.astype('<i2')), basis=put(np.stack([(q.astype('<i2').view('B').reshape(n, -1, 2))[:, :, h] for h in (0, 1)]))))
        js = json.dumps(head, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4); p = os.path.join(out, f'kit-{who}.bin')
        with open(p, 'wb') as f: f.write(zlib.compress(struct.pack('<I', len(js)) + js + body, 9))
        print(p, os.path.getsize(p))


COMPS, ERR = (64, 60), .0005


if STAGE == 'sew': sew()
elif STAGE == 'sim': sim(ARGS[2])
elif STAGE == 'solver': open(os.path.join(KIT, 'cloth.c'), 'w').write(SOLVER)
elif STAGE == 'pack': pack(ARGS[2])
