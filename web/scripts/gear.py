# What the Somatic athlete can wear: headbands, headphones, caps and shoes. Every shape is a formula, like the body in figure.py.
# Run: ~/.venvs/omni/bin/python -I web/scripts/gear.py   (needs numpy). Writes src/cloud/assets/gear.bin/.json and a lighter gear-far.
# Add piece names to build only those and check them without writing: ... gear.py runner band
import sys, json, heapq
from pathlib import Path
from concurrent.futures import ProcessPoolExecutor
sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
import figure as F
from figure import L, unit, ell, cone, un, both, cut, ss, curve, sym, nets, NAMES, OUT
X, Y, Z = np.eye(3)
clip = np.clip

# ---- tools
def true(k, p, e=3e-4):
    """Turns any smooth measure that is zero on the surface into metres from it."""
    g = np.stack([k(p + d) - k(p - d) for d in np.eye(3) * e], 1) / (2 * e); return k(p) / (L(g, axis=1) + 1e-6)
def ribbon(p, pts, across, w, t, r=None, n=36):
    """A flat strip along a smooth line: half width w and half thickness t, both may change along it."""
    pts, across = np.array(pts, float), np.array(across, float); T = np.linspace(0, 1, len(pts)); s = np.linspace(0, 1, n)
    C = np.stack([curve(s, T, pts[:, i]) for i in range(3)], 1); A = np.stack([curve(s, T, across[:, i]) for i in range(3)], 1)
    D = np.gradient(C, axis=0); D /= L(D, axis=1, keepdims=True); A -= (A * D).sum(1, keepdims=True) * D; A /= L(A, axis=1, keepdims=True)
    W, H = (np.interp(s, np.linspace(0, 1, len(np.atleast_1d(v))), np.atleast_1d(v)) for v in (w, t)); out = []
    for q in np.array_split(p, max(1, len(p) // 9000)):
        v = q[:, None] - C[None, :-1]; e = C[1:] - C[:-1]; u = clip((v * e).sum(2) / (e * e).sum(1), 0, 1); i = L(v - u[..., None] * e, axis=2).argmin(1); u = u[np.arange(len(q)), i]
        mix = lambda a: a[i] + (a[i + 1] - a[i]) * (u[:, None] if a.ndim > 1 else u)
        v = q - mix(C); a, d = mix(A), mix(D); b = np.cross(d, a); hw, ht = mix(W), mix(H); k = np.minimum(ht * .98, r or 9)
        x, y, z = abs((v * a).sum(1)) - hw + k, abs((v * b).sum(1)) - ht + k, abs((v * d).sum(1))
        out.append(np.sqrt(np.maximum(x, 0)**2 + np.maximum(y, 0)**2 + z * z) + np.minimum(np.maximum(x, y), 0) - k)
    return np.concatenate(out)
def cord(pts, r, flat=1., k=6, up=None):
    """A closed round or flat cord along points, made straight as triangles."""
    P = np.array(pts, float); n = len(P); D = np.gradient(P, axis=0); D /= L(D, axis=1, keepdims=True); O = np.array(up, float) * np.ones((n, 1)); O -= (O * D).sum(1, keepdims=True) * D; O /= L(O, axis=1, keepdims=True); S = np.cross(D, O)
    a = np.arange(k) / k * 2 * np.pi; ca, sa = np.cos(a)[None, :, None], np.sin(a)[None, :, None]; V = P[:, None] + O[:, None] * ca * r * flat + S[:, None] * sa * r; N = O[:, None] * ca / flat + S[:, None] * sa; N /= L(N, axis=2, keepdims=True)
    I = np.arange(n * k).reshape(n, k); J = np.roll(I, -1, 1); q = np.stack([I[:-1], J[:-1], J[1:], I[1:]], -1).reshape(-1, 4); T = [q[:, [0, 1, 2]], q[:, [0, 2, 3]]]
    T += [np.stack([np.full(k, n * k), J[0], I[0]], 1), np.stack([np.full(k, n * k + 1), I[-1], J[-1]], 1)]
    return np.concatenate([V.reshape(-1, 3), P[[0, -1]]]), np.concatenate([N.reshape(-1, 3), -D[[0]], D[[-1]]]), np.concatenate(T)

def lighten(P, T, shade, goal):
    """Takes points away where the surface is flat and keeps them where it bends or the shade changes. The surface stays closed."""
    P = [tuple(v) for v in P.tolist()]; F_ = [list(t) for t in T.tolist()]; at = [set() for _ in P]
    for i, t in enumerate(F_):
        for v in t: at[v].add(i)
    A = np.array(P); a, b, c = (A[T[:, i]] for i in range(3)); n = np.cross(b - a, c - a); ar = L(n, axis=1); n /= ar[:, None] + 1e-20; d = -(n * a).sum(1); ar /= 6
    q = np.stack([n[:, 0]**2, n[:, 0]*n[:, 1], n[:, 0]*n[:, 2], n[:, 0]*d, n[:, 1]**2, n[:, 1]*n[:, 2], n[:, 1]*d, n[:, 2]**2, n[:, 2]*d, d*d, np.ones(len(d))], 1) * ar[:, None]
    Q = np.zeros((len(P), 11)); [np.add.at(Q, T[:, i], q) for i in range(3)]; Q = [tuple(v) for v in Q.tolist()]; shade = shade.tolist(); stamp = [0] * len(P); live = len(F_); heap = []
    def cost(a, b):
        q = [u + v for u, v in zip(Q[a], Q[b])]; A, B = P[a], P[b]; best = None; k = q[10]; far = (A[0]-B[0])**2 + (A[1]-B[1])**2 + (A[2]-B[2])**2
        m00, m01, m02, m11, m12, m22 = q[0] + 1e-3*k, q[1], q[2], q[4] + 1e-3*k, q[5], q[7] + 1e-3*k; M = tuple((u + v) / 2 for u, v in zip(A, B)); r = (1e-3*k*M[0] - q[3], 1e-3*k*M[1] - q[6], 1e-3*k*M[2] - q[8])
        c0, c1, c2 = m11*m22 - m12*m12, m02*m12 - m01*m22, m01*m12 - m02*m11; det = m00*c0 + m01*c1 + m02*c2; tries = [A, B, M]
        if abs(det) > 1e-30:
            c3, c4, c5 = m00*m22 - m02*m02, m01*m02 - m00*m12, m00*m11 - m01*m01; o = ((c0*r[0] + c1*r[1] + c2*r[2]) / det, (c1*r[0] + c3*r[1] + c4*r[2]) / det, (c2*r[0] + c4*r[1] + c5*r[2]) / det)
            if (o[0]-M[0])**2 + (o[1]-M[1])**2 + (o[2]-M[2])**2 < far: tries.append(o)
        for v in tries:
            x, y, z = v; e = q[0]*x*x + 2*q[1]*x*y + 2*q[2]*x*z + 2*q[3]*x + q[4]*y*y + 2*q[5]*y*z + 2*q[6]*y + q[7]*z*z + 2*q[8]*z + q[9]
            if best is None or e < best[0]: best = (e, v)
        return max(best[0], 0) + k * (1.2e-4 * far + 1.5e-6 * (shade[a] - shade[b])**2), best[1]
    E = np.unique(np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), 1), axis=0).tolist()
    for a, b in E: e, v = cost(a, b); heap.append((e, a, b, 0, 0, v))
    heapq.heapify(heap); near = lambda v: {u for i in at[v] for u in F_[i]} - {v}
    def turned(v, other, to):
        for i in at[v]:
            t = F_[i]
            if other in t: continue
            o = [P[u] for u in t]; m = [to if u == v else P[u] for u in t]; c = []
            for a, b, d in (o, m): ux, uy, uz, vx, vy, vz = b[0]-a[0], b[1]-a[1], b[2]-a[2], d[0]-a[0], d[1]-a[1], d[2]-a[2]; c.append((uy*vz - uz*vy, uz*vx - ux*vz, ux*vy - uy*vx))
            p, r = c; dot = p[0]*r[0] + p[1]*r[1] + p[2]*r[2]; lp, lr = (p[0]**2+p[1]**2+p[2]**2)**.5, (r[0]**2+r[1]**2+r[2]**2)**.5; long = max((m[j][0]-m[j-1][0])**2 + (m[j][1]-m[j-1][1])**2 + (m[j][2]-m[j-1][2])**2 for j in range(3))
            if dot < .35 * lp * lr or lr < .06 * long: return True
        return False
    while live > goal and heap:
        e, a, b, sa, sb, v = heapq.heappop(heap)
        if stamp[a] != sa or stamp[b] != sb or not at[a] or not at[b]: continue
        if len(near(a) & near(b)) != 2 or turned(a, b, v) or turned(b, a, v): continue
        for i in list(at[b]):
            t = F_[i]
            if a in t:
                for u in t: at[u].discard(i)
                F_[i] = None; live -= 1
            else: t[t.index(b)] = a; at[a].add(i)
        ka, kb = Q[a][10], Q[b][10]; shade[a] = (shade[a] * ka + shade[b] * kb) / (ka + kb); at[b] = set(); P[a] = v; Q[a] = tuple(u + w for u, w in zip(Q[a], Q[b])); stamp[a] += 1; stamp[b] += 1
        for u in near(a): e, v = cost(a, u); heapq.heappush(heap, (e, a, u, stamp[a], stamp[u], v))
    T = np.array([t for t in F_ if t]); use, T = np.unique(T, return_inverse=True); return np.array(P)[use], T.reshape(-1, 3)

