# The Somatic athlete: a sleek figure of metal shells over black joints. Every shape is a formula, so the metal reflects cleanly.
# Run: python3 -I web/scripts/figure.py   (needs numpy). Writes src/cloud/assets/figure.bin/.json and a lighter figure-far for the still copies.
import json, sys
import numpy as np
from pathlib import Path
from concurrent.futures import ProcessPoolExecutor
HERE = Path(__file__).resolve().parent.parent
OUT = HERE / 'src/cloud/assets'
RIG = json.loads((HERE / 'src/game/assets/athlete.json').read_text())['bones']   # Mario's rest pose
NAMES = [b['name'] for b in RIG]
B = {b['name']: (np.array(b['from'], float), np.array(b['to'], float)) for b in RIG}
L = np.linalg.norm
unit = lambda v: np.array(v, float) / L(v)

def ell(p, c, r):
    c, r = np.array(c), np.array(r); a = L((p - c) / r, axis=1); b = L((p - c) / r**2, axis=1); return a * (a - 1) / (b + 1e-9)
def cone(p, a, b, ra, rb):
    a, b = np.array(a, float), np.array(b, float); d = b - a; t = np.clip(((p - a) @ d) / (d @ d), 0, 1)
    return L(p - a - t[:, None] * d, axis=1) - (ra + (rb - ra) * t)
def un(a, b, k):
    h = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b + (a - b) * h - k * h * (1 - h)
