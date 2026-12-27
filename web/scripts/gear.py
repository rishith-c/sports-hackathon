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
bell = lambda z, m, w: np.exp(-((z - m) / w)**2)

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

def volume(P, T): return np.einsum('ij,ij->i', P[T[:, 0]], np.cross(P[T[:, 1]], P[T[:, 2]])).sum() / 6
def tubes(V, ends=True):
    """Rings of points, one after the other, closed into one surface. With ends=False the last ring joins the first."""
    m, n = V.shape[:2]; a = np.roll(V, -1, 1) - np.roll(V, 1, 1); b = np.gradient(V, axis=0) if ends else np.roll(V, -1, 0) - np.roll(V, 1, 0); N = np.cross(a, b); N /= L(N, axis=2, keepdims=True) + 1e-12
    I = np.arange(m * n).reshape(m, n); I0, I1 = (I[:-1], I[1:]) if ends else (I, np.roll(I, -1, 0)); q = np.stack([I0, np.roll(I0, -1, 1), np.roll(I1, -1, 1), I1], -1).reshape(-1, 4); T = [q[:, [0, 1, 2]], q[:, [0, 2, 3]]]; P = V.reshape(-1, 3); N = N.reshape(-1, 3)
    if ends:
        k = m * n; mids = V[[0, -1]].mean(1); axis = np.stack([mids[0] - V[1].mean(0), mids[1] - V[-2].mean(0)]); axis /= L(axis, axis=1, keepdims=True) + 1e-12; J = np.roll(I, -1, 1)
        T += [np.stack([np.full(n, k), J[0], I[0]], 1), np.stack([np.full(n, k + 1), I[-1], J[-1]], 1)]; P = np.concatenate([P, mids]); N = np.concatenate([N, axis])
    T = np.concatenate(T); k = len(T) - 2 * n if ends else len(T)
    if volume(P, T) < 0: T = T[:, ::-1]
    t = T[:k]      # the normals point the way the triangles face
    if np.einsum('ij,ij->', np.cross(P[t[:, 1]] - P[t[:, 0]], P[t[:, 2]] - P[t[:, 0]]), N[t].mean(1)) < 0: N[:m * n] *= -1
    return P, N, T
def ropes(cords, skin):
    P, N, T = [], [], []; n = 0
    for pts, r, flat, k in cords:
        C = np.array(pts); up = np.stack([skin(C + d) - skin(C - d) for d in np.eye(3) * 4e-4], 1); p, m, t = cord(C, r, flat, k, up / L(up, axis=1, keepdims=True)); P.append(p); N.append(m); T.append(t + n); n += len(p)
    return np.concatenate(P), np.concatenate(N), np.concatenate(T)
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
def headline(p): return p[:, 1] - 1.6885 - .262 * (p[:, 2] - .02)      # height over the line the band follows
def on_skin(p, line, e=4e-4):
    """Height off the helmet, and the distance from a line measured along the helmet, so an edge stands square on it."""
    h = F.head(p); n = np.stack([F.head(p + d) - F.head(p - d) for d in np.eye(3) * e], 1); n /= L(n, axis=1, keepdims=True) + 1e-9; q = p - n * h[:, None]
    g = np.stack([line(q + d) - line(q - d) for d in np.eye(3) * e], 1) / (2 * e); g -= (g * n).sum(1, keepdims=True) * n; return h, line(q) / (L(g, axis=1) + .05)
def band(p):
    h, s = on_skin(p, headline); a = abs(np.arctan2(p[:, 0], -(p[:, 2] - .02))); back = ss(1.0, .15, a); w = .0130 - .0028 * back + .0012 * bell(a, 1.7, .6); t = clip(s / w, -1.2, 1.2)
    soft = .0046 - .0012 * t**4 - .0006 * np.exp(-((abs(s) - w + .0040) / .0009)**2) + .0010 * back * (np.sin(t * 7 + 2.5 * a) + .5 * np.sin(t * 12 - 4 * a)) * ss(1.2, .8, abs(t))
    return both(both(h - .0007 - soft, abs(s) - w, .0030), .0006 - h, .0005)
def on_head(d, y, lift=0., z0=.02):
    """The point on the helmet that way at that height, pushed out by lift."""
    s, e = 0., .3; o = np.array([0, y, z0]); d = unit(np.array([d[0], 0, d[1]]))
    for _ in range(40): m = (s + e) / 2; s, e = (m, e) if F.head((o + d * m)[None])[0] < lift else (s, m)
    return o + d * s
KNOT = on_head((0, -1), 1.6885 - .262 * .078, .0068)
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
        x, y, z = q.T; z = z - curve(y, *lean) * ss(.05, -.02, z); hx = abs(x - curve(z, *C)) / curve(z, *W); b = curve(z, *y0); hy = np.maximum(y - b, 0) / np.maximum(curve(z, *TOP) - b, .004)
        return (((hx + 1e-9)**n + (hy + 1e-9)**n)**(m / n) + (tip(z, *ends) + 1e-9)**m)**(1 / m) - 1
    return true(k, q)
def leg(q, t0, t1, r0, r1):
    """A cone round the shin, t along it from the knee to the ankle."""
    a, b = shoe(np.array([F.S0 + (F.S1 - F.S0) * t0, F.S0 + (F.S1 - F.S0) * t1])); return cone(q, a, b, r0, r1)

def outline(W, C, ends, n):
    """Points on the outline and their outward directions, closer together round the toe and the heel. Point i lies across from point -i."""
    a = np.arange(n) / n * 2 * np.pi; D = np.stack([np.sin(a) * .045, np.cos(a) * .145], 1); lo, hi = np.zeros(n), np.full(n, 2.)
    f = lambda P: plan(P[:, 0], P[:, 1], W, C, ends); M = np.array([0, .105])
    for _ in range(40): m = (lo + hi) / 2; b = f(M + D * m[:, None]) < 0; lo, hi = np.where(b, m, lo), np.where(b, hi, m)
    P = M + D * lo[:, None]; e = 3e-4; g = np.stack([f(P + [e, 0]) - f(P - [e, 0]), f(P + [0, e]) - f(P - [0, e])], 1); return P, g / L(g, axis=1, keepdims=True)