# ---- headband: a soft knit strip on the helmet, higher in front so it clears the visor, with a small knot behind
def headline(p): return p[:, 1] - 1.6865 - .235 * (p[:, 2] - .02)      # height over the line the band follows
def on_skin(p, line, e=4e-4):
    """Height off the helmet, and the distance from a line measured along the helmet, so an edge stands square on it."""
    h = F.head(p); n = np.stack([F.head(p + d) - F.head(p - d) for d in np.eye(3) * e], 1); n /= L(n, axis=1, keepdims=True) + 1e-9; q = p - n * h[:, None]
    g = np.stack([line(q + d) - line(q - d) for d in np.eye(3) * e], 1) / (2 * e); g -= (g * n).sum(1, keepdims=True) * n; return h, line(q) / (L(g, axis=1) + .05)
def band(p):
    h, s = on_skin(p, headline); a = abs(np.arctan2(p[:, 0], -(p[:, 2] - .02))); back = ss(1.0, .15, a); w = .0145 - .0040 * back; t = clip(s / w, -1.2, 1.2)
    soft = .0046 - .0012 * t**4 - .0006 * np.exp(-((abs(s) - w + .0040) / .0009)**2) + .0010 * back * (np.sin(t * 7 + 2.5 * a) + .5 * np.sin(t * 12 - 4 * a)) * ss(1.2, .8, abs(t))
    return both(both(h - .0007 - soft, abs(s) - w, .0030), .0006 - h, .0005)
