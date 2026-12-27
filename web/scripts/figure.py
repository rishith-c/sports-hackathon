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
soft = lambda p, e: np.stack([np.sqrt(p[:, 0]**2 + e * e), p[:, 1], p[:, 2]], 1)      # both sides alike, with no crease in the middle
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
TRUNK = [(0, .1225, .0925, 0, .002), (.18, .1150, .0850, 0, .003), (.36, .1215, .0905, 0, .004), (.55, .1390, .1010, 0, .003), (.72, .150, .107, 0, 0), (.84, .147, .100, 0, -.005), (.93, .124, .084, 0, -.010), (1., .084, .064, 0, -.012)]
def trunk(p, grow=0.): return loft(p, (0, .96, .004), (0, 1.44, .004), TRUNK, 2.5, grow)[0]
SH = B['upperArm.L'][0]; A0, A1 = B['upperArm.L']
def bust(p):
    """Ribs and shoulders in one curve, from one shoulder top to the other."""
    return un(both(trunk(p), p[:, 1] - 1.430, .035), cone(soft(p, .02), (0, 1.397, -.012), (.124, 1.371, -.012), .0485, .0455), .05)
def chest(p):
    """One plate from the shoulder tops to the lowest ribs, front and back."""
    q = sym(p); y, z = p[:, 1], p[:, 2]; d = both(bust(p), 1.100 + 1.2 * p[:, 0]**2 - y, .007)
    d = cut(d, cone(p, (0, 1.36, -.012), (0, 1.56, .030), .0590, .0590), .007); d = cut(d, ell(p, (0, 1.436, .078), (.031, .050, .055)), .010)      # the neck, and a small notch at the throat
    arm = np.minimum(np.minimum(cone(q, SH + [.002, 0, 0], SH + (A1 - A0) * .6, .0590, .0610), cone(q, SH + [.006, 0, 0], SH + [.03, -.01, .10], .0585, .0600)), cone(q, SH + [.004, 0, 0], SH + [.12, -.04, 0], .0590, .0740))
    d = cut(d, arm, .006); return cut(d, np.maximum(abs(p[:, 0]) - .0075, z + .03), .005)      # room for the arm down, forward and out, and a channel down the spine
def core(p): return both(trunk(p, -.0075), np.maximum(1.112 - p[:, 1], p[:, 1] - 1.36), .008)
def yoke(p): return un(both(bust(p) + .0075, 1.33 - p[:, 1], .01), cone(p, (0, 1.38, -.01), (0, 1.445, -.003), .0585, .0500), .012)
SEGMENTS = [1.0020 + .0245 * i for i in range(6)]
def belly(p): return both(trunk(p, -.0055), np.maximum(.985 - p[:, 1], p[:, 1] - 1.124), .004)
HC = B['thigh.L'][0] + np.array([.004, 0, 0]); HB = np.array([.0800, .0900, .0915]); HIPW = .0835      # the round top of the thigh turns in the hip shell about the joint
def socket(q, grow):
    """The round top of the thigh, and the thigh below it."""
    v = q - HC; low = (np.sqrt(v[:, 1]**2 + .028**2) - v[:, 1]) / 2; x, y, z = v[:, 0] - .105 * low, v[:, 1] + low, v[:, 2] + .045 * low; a, b, c = HB + grow
    k = ((abs(x) / a)**1.85 + ((y / b)**2 + (z / c)**2 + 1e-9)**.925 + 1e-9)**(1 / 1.85); r = np.sqrt(x*x + y*y + z*z); return np.where(k > .05, r * (1 - 1 / np.maximum(k, .05)), -a * .95)
def loins(p):
    d = ell(p, (0, .954, .002), (.1265, .078, .095)); d = un(d, cone(p, (-.046, .902, -.017), (.046, .902, -.017), .0700, .0700), .03)      # one flat back
    return un(d, cone(p, (0, .935, .022), (0, .852, .012), .0700, .0440), .02)
def pelvis(p): return both(loins(p) + .0070, p[:, 1] - .996, .008)
def reach(q, gap=0., mid=.07):
    """Below zero where the hip shell lies: down to the level hem, and in front only as far as the thigh can still come up."""
    return np.maximum(.858 - gap - q[:, 1], (q[:, 2] - .050 - 1.05 * (q[:, 1] - .895) - mid * ss(.066, .040, q[:, 0])) * .69 - gap)
def hip(q):
    """From the waist ring over the hip joint and round the back, flush with the thigh."""
    d = un(loins(q), socket(q, 0.), .014); d = both(both(d, q[:, 1] - .9845, .0035), reach(q), .0045); d = cut(d, both(socket(q, .0035), (.050 + 1.05 * (q[:, 1] - .895) - q[:, 2]) * .69, .002), .002)
    d = both(d, .0032 + .0133 * ss(-.02, .02, q[:, 2]) - q[:, 0], .0022); return seat(d, q, B['thigh.L'][0], .0215, HIPW)
def plate(p):
    """The slim flat piece between the thighs."""
    y, z = p[:, 1], p[:, 2]; d = both(abs(p[:, 0]) - .0135, (z - curve(y, [.80, .83, .86, .90, .95, .99], [.034, .056, .0745, .0880, .0965, .0975])) * .9, .0035); d = both(both(d, .012 - z, .004), np.maximum(.830 - y, y - .9845), .0035); return cut(d, socket(sym(p), .0035), .002)
def belt(p): t = trunk(p); return both(both(t - .0022, -(t + .009), .001), abs(p[:, 1] - .994) - .0075, .003)      # one slim ring round the waist

# ---- the head
def head(p):
    d = ell(p, (0, 1.632, .030), (.0785, .100, .100)); d = un(d, ell(p, (0, 1.556, .060), (.056, .066, .072)), .055); return d
def face(p):
    """Below zero inside the visor's outline, in metres along the head."""
    a = np.arctan2(p[:, 0], p[:, 2] - .012) * .086; y = p[:, 1] - 1.603; w = curve(y, [-.11, -.07, -.02, .03, .08], [.030, .046, .064, .070, .064])
    return ((abs(a) / w)**2.7 + (abs(y) / .084)**2.7 + 1e-12)**(1 / 2.7) * .068 - .068
def face_wide(p):
    """A band that wraps round to just before the ears."""
    a = np.arctan2(p[:, 0], p[:, 2] - .012) * .086; y = p[:, 1] - 1.610; h = .0335 - .010 * np.clip(abs(a) / .108, 0, 1.2)**2
    return ((abs(a) / .108)**4 + (abs(y + .05 * abs(a)) / h)**2.6 + 1e-12)**(1 / 3.0) * .034 - .034
def face_full(p):
    """From the forehead to the chin."""
    a = np.arctan2(p[:, 0], p[:, 2] - .012) * .086; y = p[:, 1] - 1.603; w = curve(y, [-.11, -.075, -.03, .03, .10], [.040, .058, .079, .088, .080])
    return ((abs(a) / w)**2.6 + (abs(y) / .093)**2.6 + 1e-12)**(1 / 2.6) * .085 - .085