def both(a, b, k): return -un(-a, -b, k)
def cut(a, b, k): return both(a, -b, k)
def ss(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
sym = lambda p: np.stack([abs(p[:, 0]), p[:, 1], p[:, 2]], 1)
def curve(t, T, V):
    """A smooth line through the stations, so no ring shows in the reflections."""
    T, V = np.array(T, float), np.array(V, float); m = np.gradient(V, T); i = np.clip(np.searchsorted(T, t) - 1, 0, len(T) - 2)
    h = T[i + 1] - T[i]; u = np.clip((t - T[i]) / h, 0, 1)
    return (2*u**3 - 3*u**2 + 1) * V[i] + (u**3 - 2*u**2 + u) * h * m[i] + (3*u**2 - 2*u**3) * V[i + 1] + (u**3 - u**2) * h * m[i + 1]
def frame(a, b, front=(0, 0, 1)):
    d = unit(np.array(b) - np.array(a)); z = unit(np.array(front, float) - (np.array(front, float) @ d) * d); return np.cross(d, z) * (-1 if np.cross(d, z)[0] < 0 else 1), d, z
def loft(p, a, b, st, n=2.3, grow=0., front=(0, 0, 1)):
    """A limb: at each place t from a to b, half width, half depth, and how far the middle sits sideways and forward."""
    a, b = np.array(a, float), np.array(b, float); X, d, Z = frame(a, b, front); q = p - a; t = q @ d / L(b - a); T = [s[0] for s in st]
    rx, rz, cx, cz = (curve(t, T, [s[k] if len(s) > k else 0 for s in st]) for k in (1, 2, 3, 4))
    x, z = q @ X - cx, q @ Z - cz; rx, rz = rx + grow, rz + grow
    k = ((abs(x) / rx)**n + (abs(z) / rz)**n + 1e-12)**(1 / n); r = np.sqrt(x*x + z*z)
    return np.where(k > .05, r * (1 - 1 / np.maximum(k, .05)), -np.minimum(rx, rz) * .95), t, x, z
def slab(t, lo, hi, long): return np.maximum(lo - t, t - hi) * long

# ---- the trunk
TRUNK = [(0, .118, .092, 0, .002), (.18, .108, .082, 0, .004), (.36, .117, .090, 0, .004), (.55, .139, .108, 0, .004), (.72, .151, .113, 0, .002), (.84, .146, .104, 0, -.004), (.93, .115, .086, 0, -.010), (1., .070, .064, 0, -.012)]
def trunk(p, grow=0.): return loft(p, (0, .96, .004), (0, 1.44, .004), TRUNK, 2.5, grow)[0]
SH = B['upperArm.L'][0]
def chest(p):
    q = sym(p); x, y, z = q.T; d = trunk(p)
    d = un(d, ell(q, (.072, 1.296, .062), (.078, .062, .058)), .05)
    collar = y - (1.372 - .22 * x - .10 * ss(0, -.1, z)); hem = (1.118 + 1.9 * x * x + .02 * ss(0, -.1, z)) - y
    d = both(d, collar, .007); d = both(d, hem, .009)
    d = cut(d, cone(q, SH + [-.022, .012, 0], SH + [.12, -.04, 0], .066, .078), .008)     # room for the arm
    return cut(d, np.maximum(abs(x) - .0085, z + .03), .006)                              # a channel down the spine
def core(p): return both(trunk(p, -.007), np.maximum(1.09 - p[:, 1], p[:, 1] - 1.40), .01)
def yoke(p):
    q = sym(p); d = cone(q, (0, 1.402, -.012), (.128, 1.376, -.012), .046, .043)
    d = un(d, both(trunk(p, -.0025), 1.345 - p[:, 1], .01), .02); d = un(d, cone(p, (0, 1.38, -.01), (0, 1.455, -.002), .060, .047), .035)
    return cut(d, ell(q, SH + [.004, .002, 0], (.061, .064, .063)), .005)
def spine(p):
    y = p[:, 1]; w = .0075 - .0012 * abs(np.sin(y * np.pi / .026))
    return both(both(trunk(p, .0005) , abs(p[:, 0]) - w, .003), np.maximum(p[:, 2] + .035, np.maximum(1.135 - y, y - 1.345)), .004)
def belly(p): return both(trunk(p, -.0045), np.maximum(.955 - p[:, 1], p[:, 1] - 1.17), .012)
def pelvis(p):
    q = sym(p); d = ell(p, (0, .952, .002), (.128, .078, .096)); d = un(d, ell(q, (.062, .905, -.026), (.070, .066, .072)), .04)
    d = un(d, cone(p, (0, .93, .01), (0, .868, .004), .062, .046), .05); return both(d, p[:, 1] - 1.004, .010)
def belt(p):
    q = sym(p); y = p[:, 1]; d = both(pelvis(p) - .0035, np.maximum(y - (.992 - .02 * ss(.0, .1, q[:, 0])), (.952 + 1.2 * q[:, 0]**2) - y), .006); return both(d, .012 - p[:, 2], .006)

# ---- the head
def head(p):
    d = ell(p, (0, 1.632, .030), (.0785, .100, .100)); d = un(d, ell(p, (0, 1.556, .060), (.056, .066, .072)), .055); return d
def face(p):
    """Below zero inside the visor's outline, in metres along the head."""
    a = np.arctan2(p[:, 0], p[:, 2] - .012) * .086; y = p[:, 1] - 1.603; w = np.interp(y, [-.11, -.07, -.02, .03, .08], [.030, .046, .064, .070, .064])
    return ((abs(a) / w)**2.7 + (abs(y) / .084)**2.7 + 1e-12)**(1 / 2.7) * .068 - .068
def helmet(p): return cut(head(p), both(face(p) - .0012, -(head(p) + .0022), .001), .0012)
def visor(p): return both(both(head(p) + .0004, face(p) + .0014, .0016), -(head(p) + .012), .002)
def ear(q): return both(cone(q, (.060, 1.578, .012), (.084, 1.578, .010), .0185, .0170), head(q) - .0028, .0014)
def neck(p): return cone(p, (0, 1.40, -.010), (0, 1.555, .026), .0475, .043)

# ---- the arm
A0, A1 = B['upperArm.L']; F0, F1 = B['foreArm.L']; W0, W1 = B['hand.L']
UPPER = [(-.24, .020, .022), (-.17, .044, .046), (-.06, .0545, .058, .002), (.12, .0535, .057, .002), (.35, .0470, .052, 0, .002), (.6, .0425, .047, 0, .002), (.85, .0365, .038), (1.05, .034, .035)]
FORE = [(-.05, .034, .035), (.12, .0415, .043, 0, 0), (.32, .0425, .0445, 0, 0), (.6, .0355, .036), (.86, .0275, .0275), (1.05, .024, .024)]
la, lf = L(A1 - A0), L(F1 - F0)
def upper(q, lo, hi):
    d, t, x, z = loft(q, A0, A1, UPPER, 2.15); d = both(d, ell(q, A0 + [.006, -.02, 0], (.066, .078, .066)), .02) if lo < 0 else d
    d = both(d, slab(t, lo, hi, la), .0045); return cut(d, ell(q, A1 + [-.012, 0, .030], (.05, .040, .034)), .006) if hi > .6 else d
def cap(q): return upper(q, -.3, .335)
def biceps(q): return upper(q, .350, .815)
def armcore(q): return both(loft(q, A0, A1, UPPER, 2.15, -.0065)[0], slab(loft(q, A0, A1, UPPER)[1], -.05, .99, la), .01)
def ball(q): return ell(q, A0, (.047, .047, .047))
def elbow(q): return un(ell(q, A1, (.0365, .0365, .0375)), cone(q, A1 - (A1 - A0) * .13, A1 + (F1 - F0) * .15, .0325, .0325), .02)
def hinge(q, c, r, w, ax=(1, 0, 0)):
    ax = unit(ax); v = q - c; s = v @ ax; r1 = L(v - s[:, None] * ax, axis=1); d = both(r1 - r, abs(s) - w, .0025); return cut(d, both(r1 - r * .62, .0022 - (abs(s) - w + .0022) - .0022, .001), .0012)
def fore(q):
    d, t, x, z = loft(q, F0, F1, FORE, 2.15); return both(d, np.maximum(slab(t, .17, .885, lf), (.17 + 6.0 * (z + .01)) * 1. - 2 * t - .05 if False else -1.), .0045)
def forearm(q):
    d, t, x, z = loft(q, F0, F1, FORE, 2.15); top = .15 + 3.2 * np.clip(z, -.05, .05); return both(d, np.maximum(top - t, t - .885) * lf, .0045)
def forecore(q):
    d, t, *_ = loft(q, F0, F1, FORE, 2.15, -.006); return both(d, slab(t, .02, .97, lf), .01)
def ring(q, a, b, t0, r, h, k=.0018):
    d = unit(np.array(b) - np.array(a)); v = q - (np.array(a) + (np.array(b) - np.array(a)) * t0); s = v @ d; return both(L(v - s[:, None] * d, axis=1) - r, abs(s) - h, k)
def wrist(q): return ring(q, F0, F1, .925, .0262, .0050)
FD = unit(W1 - W0); PALM = np.array([-.893, -.438, -.102]); PALM = unit(PALM - (PALM @ FD) * FD); TH = np.cross(PALM, FD)
def hand_at(f, s, n): return W0 + FD * f + TH * s - PALM * n        # along the fingers, toward the thumb, toward the back
def palm(q):
    v = q - W0; f, s, n = v @ FD, v @ TH, -(v @ PALM); w = np.interp(f, [0, .03, .07, .1], [.024, .034, .0395, .038])
    d = both(both(abs(s) - w, abs(n) - .0135, .014), np.maximum(-.012 - f, f - .096), .012); return un(d, cone(q, hand_at(.022, .022, -.003), hand_at(.05, .040, -.004), .016, .014), .014)
def digit(q, f, s, lens, r, bend, spread=0.):
    a = hand_at(f, s, 0); d = None; ang = 0
    for i, l in enumerate(lens):
        ang += bend[i]; along = unit(FD * np.cos(ang) + PALM * np.sin(ang) + TH * spread); b = a + along * l; ra, rb = r * (1 - .07 * i), r * (1 - .07 * (i + 1))
        c = cone(q, a + along * .0016, b - along * .0016, ra, rb); d = c if d is None else un(d, c, .0022); a = b
    return d
FINGERS = [(.093, .0290, (.040, .026, .019), .0086, (.10, .16, .12), .05), (.096, .0098, (.044, .029, .020), .0090, (.12, .18, .13), .0), (.094, -.0094, (.041, .027, .019), .0086, (.14, .20, .14), -.03), (.088, -.0280, (.032, .021, .017), .0077, (.17, .22, .15), -.08)]
def fingers(q): return np.min([digit(q, *f) for f in FINGERS], 0)
def thumb(q): return digit(q, .034, .034, (.036, .030, .024), .0108, (.18, .06, .04), .75)
def handplate(q):
    v = q - W0; f, s, n = v @ FD, v @ TH, -(v @ PALM); w = np.interp(f, [.01, .05, .09], [.021, .030, .0335])
    return both(both(abs(s) - w, np.maximum(n - .0172 + 3.2 * s * s, .008 - n), .0035), np.maximum(.012 - f, f - .0885), .006)

# ---- the leg
T0, T1 = B['thigh.L']; S0, S1 = B['shin.L']; lt, ls = L(T1 - T0), L(S1 - S0)
THIGH = [(-.12, .060, .070), (0, .079, .088, .004), (.15, .0835, .0925, .006, .002), (.35, .0790, .0890, .004, .006), (.6, .0655, .0730, .001, .006), (.82, .0535, .0580, 0, .003), (1.02, .0480, .0500)]
SHIN = [(-.06, .046, .048), (.1, .0490, .0520, 0, -.002), (.27, .0530, .0600, 0, -.009), (.48, .0465, .0530, 0, -.008), (.72, .0365, .0400, 0, -.002), (.92, .0315, .0330), (1.05, .031, .032)]
def thigh(q):
    d, t, x, z = loft(q, T0, T1, THIGH, 2.2); top = .155 - 1.5 * np.clip(x, -.08, .08) + .35 * abs(z); low = .865 + .9 * np.clip(z, -.07, .07); return both(d, np.maximum(top - t, t - low) * lt, .006)
def thighcore(q):
    d, t, *_ = loft(q, T0, T1, THIGH, 2.2, -.0065); return both(d, slab(t, -.10, .99, lt), .02)
def knee(q): return un(ell(q, S0 + [0, 0, .002], (.0465, .050, .050)), cone(q, S0 + (T0 - T1) * .10, S0 + (S1 - S0) * .10, .0440, .0445), .02)
def kneecap(q):
    d = ell(q, S0 + [0, -.004, .010], (.0415, .056, .0530)); return both(both(d, .040 - (q[:, 2] - S0[2]) + 7 * (q[:, 0] - S0[0])**2 * 1.2, .006), abs(q[:, 0] - S0[0]) - .034, .006)
def shin(q):
    d, t, x, z = loft(q, S0, S1, SHIN, 2.2); top = .150 - 1.35 * np.clip(z, -.06, .06); return both(d, np.maximum(top - t, t - .895) * ls, .0055)
def shincore(q):
    d, t, *_ = loft(q, S0, S1, SHIN, 2.2, -.0065); return both(d, slab(t, .02, 1.0, ls), .012)
def anklering(q): return ring(q, S0, S1, .925, .0315, .0048)
H, TOE = B['foot.L']; U = unit((TOE - H) * [1, 0, 1]); V = np.cross([0, 1, 0], U)
def footxyz(q): v = q - H * [1, 0, 1]; return v @ U, q[:, 1], v @ V      # along the foot, up, sideways
def footprint(u, v, grow=0.):
    w = curve(u, [-.045, -.02, .03, .09, .15, .20, .245], [.022, .0325, .0345, .036, .0445, .043, .026]) + grow; c = curve(u, [-.045, .05, .15, .245], [0, 0, .003, -.004])
    return np.sqrt(np.maximum(abs(v - c) - w + .022, 0)**2 + np.maximum(np.maximum(-.034 - grow - u, u - .243 - grow) + .026, 0)**2) + np.minimum(np.maximum(abs(v - c) - w + .022, np.maximum(-.034 - grow - u, u - .243 - grow) + .026), 0) - .024
def spring(u): return .013 * ss(.17, .26, u) + .004 * ss(-.01, -.05, u)
ANK = S1
def boot(q):
    u, y, v = footxyz(q); top = curve(u, [-.045, .0, .05, .10, .16, .245], [.082, .090, .080, .060, .046, .034]); h = y - spring(u)
    d = both(footprint(u, v, -.0015), h - top + 9 * v * v * (top / .06), .022); d = un(d, cone(q, ANK + [0, -.012, .004], ANK + [0, .028, .003], .0355, .0335), .02); return both(d, .021 - h, .003)
def instep(q):
    u, y, v = footxyz(q); d = boot(q) - .0032; return both(d, np.maximum(np.maximum(.062 - u, u - .165), np.maximum(abs(v) - .0335 + .05 * (u - .06), .030 - y)), .005)
def line(q): u, y, v = footxyz(q); h = y - spring(u); return both(footprint(u, v, .0005), abs(h - .0175) - .0032, .0014)
def sole(q): u, y, v = footxyz(q); h = y - spring(u); return both(footprint(u, v, .0015), np.maximum(-h, h - .0142), .004)
def ankle(q): return cone(q, S0 + (S1 - S0) * .90, ANK + [0, -.012, .002], .0290, .0320)

def nets(f, lo, hi, h):
    lo = np.array(lo, float); n = np.ceil((np.array(hi) - lo) / h).astype(int) + 1
    G = np.stack(np.meshgrid(*[lo[i] + h * np.arange(n[i]) for i in range(3)], indexing='ij'), -1).reshape(-1, 3)
    S = np.concatenate([f(b) for b in np.array_split(G, max(1, len(G) // 60000))]).reshape(n); I = S < 0; c = np.zeros(n - 1, int); cid = -np.ones(n - 1, int); R = (0, 1)
    for a in R:
        for b in R:
            for d in R: c += I[a:n[0]-1+a, b:n[1]-1+b, d:n[2]-1+d]
    act = (c > 0) & (c < 8); cid[act] = np.arange(act.sum()); ij = np.argwhere(act); P = np.zeros((len(ij), 3)); W = np.zeros(len(ij))
    for u in [(a, b, d) for a in R for b in R for d in R]:
        for ax in range(3):
            if u[ax]: continue
            v = list(u); v[ax] = 1; A = S[tuple((ij + u).T)]; Q = S[tuple((ij + v).T)]; m = (A < 0) != (Q < 0); t = np.where(m, A / (A - Q + 1e-12), 0); e = np.array(u, float) + t[:, None] * np.eye(3)[ax]; P[m] += e[m]; W += m
    P = lo + h * (ij + P / W[:, None]); F = []
    for ax in range(3):
        b, d = (ax + 1) % 3, (ax + 2) % 3; s0 = [slice(None)] * 3; s1 = [slice(None)] * 3; s0[ax] = slice(0, -1); s1[ax] = slice(1, None)
        e = np.argwhere(I[tuple(s0)] != I[tuple(s1)]); e = e[(e[:, b] > 0) & (e[:, d] > 0) & (e[:, b] < n[b] - 1) & (e[:, d] < n[d] - 1)]
        def at(i, j): q = e.copy(); q[:, b] -= i; q[:, d] -= j; return cid[tuple(q.T)]
        q = np.stack([at(1, 1), at(0, 1), at(0, 0), at(1, 0)], 1); fl = ~I[tuple(e.T)]; q[fl] = q[fl][:, ::-1]; F.append(q)
    F = np.concatenate(F); g = lambda P, w=4e-4: np.stack([(f(P + d) - f(P - d)) / (2 * w) for d in np.eye(3) * w], 1)
    for _ in range(4): G_ = g(P); P = P - (f(P)[:, None] * G_ / (L(G_, axis=1)**2 + 1e-6)[:, None]).clip(-h * .5, h * .5)
    N = g(P); N /= L(N, axis=1, keepdims=True) + 1e-9
    s = L(P[F[:, 0]] - P[F[:, 2]], axis=1) <= L(P[F[:, 1]] - P[F[:, 3]], axis=1)
    return P, N, np.concatenate([F[s][:, [0, 1, 2]], F[s][:, [0, 2, 3]], F[~s][:, [0, 1, 3]], F[~s][:, [1, 2, 3]]])

def tube(points, r, k=8):
    """A thin round line through closed points."""
    n = len(points); T = np.roll(points, -1, 0) - np.roll(points, 1, 0); T /= L(T, axis=1, keepdims=True); O = points - np.array([0, 1.6, .02]); O -= (O * T).sum(1, keepdims=True) * T; O /= L(O, axis=1, keepdims=True); S = np.cross(T, O)
    a = np.arange(k) / k * 2 * np.pi; N = (O[:, None] * np.cos(a)[None, :, None] + S[:, None] * np.sin(a)[None, :, None]); P = points[:, None] + N * r; I = np.arange(n * k).reshape(n, k)
    q = np.stack([I, np.roll(I, -1, 0), np.roll(np.roll(I, -1, 0), -1, 1), np.roll(I, -1, 1)], -1).reshape(-1, 4); return P.reshape(-1, 3), N.reshape(-1, 3), np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
def visorline(n):
    out = []
    for a in np.arange(n) / n * 2 * np.pi:
        lo, hi = 0., .2; c = np.array([np.sin(a), np.cos(a)])      # walk out from the middle of the visor to its outline
        def on(r):
            x, y = c * r; ang = x / .086; d = np.array([np.sin(ang), 0, np.cos(ang)]); s, e = 0., .3
            for _ in range(26):
                m = (s + e) / 2; q = np.array([[0, 1.603 + y, .012]]) + d * m; s, e = (m, e) if head(q)[0] < 0 else (s, m)
            return (np.array([0, 1.603 + y, .012]) + d * s)
        for _ in range(26): m = (lo + hi) / 2; lo, hi = (m, hi) if face(on(m)[None])[0] < 0 else (lo, m)
        out.append(on(lo))
    return np.array(out)

one = lambda n: (lambda P: {n: np.ones(len(P))})
along = lambda P, a, b: ((P - a) @ (b - a)) / ((b - a) @ (b - a))
def w_belly(P): u = ss(.985, 1.135, P[:, 1]); return {'pelvis': 1 - u, 'spine': u}
def w_neck(P): a, b = ss(1.40, 1.45, P[:, 1]), ss(1.505, 1.55, P[:, 1]); return {'spine': 1 - a, 'neck': a * (1 - b), 'head': a * b}
def bend(up, low, c, d, r): return lambda P: (lambda u: {up: 1 - u, low: u})(ss(-r, r, (P - c) @ unit(d)))
def w_ankle(P): u = ss(.95, 1.03, along(P, S0, S1)); return {'shin.L': 1 - u, 'foot.L': u}
hand = one('hand.L'); foot = one('foot.L'); kn = bend('thigh.L', 'shin.L', S0, S1 - T0, .035); el = bend('upperArm.L', 'foreArm.L', A1, F1 - A0, .028)
# name, look, shape, corners of its box, grid, bone, both sides
PARTS = [
    ('chest', 'shell', chest, (-.20, 1.08, -.15), (.20, 1.41, .16), 1., one('spine'), 0), ('core', 'black', core, (-.18, 1.07, -.14), (.18, 1.42, .14), 1.5, one('spine'), 0), ('yoke', 'black', yoke, (-.20, 1.32, -.13), (.20, 1.48, .13), 1., one('spine'), 0),
    ('spine', 'metal', spine, (-.02, 1.12, -.14), (.02, 1.36, -.02), .55, one('spine'), 0), ('belly', 'joint', belly, (-.14, .94, -.11), (.14, 1.19, .12), 1.1, w_belly, 0), ('pelvis', 'black', pelvis, (-.15, .80, -.13), (.15, 1.02, .12), 1.1, one('pelvis'), 0), ('belt', 'shell', belt, (-.15, .93, -.01), (.15, 1.02, .12), .9, one('pelvis'), 0),
    ('helmet', 'black', helmet, (-.10, 1.46, -.09), (.10, 1.75, .15), .85, one('head'), 0), ('visor', 'glass', visor, (-.10, 1.49, 0), (.10, 1.71, .15), .8, one('head'), 0), ('neck', 'joint', neck, (-.06, 1.34, -.07), (.06, 1.61, .08), 1.1, w_neck, 0), ('ear', 'metal', ear, (.05, 1.55, -.02), (.10, 1.61, .04), .5, one('head'), 1),
    ('cap', 'shell', cap, (.09, 1.22, -.09), (.31, 1.45, .08), 1., one('upperArm.L'), 1), ('biceps', 'shell', biceps, (.16, 1.09, -.08), (.35, 1.29, .08), 1., one('upperArm.L'), 1), ('ball', 'joint', ball, (.11, 1.29, -.07), (.23, 1.40, .06), 1.3, one('spine'), 1), ('armcore', 'black', armcore, (.10, 1.05, -.08), (.35, 1.40, .08), 1.5, one('upperArm.L'), 1),
    ('elbow', 'joint', elbow, (.23, 1.02, -.06), (.36, 1.16, .07), 1., el, 1), ('elbowpin', 'metal', lambda q: hinge(q, A1, .0215, .0385), (.24, 1.05, -.04), (.35, 1.13, .04), .6, one('foreArm.L'), 1),
    ('forearm', 'shell', forearm, (.24, .87, -.06), (.44, 1.12, .12), .9, one('foreArm.L'), 1), ('forecore', 'black', forecore, (.24, .85, -.06), (.44, 1.12, .12), 1.4, one('foreArm.L'), 1), ('wrist', 'metal', wrist, (.32, .86, .02), (.42, .94, .10), .55, one('foreArm.L'), 1),
    ('palm', 'black', palm, (.30, .73, .02), (.50, .94, .24), .75, hand, 1), ('fingers', 'black', fingers, (.30, .62, .06), (.52, .86, .28), .55, hand, 1), ('thumb', 'black', thumb, (.28, .74, .06), (.44, .90, .24), .6, hand, 1), ('handplate', 'shell', handplate, (.32, .76, .04), (.50, .92, .22), .6, hand, 1),
    ('thigh', 'shell', thigh, (-.01, .47, -.12), (.25, .99, .14), 1.1, one('thigh.L'), 1), ('thighcore', 'black', thighcore, (-.01, .43, -.12), (.25, .98, .13), 1.6, one('thigh.L'), 1), ('knee', 'joint', knee, (.07, .37, -.08), (.21, .53, .06), 1.1, kn, 1), ('kneepin', 'metal', lambda q: hinge(q, S0, .0275, .0485), (.07, .40, -.06), (.21, .50, .04), .7, one('shin.L'), 1), ('kneecap', 'shell', kneecap, (.09, .37, .0), (.19, .52, .07), .8, one('shin.L'), 1),
    ('shin', 'shell', shin, (.07, .08, -.13), (.25, .46, .07), 1., one('shin.L'), 1), ('shincore', 'black', shincore, (.07, .05, -.12), (.25, .47, .06), 1.5, one('shin.L'), 1), ('anklering', 'metal', anklering, (.12, .07, -.10), (.22, .12, .0), .6, one('shin.L'), 1), ('ankle', 'joint', ankle, (.12, .02, -.11), (.22, .16, .01), 1., w_ankle, 1),
    ('boot', 'black', boot, (.06, .01, -.16), (.32, .14, .18), .9, foot, 1), ('instep', 'shell', instep, (.08, .02, -.10), (.30, .12, .12), .75, foot, 1), ('line', 'accent', line, (.06, .008, -.16), (.32, .042, .18), .5, foot, 1), ('sole', 'joint', sole, (.06, -.008, -.16), (.32, .04, .18), .85, foot, 1),
]
LOOKS = ['shell', 'black', 'joint', 'glass', 'light', 'accent', 'metal']
BY = {p[0]: p for p in PARTS}
def build(job):
    name, h = job
    if name == 'visorline':
        P, N, T = tube(visorline(180 if h < .006 else 72), .00155, 8 if h < .006 else 5); W = one('head')(P); look, mir = 'light', 0
    else:
        _, look, f, lo, hi, k, bone, mir = BY[name]; P, N, T = nets(f, lo, hi, h * k); W = bone(P); f_ok = abs(f(P)).max()
        box = np.array([lo, hi]); edge = min((P.min(0) - box[0]).min(), (box[1] - P.max(0)).min())
        if f_ok > 2e-3 or edge < h * k * .5: print('CHECK', name, 'off surface', round(float(f_ok), 5), 'box margin', round(float(edge), 4))
    vol = np.einsum('ij,ij->i', P[T[:, 0]], np.cross(P[T[:, 1]], P[T[:, 2]])).sum()
    if vol < 0: T = T[:, ::-1]
    w = np.zeros((len(P), len(NAMES)))
    for n, v in W.items(): w[:, NAMES.index(n)] = v
    if mir:
        n = len(P); m = w[:, [NAMES.index(x[:-1] + ('R' if x[-1] == 'L' else 'L')) if x[-2:] in ('.L', '.R') else i for i, x in enumerate(NAMES)]]
        P, N, T, w = np.concatenate([P, P * [-1, 1, 1]]), np.concatenate([N, N * [-1, 1, 1]]), np.concatenate([T, T[:, ::-1] + n]), np.concatenate([w, m])
    # Dark in the gaps: how close the other parts stand, read straight from their formulas.
    occ = np.zeros(len(P)); tot = 0
    for t, wt in ((.004, 1.), (.010, 1.), (.024, .8), (.05, .5)):
        q = P + N * t; s = sym(q); d = np.min([(p[2](s if p[7] else q)) for p in PARTS], 0); occ += wt * np.clip(1 - d / t, 0, 1); tot += wt
    return name, look, P, N, T, w, np.clip(1 - occ / tot, 0, 1)
def write(file, h, pool):
    names = [p[0] for p in PARTS] + ['visorline']; done = list(pool.map(build, [(n, h) for n in names])); done.sort(key=lambda r: LOOKS.index(r[1]))
    box = max(abs(r[2]).max() for r in done) * 1.0001; blob = b''; parts = []
    def add(a):
        nonlocal blob
        blob += b'\0' * (-len(blob) % 4); at = len(blob); blob += a.tobytes(); return at
    for look in LOOKS:
        rs = [r for r in done if r[1] == look]; n = 0; tri = []
        for r in rs: tri.append(r[4] + n); n += len(r[2])
        P, N, w, ao = (np.concatenate([r[k] for r in rs]) for k in (2, 3, 5, 6)); T = np.concatenate(tri); o = np.argsort(-w, 1)[:, :4]; w4 = np.take_along_axis(w, o, 1); w4 /= w4.sum(1, keepdims=True); o[w4 < 1e-3] = 0; wb = (w4 * 255).round().astype(int); wb[:, 0] += 255 - wb.sum(1)
        parts.append(dict(look=look, vertices=len(P), triangles=len(T), pos=add(np.concatenate([P / box * 32767, ao[:, None] * 32767], 1).round().astype('<i2')), nor=add(np.concatenate([N * 32767, 0 * ao[:, None]], 1).round().astype('<i2')), idx=add(o.astype(np.uint8)), wgt=add(wb.astype(np.uint8)), tri=add(T.reshape(-1).astype('<u4'))))
    (OUT / f'{file}.bin').write_bytes(blob); (OUT / f'{file}.json').write_text(json.dumps(dict(box=box, bones=NAMES, parts=parts))); print(file, sum(p['vertices'] for p in parts), 'points', sum(p['triangles'] for p in parts), 'triangles', len(blob) // 1024, 'KB', {r[0]: len(r[4]) for r in done})
if __name__ == '__main__':
    with ProcessPoolExecutor(10) as pool:
        write('figure', .0050, pool); write('figure-far', .0085, pool)