def on_head(d, y, lift=0., z0=.02):
    """The point on the helmet that way at that height, pushed out by lift."""
    s, e = 0., .3; o = np.array([0, y, z0]); d = unit(np.array([d[0], 0, d[1]]))
    for _ in range(40): m = (s + e) / 2; s, e = (m, e) if F.head((o + d * m)[None])[0] < lift else (s, m)
    return o + d * s
KNOT = on_head((0, -1), 1.6865 - .235 * .078, .0068)
def knot(p):
    q = p - KNOT; d = ell(q, (0, 0, .001), (.0165, .0135, .0105)); wrap = q[:, 0] * .93 + q[:, 1] * .36
    d = un(d, ell(q, (.001, 0, -.0035), (.0085, .0150, .0095)), .0030); d = d + .0010 * np.exp(-((wrap - .0088) / .0016)**2) + .0010 * np.exp(-((wrap + .0088) / .0016)**2) - .0005 * np.sin(wrap * 1500) * np.exp(-(wrap / .006)**2)
    return both(d, .0006 - F.head(p), .0006)
def tail(p, side, long, out, bow):
    k = KNOT; pts = [k + [side * .003, -.003, 0], k + [side * .010, -.013, -.006 - out], k + [side * (.0145 + bow), -.030, -.0085 - out], k + [side * (.0165 + bow), -.030 - long * .5, -.0070 - out], k + [side * .0215, -.030 - long, -.0095 - out * 1.5]]
    return ribbon(p, pts, [(1, .35 * side, 0), (1, .28 * side, .20 * side), (1, .16 * side, .26 * side), (1, .10 * side, .12 * side), (1, .16 * side, 0)], [.0050, .0082, .0098, .0106, .0112], [.0032, .0021, .0018, .0018, .0017], .0015)