FACES = {'oval': (face, 1.603), 'wide': (face_wide, 1.610), 'full': (face_full, 1.603)}      # each outline and the height of its middle
def helmet(p, face=face): return cut(head(p), both(face(p) - .0003, -(head(p) + .011), .001), .0010)
def visor(p, face=face): return both(both(head(p) + .0004, face(p) + .0006, .0012), -(head(p) + .030), .002)      # thick, so that even a coarse grid keeps front and back apart; build() drops the back
def ear(q): return both(cone(q, (.060, 1.578, .012), (.084, 1.578, .010), .0185, .0170), head(q) - .0028, .0014)
def neck(p): return cone(p, (0, 1.40, -.010), (0, 1.555, .026), .0475, .043)

# ---- the arm
A0, A1 = B['upperArm.L']; F0, F1 = B['foreArm.L']; W0, W1 = B['hand.L']
UPPER = [(-.24, .020, .022), (-.17, .044, .046), (-.06, .0545, .058, .002), (.12, .0535, .057, .002), (.35, .0470, .052, 0, .002), (.6, .0425, .047, 0, .002), (.85, .0365, .038), (1.05, .034, .035)]
FORE = [(-.05, .034, .035), (.12, .0415, .043, 0, 0), (.32, .0425, .0445, 0, 0), (.6, .0355, .036), (.86, .0275, .0275), (1.05, .024, .024)]
la, lf = L(A1 - A0), L(F1 - F0)
def upper(q, lo, hi):
    d, t, x, z = loft(q, A0, A1, UPPER, 2.15); d = both(d, cone(q, A0 + [.004, -.004, 0], A0 + (A1 - A0) * .6, .064, .068), .02) if lo < 0 else d
    d = both(d, slab(t, lo, hi, la), .0045); return cut(d, ell(q, A1 + [-.012, 0, .030], (.05, .040, .034)), .006) if hi > .6 else d
def cap(q): return upper(q, -.3, .340)
def biceps(q): return upper(q, .354, .815)
def armcore(q): d, t, *_ = loft(q, A0, A1, UPPER, 2.15, -.0065); return both(d, slab(t, -.05, .80, la), .01)      # the knit sleeve takes over near a joint, so nothing swings out of it
def ball(q): return ell(q, A0, (.047, .047, .047))
def seat(d, q, c, r, w):
    """A flat round seat for a hinge pin, so the pin stands 2 mm proud of the joint all round."""
    v = q - c; return cut(d, both(np.sqrt(v[:, 1]**2 + v[:, 2]**2) - r - .0025, w - .0020 - abs(v[:, 0]), .001), .0015)
def clear(d, q, c, r):
    """Shells and cores stop short of the hinge disc and follow its circle."""
    return cut(d, np.sqrt((q[:, 1] - c[1])**2 + (q[:, 2] - c[2])**2) - r - .0055, .005)
def elbow(q): return seat(elbowball(q), q, A1, .0215, .0385)
def sleeve(q, a, b, st, n, lo, hi, long): d, t, *_ = loft(q, a, b, st, n, -.0042); return both(d, slab(t, lo, hi, long), .006)
def elbowball(q): return un(un(ell(q, A1, (.0365, .0365, .0375)), sleeve(q, A0, A1, UPPER, 2.15, .72, .97, la), .014), sleeve(q, F0, F1, FORE, 2.15, .03, .30, lf), .014)
def hinge(q, c, r, w, ax=(1, 0, 0)):
    ax = unit(ax); v = q - c; s = v @ ax; r1 = L(v - s[:, None] * ax, axis=1); d = both(r1 - r, abs(s) - w, .0025); return cut(d, both(r1 - r * .62, w - .0012 - abs(s), .001), .0010)
def fore(q):
    d, t, x, z = loft(q, F0, F1, FORE, 2.15); return both(d, np.maximum(slab(t, .17, .885, lf), (.17 + 6.0 * (z + .01)) * 1. - 2 * t - .05 if False else -1.), .0045)
def forearm(q):
    d, t, x, z = loft(q, F0, F1, FORE, 2.15); top = .175 + 1.5 * np.clip(z, -.05, .05); return both(d, np.maximum(top - t, t - .885) * lf, .0045)
def forecore(q):
    d, t, *_ = loft(q, F0, F1, FORE, 2.15, -.006); return both(d, slab(t, .24, .97, lf), .01)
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
THIGH = [(-.12, .070, .080, .004), (0, .0790, .0900, .004), (.15, .0795, .0895, .005, .002), (.35, .0765, .0870, .004, .005), (.6, .0655, .0730, .001, .006), (.82, .0535, .0580, 0, .003), (1.02, .0480, .0500)]
SHIN = [(-.06, .046, .048), (.1, .0490, .0520, 0, -.002), (.27, .0530, .0600, 0, -.009), (.48, .0465, .0530, 0, -.008), (.72, .0365, .0400, 0, -.002), (.92, .0315, .0330), (1.05, .031, .032)]
def thigh(q):
    d, t, x, z = loft(q, T0, T1, THIGH, 2.2); low = .865 + .9 * np.clip(z, -.07, .07); d = un(both(d + .014 * ss(.17, .0, t), np.maximum(-t, t - low) * lt, .006), both(socket(q, -.0012) + .016 * ss(HC[1] - .005, HC[1] - .085, q[:, 1]), HC[1] - .09 - q[:, 1], .02), .012)
    return cut(d, both(reach(q, .0040, 0.), -socket(q, -.0100), .003), .0045)      # set back under the hip shell
def thighcore(q): d, t, *_ = loft(q, T0, T1, THIGH, 2.2, -.0065); return both(d, slab(t, .60, .84, lt), .012)
def knee(q): return seat(kneeball(q), q, S0, .0275, .0485)
def kneeball(q): return un(un(ell(q, S0 + [0, 0, .002], (.0465, .050, .050)), sleeve(q, T0, T1, THIGH, 2.2, .74, .97, lt), .016), sleeve(q, S0, S1, SHIN, 2.2, .03, .27, ls), .016)
def kneecap(q):
    d = ell(q, S0 + [0, -.004, .010], (.0415, .056, .0530)); return both(both(d, .040 - (q[:, 2] - S0[2]) + 7 * (q[:, 0] - S0[0])**2 * 1.2, .006), abs(q[:, 0] - S0[0]) - .034, .006)
def shin(q):
    d, t, x, z = loft(q, S0, S1, SHIN, 2.2); top = .150 - 1.35 * np.clip(z, -.06, .06); return clear(both(d, np.maximum(top - t, t - .895) * ls, .0055), q, S0, .0275)
def shincore(q):
    d, t, *_ = loft(q, S0, S1, SHIN, 2.2, -.0065); return both(d, slab(t, .22, 1.0, ls), .012)