def sweep(W, C, ends, n, rows):
    """A closed layer of a sole. Every row runs once round the outline: how far out it stands and how high, both by z."""
    O, D = outline(W, C, ends, n); z = O[:, 1]; V = []
    for g, y in rows(z): p = O + D * (g * np.ones(n))[:, None]; V.append(np.stack([p[:, 0], y * np.ones(n), p[:, 1]], 1))
    V = np.array(V); m = len(V); a = np.roll(V, -1, 1) - np.roll(V, 1, 1); b = np.gradient(V, axis=0); N = np.cross(a, b); N /= L(N, axis=2, keepdims=True) + 1e-12
    if (N[m // 2, :, 0] * D[:, 0]).sum() < 0: N = -N
    N[0], N[-1] = [0, -1, 0], [0, 1, 0]; I = np.arange(m * n).reshape(m, n); J = np.roll(I, -1, 1); q = [np.stack([I[:-1], J[:-1], J[1:], I[1:]], -1).reshape(-1, 4)]
    i = np.arange(1, n // 2 - 1); lid = np.stack([i, i + 1, n - i - 1, n - i], 1); q += [lid[:, ::-1], lid + (m - 1) * n]; q = np.concatenate(q); T = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
    ends = np.array([[1, 0, n - 1], [n // 2 - 1, n // 2 + 1, n // 2]]); T = np.concatenate([T, ends, ends[:, ::-1] + (m - 1) * n]); return V.reshape(-1, 3), N.reshape(-1, 3), T

# the runner
RW = ([-.04, 0, .045, .08, .115, .15, .185, .215, .26], [.0365, .0392, .0418, .0408, .0415, .0452, .0455, .0425, .038]); RC = ([-.04, .06, .10, .15, .20, .26], [0, 0, .0005, .0015, -.0025, -.0095]); REND = (.180, .2465, .006, -.0372)
RBASE = ([-.05, .02, .09, .15, .19, .22, .26], [.030, .024, .024, .028, .034, .037, .040]); RTOP = ([-.04, .06, .072, .085, .10, .13, .16, .19, .215, .25], [.17, .150, .125, .1065, .0940, .0790, .0695, .0630, .0590, .0550]); LEAN = ([.02, .045, .07, .095, .115], [0, -.0005, .0035, .0085, .0055])
floor_r = lambda z: np.maximum(curve(z, [-.06, -.035, -.005, .02, .12, .15, .19, .225, .262], [.0165, .0062, .0004, 0, 0, .0010, .0072, .0165, .0290]), 0)
rail_r = lambda z: curve(z, [-.06, -.035, 0, .045, .09, .14, .19, .225, .262], [.0610, .0565, .0490, .0425, .0385, .0370, .0395, .0425, .0465])
seam_r = lambda z: curve(z, [-.06, -.03, .01, .06, .11, .16, .21, .262], [.0400, .0345, .0278, .0225, .0178, .0165, .0225, .0350])
heel_r = lambda z: ss(.045, -.045, z)
open_r = lambda z: .0011 + .0022 * bell(z, .062, .055)          # half the gap between the two layers of foam
TOP_G = lambda s, z: .0060 + .0030 * heel_r(z) * (1 - s) + .0016 * np.sin(np.pi * clip(s, 0, 1)) * bell(z, .19, .06) - .0040 * clip(s, 0, 1.3)**1.6
LOW_G = lambda s, z: .0034 + .0032 * np.sin(np.pi * clip(s, 0, 1)) + .0016 * s + .0046 * heel_r(z) * (1 - .55 * s) - .0060 * bell(z, .066, .036) * (1 - .45 * s)
def outline_r(q): return plan(q[:, 0], q[:, 2], RW, RC, REND)
def foam_top(p):
    q = shoe(p); x, y, z = q.T; lo, hi = seam_r(z) + open_r(z), rail_r(z); s = clip((y - lo) / (hi - lo), -.3, 1.3); return both(both(outline_r(q) - TOP_G(s, z), y - hi, .0034), lo - y, .0020)
def low_at(z): return floor_r(z) + .0026, seam_r(z) - open_r(z)
def foam_low(p):
    q = shoe(p); x, y, z = q.T; lo, hi = low_at(z); s = clip((y - lo) / (hi - lo), -.3, 1.3); return both(both(outline_r(q) - LOW_G(s, z), y - hi, .0024), lo - y, .0036)
def layer(G, lo, hi, r0, r1, steps, inside=-.006):
    """The rows of one layer of foam: a rounded lower edge, the side, a rounded upper edge."""
    turn = [(1 - np.sin(a), 1 - np.cos(a)) for a in np.radians((0, 45, 90))]; t = lambda y: (y - lo) / (hi - lo)
    rows = [(inside, lo)] + [(G(t(lo + r0 * v), z_) - r0 * u, lo + r0 * v) for u, v in turn for z_ in [Z_[0]]]
    rows += [(G(s, Z_[0]), lo + (hi - lo) * s) for s in steps]; return rows + [(G(t(hi - r1 * v), Z_[0]) - r1 * u, hi - r1 * v) for u, v in turn[::-1]] + [(inside, hi)]
Z_ = [0]
def rows_of(G, ends, r0, r1, steps):
    def rows(z): Z_[0] = z; lo, hi = ends(z); return layer(G, lo, hi, r0, r1, steps)
    return rows
def mesh_top(far): return sweep(RW, RC, REND, 36 if far else 60, rows_of(TOP_G, lambda z: (seam_r(z) + open_r(z), rail_r(z)), .0020, .0034, (.5,) if far else (.32, .55, .78)))
def mesh_low(far): return sweep(RW, RC, REND, 36 if far else 60, rows_of(LOW_G, low_at, .0036, .0024, (.5,) if far else (.36, .58, .78)))
PLATE_G = lambda z: .0028 + .0022 * heel_r(z) + .0020 * bell(z, .062, .034)
def plate_r(p): q = shoe(p); x, y, z = q.T; return both(outline_r(q) - PLATE_G(z), abs(y - seam_r(z)) - .0011, .0006)
def mesh_plate(far): return sweep(RW, RC, REND, 36 if far else 60, lambda z: [(-.006, seam_r(z) - .0011), (PLATE_G(z) - .0008, seam_r(z) - .0011), (PLATE_G(z), seam_r(z)), (PLATE_G(z) - .0008, seam_r(z) + .0011), (-.006, seam_r(z) + .0011)])
def tread_r(p):
    q = shoe(p); x, y, z = q.T; lo = floor_r(z); d = both(both(outline_r(q) - LOW_G(.05, z) + .0012, np.maximum(lo - y, y - lo - .0040 - .0030 * ss(.21, .25, z)), .0016), .021 - abs(z - .071 + 2.2 * x * x * 6), .003)
    c = np.mod(z + .32 * abs(x) , .0165) - .00825; return cut(d, np.maximum(abs(c) - .0011, y - lo - .0016), .0006)
def upper_hull(q): return hull(q, RW, RC, RTOP, RBASE, REND, LEAN)
mouth = lambda z: curve(z, [-.05, -.034, -.018, .01, .04, .066, .086, .11], [.1135, .1085, .0970, .0850, .0820, .0915, .1060, .130])      # the collar's edge
gap = lambda z: curve(z, [.07, .09, .13, .172], [.0185, .0160, .0115, .0085])                                      # half the opening under the laces
def throat(q): x, y, z = q.T; e = np.maximum(z - .160, 0); return np.maximum(np.sqrt((x - .0005)**2 + e * e) - gap(np.minimum(z, .165)), .066 - z)
def upper_r(p):
    q = shoe(p); x, y, z = q.T; u = upper_hull(q); open_ = y - mouth(z) ; puff = .0016 * np.exp(-((open_ + .009) / .007)**2) * ss(.075, .05, z)
    d = both(u - puff, open_, .0045); d = cut(d, throat(q), .0022); d = cut(d, both(u + .0052, mouth(z) - .020 - y, .004), .002); return both(d, .026 - y, .003)
def tongue_r(p):
    q = shoe(p); x, y, z = q.T; u = upper_hull(q); d = both(np.maximum(u + .0030 - .0010 * np.cos(np.minimum(abs(x) / .016, 1) * np.pi / 2), -(u + .0095)), np.sqrt((x / 1.)**2) - gap(z) - .0050, .003)
    return both(d, np.maximum(np.maximum(y - .1125 + 14 * x * x, .0835 - z), z - .184), .0030)
def sock(q, top):
    d = leg(q, .90, 1.02, .0327, .0348); return both(d, (q[:, 1] - top), .0022)
def sock_r(p):
    q = shoe(p); x, y, z = q.T; low = both(upper_hull(q) + .0046, y - mouth(z) + .0125, .006); return both(both(both(un(leg(q, .88, 1.02, .0326, .0346), low, .024), y - .0885, .0024), np.maximum(.040 - y, z - .112), .003), upper_hull(q) + .0016, .002)
def saddle_r(p):
    """One smooth band from the laces, under the collar and round the heel, so the laces hold the heel."""
    q = shoe(p); x, y, z = q.T; u = upper_hull(q); hold = abs(y - curve(z, [-.045, -.02, .01, .04, .07, .10, .13], [.0745, .0690, .0635, .0655, .0770, .0905, .098])) - curve(z, [-.045, -.01, .04, .08, .12], [.0145, .0110, .0075, .0095, .013]); hold = np.maximum(hold, z - .115)
    return cut(both(both(abs(u - .0002) - .0011, un(throat(q) - .0105, hold, .016), .0009), y - mouth(z) + .0030, .0010), throat(q), .0009)
def bumper_r(p):
    q = shoe(p); x, y, z = q.T; return both(both(abs(upper_hull(q) - .0001) - .0011, y - rail_r(z) - .0140 * ss(.128, .228, z) + .0030, .0009), np.maximum(rail_r(z) - .0070 - y, .128 - z), .001)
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

# the high-top
HW = ([-.04, 0, .045, .08, .115, .15, .185, .215, .26], [.0385, .0410, .0430, .0422, .0428, .0462, .0468, .0445, .041]); HEND = (.182, .2455, .006, -.0385)
HTOP = ([-.04, .05, .075, .09, .105, .13, .16, .19, .215, .25], [.22, .20, .160, .127, .1065, .0870, .0750, .0680, .0640, .0605]); HBASE = ([-.05, .02, .09, .15, .19, .22, .26], [.030, .024, .028, .028, .030, .034, .038]); HLEAN = ([.02, .045, .07, .10, .14], [0, .0002, .0030, .0070, .0110])
floor_h = lambda z: np.maximum(curve(z, [-.06, -.035, -.005, .02, .15, .19, .225, .262], [.0095, .0030, .0002, 0, 0, .0022, .0085, .0185]), 0)
rail_h = lambda z: curve(z, [-.06, -.03, .01, .05, .10, .14, .19, .225, .262], [.0530, .0480, .0375, .0350, .0395, .0355, .0345, .0385, .0440])
CUP_G = lambda s, z: .0048 + .0016 * np.sin(np.pi * clip(s, 0, 1)) + .0024 * heel_r(z) * (1 - s) + .0022 * bell(z, .255, .035) + .0014 * bell(z, .13, .04) - .0016 * clip(s, 0, 1.3)**2
def outline_h(q): return plan(q[:, 0], q[:, 2], HW, RC, HEND)
def cup_h(p):
    q = shoe(p); x, y, z = q.T; d2 = outline_h(q); lo, hi = floor_h(z) + .0026, rail_h(z); s = clip((y - lo) / (hi - lo), -.3, 1.3); g = CUP_G(s, z)
    return cut(both(both(d2 - g, y - hi, .0028), lo - y, .0030), np.maximum(abs(y - hi + .0092) - .0014, g - .0030 - d2), .0008)
def mesh_cup(far):
    def rows(z):
        lo, hi = floor_h(z) + .0026, rail_h(z); r = rows_of(CUP_G, lambda z: (lo, hi), .0030, .0028, (.45,) if far else (.30, .50))(z)
        if far: return r
        g = lambda d, i: (CUP_G((hi - d - lo) / (hi - lo), z) - i, hi - d); at = 6; return r[:at] + [g(.0112, .0002), g(.0106, .0010), g(.0105, .0032), g(.0079, .0032), g(.0078, .0010), g(.0072, .0002)] + r[at:]
    return sweep(HW, RC, HEND, 36 if far else 60, rows)
def line_g(z): return CUP_G((piping(z) - floor_h(z)) / (rail_h(z) - floor_h(z)), z) - .0002
def line_h(p): q = shoe(p); x, y, z = q.T; return both(outline_h(q) - line_g(z), abs(y - piping(z)) - .0010, .0007)
def mesh_line(far): return sweep(HW, RC, HEND, 36 if far else 60, lambda z: [(-.006, piping(z) - .0010), (line_g(z) - .0007, piping(z) - .0010), (line_g(z), piping(z)), (line_g(z) - .0007, piping(z) + .0010), (-.006, piping(z) + .0010)])
def tread_h(p):
    q = shoe(p); x, y, z = q.T; lo = floor_h(z); d = both(outline_h(q) - CUP_G(.05, z) + .0014, np.maximum(lo - y, y - lo - .0042), .0014)
    ring = np.sqrt((x + .004)**2 + (z - .165)**2); ring2 = np.sqrt(x**2 + (z - .005)**2); r = np.where(z > .085, ring, ring2); c = np.mod(r, .011) - .0055; return cut(d, np.maximum(abs(c) - .0010, y - lo - .0014), .0006)
MID = lambda y: np.interp(y, [.05, .09, .12, .15, .18], [.0005, -.0030, -.0060, -.0095, -.0127]); DEEP = lambda y: np.interp(y, [.05, .09, .12, .15, .18], [.0456, .047, .048, .050, .0517])
def collar(q):
    """The tube round the ankle: deeper behind, for the padding."""
    def k(q):
        x, y, z = q.T; x = x - MID(y); z = z - DEEP(y); f = curve(y, [.05, .10, .13, .16], [.0450, .0445, .0450, .0475]); b = curve(y, [.05, .08, .11, .135, .16], [.080, .0745, .0665, .0640, .0690]); r = f + (b - f) * ss(.014, -.014, z)
        return ((abs(x) / curve(y, [.05, .10, .13, .16], [.0440, .0440, .0445, .0470]) + 1e-9)**2.3 + (abs(z) / r + 1e-9)**2.3)**(1 / 2.3) - 1
    return true(k, q)
def skin_h(q):
    x, y, z = q.T; pad = .0020 * ss(.050, .010, z) * ss(.098, .106, y) * (.5 - .5 * np.cos((y - .098) * 2 * np.pi / .0135)); return un(hull(q, HW, RC, HTOP, HBASE, HEND, HLEAN), both(collar(q), .066 - y, .01), .020) - pad
piping = lambda z: rail_h(z) - .0092
mouth_h = lambda z: curve(z, [-.03, -.01, .02, .045, .07, .10], [.1440, .1405, .1375, .1385, .1465, .1580])
gap_h = lambda y: np.interp(y, [.06, .10, .15], [.0092, .0135, .0185])
def throat_h(q): x, y, z = q.T; e = np.maximum(z - .156, 0); return np.maximum(np.sqrt((x - MID(y))**2 + e * e) - gap_h(y), .074 - z)
def upper_h(p):
    q = shoe(p); x, y, z = q.T; u = skin_h(q); m = mouth_h(z); d = both(u, y - m, .0060); d = cut(d, throat_h(q), .0022); d = cut(d, both(u + .0085, m - .016 - y, .005), .003); return both(d, .026 - y, .003)
def lining_h(p): q = shoe(p); x, y, z = q.T; return both(both(skin_h(q) + .0070, y - mouth_h(z) + .0075, .006), np.maximum(.070 - y, z - .100), .003)
def tongue_h(p):
    q = shoe(p); x, y, z = q.T; u = skin_h(q); c = abs(x - MID(y)); d = both(np.maximum(u + .0030 - .0022 * np.cos(np.minimum(c / .019, 1) * np.pi / 2), -(u + .0110)), c - gap_h(y) - .0045, .004); return both(d, np.maximum(np.maximum(y - .1720 + 10 * c * c, .080 - z), z - .186), .0045)
def quarter_h(p):
    """The smooth panel that carries the laces and holds the side."""
    q = shoe(p); x, y, z = q.T; u = skin_h(q); side = both(y - curve(z, [-.04, -.01, .03, .06, .09], [.0900, .0930, .0985, .1130, .1420]), (z - .158 + 1.15 * np.maximum(y - .036, -.01)) * .7, .010)
    return cut(both(both(abs(u - .0002) - .0012, un(throat_h(q) - .0115, side, .022), .0010), np.maximum(.031 - y, y - mouth_h(z) + .004), .001), throat_h(q), .001)
def bumper_h(p):
    q = shoe(p); x, y, z = q.T; return both(both(abs(skin_h(q) - .0001) - .0012, y - rail_h(z) - .0165 * ss(.150, .225, z) + .0034, .0010), np.maximum(rail_h(z) - .0065 - y, .145 - z), .001)
def clip_h(p):
    q = shoe(p); x, y, z = q.T; return both(both(abs(skin_h(q) - .0010) - .0017, both(y - curve(z, [-.05, -.03, 0, .03], [.0890, .0840, .0660, .044]), z - .024, .008), .0012), rail_h(z) - .006 - y, .001)
def strap_at(q): x, y, z = q.T; return y - curve(z, [-.04, -.01, .03, .06, .09, .11], [.1040, .1050, .1090, .1140, .1195, .1225])
def strap_h(p): q = shoe(p); return both(abs(skin_h(q) - .0024) - .0014, abs(strap_at(q)) - .0112 + .0022 * ss(.03, -.02, q[:, 2]), .0011)
def keeper_h(p):
    q = shoe(p); u, s, z = skin_h(q), strap_at(q), q[:, 2] - .058; frame = both(both(abs(u - .0036) - .0014, abs(s) - .0148, .0011), abs(z) - .0062, .0011); return both(cut(frame, np.maximum(abs(s) - .0122, np.maximum(abs(z) - .0032, .0042 - u)), .0006), -q[:, 0], .001)
def cast_h(x, turn, lift):
    a, b = .03, .16; o, d = np.array([x, .040, .055]), np.array([0, np.sin(turn), np.cos(turn)])
    for _ in range(36): m = (a + b) / 2; a, b = (m, b) if skin_h((o + d * m)[None])[0] < lift else (a, m)
    return o + d * a
def lace_h(far):
    def at(u, turn, lift): y = cast_h(0, turn, 0)[1]; return cast_h(MID(y) + u * (gap_h(y) + .0062), turn, lift)
    out = []; rows = np.radians([17, 21.5, 27, 33.5, 41, 49.5])
    for a, b in zip(rows[:-1], rows[1:]):
        for s in (-1, 1): out.append(([at(s * u, (a + b) / 2 + (b - a) / 2 * u, .0028 + (.0015 if s > 0 else 0) * (1 - u * u) - .0048 * ss(.80, 1., abs(u))) for u in np.linspace(-1, 1, 5 if far else 7)], .0024, .6, 4 if far else 6))
    return ropes(out, skin_h)
def w_high(P): q = shoe(P * [1, 1, 1]); u = ss(.060, .126, q[:, 1]) * ss(.150, .098, q[:, 2]); return {'shin.L': u, 'foot.L': 1 - u}

# ---- headphones
EAR = on_head((1, -.17), 1.585); OUT_ = unit(np.stack([F.head((EAR + d)[None]) - F.head((EAR - d)[None]) for d in np.eye(3) * 5e-4])[:, 0] * [1, .35, .35]); UP_ = unit(Y - OUT_ * OUT_[1]); FWD = np.cross(UP_, OUT_) * -1
if FWD[2] < 0: FWD = -FWD
def cupxyz(q): v = q - EAR; return v @ FWD, v @ UP_, v @ OUT_
def oval(f, u, grow=0.):
    a, b = .0275 + grow, .0355 + grow; k = ((abs(f) / a + 1e-9)**2.35 + (abs(u) / b + 1e-9)**2.35)**(1 / 2.35); r = np.sqrt(f * f + u * u); return np.where(k > .05, r * (1 - 1 / np.maximum(k, .05)), -a)
def ringed(rows, n, dip=0.):
    """Rings round the ear, each an oval so much bigger at that distance from the head. dip above zero makes them circles of that radius."""
    a = np.arange(n) / n * 2 * np.pi; c, s = np.cos(a), np.sin(a); V = []
    for g, o in rows:
        if dip: f, u = c * (dip + g), s * (dip + g) - .002
        else: r = ((abs(c) / (.0275 + g))**2.35 + (abs(s) / (.0355 + g))**2.35)**(-1 / 2.35); f, u = c * r, s * r
        o = o(f, u) if callable(o) else o; V.append(EAR + f[:, None] * FWD + u[:, None] * UP_ + (o * np.ones(n))[:, None] * OUT_)
    return np.array(V)
def resting(d):
    """The rows of the cushion that lie on the helmet: as far out as the helmet comes, plus d."""
    def o(f, u):
        lo, hi = np.full(len(f), -.03), np.full(len(f), .03)
        for _ in range(36): m = (lo + hi) / 2; b = F.head(EAR + f[:, None] * FWD + u[:, None] * UP_ + m[:, None] * OUT_) < .0008 + d; lo, hi = np.where(b, m, lo), np.where(b, hi, m)
        return lo
    return o
def cushion(q): f, u, o = cupxyz(q); e = oval(f, u, .0018); d = both(both(e, -(e + .0165), .0075), o - .0150, .0060); return both(d, .0006 - F.head(q), .001)
def mesh_cushion(far):
    rest = resting(0.); mid = lambda t: (lambda f, u: rest(f, u) * (1 - t) + .0150 * t); k = [(-.0147, mid(.5)), (-.0137, mid(.12)), (-.0105, rest), (-.0060, rest), (-.0025, mid(.03)), (.0002, mid(.14)), (.0017, mid(.36)), (.0020, mid(.58)), (.0012, mid(.80)), (-.0012, mid(.95)), (-.0040, .0150), (-.0100, .0150), (-.0137, mid(.9))]
    return tubes(ringed(k[::2] if far else k, 24 if far else 40), False)
def rim(q): f, u, o = cupxyz(q); return both(oval(f, u, -.0008), abs(o - .0158) - .0012, .0006)
def mesh_rim(far): return tubes(ringed([(-.0100, .0145), (-.0014, .0145), (-.0008, .0152), (-.0008, .0164), (-.0014, .0171), (-.0100, .0171)], 28 if far else 52))
FACE = lambda f, u: .0318 - 1.5 * (f * f + u * u)
def cup(q):
    f, u, o = cupxyz(q); d = both(both(oval(f, u, .0004) + 9 * np.maximum(o - .018, 0)**2, o - FACE(f, u), .0048), .0172 - o, .0008); r = np.sqrt(f * f + (u + .002)**2); return cut(d, np.maximum(r - .0200, FACE(f, u) - .0010 - o), .0005)
def mesh_cup2(far):
    """The shell of the cup, and the round plate let into its face."""
    top = lambda d: (lambda f, u: FACE(f, u) - d); side = [(-.0060, .0172), (-.0006, .0172), (.0001, .0177), (.0004, .0188), (.0002, .0208), (-.0003, .0232), (-.0014, .0256), (-.0032, .0273)] + [(-.0052, top(.0007)), (-.0074, top(.0001))]; V = ringed(side[::2] if far else side, 28 if far else 52); n = V.shape[1]
    ring = lambda r, d: ringed([(r - .0200, top(d))], n, .0200); V = np.concatenate([V, ring(.0207, 0), ring(.0203, .0002), ring(.0201, .0010), ring(.0150, .0010), ring(.0070, .0010)]); return tubes(V)
def dial(q): f, u, o = cupxyz(q); r = np.sqrt(f * f + (u + .002)**2); return both(abs(r - .0194) - .0007, abs(o - FACE(f, u) + .0007) - .0007, .0004)
def mesh_dial(far): top = lambda d: (lambda f, u: FACE(f, u) - d); return tubes(ringed([(-.0013, top(.0014)), (-.0013, top(.0003)), (-.0009, top(0.)), (-.0003, top(0.)), (.0001, top(.0003)), (.0001, top(.0014))], 28 if far else 52, .0200), False)
ARCH = []
for a in np.radians([-1, 8, 20, 34, 50, 70, 90, 110, 130, 146, 160, 172, 181]):
    d = np.array([np.cos(a), np.sin(a), 0]); o = np.array([0, 1.628, .0145]); s0, s1 = 0., .3
    lift = np.interp(abs(np.sin(a)), [0, .35, .8, 1], [.0195, .0170, .0118, .0112])
    for _ in range(40): m = (s0 + s1) / 2; s0, s1 = (m, s1) if F.head((o + d * m)[None])[0] < lift else (s0, m)
    ARCH.append(o + d * s0 + [0, 0, -.0070 * abs(np.cos(a))])
ARCH = np.array(ARCH)
WIDE = [.0040, .0050, .0070, .0084, .0088, .0084, .0070, .0050, .0040]
def arch(p): return ribbon(p, ARCH, [Z] * len(ARCH), WIDE, .00125, .0011, 72)
def mesh_arch(far):
    """The band as one bent strip with a softly domed outside."""
    n = 26 if far else 56; s = np.linspace(0, 1, n); T = np.linspace(0, 1, len(ARCH)); C = np.stack([curve(s, T, ARCH[:, i]) for i in range(3)], 1); D = np.gradient(C, axis=0); D /= L(D, axis=1, keepdims=True); A = Z - D * D[:, 2:3]; A /= L(A, axis=1, keepdims=True); O = np.cross(A, D); O *= np.sign((O * (C - [0, 1.62, .0165])).sum(1))[:, None]
    w = curve(s, np.linspace(0, 1, 9), WIDE); shape = [(-1, -.55), (-.92, -1), (0, -1), (.92, -1), (1, -.55), (1, .1), (.90, .62), (.50, 1.05), (0, 1.25), (-.50, 1.05), (-.90, .62), (-1, .1)]
    return tubes(np.stack([C + A * (w * a)[:, None] + O * (.00125 * b) for a, b in shape], 1))
def pad(p):
    c = ARCH[2:-2] * 1.; n = np.stack([F.head(c + d) - F.head(c - d) for d in np.eye(3) * 5e-4], 1); n /= L(n, axis=1, keepdims=True); return both(ribbon(p, c - n * .0052, [Z] * len(c), [.0050, .0088, .0100, .0102, .0100, .0088, .0050], [.0014, .0030, .0036, .0037, .0036, .0030, .0014], .0034, 48), .0006 - F.head(p), .0008)
STEM = EAR + OUT_ * .0232 + UP_ * .030
def stem(q): d = cone(q, ARCH[1] * [1, 1, 1], STEM, .0023, .0026); return un(d, cone(q, STEM + UP_ * .0100, STEM + UP_ * .0030, .0040, .0046), .002)

# ---- the running cap
def capline(p): return p[:, 1] - 1.7005 - .30 * (p[:, 2] - .11)
CROWN = np.array([0, 1.735, .016])
def capface(p):
    h, s = on_skin(p, capline); v = p - CROWN; a = abs(np.arctan2(v[:, 0], v[:, 2])); r = np.sqrt(v[:, 0]**2 + v[:, 2]**2); return h, s, a, r
def crown(p):
    h, s, a, r = capface(p); front = ss(1.3, .2, a) * ss(.0, .022, s) * ss(.060, .030, s); lift = .0034 + .0034 * ss(.0, .05, s) + .0044 * front
    d = both(both(h - lift, -s, .0022), .0006 - h, .0005); back = np.maximum(np.sqrt((p[:, 0] / .0275)**2 + ((s - .002) / .0285)**2) * .0275 - .0275, p[:, 2]); return cut(d, back, .0016)
def on_crown(turn, up, lift):
    """The point on the crown that way round, up from the edge (0) to the button (1)."""
    d = np.array([np.sin(turn), 0, np.cos(turn)]); lo, hi = 0., .16; base = CROWN * [1, 0, 1]
    def out(y):
        a, b = 0., .16
        for _ in range(30): m = (a + b) / 2; q = (base + d * m + [0, y, 0])[None]; h, s, t, r = capface(q); front = ss(1.3, .2, t) * ss(.0, .022, s) * ss(.060, .030, s); a, b = (m, b) if (h - .0034 - .0034 * ss(.0, .05, s) - .0044 * front)[0] < lift else (a, m)
        return base + d * a + [0, y, 0]
    a, b = 1.62, 1.735
    for _ in range(26): m = (a + b) / 2; a, b = (m, b) if capline(out(m)[None])[0] < up else (a, m)
    return out(a)
def seams(far):
    """Flat tape over the joins between the panels, and one row round the edge."""
    out = []; k, n = (4, 9) if far else (6, 18)
    for t in (.62, -.62, 1.85, -1.85, np.pi):
        low = .0345 if t == np.pi else .0125; top = 1.7385; P = [on_crown(t, low, .0001)]; e = np.array([CROWN[0], 0, CROWN[2]])
        for u in np.linspace(0, 1, n)[1:]:
            a = u * np.pi / 2; y = P[0][1] + (top - P[0][1]) * np.sin(a); r0 = L((P[0] - e)[[0, 2]]); r = r0 * np.cos(a) + .004; d = np.array([np.sin(t), 0, np.cos(t)]); o = np.array([0, 1.665, .016]); q = e + d * r + [0, y, 0]; v = unit(q - o); lo, hi = 0., .16
            for _ in range(30): m = (lo + hi) / 2; lo, hi = (m, hi) if crown_h((o + v * m)[None])[0] < .0001 else (lo, m)
            P.append(o + v * lo)
        out.append((P, .0015, .42, k))
    out.append(([on_crown(t, .0115, .0000) for t in np.linspace(-2.52, 2.52, 22 if far else 48)], .0009, .55, k)); return ropes(out, F.head)
def crown_h(p): h, s, a, r = capface(p); front = ss(1.3, .2, a) * ss(.0, .022, s) * ss(.060, .030, s); return h - .0034 - .0034 * ss(.0, .05, s) - .0044 * front
def strap_c(p): h, s, a, r = capface(p); return both(both(abs(h - .0028) - .0013, abs(s - .0078) - .0058, .0009), np.maximum(abs(p[:, 0]) - .036, p[:, 2]), .001)
def slide_c(p): h, s, a, r = capface(p); x = p[:, 0] - .008; return both(cut(both(both(abs(h - .0040) - .0016, abs(s - .0078) - .0082, .0010), abs(x) - .0055, .0010), np.maximum(np.maximum(abs(s - .0078) - .0058, abs(abs(x) - .0002) - .0026), .0044 - h), .0005), p[:, 2], .001)
TOP = CROWN + [0, .0036, 0]
def button(p): return ell(p, TOP, (.0062, .0026, .0062))
def peakrow(p, t0, t1, grow=0.):
    x, y, z = p.T; y0 = 1.7020 - .10 * (z - .11) - 1.9 * np.maximum(z - .11, 0)**2 - 4.2 * x * x - 120 * x**4; c = np.where(z > .085, (z - .085) / (.108 + grow), (.085 - z) / .046); k = ((abs(x) / (.0700 + grow) + 1e-9)**2.3 + (c + 1e-9)**2.3)**(1 / 2.3); c = c * .1; r = np.sqrt(x * x + c * c); e = np.where(k > .05, r * (1 - 1 / np.maximum(k, .05)), -.07)
    v = (y - y0) / np.sqrt(1 + (8.8 * x)**2); return both(both(e, abs(v - (t0 + t1) / 2) - (t1 - t0) / 2, min(.0012, (t1 - t0) * .45)), np.maximum(.050 - z, .0008 - F.head(p)), .0008)
def peak(p): return peakrow(p, 0, .0030)
def under(p): return peakrow(p, -.0010, .0010, -.0045)

one = F.one; head, foot = one('head'), one('foot.L')
# choice, piece, look, shape, corners of its box, grid, triangles near and far (or what draws them), bone, both sides. A shoe's box is in the shoe's own directions.
S_ = 'shoe'
PARTS = [
    ('band', 'strip', 'cloth', band, (-.11, 1.63, -.09), (.11, 1.74, .15), .0017, (5200, 1700), head, 0),
    ('band', 'knot', 'cloth', knot, KNOT - [.022, .020, .016], KNOT + [.022, .020, .016], .0010, (900, 300), head, 0),
    ('band', 'tails', 'cloth', tails, KNOT - [.05, .10, .045], KNOT + [.05, .012, .02], .0010, (1500, 500), head, 0),
    ('runner', 'top', 'foam', foam_top, (-.065, .006, -.065), (.068, .068, .275), 0, mesh_top, foot, S_),
    ('runner', 'low', 'foam', foam_low, (-.065, -.004, -.065), (.068, .046, .275), 0, mesh_low, foot, S_),
    ('runner', 'plate', 'accent', plate_r, (-.065, .004, -.065), (.068, .048, .275), 0, mesh_plate, foot, S_),
    ('runner', 'tread', 'tread', tread_r, (-.065, -.004, -.065), (.068, .042, .275), .0012, (560, 200), foot, S_),
    ('runner', 'upper', 'joint', upper_r, (-.055, .02, -.055), (.058, .126, .262), .0016, (1200, 420), foot, S_),
    ('runner', 'tongue', 'joint', tongue_r, (-.036, .034, .056), (.036, .128, .210), .0015, (340, 130), foot, S_),
    ('runner', 'sock', 'joint', sock_r, (-.054, .032, -.047), (.054, .096, .150), .0017, (380, 150), F.w_ankle, S_),
    ('runner', 'saddle', 'black', saddle_r, (-.056, .026, -.055), (.058, .118, .195), .0011, (700, 230), foot, S_),
    ('runner', 'bumper', 'black', bumper_r, (-.056, .024, .118), (.058, .070, .262), .0011, (260, 90), foot, S_),
    ('runner', 'loop', 'accent', loop_r, (-.012, .066, -.050), (.012, .126, -.016), .0008, (200, 90), foot, S_),
    ('runner', 'laces', 'foam', None, None, None, 0, lambda far: ropes(lace_r(far), upper_hull), foot, S_),
    ('high', 'cup', 'foam', cup_h, (-.065, -.004, -.065), (.068, .062, .275), 0, mesh_cup, foot, S_),
    ('high', 'line', 'accent', line_h, (-.065, .010, -.065), (.068, .056, .275), 0, mesh_line, foot, S_),
    ('high', 'tread', 'tread', tread_h, (-.065, -.004, -.065), (.068, .034, .275), .0012, (480, 170), foot, S_),
    ('high', 'upper', 'joint', upper_h, (-.062, .02, -.055), (.062, .172, .262), .0017, (1250, 420), w_high, S_),
    ('high', 'lining', 'joint', lining_h, (-.062, .062, -.045), (.054, .160, .130), .0018, (360, 140), w_high, S_),
    ('high', 'tongue', 'joint', tongue_h, (-.045, .036, .066), (.040, .180, .215), .0016, (420, 150), w_high, S_),
    ('high', 'quarter', 'black', quarter_h, (-.062, .024, -.055), (.062, .165, .200), .0012, (760, 260), w_high, S_),
    ('high', 'bumper', 'black', bumper_h, (-.058, .022, .135), (.060, .080, .262), .0012, (240, 90), foot, S_),
    ('high', 'clip', 'shell', clip_h, (-.058, .026, -.056), (.058, .100, .034), .0011, (560, 180), foot, S_),
    ('high', 'strap', 'cloth', strap_h, (-.066, .075, -.050), (.056, .150, .115), .0011, (520, 170), w_high, S_),
    ('high', 'keeper', 'metal', keeper_h, (.005, .088, .040), (.055, .140, .076), .0009, (260, 90), w_high, S_),
    ('high', 'laces', 'foam', None, None, None, 0, lace_h, w_high, S_),
    ('phones', 'cushion', 'joint', cushion, EAR - [.030, .046, .042], EAR + [.030, .046, .042], 0, mesh_cushion, head, 1),
    ('phones', 'rim', 'metal', rim, EAR - [.012, .044, .040], EAR + [.036, .044, .040], 0, mesh_rim, head, 1),
    ('phones', 'cup', 'shell', cup, EAR - [.012, .044, .040], EAR + [.046, .044, .040], 0, mesh_cup2, head, 1),
    ('phones', 'dial', 'accent', dial, EAR - [.004, .030, .028], EAR + [.044, .030, .028], 0, mesh_dial, head, 1),
    ('phones', 'arch', 'shell', arch, (-.125, 1.60, -.010), (.125, 1.765, .040), 0, mesh_arch, head, 0),
    ('phones', 'pad', 'joint', pad, (-.100, 1.64, -.012), (.095, 1.760, .042), .0014, (900, 300), head, 0),
    ('phones', 'stem', 'metal', stem, np.minimum(ARCH[1], STEM) - .010, np.maximum(ARCH[1], STEM) + .012, .0008, (260, 90), head, 1),
    ('cap', 'crown', 'cotton', crown, (-.105, 1.625, -.095), (.105, 1.765, .150), .0016, (3600, 1100), head, 0),
    ('cap', 'strap', 'joint', strap_c, (-.045, 1.62, -.090), (.045, 1.700, -.020), .0010, (420, 140), head, 0),
    ('cap', 'slide', 'metal', slide_c, (-.004, 1.62, -.090), (.020, 1.700, -.030), .0007, (300, 100), head, 0),
    ('cap', 'seams', 'cotton', None, None, None, 0, seams, head, 0),
    ('cap', 'button', 'cotton', button, CROWN - [.012, .004, .012], CROWN + [.012, .016, .012], .0008, (160, 60), head, 0),
    ('cap', 'peak', 'cotton', peak, (-.080, 1.625, .040), (.080, 1.715, .202), .0011, (1500, 500), head, 0),
    ('cap', 'under', 'accent', under, (-.080, 1.625, .040), (.080, 1.715, .202), .0009, (700, 240), head, 0),
]
LOOKS = ['shell', 'black', 'joint', 'metal', 'accent', 'foam', 'cloth', 'cotton', 'tread']
HIDDEN = {'boot', 'instep', 'line', 'sole'}      # the body's own shoe, put away when another is worn
BODY = {'head': [p for p in F.PARTS if p[0] in ('helmet', 'visor', 'ear', 'neck')], 'foot': [p for p in F.PARTS if p[0] in ('ankle', 'anklering', 'shin', 'shincore')]}
def shade(choice, P, N):
    """Dark in the gaps: how close the other pieces and the body stand, read from their formulas."""
    mine = [p for p in PARTS if p[0] == choice]; body = BODY['foot' if any(p[9] == S_ for p in mine) else 'head']; occ = np.zeros(len(P)); tot = 0; two = lambda q: q
    for t, w in ((.0025, .8), (.006, 1.), (.014, 1.), (.032, .6)):
        q = P + N * t; d = np.min([p[3](sym(q) if p[9] == 1 else q) for p in mine if p[3]] + [b[2](sym(q) if b[7] else q) for b in body], 0); occ += w * clip(1 - d / t, 0, 1); tot += w
        if any(p[9] == S_ for p in mine): occ += .6 * w * clip(1 - q[:, 1] / t, 0, 1) * (N[:, 1] < 0)
    return clip(1 - occ / tot, 0, 1)
def build(name):
    choice, piece, look, f, lo, hi, h, goals, bone, kind = next(p for p in PARTS if p[0] + '/' + p[1] == name); out = []
    if callable(goals): out = [goals(0), goals(1)]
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
            skin, edge = (skin_h, mouth_h) if choice == 'high' else (upper_hull, mouth); low = [P[P[:, 0] * k > 0, 1].min() for k in (1, -1)]; out = {}
            for b in BODY['foot']:
                B_ = shoe(nets(b[2], b[3], b[4], .003)[0]); B_ = B_[B_[:, 1] < edge(B_[:, 2]) - .003]; out[b[0]] = mm(-skin(B_).max()) if len(B_) else 'above it'
            print(choice, 'lowest points', [mm(v) for v in low], '| how deep each body part stays inside the shoe', out, '| size', ((shoe(P[P[:, 0] > 0]).max(0) - shoe(P[P[:, 0] > 0]).min(0)) * 1000).round(1))
        else: print(choice, 'closest to helmet', mm(F.head(P).min()), 'to visor', mm(F.visor(P).min()), 'to visor outlines', {k: mm(f(P)[(F.head(P) < .012) & (P[:, 2] > .02)].min()) for k, (f, _) in F.FACES.items()}, 'to ear', mm(F.ear(q).min()))
if __name__ == '__main__':
    only = sys.argv[1:]; names = [p[0] + '/' + p[1] for p in PARTS if not only or p[0] in only or p[0] + '/' + p[1] in only]
    with ProcessPoolExecutor(4) as pool: res = list(pool.map(build, names))
    for k, file in enumerate(('gear', 'gear-far')): write(file, [r[k] for r in res]) if not only or '--write' in only else print(file, {n: len(r[k][5]) for n, r in zip(names, res)})
    check([r[0] for r in res])