def tails(p): return both(np.minimum(tail(p, 1, .044, .0010, .0015), tail(p, -1, .030, .0025, 0)), .0008 - F.head(p), .0006)

# ---- shoes. The left one, in its own directions: x to the outside, y up, z toward the toes, from below the heel joint.
R3 = np.stack([F.V, Y, F.U]); HEEL = F.H * [1, 0, 1]
shoe = lambda p: (p - HEEL) @ R3.T
world = lambda q: q @ R3 + HEEL
def tip(z, z0, z1, za, zb): return np.maximum(np.maximum((z - z0) / (z1 - z0), 0), np.maximum((za - z) / (za - zb), 0))      # 1 at the toe and at the heel
def plan(x, z, W, C, ends, n=2.5, grow=0.):
    """The outline seen from above, in metres."""
    def k(x, z): return ((abs(x - curve(z, *C)) / (curve(z, *W) + grow) + 1e-9)**n + (tip(z, *ends) + 1e-9)**n)**(1 / n) - 1
    e = 3e-4; gx, gz = (k(x + e, z) - k(x - e, z)) / (2 * e), (k(x, z + e) - k(x, z - e)) / (2 * e); return k(x, z) / (np.sqrt(gx * gx + gz * gz) + .5)
def hull(q, W, C, TOP, y0, ends, lean, n=2.4, m=2.3):
    """The upper before anything is cut from it: walls that rise from the outline and close over the foot."""
    def k(q):
        x, y, z = q.T; z = z - curve(y, *lean) * ss(.05, -.02, z); hx = abs(x - curve(z, *C)) / curve(z, *W); hy = np.maximum(y - y0, 0) / np.maximum(curve(z, *TOP) - y0, .004)
        return (((hx + 1e-9)**n + (hy + 1e-9)**n)**(m / n) + (tip(z, *ends) + 1e-9)**m)**(1 / m) - 1
    return true(k, q)
def leg(q, t0, t1, r0, r1):
    """A cone round the shin, t along it from the knee to the ankle."""
    a, b = shoe(np.array([F.S0 + (F.S1 - F.S0) * t0, F.S0 + (F.S1 - F.S0) * t1])); return cone(q, a, b, r0, r1)

# the runner
RW = ([-.04, 0, .045, .08, .115, .15, .185, .215, .26], [.0365, .0392, .0418, .0408, .0415, .0452, .0455, .0425, .038]); RC = ([-.04, .06, .10, .15, .20, .26], [0, 0, .0005, .0015, -.0025, -.0095]); REND = (.180, .2465, .006, -.0372)
RTOP = ([-.04, .06, .072, .085, .10, .13, .16, .19, .215, .25], [.17, .150, .125, .1065, .0940, .0790, .0695, .0630, .0590, .0550]); LEAN = ([.02, .045, .07, .095, .115], [0, -.0005, .0035, .0085, .0055])
floor_r = lambda z: curve(z, [-.06, -.035, -.005, .02, .12, .15, .19, .225, .262], [.0165, .0062, .0004, 0, 0, .0010, .0072, .0165, .0290])
rail_r = lambda z: curve(z, [-.06, -.035, 0, .045, .09, .14, .19, .225, .262], [.0570, .0520, .0455, .0405, .0365, .0345, .0370, .0405, .0450])
seam_r = lambda z: curve(z, [-.06, -.03, .01, .06, .11, .16, .21, .262], [.0350, .0310, .0265, .0225, .0175, .0155, .0215, .0350])
heel_r = lambda z: ss(.045, -.045, z)
waist_r = lambda z: np.exp(-((z - .070) / .034)**2)
def outline_r(q): return plan(q[:, 0], q[:, 2], RW, RC, REND)
def low_side(y, z): s = clip((y - floor_r(z)) / (seam_r(z) - floor_r(z)), -.3, 1.3); return .0040 + .0030 * np.sin(np.pi * clip(s, 0, 1)) + .0010 * s + .0040 * heel_r(z) * (1 - .6 * s) - .0050 * waist_r(z) * (1 - .55 * s)
def foam_r(p):
    q = shoe(p); x, y, z = q.T; d2 = outline_r(q); m, hi = seam_r(z), rail_r(z); s = clip((y - m) / (hi - m), -.3, 1.3)
    top = both(both(d2 - (.0062 + .0026 * heel_r(z) * (1 - s) - .0034 * s * abs(s)**.5), y - hi, .0040), m + .0016 - y, .0022)
    low = both(both(d2 - low_side(y, z), y - m + .0016, .0024), floor_r(z) + .0026 - y, .0050); return top, low