H, TOE = B['foot.L']; U = unit((TOE - H) * [1, 0, 1]); V = np.cross([0, 1, 0], U)
def footxyz(q): v = q - H * [1, 0, 1]; return v @ U, q[:, 1], v @ V      # along the foot, up, sideways
def footprint(u, v, grow=0.):
    w = curve(u, [-.045, -.02, .03, .09, .15, .20, .245], [.022, .0325, .0345, .036, .0445, .043, .026]) + grow; c = curve(u, [-.045, .05, .15, .245], [0, 0, .003, -.004])
    return np.sqrt(np.maximum(abs(v - c) - w + .022, 0)**2 + np.maximum(np.maximum(-.034 - grow - u, u - .243 - grow) + .026, 0)**2) + np.minimum(np.maximum(abs(v - c) - w + .022, np.maximum(-.034 - grow - u, u - .243 - grow) + .026), 0) - .024
def spring(u): return .013 * ss(.17, .26, u) + .004 * ss(-.01, -.05, u)
ANK = S1
def boot(q):
    u, y, v = footxyz(q); top = curve(u, [-.045, .0, .05, .10, .16, .245], [.082, .090, .080, .060, .046, .034]); h = y - spring(u)
    d = both(footprint(u, v, -.0015), h - top + 9 * v * v * (top / .06), .022); d = un(d, cone(q, ANK + [0, -.012, .004], ANK + [0, .028, .003], .0355, .0335), .02); return both(d, .0165 - h, .002)      # its lower edge ends inside the coloured line
def instep(q):
    u, y, v = footxyz(q); d = boot(q) - .0036; return both(d, np.maximum(np.maximum(.062 - u, u - .165), np.maximum(abs(v) - .0335 + .05 * (u - .06), .030 - y)), .005)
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

def settle(f, P, T, h, rounds):
    """Slide the points evenly along the surface. Points on an open edge stay."""
    E = np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), 1); E, c = np.unique(E, axis=0, return_counts=True); free = np.ones(len(P)); free[E[c == 1]] = 0
    n = np.bincount(E.ravel(), minlength=len(P))[:, None] + 1e-9
    for _ in range(rounds):
        M = np.stack([np.bincount(E[:, 0], P[E[:, 1], k], len(P)) + np.bincount(E[:, 1], P[E[:, 0], k], len(P)) for k in range(3)], 1) / n - P
        G = slope(f, P); G /= L(G, axis=1, keepdims=True) + 1e-9; P = P + .5 * free[:, None] * (M - (M * G).sum(1, keepdims=True) * G); P = onto(f, P, h, 2)
    return P
def slope(f, P, w=4e-4): return np.stack([(f(P + d) - f(P - d)) / (2 * w) for d in np.eye(3) * w], 1)
def onto(f, P, h, n):
    for _ in range(n): G = slope(f, P); P = P - (f(P)[:, None] * G / (L(G, axis=1)**2 + 1e-6)[:, None]).clip(-h * .5, h * .5)
    return P
def refine(f, P, T, h, small, rounds):
    """More triangles only where the surface bends, such as the rims of the shells."""
    P = settle(f, P, T, h, 3)
    for _ in range(rounds):
        N = slope(f, P); N /= L(N, axis=1, keepdims=True) + 1e-9; A = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]); E, at = np.unique(np.sort(A, 1), axis=0, return_inverse=True); at = at.reshape(3, -1).T
        long = L(P[E[:, 0]] - P[E[:, 1]], axis=1); mark = (long > small) & ((N[E[:, 0]] * N[E[:, 1]]).sum(1) < .955)
        for _ in range(6):      # a split triangle always splits its longest side too, so none gets thin
            m = mark[at]; top = at[np.arange(len(T)), long[at].argmax(1)]; mark[top[m.any(1)]] = True
        if not mark.any(): break
        new = -np.ones(len(E), int); new[mark] = len(P) + np.arange(mark.sum()); P = np.concatenate([P, onto(f, P[E[mark]].mean(1), h, 3)]); K = new[at]; m = K >= 0; k = m.sum(1); out = [T[k == 0]]
        for r in range(3):
            t, e = np.roll(T, -r, 1), np.roll(K, -r, 1); g = np.roll(m, -r, 1); a = (k == 1) & g[:, 0]; b = (k == 2) & g[:, 0] & g[:, 1]
            out += [np.stack([t[a, 0], e[a, 0], t[a, 2]], 1), np.stack([e[a, 0], t[a, 1], t[a, 2]], 1), np.stack([e[b, 0], t[b, 1], e[b, 1]], 1), np.stack([t[b, 0], e[b, 0], e[b, 1]], 1), np.stack([t[b, 0], e[b, 1], t[b, 2]], 1)]
        a = k == 3; t, e = T[a], K[a]; out += [np.stack([t[:, 0], e[:, 0], e[:, 2]], 1), np.stack([e[:, 0], t[:, 1], e[:, 1]], 1), np.stack([e[:, 2], e[:, 1], t[:, 2]], 1), e]
        T = np.concatenate(out); P = settle(f, P, T, h, 2)
    N = slope(f, P, 2e-4); return P, N / (L(N, axis=1, keepdims=True) + 1e-9), T

def tube(points, r, k=8):
    """A thin round line through closed points."""
    n = len(points); T = np.roll(points, -1, 0) - np.roll(points, 1, 0); T /= L(T, axis=1, keepdims=True); O = points - np.array([0, 1.6, .02]); O -= (O * T).sum(1, keepdims=True) * T; O /= L(O, axis=1, keepdims=True); S = np.cross(T, O)
    a = np.arange(k) / k * 2 * np.pi; N = (O[:, None] * np.cos(a)[None, :, None] + S[:, None] * np.sin(a)[None, :, None]); P = points[:, None] + N * r; I = np.arange(n * k).reshape(n, k)
    q = np.stack([I, np.roll(I, -1, 0), np.roll(np.roll(I, -1, 0), -1, 1), np.roll(I, -1, 1)], -1).reshape(-1, 4); return P.reshape(-1, 3), N.reshape(-1, 3), np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
def visorline(n, kind='oval'):
    """The outline of a visor on the head, in even steps."""
    face, mid = FACES[kind]; a = np.arange(1440) / 1440 * 2 * np.pi; c = np.stack([np.sin(a), np.cos(a)], 1)      # walk out from the middle of the visor to its outline
    def on(r):
        x, y = c[:, 0] * r, c[:, 1] * r; d = np.stack([np.sin(x / .086), 0 * x, np.cos(x / .086)], 1); o = np.stack([0 * x, mid + y, .012 + 0 * x], 1); lo, hi = 0 * r, 0 * r + .3
        for _ in range(26): m = (lo + hi) / 2; out = head(o + d * m[:, None]) < 0; lo, hi = np.where(out, m, lo), np.where(out, hi, m)
        return o + d * lo[:, None]
    lo, hi = np.zeros(len(a)), np.full(len(a), .2)
    for _ in range(26): m = (lo + hi) / 2; ins = face(on(m)) < 0; lo, hi = np.where(ins, m, lo), np.where(ins, hi, m)
    P = on(lo); Q = np.concatenate([P, P[:1]]); t = np.r_[0, np.cumsum(L(np.diff(Q, axis=0), axis=1))]; e = np.arange(n) / n * t[-1]; return np.stack([np.interp(e, t, Q[:, k]) for k in range(3)], 1)