def foam_top(p): return foam_r(p)[0]
def foam_low(p): return foam_r(p)[1]
def plate_r(p): q = shoe(p); x, y, z = q.T; return both(outline_r(q) - .0044 - .0020 * heel_r(z) - .0014 * waist_r(z), abs(y - seam_r(z)) - .0019, .0008)
def tread_r(p):
    q = shoe(p); x, y, z = q.T; lo = floor_r(z); d = both(both(outline_r(q) - low_side(lo + .002, z) + .0010, np.maximum(lo - y, y - lo - .0040), .0016), .021 - abs(z - .071 + 2.2 * x * x * 6), .003)
    c = np.mod(z + .32 * abs(x) , .0165) - .00825; return cut(d, np.maximum(abs(c) - .0011, y - lo - .0016), .0006)
def upper_hull(q): return hull(q, RW, RC, RTOP, .020, REND, LEAN)
mouth = lambda z: curve(z, [-.05, -.034, -.018, .01, .04, .066, .086, .11], [.1135, .1085, .0970, .0850, .0820, .0915, .1060, .130])      # the collar's edge
gap = lambda z: curve(z, [.07, .09, .13, .172], [.0185, .0160, .0115, .0085])                                      # half the opening under the laces
def throat(q): x, y, z = q.T; e = np.maximum(z - .160, 0); return np.maximum(np.sqrt((x - .0005)**2 + e * e) - gap(np.minimum(z, .165)), .066 - z)
def upper_r(p):
    q = shoe(p); x, y, z = q.T; u = upper_hull(q); open_ = y - mouth(z) ; puff = .0016 * np.exp(-((open_ + .009) / .007)**2) * ss(.075, .05, z)
    d = both(u - puff, open_, .0045); d = cut(d, throat(q), .0022); d = cut(d, both(u + .0052, mouth(z) - .020 - y, .004), .002); return both(d, .026 - y, .003)
def tongue_r(p):
    q = shoe(p); x, y, z = q.T; u = upper_hull(q); d = both(np.maximum(u + .0030 - .0010 * np.cos(np.minimum(abs(x) / .016, 1) * np.pi / 2), -(u + .0095)), np.sqrt((x / 1.)**2) - gap(z) - .0050, .003)
    return both(d, np.maximum(y - .1125 + 14 * x * x, .0835 - z), .0030)
def sock(q, top):
    d = leg(q, .90, 1.02, .0327, .0348); return both(d, (q[:, 1] - top), .0022)
def sock_r(p):
    q = shoe(p); x, y, z = q.T; low = both(upper_hull(q) + .0046, y - mouth(z) + .0125, .006); return both(both(both(un(leg(q, .88, 1.02, .0326, .0346), low, .024), y - .0885, .0024), .040 - y, .003), upper_hull(q) + .0016, .002)
def saddle_r(p):
    q = shoe(p); x, y, z = q.T; u = upper_hull(q); c = abs(x - .0005); eye = throat(q) - .0110
    mid = .100 + .55 * (.075 - y) * ss(.02, .1, z); arm = np.maximum(abs(z - mid) - .0125 - .25 * np.maximum(.060 - y, 0), y - .10)
    return cut(both(both(abs(u - .0002) - .0011, both(both(un(eye, arm, .014), 1 * (.072 - z), .004), .032 - y, .002), .0009), y - mouth(z) + .001, .001), throat(q), .0009)
def counter_r(p):
    q = shoe(p); x, y, z = q.T; u = upper_hull(q); return both(both(abs(u - .0002) - .0012, np.maximum(z - .024 + .55 * (y - .045), y - .0765 + .3 * np.maximum(z, -.03)), .0010), .034 - y, .002)
def loop_r(p):
    q = shoe(p); return ribbon(q, [(0, .099, -.0245), (0, .1095, -.0290), (0, .1145, -.0345), (0, .1085, -.0402), (0, .092, -.0405), (0, .076, -.0385)], [X] * 6, [.0058], [.00105], .0008)
def on_upper(x, z, lift):
    a, b = .02, .16
    for _ in range(36): m = (a + b) / 2; a, b = (m, b) if upper_hull(np.array([[x, m, z]]))[0] < lift else (a, m)
    return np.array([x, a, z])
def laces(rows, width, lift, place, r=.0021, flat=.62, k=6, n=7):
    out = []
    for i, (za, zb) in enumerate(zip(rows[:-1], rows[1:])):
        for s in (-1, 1):
            pts = [place(s * u * width((za + zb) / 2 + (zb - za) / 2 * u) + .0005, (za + zb) / 2 + (zb - za) / 2 * u, lift + (.0013 if s > 0 else 0) * (1 - u * u) - .0042 * ss(.80, 1.0, abs(u))) for u in np.linspace(-1, 1, n)]; out.append((pts, r, flat, k))
    return out
def lace_r(far):
    return laces([.160, .1455, .131, .1165, .102, .0885], lambda z: gap(z) + .0062, .0016, on_upper, k=4 if far else 6, n=5 if far else 7)

one = F.one; head, foot = one('head'), one('foot.L')
# choice, piece, look, shape, corners of its box, grid, triangles near and far, bone, both sides. A shoe's box is in the shoe's own directions.
S_ = 'shoe'
PARTS = [
    ('band', 'strip', 'cloth', band, (-.11, 1.63, -.09), (.11, 1.74, .15), .0017, (5200, 1700), head, 0),
    ('band', 'knot', 'cloth', knot, KNOT - [.022, .020, .016], KNOT + [.022, .020, .016], .0010, (900, 300), head, 0),
    ('band', 'tails', 'cloth', tails, KNOT - [.05, .10, .045], KNOT + [.05, .012, .02], .0010, (1500, 500), head, 0),
    ('runner', 'foam', 'foam', foam_top, (-.065, .006, -.065), (.068, .066, .275), .0015, (1300, 420), foot, S_),
    ('runner', 'cushion', 'foam', foam_low, (-.065, -.004, -.065), (.068, .044, .275), .0015, (1300, 420), foot, S_),
    ('runner', 'plate', 'shell', plate_r, (-.065, .004, -.065), (.068, .048, .275), .0012, (620, 220), foot, S_),
    ('runner', 'tread', 'tread', tread_r, (-.065, -.004, -.065), (.068, .036, .275), .0012, (900, 260), foot, S_),
    ('runner', 'upper', 'joint', upper_r, (-.055, .02, -.055), (.058, .126, .262), .0017, (1500, 520), foot, S_),
    ('runner', 'tongue', 'joint', tongue_r, (-.034, .036, .056), (.034, .128, .182), .0015, (420, 150), foot, S_),
    ('runner', 'sock', 'joint', sock_r, (-.052, .034, -.045), (.052, .096, .110), .0017, (400, 150), F.w_ankle, S_),
    ('runner', 'saddle', 'black', saddle_r, (-.056, .026, .055), (.058, .118, .182), .0011, (700, 240), foot, S_),
    ('runner', 'counter', 'black', counter_r, (-.052, .028, -.055), (.052, .096, .040), .0011, (320, 110), foot, S_),
    ('runner', 'loop', 'accent', loop_r, (-.012, .066, -.050), (.012, .126, -.016), .0008, (220, 90), foot, S_),
    ('runner', 'laces', 'foam', lace_r, None, None, 0, None, foot, S_),
]
LOOKS = ['shell', 'black', 'joint', 'metal', 'accent', 'foam', 'cloth', 'tread']
HIDDEN = {'boot', 'instep', 'line', 'sole'}      # the body's own shoe, put away when another is worn
BODY = {'head': [p for p in F.PARTS if p[0] in ('helmet', 'visor', 'ear', 'neck')], 'foot': [p for p in F.PARTS if p[0] in ('ankle', 'anklering', 'shin', 'shincore')]}
def shade(choice, P, N):
    """Dark in the gaps: how close the other pieces and the body stand, read from their formulas."""
    mine = [p for p in PARTS if p[0] == choice]; body = BODY['foot' if any(p[9] == S_ for p in mine) else 'head']; occ = np.zeros(len(P)); tot = 0; two = lambda q: q
    for t, w in ((.0025, .8), (.006, 1.), (.014, 1.), (.032, .6)):
        q = P + N * t; d = np.min([p[3](sym(q) if p[9] == 1 else q) for p in mine if p[4] is not None] + [b[2](sym(q) if b[7] else q) for b in body], 0); occ += w * clip(1 - d / t, 0, 1); tot += w
        if any(p[9] == S_ for p in mine): occ += .6 * w * clip(1 - q[:, 1] / t, 0, 1) * (N[:, 1] < 0)
    return clip(1 - occ / tot, 0, 1)