def turned(c, w, R, sides=(1, -1), k=72):
    """A hinge disc from its profile: a ring, a dished face and the bolt that holds the pin."""
    c = np.array(c); prof = [(1, -.010), (1, -.0009), (1 - .0009 / R, 0), (.68, 0), (.68 - .0008 / R, -.0011), (.34, -.0011), (.34, -.0003), (.31, .0001), (.17, .0001), (.15, -.0016), (0, -.0016)]
    a = np.arange(k) / k * 2 * np.pi; C, S = np.cos(a), np.sin(a); Ps, Ns, Ts, n = [], [], [], 0
    for sd in sides:
        for (r0, s0), (r1, s1) in zip(prof, prof[1:]):
            r0, r1 = r0 * R, r1 * R; m = np.array([s1 - s0, -(r1 - r0)]); m = m * -1 if m[1] < 0 or (m[1] == 0 and r0 < R * .5 and False) else m; m = m / L(m)
            if r0 == r1: m = np.array([1., 0]) if r0 > R * .5 else np.array([1., 0])
            for r, x in ((r0, s0), (r1, s1)): Ps.append(np.stack([c[0] + sd * (w + x) * np.ones(k), c[1] + r * C, c[2] + r * S], 1)); Ns.append(np.stack([sd * m[1] * np.ones(k), m[0] * C, m[0] * S], 1))
            i = np.arange(k); j = (i + 1) % k; q = np.concatenate([np.stack([n + i, n + k + i, n + k + j], 1), np.stack([n + i, n + k + j, n + j], 1)]); Ts.append(q); n += 2 * k
    P, N, T = np.concatenate(Ps), np.concatenate(Ns), np.concatenate(Ts); g = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); f = (g * N[T].mean(1)).sum(1) < 0; T[f] = T[f][:, ::-1]; return P, N, T[L(g, axis=1) > 1e-12]
def hub(c, R, w, k):
    """The solid pin between two discs. The knit sleeve narrows when the joint bends; this does not."""
    c = np.array(c); a = np.arange(k) / k * 2 * np.pi; O = np.stack([0 * a, np.cos(a), np.sin(a)], 1); X = np.array([1., 0, 0]); q = .7071
    prof = [(1e-5, w, 0, 1), (R - .003, w, 0, 1), (R - .003, w, q, q), (R, w - .003, q, q), (R, w - .003, 1, 0)]; prof += [(r, -x, u, -v) for r, x, u, v in prof[::-1]]
    P = np.concatenate([c + O * r + X * x for r, x, _, _ in prof]); N = np.concatenate([O * u + X * v for _, _, u, v in prof]); I = np.arange(len(P)).reshape(-1, k); m = [i for i in range(len(prof) - 1) if prof[i][:2] != prof[i + 1][:2]]
    q = np.stack([I[m], I[[i + 1 for i in m]], np.roll(I[[i + 1 for i in m]], -1, 1), np.roll(I[m], -1, 1)], -1).reshape(-1, 4); T = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
    f = (np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]) * N[T].mean(1)).sum(1) < 0; T[f] = T[f][:, ::-1]; return P, N, T
def band(c, d, R, half, k, e=.0014):
    """A plain metal ring with softened edges, round the axis d."""
    d = unit(d); X = unit(np.cross(d, [.3, 0, 1.])); Y = np.cross(d, X); a = np.arange(k) / k * 2 * np.pi; O = np.cos(a)[:, None] * X + np.sin(a)[:, None] * Y; g = np.linspace(0, np.pi / 2, 4)
    prof = [(R - .008, half, 0, 1)] + [(R - e + e * np.sin(x), half - e + e * np.cos(x), np.sin(x), np.cos(x)) for x in g]; prof += [(r, -h, u, -v) for r, h, u, v in prof[::-1]]
    P = np.concatenate([c + O * r + d * h for r, h, _, _ in prof]); N = np.concatenate([O * u + d * v for _, _, u, v in prof]); I = np.arange(len(P)).reshape(-1, k); q = np.stack([I[:-1], I[1:], np.roll(I[1:], -1, 1), np.roll(I[:-1], -1, 1)], -1).reshape(-1, 4); T = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
    f = (np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]) * N[T].mean(1)).sum(1) < 0; T[f] = T[f][:, ::-1]; return P, N, T
def outline(n):
    """The edge of the footprint, and the way out from it."""
    a = np.arange(1440) / 1440 * 2 * np.pi; c = np.stack([np.cos(a), np.sin(a)], 1); lo, hi = np.zeros(1440), np.full(1440, .2)
    for _ in range(26): m = (lo + hi) / 2; ins = footprint(.10 + c[:, 0] * m, c[:, 1] * m) < 0; lo, hi = np.where(ins, m, lo), np.where(ins, hi, m)
    F = np.stack([.10 + c[:, 0] * lo, c[:, 1] * lo], 1); Q = np.concatenate([F, F[:1]]); t = np.r_[0, np.cumsum(L(np.diff(Q, axis=0), axis=1))]; e = np.arange(n) / n * t[-1]; F = np.stack([np.interp(e, t, Q[:, k]) for k in (0, 1)], 1)
    d = np.roll(F, -1, 0) - np.roll(F, 1, 0); O = np.stack([d[:, 1], -d[:, 0]], 1); O /= L(O, axis=1, keepdims=True); O *= np.sign((O * (F - [.10, 0])).sum(1, keepdims=True)); return F, O
def swept(prof, n, inner=()):
    """A profile (out, height, normal out, normal up) swept round the shoe. `inner` closes the underside with smaller and smaller rings."""
    F, O = outline(n); C = np.array([.10, 0]); W3 = lambda f, y: H * [1, 0, 1] + U * f[:, :1] + V * f[:, 1:] + np.stack([0 * y, y, 0 * y], 1); P, N = [], []
    for o, y, u, v in prof: f = F + O * o; P.append(W3(f, spring(f[:, 0]) + y)); N.append((U * O[:, :1] + V * O[:, 1:]) * u + np.array([0, v, 0]))
    for s in inner: g = C + (f - C) * s; P.append(W3(g, spring(g[:, 0]) + prof[-1][1])); N.append(np.tile([0., -1, 0], (n, 1)))
    P, N = np.concatenate(P), np.concatenate(N); I = np.arange(len(P)).reshape(-1, n); q = np.stack([I[:-1], I[1:], np.roll(I[1:], -1, 1), np.roll(I[:-1], -1, 1)], -1).reshape(-1, 4); return facing(P, N, np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]]))
def round_(o, y, r, a, b, k): return [(o - r + r * np.cos(x), y + r * np.sin(x), np.cos(x), np.sin(x)) for x in np.linspace(a, b, k)]
def welt(n):
    """The coloured line round the shoe."""
    top = [(-.005, .0032, 0, 1)] + round_(.0005, .0018, .0014, np.pi / 2, 0, 4); return swept([(o, .0175 + y, u, v) for o, y, u, v in top + [(o, -y, u, -v) for o, y, u, v in top[::-1]]], n)
def outsole(n):
    """The sole: a round edge, one groove round the side, flat underneath."""
    s = .707; return swept([(-.006, .0142, 0, 1)] + round_(.0015, .0122, .0020, np.pi / 2, 0, 3) + [(.0015, .0094, 1, 0), (.0015, .0094, s, -s), (.0001, .0086, s, -s), (.0001, .0078, s, s), (.0015, .0070, s, s), (.0015, .0070, 1, 0)] + round_(.0015, .0035, .0035, 0, -np.pi / 2, 4), n, (.75, .45, .15, .001))
def wrap(prof, k):
    """Rings round the trunk's own outline. Each row: how far out, how high, and which way it faces."""
    a = np.arange(k) / k * 2 * np.pi; rows, nor = [], []
    for off, y, u, v in prof:
        t = np.array([(y - .96) / .48]); rx, rz, cz = [curve(t, [q[0] for q in TRUNK], [q[m] if len(q) > m else 0 for q in TRUNK])[0] for m in (1, 2, 4)]; rx, rz = rx + off, rz + off; r = 1 / ((abs(np.sin(a)) / rx)**2.5 + (abs(np.cos(a)) / rz)**2.5)**(1 / 2.5)
        P = np.stack([r * np.sin(a), y * np.ones(k), r * np.cos(a) + .004 + cz], 1); d = np.roll(P, -1, 0) - np.roll(P, 1, 0); out = np.stack([-d[:, 2], 0 * a, d[:, 0]], 1); out /= L(out, axis=1, keepdims=True); out *= np.sign((out * (P - [0, y, .004])).sum(1, keepdims=True)); rows.append(P); nor.append(out * u + np.array([0, v, 0]))
    P, N = np.concatenate(rows), np.concatenate(nor); I = np.arange(len(P)).reshape(len(prof), k); q = np.stack([I[:-1], I[1:], np.roll(I[1:], -1, 1), np.roll(I[:-1], -1, 1)], -1).reshape(-1, 4); T = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
    f = (np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]) * N[T].mean(1)).sum(1) < 0; T[f] = T[f][:, ::-1]; return P, N, T
def rim(o, lo, hi, r, deep, crown=0.):
    """A band from lo to hi with round edges, and a slight crown between them."""
    g = np.linspace(0, np.pi / 2, 4); up = [(o - r + r * np.sin(x), hi - r + r * np.cos(x), np.sin(x), np.cos(x)) for x in g]; dn = [(o - r + r * np.cos(x), lo + r - r * np.sin(x), np.cos(x), -np.sin(x)) for x in g]
    return [(deep, hi, 0, 1)] + up + ([((o + crown), (lo + hi) / 2, 1, 0)] if crown else []) + dn + [(deep, lo, 0, -1)]
def hoop(k): return wrap(rim(.0022, .9865, 1.0015, .0025, -.009), k)      # the ring round the waist
def segments(k):
    return together([wrap(rim(-.0062, lo + .0007, hi - .0007, .0026, -.012, .0014), k) for lo, hi in zip(SEGMENTS, SEGMENTS[1:])])
# ---- small things laid on the finished shapes
def skin(f, o, d, far=.16):
    """Where a straight line from inside a shape comes out of it."""
    o, d = np.broadcast_arrays(np.atleast_2d(o).astype(float), np.atleast_2d(d).astype(float)); lo, hi = np.zeros(len(o)), np.full(len(o), far)
    for _ in range(24): m = (lo + hi) / 2; ins = f(o + d * m[:, None]) < 0; lo, hi = np.where(ins, m, lo), np.where(ins, hi, m)
    return o + d * lo[:, None]
def facing(P, N, T): f = (np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]) * N[T].mean(1)).sum(1) < 0; T[f] = T[f][:, ::-1]; return P, N, T
def together(parts):
    out, n = [], 0
    for P, N, T in parts: out.append((P, N, T + n)); n += len(P)
    return tuple(np.concatenate(x) for x in zip(*out))
def cord(C, r, k):
    """A round line from one end to the other. Both ends lie inside something."""
    d = np.gradient(C, axis=0); d /= L(d, axis=1, keepdims=True); O = np.cross(d, unit([.31, .2, .93])); O /= L(O, axis=1, keepdims=True); Q = np.cross(d, O); a = np.arange(k) / k * 2 * np.pi
    N = O[:, None] * np.cos(a)[None, :, None] + Q[:, None] * np.sin(a)[None, :, None]; P = C[:, None] + N * r; I = np.arange(len(C) * k).reshape(-1, k); q = np.stack([I[:-1], I[1:], np.roll(I[1:], -1, 1), np.roll(I[:-1], -1, 1)], -1).reshape(-1, 4)
    return facing(P.reshape(-1, 3), N.reshape(-1, 3), np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]]))
def screw(f, at, R, k):
    """A flat screw with a socket, set in the surface of f."""
    at = at.reshape(1, 3); n = slope(f, at)[0]; n = n / L(n); X = unit(np.cross(n, [.3, .9, .2])); Y = np.cross(n, X); a = np.arange(k) / k * 2 * np.pi; O = np.cos(a)[:, None] * X + np.sin(a)[:, None] * Y
    prof = [(1, -.0025), (1, .0002), (.84, .0007), (.46, .0007), (.42, -.0009), (1e-4, -.0009)]; Ps, Ns, Ts, m = [], [], [], 0
    for (r0, s0), (r1, s1) in zip(prof, prof[1:]):
        t = np.array([s1 - s0, (r0 - r1) * R]); t = t / L(t); t = -t if t[1] < 0 else t; i = np.arange(k); j = (i + 1) % k
        for r, x in ((r0, s0), (r1, s1)): Ps.append(at + O * r * R + n * x); Ns.append(O * t[0] + n * t[1])
        Ts += [np.stack([m + i, m + k + i, m + k + j], 1), np.stack([m + i, m + k + j, m + j], 1)]; m += 2 * k
    return facing(np.concatenate(Ps), np.concatenate(Ns), np.concatenate(Ts))
def limb(a, b, t, x=0., z=0.):
    """Points beside the middle line of a limb, and the way out to its outer side."""
    X, d, Z = frame(a, b); t = np.atleast_1d(t); return a + (b - a) * t[:, None] + X * x + Z * z, X