def volume(P, T): return np.einsum('ij,ij->i', P[T[:, 0]], np.cross(P[T[:, 1]], P[T[:, 2]])).sum() / 6
def build(name):
    choice, piece, look, f, lo, hi, h, goals, bone, kind = next(p for p in PARTS if p[0] + '/' + p[1] == name); out = []
    if lo is None:
        for far in (0, 1):
            P, N, T = [], [], []; n = 0
            for pts, r, flat, k in f(far):
                C = np.array(pts); D = np.gradient(C, axis=0); up = np.stack([(upper_hull(C + d) - upper_hull(C - d)) for d in np.eye(3) * 4e-4], 1); p, m, t = cord(C, r, flat, k, up / L(up, axis=1, keepdims=True)); P.append(p); N.append(m); T.append(t + n); n += len(p)
            out.append((np.concatenate(P), np.concatenate(N), np.concatenate(T)))
    else:
        g = (lambda q: f(world(q))) if kind == S_ else f; P, N, T = nets(g, lo, hi, h); box = np.array([lo, hi], float); edge = min((P.min(0) - box[0]).min(), (box[1] - P.max(0)).min())
        if edge < h * .5: print('CHECK', name, 'reaches the side of its box', (P.min(0) - box[0]).round(4), (box[1] - P.max(0)).round(4))
        if volume(P, T) < 0: T = T[:, ::-1]
        a = shade(choice, world(P) if kind == S_ else P, N @ R3 if kind == S_ else N)
        grad = lambda P, w=4e-4: np.stack([(g(P + d) - g(P - d)) / (2 * w) for d in np.eye(3) * w], 1)
        for goal in goals:
            p, t = lighten(P, T, a, goal); start = p.copy()
            for _ in range(3): n = grad(p); p = p - (g(p)[:, None] * n / (L(n, axis=1)**2 + 1e-6)[:, None]).clip(-h, h)
            n = grad(p); n /= L(n, axis=1, keepdims=True) + 1e-9; bad = L(p - start, axis=1) > h * 1.5; p[bad] = start[bad]; out.append((p, n, t))
    done = []
    for P, N, T in out:
        if kind == S_: P, N = world(P), N @ R3
        if volume(P, T) < 0: T = T[:, ::-1]
        ao = shade(choice, P, N); w = np.zeros((len(P), len(NAMES)))
        for n, v in bone(P).items(): w[:, NAMES.index(n)] = v
        e = np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), 1); c = np.unique(e, axis=0, return_counts=True)[1]
        if (c % 2).any(): print('CHECK', name, (c % 2).sum(), 'edges are open')
        if (c > 2).sum() > 8: print('note', name, 'touches itself along', (c > 2).sum(), 'edges')
        if kind:
            n = len(P); m = w[:, [NAMES.index(x[:-1] + ('R' if x[-1] == 'L' else 'L')) if x[-2:] in ('.L', '.R') else i for i, x in enumerate(NAMES)]]
            P, N, T, w, ao = np.concatenate([P, P * [-1, 1, 1]]), np.concatenate([N, N * [-1, 1, 1]]), np.concatenate([T, T[:, ::-1] + n]), np.concatenate([w, m]), np.concatenate([ao, ao])
        done.append((choice, piece, look, P, N, T, w, ao))
    return done