def side(a, b, t, z): return limb(a, b, t, 0, z)
def seam(f, o, d, k): C = skin(f, o, d); G = slope(f, C); G /= L(G, axis=1, keepdims=True); return cord(C - G * .0001, .0010, 6 if k > 40 else 3)
tuck = np.r_[1., .6, .2, np.zeros(12), .2, .6, 1.][:, None] * .009      # the ends dive under the shells
def knees(k):      # two cords behind the knee, pulled when it bends
    out = []
    for x in (-.017, .017): o = np.concatenate([limb(T0, T1, np.linspace(.76, .97, 9), x)[0], limb(S0, S1, np.linspace(.03, .27, 9), x)[0]]); out.append(cord(skin(kneeball, o, [0, 0, -1.]) + np.array([0, 0, 1.]) * (tuck - .0010), .0034, 10 if k > 40 else 5))
    return together(out)
def elbows(k):      # and two inside the elbow
    out = []
    for x in (-.012, .012): o = np.concatenate([limb(A0, A1, np.linspace(.74, .97, 9), x)[0], limb(F0, F1, np.linspace(.03, .30, 9), x)[0]]); out.append(cord(skin(elbowball, o, [0, 0, 1.]) - np.array([0, 0, 1.]) * (tuck - .0010 - .0022 * np.sin(np.linspace(0, np.pi, 18))[:, None]**2), .0026, 10 if k > 40 else 5))
    return together(out)
def lays(k, f, *spots): return together([screw(f, skin(f, o, d)[0], R, 18 if k > 40 else 7) for o, d, R in spots])
def on(a, b, t, z): o, X = limb(a, b, t, 0, z); return o[0], X
def plates(k):
    """A small metal plate on the back of each finger bone."""
    out = []; nu, nv = (9, 11) if k > 40 else (5, 5)
    for f, sd, lens, r, bend, spread in [*FINGERS, (.034, .034, (.036, .030, .024), .0108, (.18, .06, .04), .75)]:
        a = hand_at(f, sd, 0); ang = 0
        for i, l in enumerate(lens):
            ang += bend[i]; d = unit(FD * np.cos(ang) + PALM * np.sin(ang) + TH * spread); b = a + d * l
            if i < 2:
                back = FD * np.sin(ang) - PALM * np.cos(ang); back = unit(back - (back @ d) * d); S = np.cross(d, back); u, v = np.meshgrid(np.linspace(-1, 1, nu), np.linspace(-1, 1, nv), indexing='ij')
                def P(u, v): t = .5 + u * .345; h = .0022 * (1 - abs(u)**7) * (1 - abs(v)**7) - .0007; w = v * .95; rr = r * (1 - .07 * (i + t)) + h; return a + d * (l * t)[..., None] + (back * np.cos(w)[..., None] + S * np.sin(w)[..., None]) * rr[..., None]
                e = 1e-3; q = P(u, v); n = np.cross(P(u + e, v) - P(u - e, v), P(u, v + e) - P(u, v - e)); n /= L(n, axis=-1, keepdims=True); mid = a + d * (l * .5); n *= np.sign(((q - mid) * n).sum(-1, keepdims=True).mean())
                I = np.arange(nu * nv).reshape(nu, nv); g = np.stack([I[:-1, :-1], I[1:, :-1], I[1:, 1:], I[:-1, 1:]], -1).reshape(-1, 4); out.append(facing(q.reshape(-1, 3), n.reshape(-1, 3), np.concatenate([g[:, [0, 1, 2]], g[:, [0, 2, 3]]])))
            a = b
    return together(out)
LINE = lambda k, n: np.linspace(0, 1, n if k > 40 else n // 3)
def apart(fs, lo, hi, h, small):
    """Shapes that stand closer than the grid, each on a grid of its own."""
    return together([refine(f, *nets(f, lo, hi, h)[::2], h, small, 1) for f in fs])
MADE = {'fingers': lambda k: apart([lambda q, f=f: digit(q, *f) for f in FINGERS], (.30, .62, .06), (.52, .86, .28), .0049 if k > 40 else .0084, .0034 if k > 40 else .006), 'elbowpin': lambda k: turned(A1, .0385, .0215, k=k), 'kneepin': lambda k: turned(S0, .0485, .0275, k=k), 'kneehub': lambda k: hub(S0, .0286, .0453, k), 'elbowhub': lambda k: hub(A1, .0226, .0353, k), 'hippin': lambda k: turned(T0, HIPW, .0215, (1,), k), 'belt': lambda k: hoop(k * 2), 'belly': lambda k: segments(k * 4 // 3), 'line': lambda k: welt(k * 2), 'sole': lambda k: outsole(120 if k > 40 else 48),
        'wrist': lambda k: band(F0 + (F1 - F0) * .925, F1 - F0, .0262, .0050, k),
        'kneecord': knees, 'elbowcord': elbows, 'fingerplate': plates,
        'chestseam': lambda k: seam(chest, np.stack([0 * (y := 1.108 + .170 * LINE(k, 24)), y, 0 * y - .012], 1), [1., 0, 0], k),
        'thighseam': lambda k: seam(thigh, *side(T0, T1, .115 + .755 * LINE(k, 36), -.006), k), 'shinseam': lambda k: seam(shin, *side(S0, S1, .16 + .725 * LINE(k, 36), -.006), k), 'foreseam': lambda k: seam(forearm, *side(F0, F1, .175 + .70 * LINE(k, 27), -.004), k),
        'chestscrew': lambda k: lays(k, chest, *[([x, y, -.012], [0, 0, z], .0043) for x, y, z in ((.082, 1.135, 1.), (.092, 1.372, 1.), (.082, 1.135, -1.), (.098, 1.372, -1.))]), 'hipscrew': lambda k: lays(k, hip, ([.030, .966, 0], [0, 0, -1.], .0043), ([.112, .872, -.070], [.3, 0, -1.], .0043)),
        'thighscrew': lambda k: lays(k, thigh, *[(*on(T0, T1, t, .012), .0043) for t in (.17, .80)]), 'shinscrew': lambda k: lays(k, shin, *[(*on(S0, S1, t, .011), .0040) for t in (.22, .84)]), 'forescrew': lambda k: lays(k, forearm, *[(*on(F0, F1, t, .010), .0036) for t in (.26, .82)]),
        'handscrew': lambda k: lays(k, handplate, *[(hand_at(f, sd, .010), -PALM, .0028) for f, sd in ((.024, .0), (.078, .021), (.078, -.021))]),
        **{'visorline.' + v: lambda k, v=v: tube(visorline(180 if k > 40 else 72, v), .0018, 8 if k > 40 else 5) for v in FACES}}

def one(n):
    def f(P): return {n: np.ones(len(P))}
    f.bone = n; return f
along = lambda P, a, b: ((P - a) @ (b - a)) / ((b - a) @ (b - a))
def w_belly(P): u = ss(.985, 1.135, P[:, 1]); return {'pelvis': 1 - u, 'spine': u}
def w_neck(P): a, b = ss(1.40, 1.45, P[:, 1]), ss(1.505, 1.55, P[:, 1]); return {'spine': 1 - a, 'neck': a * (1 - b), 'head': a * b}
def bend(up, low, c, d, r): return lambda P: (lambda u: {up: 1 - u, low: u})(ss(-r, r, (P - c) @ unit(d)))
def w_ankle(P): u = ss(.95, 1.03, along(P, S0, S1)); return {'shin.L': 1 - u, 'foot.L': u}
hand = one('hand.L'); foot = one('foot.L'); kn = bend('thigh.L', 'shin.L', S0, S1 - T0, .035); el = bend('upperArm.L', 'foreArm.L', A1, F1 - A0, .028)
# name, look, shape, corners of its box, grid, bone, both sides
PARTS = [
    ('chest', 'shell', chest, (-.20, 1.08, -.14), (.20, 1.47, .14), 1.1, one('spine'), 0), ('core', 'black', core, (-.17, 1.09, -.13), (.17, 1.38, .13), 1.5, one('spine'), 0), ('yoke', 'black', yoke, (-.19, 1.31, -.13), (.19, 1.52, .13), 1., one('spine'), 0),
    ('belly', 'black', belly, (-.14, .97, -.11), (.14, 1.14, .12), 1.1, w_belly, 0), ('hip', 'shell', hip, (-.01, .84, -.13), (.21, 1.00, .13), .62, one('pelvis'), 1), ('plate', 'shell', plate, (-.03, .81, 0), (.03, 1.00, .11), .5, one('pelvis'), 0), ('pelvis', 'black', pelvis, (-.15, .80, -.13), (.15, 1.02, .12), 1.1, one('pelvis'), 0), ('belt', 'shell', belt, (-.15, .97, -.12), (.15, 1.02, .13), .75, one('pelvis'), 0),
    *[(k + '.' + v, look, lambda p, f=f, m=m: f(p, m[0]), lo, hi, g, one('head'), 0) for v, m in FACES.items() for k, look, f, lo, hi, g in (('helmet', 'black', helmet, (-.10, 1.46, -.09), (.10, 1.75, .15), .85), ('visor', 'glass', visor, (-.10, 1.47, -.03), (.10, 1.72, .15), .8), ('visorline', 'light', lambda p, _: head(p) + 1, (-.1, 1.4, -.1), (.1, 1.8, .2), 1.))], ('neck', 'joint', neck, (-.06, 1.34, -.07), (.06, 1.61, .08), 1.1, w_neck, 0), ('ear', 'metal', ear, (.05, 1.55, -.02), (.10, 1.61, .04), .5, one('head'), 1),
    ('cap', 'shell', cap, (.09, 1.22, -.09), (.31, 1.45, .08), 1., one('upperArm.L'), 1), ('biceps', 'shell', biceps, (.16, 1.09, -.08), (.35, 1.29, .08), 1., one('upperArm.L'), 1), ('ball', 'joint', ball, (.11, 1.29, -.07), (.23, 1.40, .06), 1.3, one('spine'), 1), ('armcore', 'black', armcore, (.10, 1.05, -.08), (.35, 1.40, .08), 1.5, one('upperArm.L'), 1),
    ('elbow', 'joint', elbow, (.19, 1.00, -.07), (.37, 1.20, .09), 1., el, 1), ('elbowhub', 'black', lambda q: hinge(q, A1, .0226, .0353), (.24, 1.05, -.04), (.35, 1.13, .04), .6, one('foreArm.L'), 1), ('elbowpin', 'metal', lambda q: hinge(q, A1, .0215, .0385), (.24, 1.05, -.04), (.35, 1.13, .04), .6, one('foreArm.L'), 1),
    ('forearm', 'shell', forearm, (.24, .87, -.06), (.44, 1.12, .12), .9, one('foreArm.L'), 1), ('forecore', 'black', forecore, (.24, .85, -.06), (.44, 1.12, .12), 1.4, one('foreArm.L'), 1), ('wrist', 'metal', wrist, (.32, .86, .02), (.42, .94, .10), .55, one('foreArm.L'), 1),
    ('palm', 'black', palm, (.30, .73, .02), (.50, .94, .24), .95, hand, 1), ('fingers', 'black', fingers, (.30, .62, .06), (.52, .86, .28), .55, hand, 1), ('thumb', 'black', thumb, (.28, .74, .06), (.44, .90, .24), .6, hand, 1), ('handplate', 'shell', handplate, (.32, .76, .04), (.50, .92, .22), .6, hand, 1),
    ('thigh', 'shell', thigh, (-.03, .47, -.12), (.25, 1.01, .14), 1.1, one('thigh.L'), 1), ('thighcore', 'black', thighcore, (-.01, .43, -.12), (.25, .98, .13), 1.6, one('thigh.L'), 1), ('hippin', 'metal', lambda q: both(hinge(q, T0, .0215, HIPW), T0[0] - q[:, 0], .001), (.10, .85, -.04), (.20, .94, .05), .7, one('pelvis'), 1), ('knee', 'joint', knee, (.05, .31, -.10), (.23, .60, .08), 1.1, kn, 1), ('kneehub', 'black', lambda q: hinge(q, S0, .0286, .0453), (.07, .40, -.06), (.21, .50, .04), .7, one('shin.L'), 1), ('kneepin', 'metal', lambda q: hinge(q, S0, .0275, .0485), (.07, .40, -.06), (.21, .50, .04), .7, one('shin.L'), 1), ('kneecap', 'shell', kneecap, (.09, .37, .0), (.19, .52, .07), .8, one('shin.L'), 1),
    ('shin', 'shell', shin, (.07, .08, -.13), (.25, .46, .07), 1., one('shin.L'), 1), ('shincore', 'black', shincore, (.07, .05, -.12), (.25, .47, .06), 1.5, one('shin.L'), 1), ('ankle', 'joint', ankle, (.12, .02, -.11), (.22, .16, .01), 1., w_ankle, 1),
    ('boot', 'black', boot, (.06, .01, -.16), (.32, .14, .18), 1.0, foot, 1), ('instep', 'shell', instep, (.08, .02, -.10), (.30, .14, .12), .48, foot, 1), ('line', 'accent', line, (.06, .008, -.16), (.32, .042, .18), .5, foot, 1), ('sole', 'joint', sole, (.06, -.008, -.16), (.32, .04, .18), 1.0, foot, 1),
]
free = lambda q: np.ones(len(q))      # too small to throw a shadow on the rest
PARTS += [(n, look, free, (-1, -1, -1), (1, 2, 1), 1., w, 1) for n, look, w in (('kneecord', 'metal', kn), ('elbowcord', 'metal', el), ('fingerplate', 'shell', hand), ('chestseam', 'black', one('spine')), ('thighseam', 'black', one('thigh.L')), ('shinseam', 'black', one('shin.L')), ('foreseam', 'black', one('foreArm.L')),
    ('chestscrew', 'metal', one('spine')), ('hipscrew', 'metal', one('pelvis')), ('thighscrew', 'metal', one('thigh.L')), ('shinscrew', 'metal', one('shin.L')), ('forescrew', 'metal', one('foreArm.L')), ('handscrew', 'metal', hand))]
LOOKS = ['shell', 'black', 'joint', 'glass', 'light', 'accent', 'metal']
BY = {p[0]: p for p in PARTS}
def only(name): return name.split('.')[1] if '.' in name else 'slip' if name in ('boot', 'instep', 'line', 'sole') else ''      # the choice a part belongs to
def near(name): return [p for p in PARTS if only(p[0]) in ('', only(name) or 'oval', '' if only(name) else 'slip')]
CLOSE = ('chest', 'cap', 'helmet', 'yoke', 'visor')      # the parts a player sees up close, so their rims are fine in the light file too
def build(job):
    name, h = job
    _, look, f, lo, hi, k, bone, mir = BY[name]; k = k * .62 if h > .009 and name in ('handplate', 'plate') else k      # thin plates need the finer grid on the copies too
    P, N, T = MADE[name](60 if h < .009 else 20) if name in MADE else refine(f, *nets(f, lo, hi, h * k)[::2], h * k, {'hip': .0025, 'thigh': .0033, 'chest': .0040, 'elbow': .0024, 'knee': .0026}.get(name, .0033) if h < .009 else {'chest': .0045}.get(name, .0070) if name.split('.')[0] in CLOSE else .0060, (3 if look == 'shell' or name.split('.')[0] in ('helmet', 'thighcore', 'elbow', 'knee', 'yoke', 'elbowpin', 'kneepin') else 1) if h < .009 else 3 if name.split('.')[0] in CLOSE else 1); W = bone(P); f_ok = abs(f(P)).max()
    box = np.array([lo, hi]); edge = min((P.min(0) - box[0]).min(), (box[1] - P.max(0)).min())
    if name not in MADE and (f_ok > 2e-3 or edge < h * k * .5): print('CHECK', name, 'off surface', round(float(f_ok), 5), 'box margin', round(float(edge), 4))
    vol = np.einsum('ij,ij->i', P[T[:, 0]], np.cross(P[T[:, 1]], P[T[:, 2]])).sum()
    if vol < 0 and name not in MADE: T = T[:, ::-1]
    w = np.zeros((len(P), len(NAMES)))
    for n, v in W.items(): w[:, NAMES.index(n)] = v
    # What lies inside another part of the same bone can never be seen.
    deep = np.zeros(len(P), bool)
    for p in PARTS:
        if only(p[0]) not in ('', only(name)): continue
        k = getattr(p[6], 'bone', None)
        if k and name != 'pelvis' and p[0] != name and p[1] not in ('glass', 'light'):
            on = w[:, NAMES.index(k)] > .995
            if on.any(): deep[on] |= p[2](sym(P[on]) if p[7] else P[on]) < -.0015
    if name.startswith('visor.'): deep |= head(P) < -.006      # behind the glass
    if name == 'hip': deep |= (abs(socket(P, .0035)) < .001) & (reach(P) < -.014) & (((P - HC) * N).sum(1) < 0)      # the inside of the shell, behind the round top of the thigh
    T = T[~deep[T].all(1)]; keep, T = np.unique(T, return_inverse=True); T = T.reshape(-1, 3); P, N, w = P[keep], N[keep], w[keep]
    if mir:
        n = len(P); m = w[:, [NAMES.index(x[:-1] + ('R' if x[-1] == 'L' else 'L')) if x[-2:] in ('.L', '.R') else i for i, x in enumerate(NAMES)]]
        P, N, T, w = np.concatenate([P, P * [-1, 1, 1]]), np.concatenate([N, N * [-1, 1, 1]]), np.concatenate([T, T[:, ::-1] + n]), np.concatenate([w, m])
    # Dark in the gaps: how close the other parts stand, read straight from their formulas.
    occ = np.zeros(len(P)); tot = 0
    for t, wt in ((.004, 1.), (.010, 1.), (.024, .8), (.05, .5)):
        q = P + N * t; s = sym(q); d = np.min([(p[2](s if p[7] else q)) for p in near(name)], 0); occ += wt * np.clip(1 - d / t, 0, 1); tot += wt
    return name, look, P, N, T, w, np.clip(1 - occ / tot, 0, 1)
def write(file, h, pool):
    names = [p[0] for p in PARTS]; done = list(pool.map(build, [(n, h) for n in names])); done.sort(key=lambda r: LOOKS.index(r[1]))
    box = max(abs(r[2]).max() for r in done) * 1.0001; blob = b''; parts = []
    def add(a):
        nonlocal blob
        blob += b'\0' * (-len(blob) % 4); at = len(blob); blob += a.tobytes(); return at
    for look, tag in [(k, t) for k in LOOKS for t in ('', 'slip', *FACES)]:
        rs = [r for r in done if r[1] == look and only(r[0]) == tag]; n = 0; tri = []
        if not rs: continue
        for r in rs: tri.append(r[4] + n); n += len(r[2])
        P, N, w, ao = (np.concatenate([r[k] for r in rs]) for k in (2, 3, 5, 6)); T = np.concatenate(tri); o = np.argsort(-w, 1)[:, :4]; w4 = np.take_along_axis(w, o, 1); w4 /= w4.sum(1, keepdims=True); o[w4 < 1e-3] = 0; wb = (w4 * 255).round().astype(int); wb[:, 0] += 255 - wb.sum(1)
        parts.append(dict(look=look, only=tag, vertices=len(P), triangles=len(T), pos=add(np.concatenate([P / box * 32767, ao[:, None] * 32767], 1).round().astype('<i2')), nor=add(np.concatenate([N * 32767, 0 * ao[:, None]], 1).round().astype('<i2')), idx=add(o.astype(np.uint8)), wgt=add(wb.astype(np.uint8)), tri=add(T.reshape(-1).astype('<u4'))))
    (OUT / f'{file}.bin').write_bytes(blob); (OUT / f'{file}.json').write_text(json.dumps(dict(box=box, bones=NAMES, parts=parts))); print(file, sum(p['triangles'] for p in parts if p['only'] in ('', 'slip', 'oval')), 'triangles on screen,', sum(p['triangles'] for p in parts), 'in the file,', len(blob) // 1024, 'KB', {r[0]: len(r[4]) for r in done})
if __name__ == '__main__':
    with ProcessPoolExecutor(3) as pool:
        write('figure', .0080, pool); write('figure-far', .0143, pool)