def write(file, done):
    box = max(abs(r[3]).max() for r in done) * 1.0001; blob = b''; parts = []
    def add(a):
        nonlocal blob
        blob += b'\0' * (-len(blob) % 4); at = len(blob); blob += a.tobytes(); return at
    for choice in dict.fromkeys(p[0] for p in PARTS):
        for look in LOOKS:
            rs = [r for r in done if r[0] == choice and r[2] == look]; n = 0; tri = []
            if not rs: continue
            for r in rs: tri.append(r[5] + n); n += len(r[3])
            P, N, w, ao = (np.concatenate([r[k] for r in rs]) for k in (3, 4, 6, 7)); T = np.concatenate(tri); o = np.argsort(-w, 1)[:, :4]; w4 = np.take_along_axis(w, o, 1); w4 /= w4.sum(1, keepdims=True); o[w4 < 1e-3] = 0; wb = (w4 * 255).round().astype(int); wb[:, 0] += 255 - wb.sum(1)
            parts.append(dict(choice=choice, look=look, vertices=len(P), triangles=len(T), pos=add(np.concatenate([P / box * 32767, ao[:, None] * 32767], 1).round().astype('<i2')), nor=add(np.concatenate([N * 32767, 0 * ao[:, None]], 1).round().astype('<i2')), idx=add(o.astype(np.uint8)), wgt=add(wb.astype(np.uint8)), tri=add(T.reshape(-1).astype('<u4'))))
    (OUT / f'{file}.bin').write_bytes(blob); (OUT / f'{file}.json').write_text(json.dumps(dict(box=box, bones=NAMES, parts=parts)))
    print(file, {c: sum(p['triangles'] for p in parts if p['choice'] == c) for c in dict.fromkeys(p['choice'] for p in parts)}, 'triangles', len(blob) // 1024, 'KB')
def check(done):
    """The formulas and the finished points against the body. In millimetres."""
    mm = lambda v: round(float(v) * 1000, 2)
    for choice in dict.fromkeys(r[0] for r in done):
        P = np.concatenate([r[3] for r in done if r[0] == choice]); q = sym(P)
        if any(p[9] == S_ for p in PARTS if p[0] == choice):
            solid = lambda p: np.min([s[3](p) for s in PARTS if s[0] == choice and s[4] is not None], 0); low = P[:, 1].min(); out = {}
            for b in BODY['foot']:
                B_, _, _ = nets(b[2], b[3], b[4], .003); d = solid(B_); out[b[0]] = [mm(q[:, 1].min()) if len(q := B_[d < -.0005]) else None, mm(q[:, 1].max()) if len(q) else None]
            print(choice, 'lowest point', mm(low), '| body heights inside the shoe', out, '| size', ((shoe(P[P[:, 0] > 0]).max(0) - shoe(P[P[:, 0] > 0]).min(0)) * 1000).round(1))
        else: print(choice, 'closest to helmet', mm(F.head(P).min()), 'to visor', mm(F.visor(P).min()), 'to visor outline', mm((F.face(P))[(F.head(P) < .02) & (P[:, 2] > .02)].min()), 'to ear', mm(F.ear(q).min()))
if __name__ == '__main__':
    only = sys.argv[1:]; names = [p[0] + '/' + p[1] for p in PARTS if not only or p[0] in only or p[0] + '/' + p[1] in only]
    with ProcessPoolExecutor(7) as pool: res = list(pool.map(build, names))
    for k, file in enumerate(('gear', 'gear-far')): write(file, [r[k] for r in res]) if not only or '--write' in only else print(file, {n: len(r[k][5]) for n, r in zip(names, res)})
    check([r[0] for r in res])
