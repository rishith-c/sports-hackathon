"""Builds the basketball shoes and crew socks: designed cross-sections along the foot, drawn textures, baked contact shadow.

blender -b --factory-startup --disable-autoexec -P shoes.py -- <athlete.blend> <work folder> <assets folder>
"""
import bpy, bmesh, math, os, sys
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

SRC, WORK, OUT = sys.argv[sys.argv.index('--') + 1:][:3]
rng = np.random.default_rng(3)
NS = 92        # columns around the shoe
SIZE = 2048    # both texture sheets

# Shoe space: u runs from the heel to the toe, v to the player's outer side, z up. Metres, left foot, rest pose.
HEEL, TOE = np.array([.160, .098]), np.array([.222, -.118])
D = (TOE - HEEL) / np.linalg.norm(TOE - HEEL); N2 = np.array([-D[1], D[0]])
world = lambda p: np.concatenate([HEEL + p[..., :1] * D + p[..., 1:2] * N2, p[..., 2:]], -1)
unit = lambda a: a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-9)
step = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((np.asarray(x, float) - a) / (b - a), 0, 1))


def spline(x, y, loop=None):
    """Smooth curve through points. With loop, x repeats after that length."""
    x, y = np.asarray(x, float), np.asarray(y, float); y = y.reshape(len(x), -1); n = len(x)
    if loop: x = np.r_[x, x[0] + loop]; y = np.r_[y, y[:1]]
    h = np.diff(x); s = np.diff(y, axis=0) / h[:, None]; m = np.zeros_like(y)
    # Slopes that never overshoot, so a drawn line stays between its points.
    for i in range(len(x)):
        if loop: a, b, ha, hb = s[i - 1 if 0 < i < n else n - 1], s[i % n], h[i - 1 if 0 < i < n else n - 1], h[i % n]
        elif i in (0, len(x) - 1): m[i] = s[0 if i == 0 else -1]; continue
        else: a, b, ha, hb = s[i - 1], s[i], h[i - 1], h[i]
        m[i] = (a * hb + b * ha) / (ha + hb); k = 3 * np.minimum(abs(a), abs(b)); m[i] = np.where(a * b < 0, m[i] * .35, np.clip(m[i], -k, k))

    def at(q):
        q = np.asarray(q, float); q = (q - x[0]) % loop + x[0] if loop else np.clip(q, x[0], x[-1])
        i = np.clip(np.searchsorted(x, q, 'right') - 1, 0, len(h) - 1); w = ((q - x[i]) / h[i])[..., None]; H = h[i][..., None]
        r = (1 + 2 * w) * (1 - w) ** 2 * y[i] + w * (1 - w) ** 2 * H * m[i] + w * w * (3 - 2 * w) * y[i + 1] + w * w * (w - 1) * H * m[i + 1]
        return r[..., 0] if r.shape[-1] == 1 else r
    return at


# --- Outline ------------------------------------------------------------------------------------------------------
OUTLINE = np.array([(-.012, .012), (-.0065, .030), (.014, .0425), (.05, .0475), (.09, .053), (.125, .062), (.16, .070), (.188, .0685), (.213, .058), (.234, .038), (.2455, .012),
                    (.240, -.010), (.222, -.0225), (.19, -.0285), (.16, -.0275), (.125, -.0215), (.09, -.0185), (.05, -.0215), (.014, -.0215), (-.0065, -.007)])
c_ = OUTLINE  # rounded by corner cutting, then measured by length
for _ in range(5): c_ = np.stack([.75 * c_ + .25 * np.roll(c_, -1, 0), .25 * c_ + .75 * np.roll(c_, -1, 0)], 1).reshape(-1, 2)
c_ = np.roll(c_, -np.argmin(c_[:, 0] + 9 * (abs(c_[:, 1] - .012) > .012)), 0); c_ = np.r_[c_, c_[:1]]
len_ = np.r_[0, np.cumsum(np.linalg.norm(np.diff(c_, axis=0), axis=1))]; ROUND = len_[-1]; tip_ = len_[np.argmax(c_[:, 0])]
# s goes 0 (heel) - .5 (toe) on the outer side and .5 - 1 back on the inner side.
s_of = np.where(len_ <= tip_, len_ / tip_ * .5, .5 + (len_ - tip_) / (ROUND - tip_) * .5)
def feather(s): s = np.asarray(s) % 1; return np.stack([np.interp(s, s_of, c_[:, k]) for k in (0, 1)], -1)
def outward(s): t = feather(s + .004) - feather(s - .004); return unit(np.stack([-t[..., 1], t[..., 0]], -1)) * np.sign(1)
if ((feather(np.array([.25])) + outward(np.array([.25])) * .01)[0, 1]) < feather(np.array([.25]))[0, 1]:
    _o = outward; outward = lambda s: -_o(s)
def s_at(u, side):
    """Where the outline passes u on the outer (1) or inner (-1) side."""
    q = np.linspace(0, .5, 800) if side > 0 else np.linspace(1, .5, 800); return np.interp(u, feather(q)[:, 0], q)


ground = spline([-.02, -.012, .012, .03, .165, .195, .222, .247, .26], [.0085, .0055, .0008, 0, 0, .0022, .0072, .0140, .018])
rim = spline([-.02, -.012, .02, .06, .10, .14, .18, .215, .247, .26], [.0500, .0490, .0430, .0350, .0320, .0325, .0325, .0340, .0410, .0425])

# --- Tongue line, throat and collar: the edge of the opening ---------------------------------------------------------
TONGUE = spline(np.linspace(0, 1, 8), [(.178, .0500), (.156, .0590), (.136, .0685), (.118, .0803), (.1045, .0950), (.0948, .1100), (.0895, .1250), (.0880, .1390)])
VC, BOW = .003, .034
def tongue_top(q, v, lift=0.):
    """A point on the outer face of the tongue, v metres from its middle line."""
    q = np.asarray(q, float); t = unit(TONGUE(np.minimum(q + .01, 1)) - TONGUE(np.maximum(q - .01, 0))); n = np.stack([-t[..., 1], t[..., 0]], -1); n = n * np.sign(n[..., 1:] + n[..., :1] * .3)
    down = BOW - np.sqrt(np.maximum(BOW ** 2 - np.minimum(abs(v), .03) ** 2, 0)); p = TONGUE(q) + n * (lift - down)[..., None] if np.ndim(lift - down) else TONGUE(q) + n * (lift - down)
    return np.stack([p[..., 0], np.broadcast_to(VC + v, p[..., 0].shape), p[..., 1]], -1), np.stack([n[..., 0], n[..., 0] * 0, n[..., 1]], -1)


keys, open_, face = [], [], []
def key(s, p, t): keys.append(s % 1); open_.append(p); face.append(t)
key(0, (-.0110, .009, .1130), (-.20, 0, 1))
for side in (1, -1):
    v = lambda a: VC + side * a
    key(s_at(.004, side), (.0035, v(.0275), .1070), (0, side * .05, 1))
    key(s_at(.030, side), (.026, v(.0420), .0920), (0, -side * .02, 1))
    key(s_at(.050, side), (.048, v(.0445), .0850), (.05, -side * .10, 1))
    key(s_at(.070, side), (.070, v(.0405), .0895), (.05, -side * .28, 1))
    for uf, q, half in ((.088, .640, .0285), (.108, .49, .0245), (.130, .345, .0220), (.155, .215, .0195), (.185, .095, .0160)):
        p, n = tongue_top(q, side * half, .0012); a = math.asin(half / BOW); key(s_at(uf, side), p, np.array([0, -side * math.cos(a), 0]) + n * math.sin(a))
key(.5, tongue_top(.045, 0., .0012)[0], (-.985, 0, .17))
o_ = np.argsort(keys); keys = np.array(keys)[o_]; OPEN = spline(keys, np.array(open_)[o_], 1); FACE = spline(keys, np.array(face)[o_], 1)
collar = lambda s: step(.086, .066, feather(s)[..., 0])  # 1 round the ankle, 0 along the laces


def upper(s, t):
    """The outside of the upper: t 0 is under the midsole's edge, t 1 the edge of the opening."""
    s, t = np.broadcast_arrays(np.asarray(s, float), np.asarray(t, float)); f, o = feather(s), outward(s); u = f[..., 0]
    a = np.concatenate([f, (rim(u) - .007)[..., None]], -1); b = OPEN(s); far = np.linalg.norm(b - a, axis=-1)[..., None]
    toe = step(.15, .235, u)[..., None]; back = step(.03, -.008, u)[..., None]
    p1 = a + np.concatenate([o * (.0022 + .0030 * back + .0008 * toe), np.ones_like(o[..., :1])], -1) * np.concatenate([np.ones_like(o), far * (.40 - .09 * toe)], -1)
    p2 = b - unit(FACE(s)) * far * (.36 + .16 * toe); t = t[..., None]
    p = (1 - t) ** 3 * a + 3 * t * (1 - t) ** 2 * p1 + 3 * t * t * (1 - t) * p2 + t ** 3 * b
    pad = collar(s) * np.exp(-((t[..., 0] - .87) / .10) ** 2) * .0022 - collar(s) * np.exp(-((t[..., 0] - .64) / .07) ** 2) * .0006  # padded collar, with a dip under it
    return p + np.concatenate([o * pad[..., None], pad[..., None] * 0], -1)


def normal_of(f, a, b, e=.004):
    return unit(np.cross(f(a + e, b) - f(a - e, b), f(a, np.minimum(b + e, 1)) - f(a, np.maximum(b - e, 0))))


sign_ = 1 if normal_of(upper, np.array([.2]), np.array([.4]))[0, 1] > 0 else -1
upper_n = lambda s, t: normal_of(upper, s, t) * sign_
T_ = np.linspace(0, 1, 60)
def t_from_top(s, dist):
    """The t that lies dist metres below the edge of the opening."""
    s, dist = np.broadcast_arrays(np.asarray(s, float), np.asarray(dist, float)); out = np.empty(s.shape)
    for i in np.ndindex(s.shape):
        p = upper(np.full(60, s[i]), T_); l = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]; out[i] = np.interp(l[-1] - dist[i], l, T_)
    return out
def t_at_rim(s):
    p = upper(np.repeat(np.asarray(s)[:, None], 60, 1), np.repeat(T_[None], len(s), 0)); r = rim(feather(s)[:, 0]); return np.array([np.interp(r[i], p[i, :26, 2], T_[:26]) for i in range(len(s))])


# --- Midsole ------------------------------------------------------------------------------------------------------
WALL = np.array([(0, .0010), (.05, .0034), (.14, .0050), (.30, .0056), (.44, .0050), (.485, .0040), (.505, .0014), (.535, .0014), (.555, .0036), (.64, .0044), (.80, .0036), (.93, .0026), (1, .0016)])
tread_h = lambda s: .0042 + .0085 * step(.215, .247, feather(s)[..., 0])  # rubber climbs up at the toe
def midsole(s, h):
    s, h = np.broadcast_arrays(np.asarray(s, float), np.asarray(h, float)); f, o = feather(s), outward(s); u, side = f[..., 0], np.where(s < .5, 1, 0)
    split = .15 * np.sin((u - .02) * 30) * step(.0, .03, u) - .05 * step(.15, .22, u)  # the line between the two foams rises and falls
    k = np.interp(h - split * np.sin(np.clip(h, 0, 1) * math.pi), WALL[:, 0], WALL[:, 1])
    low = 1 - step(.1, .85, h)
    k = k + low * (.0062 * side * np.exp(-((u - .160) / .030) ** 2) + .0028 * step(.04, -.005, u) + .0012 * step(.12, .16, u) - .0030 * (1 - side) * np.exp(-((u - .095) / .03) ** 2))
    lo, hi = ground(u) + tread_h(s) - .0008, rim(u); a = f + o * (.0010)
    return np.concatenate([a + o * k[..., None], (lo + (hi - lo) * h)[..., None]], -1)


# --- Mesh under construction --------------------------------------------------------------------------------------
VERTS, FACES, UVS, MATS = [], [], [], []
NAMES = ['upper', 'overlay', 'accent', 'midsole', 'outsole', 'lace', 'lining', 'sock']


def grid(P, uv, mat, loop=False, flip=False):
    """Adds a sheet of points [rows, columns]. uv is [rows, columns, 2], or a function (column, right edge?) for sheets cut in two."""
    r, c = P.shape[:2]; base = sum(len(v) for v in VERTS); VERTS.append(P.reshape(-1, 3)); m = NAMES.index(mat)
    for j in range(c if loop else c - 1):
        k = (j + 1) % c; ua, ub = (uv[:, j], uv[:, j + 1]) if not callable(uv) else uv(j)
        for i in range(r - 1):
            q = [base + i * c + j, base + i * c + k, base + (i + 1) * c + k, base + (i + 1) * c + j]; w = [ua[i], ub[i], ub[i + 1], ua[i + 1]]
            if flip: q, w = q[::-1], w[::-1]
            FACES.append(q); UVS.append(w); MATS.append(m)


# Where each part sits on the two sheets, in pixels: x0, y0, x1, y1.
A = dict(upper0=(4, 4, 2044, 436), upper1=(4, 444, 2044, 876), over0=(4, 884, 2044, 1160), over1=(4, 1168, 2044, 1444), mid0=(4, 1452, 2044, 1640), mid1=(4, 1648, 2044, 1836),
         tongue=(4, 1846, 800, 2044), shank=(812, 1846, 1210, 2044), wing0=(1222, 1846, 1470, 2044), wing1=(1482, 1846, 1730, 2044), tab=(1742, 1846, 2044, 2044))
B = dict(tread=(4, 4, 2044, 860), wall=(4, 868, 2044, 924), sock=(4, 932, 2044, 1560), lining=(4, 1568, 2044, 1720), lace=(4, 1728, 2044, 2044))
def put(box, x, y): x, y = np.broadcast_arrays(np.asarray(x, float), np.asarray(y, float)); return np.stack([box[0] + x * (box[2] - box[0]), box[1] + y * (box[3] - box[1])], -1) / SIZE


def halves(S, V, sheet, name):
    """UV for a ring sheet that is cut at the heel and at the toe."""
    n = len(S)
    def at(j):
        a, b = S[j], S[(j + 1) % n] if j + 1 < n else 1.; k = 0 if a < .5 else 1; box = sheet[f'{name}{k}']
        return put(box, np.full(len(V), (a - .5 * k) * 2), V), put(box, np.full(len(V), (b - .5 * k) * 2), V)
    return at


half = NS // 2; w_ = np.linspace(0, 1, half, endpoint=False); w_ = w_ - .035 * np.sin(w_ * 2 * math.pi) * 0 - .028 * np.sin(4 * math.pi * w_) * -1 * .5  # a few more columns at the heel and the toe
w_ = np.clip(w_, 0, .999); S = np.r_[w_ * .5, .5 + w_ * .5]; f_, o_2 = feather(S), outward(S)
tv = np.array([0, .08, .18, .29, .41, .53, .64, .74, .83, .90, .96, 1.])
U = np.stack([upper(S, np.full(NS, t)) for t in tv]); grid(U, halves(S, tv, A, 'upper'), 'upper', True, True)

# Lining: rolls over the edge, thick round the ankle and thin along the laces, then goes down inside.
top = U[-1]; inw = -unit(np.concatenate([o_2, np.zeros((NS, 1))], -1)); c3 = collar(S)[:, None]
under = -upper_n(S, np.full(NS, .985)); inn = unit(inw * c3 + under * (1 - c3)); along_ = unit(top - U[-2]); th = .0078 * c3 + .0022 * (1 - c3)
ring_ = [top]
for ang in (40, 85, 130, 175): ring_.append(top + inn * th * (1 - math.cos(math.radians(ang))) / 2 + along_ * th * .42 * math.sin(math.radians(ang)))
for deep in (.012, .046):
    t_ = t_from_top(S, deep * (c3[:, 0] + (1 - c3[:, 0]) * .4)); ring_.append(upper(S, t_) - upper_n(S, t_) * (th + .0006))
ring_.append(np.stack([np.clip(f_[:, 0], .022, .19), .012 + 0 * S, np.full(NS, .036)], -1))  # the insole closes it, so nobody looks out through the shoe
LV = np.array([0, .10, .20, .30, .40, .55, .85, 1]); LP = np.stack(ring_); LU = np.stack([put(B['lining'], np.r_[S, 1.], v) for v in LV]); grid(LP, LU, 'lining', True, True)

# Midsole wall, and its lip that closes on the upper.
hv = np.array([0, .06, .16, .32, .45, .485, .505, .535, .555, .75]); M = [midsole(S, np.full(NS, h)) for h in hv]
rt = t_at_rim(S); at_rim = upper(S, rt); out3 = np.concatenate([o_2, np.zeros((NS, 1))], -1)
M += [at_rim + out3 * .0021 + [0, 0, -.0010], at_rim + out3 * .0013, at_rim - out3 * .0025 - [0, 0, .0012]]; hv = np.r_[hv * .95, .965, .98, 1.]
grid(np.stack(M), halves(S, hv, A, 'mid'), 'midsole', True, True)

# Outsole: a thin rubber wall, a rounded edge, and the tread below with a hollow under the arch.
low = midsole(S, np.zeros(NS)); lowk = midsole(S, np.full(NS, .10)); g = ground(f_[:, 0]); R_ = []
xy = lowk[:, :2]
for off, z in ((-.004, low[:, 2] + .0006), (.0007, low[:, 2] + .0009), (.0011, low[:, 2] + .0002), (.0009, g + .0016), (-.0006, g + .0003)): R_.append(np.concatenate([xy + o_2 * off, z[:, None]], -1))
wv = [0, .3, .45, .8, 1.]; grid(np.stack(R_), np.stack([put(B['wall'], np.r_[S, 1.], v) for v in wv]), 'outsole', True)
arch = lambda u: step(.055, .080, u) * step(.140, .112, u)
axis = np.stack([np.clip(f_[:, 0], .022, .205), .013 + .009 * step(.06, .17, f_[:, 0])], -1); edge = R_[-1]; Q = []
for k in (0, .06, .25, .55, 1.):
    p = edge[:, :2] * (1 - k) + axis * k; z = ground(p[:, 0]) + .0003 - .0003 * min(1, k * 20) + .0055 * arch(p[:, 0]) * step(0, .3, k); Q.append(np.concatenate([p, z[:, None]], -1))
Q = np.stack(Q); flat_uv = lambda p: put(B['tread'], (p[..., 0] + .022) / .280, (p[..., 1] + .040) / .1176); QU = flat_uv(Q); grid(Q, np.concatenate([QU, QU[:, :1]], 1), 'outsole', True)


def patch(f, fn, uv, a, b, mat, lift=.0009, sink=.0005, flip=False):
    """A raised panel on a surface. a and b are its own rows and columns from 0 to 1, with a bevel all round."""
    a = np.r_[0, a, 1]; b = np.r_[0, b, 1]; aa, bb = np.meshgrid(a, b); p, n = f(aa, bb), fn(aa, bb); h = np.full(aa.shape, lift); h[[0, -1]] = h[:, [0, -1]] = -sink
    grid(p + n * h[..., None], uv(aa, bb), mat, False, flip)


def panel(s0, s1, t0, t1, mat, cols, rows=(.05, .35, .65, .95), lift=.0009, ea=.012):
    """A panel on the upper between two places round the foot. t0 and t1 are functions of (a, s)."""
    sf = lambda a, b: (s0(b) if callable(s0) else s0) * (1 - a) + (s1(b) if callable(s1) else s1) * a
    def st(a, b): s = sf(a, b); return s, np.clip(t0(a, s) * (1 - b) + t1(a, s) * b, 0, .995)
    def uv(a, b):
        s, t = st(a, b); s2 = s % 1; k = (s2 >= .5) if abs(s1(.5) if callable(s1) else s1) != .5 else np.zeros(s.shape, bool)
        return np.where(k[..., None], put(A['over1'], np.clip(s2 * 2 - 1, 0, 1), t), put(A['over0'], np.clip(s2 * 2, 0, 1), t))
    patch(lambda a, b: upper(*st(a, b)), lambda a, b: upper_n(*st(a, b)), uv, np.r_[ea, np.linspace(0, 1, cols)[1:-1], 1 - ea], np.array(rows), mat, lift, .0005, True)


# Toe cap, in two halves that meet on the middle line, so each half stays on its own strip of the sheet.
def split_panel(s0, s1, cut, t0, t1, mat, cols, rows=(.05, .35, .65, .95), lift=.0009):
    """A panel that crosses the heel or the toe line: one sheet of points, with its UVs cut there."""
    a = np.unique(np.r_[0, .012, np.linspace(0, 1, cols)[1:-1], (cut - s0) / (s1 - s0), .988, 1]); b = np.r_[0, rows, 1]; aa, bb = np.meshgrid(a, b); s = s0 + (s1 - s0) * aa
    t = np.clip(t0(aa, s) * (1 - bb) + t1(aa, s) * bb, 0, .995); h = np.full(aa.shape, lift); h[[0, -1]] = h[:, [0, -1]] = -.0005; P = upper(s, t) + upper_n(s, t) * h[..., None]
    def uv(j):
        m = (s[0, j] + s[0, j + 1]) / 2 % 1; k = int(m >= .5); q = lambda c: put(A[f'over{k}'], np.clip((((s[:, c] - m + .5) % 1) + m - .5 - .5 * k) * 2, 0, 1), t[:, c]); return q(j), q(j + 1)
    grid(P, uv, mat, False, True)


low_t = lambda a, s: .03 + 0 * a
split_panel(s_at(.172, 1), s_at(.178, -1), .5, low_t, lambda a, s: .10 + .32 * np.sin(np.clip(a, 0, 1) * math.pi) ** .55, 'overlay', 26)
split_panel(s_at(.052, -1) - 1, s_at(.060, 1), 0, low_t, lambda a, s: .10 + .47 * np.sin(np.clip(a, 0, 1) * math.pi) ** .8, 'accent', 22)
# Lace stay: one band round the throat.
ss_ = np.linspace(s_at(.0835, 1), s_at(.0835, -1), 44); band = np.interp(ss_, [ss_[0], ss_[4], .5, ss_[-5], ss_[-1]], [.0125, .0145, .0105, .0145, .0125]); tl = t_from_top(ss_, band); th_ = t_from_top(ss_, np.full(44, .0008))
split_panel(ss_[0], ss_[-1], .5, lambda a, s: np.interp(s, ss_, tl), lambda a, s: np.interp(s, ss_, th_), 'overlay', 30, (.08, .5, .92), .0010)
# Midfoot wing: one broad panel that narrows from the sole up to the laces.
for side in (1, -1):
    a0, a1, b0, b1 = s_at(.078, side), s_at(.130, side), s_at(.097, side), s_at(.111, side); top_t = lambda a, s: np.interp(s, ss_, tl - .012)
    L0 = lambda b, a0=a0, b0=b0: a0 + (b0 - a0) * np.asarray(b) ** 1.5; L1 = lambda b, a1=a1, b1=b1: a1 + (b1 - a1) * np.asarray(b) ** .7
    panel(*((L0, L1) if side > 0 else (L1, L0)), low_t, top_t, 'accent', 8, (.03, .15, .3, .45, .6, .75, .88, .98), .0009, .035)

# Plate: a glossy bridge under the arch that also shows on both sides of the midsole.
def plate(a, b): u = .054 + .088 * a; v = .0165 + .003 * a + (b - .5) * (.046 + .016 * (2 * a - 1) ** 2); return np.stack([u, v, ground(u) + .0055 * arch(u) * .95 + .0002], -1)
patch(plate, lambda a, b: np.stack([a * 0, a * 0, a * 0 - 1], -1), lambda a, b: put(A['shank'], a, b), np.r_[.03, np.linspace(.12, .88, 8), .97], np.array([.06, .5, .94]), 'accent', .0014, .0010, True)
for k, side in enumerate((1, -1)):
    a0, a1 = s_at(.068, side), s_at(.128, side); q = lambda a, b, a0=a0, a1=a1: (a0 + (a1 - a0) * (a + .10 * (b - .5) * (1 - 2 * a)), .10 + (.30 + .06 * np.sin(a * math.pi)) * b)
    patch(lambda a, b: midsole(*q(a, b)), lambda a, b: np.concatenate([outward(q(a, b)[0]), a[..., None] * 0], -1), lambda a, b, k=k: put(A[f'wing{k}'], a, b), np.r_[.04, np.linspace(.15, .85, 6), .96], np.array([.1, .5, .9]), 'accent', .0011, .0008, side > 0)

# Tongue: a padded slab that stands a little proud of the collar.
qs = np.r_[np.linspace(.0, .84, 11), .90, .945, .975, .992, 1.0]; wide = spline([0, .3, .6, .84, .945, .985, 1], [.017, .0215, .0255, .0262, .0245, .0205, .0165])(qs); thick = spline([0, .5, .75, 1], [.0025, .0035, .0060, .0055])(qs) * np.r_[np.ones(12), .92, .72, .42, 0]
angs = np.linspace(0, 2 * math.pi, 18, endpoint=False); TP = []
for q, w, h in zip(qs, wide, thick):
    cs, sn = np.cos(angs), np.sin(angs); v = np.sign(cs) * abs(cs) ** .7 * w; l = (np.sign(sn) * abs(sn) ** .7 - 1) * h / 2; TP.append(np.stack([tongue_top(q, vv, ll)[0] for vv, ll in zip(v, l)]))
TP = np.stack(TP); TU = np.stack([put(A['tongue'], qs, np.full(len(qs), k / 18)) for k in range(19)], 1); grid(TP, TU, 'upper', True, True); cap = len(angs); TONGUE_AT = len(VERTS) - 1

# --- Laces --------------------------------------------------------------------------------------------------------
cell = [0]
def ribbon(path, nor, wide=.0056, thick=.0013, mat='lace', box=None):
    """A flat lace along a path. nor points away from the shoe."""
    path, nor = np.asarray(path), unit(np.asarray(nor)); t = unit(np.gradient(path, axis=0)); side = unit(np.cross(t, nor)); nor = np.cross(side, t); wide = np.broadcast_to(wide, len(path))
    prof = np.array([(-.5, 0), (-.38, .5), (.38, .5), (.5, 0), (.38, -.5), (-.38, -.5)]); n = len(prof)
    P = path[:, None] + side[:, None] * prof[None, :, :1] * wide[:, None, None] + nor[:, None] * prof[None, :, 1:] * thick; l = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]
    if box is None: i = cell[0]; cell[0] += 1; b = B['lace']; W, H = (b[2] - b[0]) / 4, (b[3] - b[1]) / 8; box = (b[0] + i % 4 * W + 3, b[1] + i // 4 * H + 3, b[0] + (i % 4 + 1) * W - 3, b[1] + (i // 4 + 1) * H - 3)
    vv = np.r_[0, .09, .51, .6, .7, .95, 1.]; uv = np.stack([put(box, np.minimum(l / .085, 1), v) for v in vv], 1); grid(P, uv, mat, True)


side_s = {k: np.linspace(s_at(.0835, k), .5, 400) for k in (1, -1)}
def eyelet(i, side):
    q = side_s[side]; o = OPEN(q); s = np.interp(-(.103 + .0092 * i), -o[::-1, 0], q[::-1]) if o[0, 0] > o[-1, 0] else np.interp(.103 + .0092 * i, o[:, 0], q); t = float(t_from_top(np.array([s]), np.array([.0066]))[0])
    return float(s), t


EYES = {(i, k): eyelet(i, k) for i in range(7) for k in (1, -1)}
pt = {k: upper(np.array(v[0]), np.array(v[1])) for k, v in EYES.items()}; pn = {k: upper_n(np.array(v[0]), np.array(v[1])) for k, v in EYES.items()}
qf = np.linspace(0, .75, 300); mid_line = tongue_top(qf, 0.)
def across(a, b, extra):
    p, q = pt[a], pt[b]; e = unit(q - p); p, q = p - e * .0019, q + e * .0019; w = np.array([0, .05, .15, .32, .5, .68, .85, .95, 1.]); base = p + (q - p) * w[:, None]; m = (p + q) / 2
    i = np.argmin(np.linalg.norm(mid_line[0][:, [0, 2]] - m[[0, 2]], axis=1)); n = mid_line[1][i]; rise = max(.002, (mid_line[0][i] - m) @ n + .0003 + extra)
    nor = unit(pn[a] * (1 - w[:, None]) ** 2 + pn[b] * w[:, None] ** 2 + n * (2.4 * w * (1 - w))[:, None]); arc = (1 - (2 * w - 1) ** 2) ** .85 * rise
    lift = np.interp(w, [0, .05, .14, .5, .86, .95, 1], [-.0010, .0017, .0020, 0, .0020, .0017, -.0010]); ribbon(base + n * arc[:, None] + nor * lift[:, None], nor)


across((6, 1), (6, -1), .0004)
for i in range(6, 0, -1):
    a, b = (1, -1) if i % 2 else (-1, 1); across((i, a), (i - 1, b), .0002); across((i, b), (i - 1, a), .0016)
# The bow: a knot, two loops and two loose ends that lie on the shoe.
i = np.argmin(abs(mid_line[0][:, 0] - (pt[0, 1][0] + pt[0, -1][0]) / 2 - .0005)); K, Kn = mid_line[0][i] + mid_line[1][i] * .0034, mid_line[1][i]; fwd = unit(np.cross(Kn, [0, 1, 0])); fwd = fwd * np.sign(fwd[0])
SO_FAR = BVHTree.FromPolygons([Vector(q) for q in np.concatenate(VERTS)], FACES)
def lie(turn, ahead, n, clear, sg):
    """A line that lies on the laced shoe, from the knot out to one side: angles round the foot and distances toward the toe."""
    q = np.linspace(0, 1, n); k = np.linspace(0, 1, len(turn)); a, f = spline(k, np.radians(turn))(q), spline(k, ahead)(q); d_ = Kn * np.cos(a)[:, None] + np.array([0, sg, 0.]) * np.sin(a)[:, None]; mid_ = K - Kn * .034 + fwd * f[:, None]; r_ = np.empty(n)
    for m in range(n): hit = SO_FAR.ray_cast(Vector(mid_[m] + d_[m] * .09), Vector(-d_[m]), .09); r_[m] = .09 - hit[3] if hit[0] else .034
    for _ in range(6): r_[1:-1] = np.maximum(r_[1:-1], (r_[:-2] + r_[2:]) / 2); r_ = np.r_[r_[:1], (r_[:-2] + 2 * r_[1:-1] + r_[2:]) / 4, r_[-1:]]
    return mid_ + d_ * (r_ + clear)[:, None], d_
for sg in (1, -1):
    ribbon([pt[0, sg] - pn[0, sg] * .001, pt[0, sg] + pn[0, sg] * .0022 + [0, -sg * .003, .0], K * .6 + pt[0, sg] * .4 + Kn * .0014, K - Kn * .001], [pn[0, sg], pn[0, sg], Kn, Kn])
ribbon([K + [0, -.0042, 0] - Kn * .0022, K + [0, -.0030, 0] + Kn * .0006, K + Kn * .0018, K + [0, .0030, 0] + Kn * .0006, K + [0, .0042, 0] - Kn * .0022], [[0, -1, .3], Kn + [0, -.6, 0], Kn, Kn + [0, .6, 0], [0, 1, .3]], .0072, .0026)
for sg in (1, -1):
    # A loop is the lace doubled back on itself: out on top, round the end, back underneath.
    c, cn = lie([0, 22, 44, 62, 78], [.002, .003, .007, .013, .021], 25, .0036, sg); q = np.linspace(0, 1, 15); x = np.sin(q * math.pi) ** .85 * 24
    at = lambda a: np.stack([np.interp(x, np.arange(25), a[:, i]) for i in range(3)], -1); e = unit(at(np.gradient(c, axis=0))); up_ = at(cn); gap = .0028 * np.cos(q * math.pi) * np.minimum(1, .25 + x / 9)
    ribbon(at(c) + up_ * gap[:, None], up_ * np.cos(q * math.pi)[:, None] + e * np.sin(q * math.pi)[:, None], .0054)
    end, nn = lie([0, 14, 30, 46, 60], [.003, .010, .019, .027, .034], 11, .0016, sg); ribbon(end, nn, np.r_[np.full(9, .0054), .0036, .0032])

# Heel pull tab: a webbing loop from the counter over the collar.
h0 = upper(np.array(0.), np.array(.62)); h1 = upper(np.array(0.), np.array(.93)); tp = OPEN(np.array(0.))
tab = [h0 + [.0010, 0, -.002], h0 + [-.0016, 0, .003], h1 + [-.0022, 0, 0], tp + [-.0045, 0, .006], tp + [-.0040, 0, .0125], tp + [-.0005, 0, .0160], tp + [.0035, 0, .0130], tp + [.0052, 0, .005], tp + [.0075, 0, -.006]]
q = np.linspace(0, 1, 15); path = spline(np.linspace(0, 1, 9), tab)(q); tg = np.gradient(path, axis=0); ribbon(path, np.stack([-tg[:, 2], tg[:, 1] * 0, tg[:, 0]], -1), .0135, .0016, 'accent', A['tab'])

# --- Sock ---------------------------------------------------------------------------------------------------------
bpy.ops.wm.open_mainfile(filepath=SRC, load_ui=False, use_scripts=False)
leg, donor = bpy.data.objects['mid'].data, bpy.data.objects['donor']; bpy.context.window.scene = bpy.data.scenes['athlete']
lc = np.array([v.co[:] for v in leg.vertices]); loc = np.stack([(lc[:, :2] - HEEL) @ D, (lc[:, :2] - HEEL) @ N2, lc[:, 2]], -1); keep = [tuple(p.vertices) for p in leg.polygons if all(lc[i, 0] > 0 and lc[i, 2] < .5 for i in p.vertices)]
tree = BVHTree.FromPolygons([Vector(p) for p in loc], keep); NC = 36; ang = np.linspace(0, 2 * math.pi, NC, endpoint=False)
def leg_ring(z):
    m = (lc[:, 0] > 0) & (abs(loc[:, 2] - z) < .008) & (loc[:, 0] < .10 + max(0, z - .1)); c = np.array([(loc[m, 0].min() + min(loc[m, 0].max(), .092 + max(0, z - .1) * .2)) / 2, (loc[m, 1].min() + loc[m, 1].max()) / 2]); r = np.empty(NC)
    for i, a in enumerate(ang):
        hit = tree.ray_cast(Vector((*c, z)), Vector((math.cos(a), math.sin(a), 0)), .12); r[i] = hit[3] if hit[0] else np.nan
    r = np.where(np.isnan(r), np.nanmedian(r), r); r = np.minimum(r, np.where(np.cos(ang) > 0, (.0925 + max(0, z - .1) * .5 - c[0]) / np.maximum(np.cos(ang), .05), 9))
    for _ in range(2): r = (np.roll(r, 1) + 2 * r + np.roll(r, -1)) / 4
    return c, r
zs = np.r_[np.linspace(.066, .222, 13), .2255, .2275, .2375, .2475, .2505, .2512, .2490, .240]; off = np.r_[-.0040, np.full(12, .0025), .0025, .0040, .0043, .0043, .0036, .0020, .0004, -.0004]
# Soft folds above the shoe, where a pulled-up sock bunches a little.
rings = []
for z, o in zip(zs, off):
    c, r = leg_ring(z); wr = .0011 * math.exp(-((z - .128) / .022) ** 2) * (np.sin(z * 520 + 1.3 * np.sin(ang + .6)) * .6 + .4) if o > .002 else 0
    rings.append(np.stack([c[0] + (r + o + wr) * np.cos(ang), c[1] + (r + o + wr) * np.sin(ang), np.full(NC, z)], -1))
sl = np.r_[0, np.cumsum(np.abs(np.diff(zs)) + abs(np.diff(off)))]; sl /= sl[-1]; grid(np.stack(rings), np.stack([put(B['sock'], np.linspace(0, 1, NC + 1), v) for v in sl]), 'sock', True)

# The free end of the tongue is laid on the sock, also at its two edges.
rg = np.stack(rings); ri, rj = rg.shape[:2]; rv = [Vector(q) for q in rg.reshape(-1, 3)]
sock_tree = BVHTree.FromPolygons(rv, [(i * rj + j, i * rj + (j + 1) % rj, (i + 1) * rj + (j + 1) % rj, (i + 1) * rj + j) for i in range(ri - 1) for j in range(rj)])
TP2 = VERTS[TONGUE_AT].reshape(TP.shape).copy(); move = np.zeros(TP.shape[:2])
for i, h in enumerate(thick):
    for j in range(TP.shape[1]):
        v, z = TP2[i, j, 1], TP2[i, j, 2]; hit = sock_tree.ray_cast(Vector((.2, v, z)), Vector((-1, 0, 0)), .2)
        if hit[0]: move[i, j] = np.clip(hit[0].x + .0026 - tongue_top(qs[i], v - VC, -h)[0][0], -.013, .005) * step(.098, .120, z)
for _ in range(4): move = (np.roll(move, 1, 1) + 2 * move + np.roll(move, -1, 1)) / 4; move[1:-1] = (move[:-2] + 2 * move[1:-1] + move[2:]) / 4; move[-1] = move[-2]
print('tongue moved, mm', (move.min(1) * 1000).round(1), (move.max(1) * 1000).round(1))
TP2[..., 0] += move; VERTS[TONGUE_AT] = TP2.reshape(-1, 3)

# --- Mesh and bones -----------------------------------------------------------------------------------------------
scene = bpy.data.scenes.new('shoes'); bpy.context.window.scene = scene
P = np.concatenate(VERTS); me = bpy.data.meshes.new('shoes'); me.from_pydata(world(P).tolist(), [], FACES)
uvl = me.uv_layers.new(name='UVMap'); uvl.data.foreach_set('uv', np.array(UVS).reshape(-1)); me.polygons.foreach_set('material_index', np.array(MATS, np.int32))
bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6); bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-7); bmesh.ops.triangulate(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
shoe = bpy.data.objects.new('shoes', me); scene.collection.objects.link(shoe); bpy.context.view_layer.objects.active = shoe; shoe.select_set(True)
bpy.ops.object.shade_smooth_by_angle(angle=math.radians(52))
v_ = np.array([v.co[:] for v in me.vertices]); vol = {}
for p in me.polygons: vol[p.material_index] = vol.get(p.material_index, 0) + p.center.dot(p.normal) * p.area
print('tris per shoe', len(me.polygons), {n: int(sum(p.material_index == i for p in me.polygons)) for i, n in enumerate(NAMES)}); print('size', v_.min(0), v_.max(0))
def bend(p, sock, tongue=False):
    """How much a point follows the shin: the sock just like the skin under it, the shoe only near its opening and most at the heel."""
    u, z = (p[:2] - HEEL) @ D, p[2]; k = [.05, .06, .07, .08, .09, .10, .11, .13]
    if sock: a = step(.05, .09, u); return (1 - a) * np.interp(z, k, [.50, .61, .75, .85, .92, .96, .98, 1]) + a * np.interp(z, k, [.40, .47, .56, .64, .79, .88, .94, 1])
    b = step(.078, .022, u); w = b * np.interp(z, [.050, .062, .076, .090, .105, .125], [0, .13, .55, .84, .96, 1]) + (1 - b) * step(.066, .150, z)
    # The free end of the tongue stays on the sock.
    if tongue: k2 = step(.094, .116, z); w = w * (1 - k2) + bend(p, True) * k2
    return w
def toe_part(p): return float(step(.146, .198, (p[:2] - HEEL) @ D))  # the front of the shoe bends at the ball of the foot


# Every closed part must face outward, and every open sheet away from the foot.
bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table(); seen = set()
for f in bm.faces:
    if f.index in seen: continue
    part, todo = [], [f]; seen.add(f.index)
    while todo:
        q = todo.pop(); part.append(q)
        for ed in q.edges:
            for o in ed.link_faces:
                if o.index not in seen: seen.add(o.index); todo.append(o)
    mid = sum((q.calc_center_median() for q in part), Vector()) / len(part); print('part', NAMES[part[0].material_index], len(part), 'out %.2f' % (sum((q.calc_center_median() - mid).dot(q.normal) * q.calc_area() for q in part) / sum(q.calc_area() for q in part) * 1000), 'normal', tuple(round(sum(q.normal[k] for q in part) / len(part), 2) for k in range(3)))
bm.free()

# --- Textures -----------------------------------------------------------------------------------------------------
COL = {k: np.full((SIZE, SIZE), .97) for k in 'AB'}; NOR = {k: np.dstack([np.full((SIZE, SIZE), .5)] * 2 + [np.ones((SIZE, SIZE))]) for k in 'AB'}


def noise2(x, y, seed=0):
    """Smooth value noise, about one bump per unit."""
    r = np.random.default_rng(seed).random((256, 256)); i, j = np.floor(x).astype(int), np.floor(y).astype(int); a, b = x - i, y - j; a, b = a * a * (3 - 2 * a), b * b * (3 - 2 * b); g = lambda p, q: r[p % 256, q % 256]
    return (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b


def area(sheet, name):
    x0, y0, x1, y1 = [int(q) for q in (A if sheet == 'A' else B)[name]]; h, w = y1 - y0, x1 - x0; x, y = np.meshgrid((np.arange(w) + .5) / w, (np.arange(h) + .5) / h); return x, y, (slice(y0, y1), slice(x0, x1))


def draw(sheet, at, col, h, px, py):
    """Writes colour and height. px and py are the size of one pixel in metres, so slopes come out right."""
    COL[sheet][at] = col; gy, gx = np.gradient(h); n = unit(np.stack([-gx / px, -gy / py, np.ones_like(h)], -1)); NOR[sheet][at] = n * .5 + .5


def sizes(p): return np.maximum(np.linalg.norm(np.gradient(p, axis=1), axis=-1), 2e-5), np.maximum(np.linalg.norm(np.gradient(p, axis=0), axis=-1), 2e-5)


def knit(x, y, cw=.0021, ch=.0017):
    """Little V stitches in rows. Returns a height from 0 to 1."""
    a = x / cw; b = y / ch + .55 * abs((a % 1) - .5) * 2; return (np.sin(b * 2 * math.pi) * .5 + .5) * .65 + .35 * abs(np.sin(a * math.pi)) ** .6


def girth(p): u, v, z = np.moveaxis(p, -1, 0); return z - abs(v - (.012 + .010 * step(.06, .17, u))) * .9


for k in (0, 1):
    x, y, at = area('A', f'upper{k}'); s = (x + k) * .5; p = upper(s, y); u = p[..., 0]; g = girth(p); px, py = sizes(p); d_top = (1 - y) * np.sum(py, 0)[None]
    open_zone = step(.115, .150, u) * step(.12, .30, y) * step(.004, .016, d_top); side_zone = step(.018, .045, u) * step(.150, .115, u) * step(.22, .36, y) * step(.86, .70, y) * .8
    zone = np.maximum(open_zone, side_zone); cx = u / .0029; cy = g / .0025; row = np.floor(cy); hx = (cx + .5 * (row % 2)) % 1 - .5; hy = cy % 1 - .5; hole = step(.36, .18, np.hypot(hx, hy * .9)) * zone
    weave = knit(u, g); wave = .5 + .5 * np.sin((u + .35 * g) / .0085 * 2 * math.pi); rib = collar(s) * step(.72, .80, y) * step(.97, .93, y)
    h = weave * .00016 - hole * .00032 + noise2(u * 260, g * 260, 2) * .00010 + wave * (1 - zone) * .00012 * (1 - rib) + rib * (.5 + .5 * np.sin(p[..., 2] / .0032 * 2 * math.pi)) * .00016
    seam = np.exp(-((y - .70) / .010) ** 2) * collar(s); h = h - seam * .0006
    col = .90 + .07 * weave - .22 * hole - .12 * seam + (noise2(u * 1600, g * 1600, 5) - .5) * .05 - .03 * wave * (1 - zone); draw('A', at, col, h, px, py)

    x, y, at = area('A', f'over{k}'); s = (x + k) * .5; p = upper(s, y); px, py = sizes(p); u = p[..., 0]; g = girth(p)
    h = noise2(u * 1500, g * 1500, 7) * .00004 + noise2(u * 5000, g * 5000, 8) * .00002; col = .97 + (noise2(u * 500, g * 500, 9) - .5) * .025
    for (i, sd), (es, et) in EYES.items():
        if (sd > 0) != (k == 0): continue
        r = np.linalg.norm(p - upper(np.array(es), np.array(et)), axis=-1); h = h + .0005 * np.exp(-((r - .0032) / .0006) ** 2) - .0012 * step(.0026, .0018, r); col = np.where(r < .0024, .10, col - .10 * np.exp(-((r - .0045) / .0007) ** 2))
    top_d = (1 - y) * np.sum(py, 0)[None]; stay = step(.080, .086, u) * np.exp(-((top_d - .0118) / .00035) ** 2); dash = (np.sin(np.cumsum(px, 1) / .0019 * 2 * math.pi) > -.45); col = col - .16 * stay * dash; h = h + stay * (dash * .00030 - .00015)
    capz = step(.195, .215, u) * step(.5, .3, y); h = h + capz * .00022 * (.5 + .5 * np.sin(g / .0042 * 2 * math.pi)); back = step(.030, .012, u) * step(.62, .5, y); h = h + back * .0004 * (abs((p[..., 2] / .0062) % 1 - .5) * 2)
    draw('A', at, col, h, px, py)

    x, y, at = area('A', f'mid{k}'); s = (x + k) * .5; p = midsole(s, np.clip(y / .95, 0, 1)); px, py = sizes(p); u = p[..., 0]; lo = ground(u); q = np.clip(y / .95, 0, 1)
    pebble = noise2(u * 1100, p[..., 2] * 1100 + p[..., 1] * 400, 11); h = pebble * .00007 + noise2(u * 420, p[..., 2] * 420, 12) * .00005
    flute = (abs(((u + .9 * p[..., 2]) / .0085) % 1 - .5) * 2) ** 1.5; zone = step(.075, .055, u) * step(.06, .14, q) * step(.44, .36, q); front = step(.135, .155, u) * step(.225, .205, u) * step(.62, .67, q) * step(.93, .87, q)
    h = h + zone * flute * .0011 + front * .0005 * (abs(((u - .8 * p[..., 2]) / .0060) % 1 - .5) * 2)
    speck = (noise2(u * 1900, p[..., 2] * 1900 + k * 40, 13) > .93) * step(.50, .46, q); col = .955 + (pebble - .5) * .025 - speck * .35 - .05 * zone * (1 - flute); draw('A', at, col, h, px, py)

x, y, at = area('A', 'tongue'); X, Y = x * .125, y * .115; quilt = step(.60, .66, x); w = knit(X, Y); hx = ((X / .0029 + .5 * (np.floor(Y / .0025) % 2)) % 1 - .5); hy = (Y / .0025) % 1 - .5; hole = step(.36, .2, np.hypot(hx, hy)) * (1 - quilt)
draw('A', at, .90 + .07 * w - .22 * hole, w * .00016 - hole * .00032 + quilt * .0007 * abs(np.sin(X / .008 * math.pi)) ** .5, .125 / x.shape[1], .115 / x.shape[0])
x, y, at = area('A', 'shank'); X, Y = x * .08, y * .04; tw = ((X + Y) / .0032) % 1; par = np.floor((X + Y) / .0032 + (X - Y) / .0032 * 0) % 2; weave = np.where((np.floor(X / .0016) + np.floor(Y / .0016)) % 4 < 2, np.sin(X / .0016 * math.pi) ** 2, np.sin(Y / .0016 * math.pi) ** 2)
draw('A', at, .62 + .36 * weave, weave * .00006, .08 / x.shape[1], .04 / x.shape[0])
for k in (0, 1): x, y, at = area('A', f'wing{k}'); X, Y = x * .06, y * .011; weave = np.where((np.floor(X / .0016) + np.floor(Y / .0016)) % 4 < 2, np.sin(X / .0016 * math.pi) ** 2, np.sin(Y / .0016 * math.pi) ** 2); draw('A', at, .62 + .36 * weave, weave * .00006, .06 / x.shape[1], .011 / x.shape[0])
x, y, at = area('A', 'tab'); X, Y = x * .085, y * .03; w = abs(np.sin(X / .0011 * math.pi + np.floor(Y / .0014) * 1.57)); draw('A', at, .84 + .14 * w, w * .00014, .085 / x.shape[1], .03 / x.shape[0])

# Tread: herringbone, turned round a pivot point under the ball of the foot, with plain rubber along the edge.
x, y, at = area('B', 'tread'); u, v = x * .280 - .022, y * .1176 - .040; e = np.array([edge[:, 0], edge[:, 1]]).T; e = e[np.arange(len(e))]
dist = np.full(u.shape, 9.); 
for i in range(len(e)):
    a, b = e[i], e[(i + 1) % len(e)]; ab = b - a; t = np.clip(((u - a[0]) * ab[0] + (v - a[1]) * ab[1]) / (ab @ ab), 0, 1); dist = np.minimum(dist, np.hypot(u - a[0] - ab[0] * t, v - a[1] - ab[1] * t))
zig = abs(((v / .0105) % 1) - .5) * 2; line = ((u + zig * .0052) / .0046) % 1; groove = step(.62, .74, line) * step(1.0, .90, line)
piv = np.hypot(u - .170, v - .012); ringz = step(.0205, .0195, piv); pl = (piv / .0040) % 1; groove = np.where(ringz > .5, step(.60, .72, pl) * step(1.0, .9, pl), groove)
border = step(.0035, .0042, dist); groove = groove * border; chan = np.maximum(np.exp(-((dist - .0052) / .0007) ** 2), np.exp(-((piv - .0212) / .0008) ** 2)); flex = sum(np.exp(-((u - (.135 + .026 * i) - .15 * abs(v - .02)) / .0009) ** 2) for i in range(4)) * border * (ringz < .5); deep = np.clip(groove + chan + flex, 0, 1)
draw('B', at, .96 - .42 * deep + (noise2(u * 900, v * 900, 21) - .5) * .05, -deep * .0011 + noise2(u * 2500, v * 2500, 22) * .00003, .280 / x.shape[1], .1176 / x.shape[0])
x, y, at = area('B', 'wall'); X = x * ROUND; draw('B', at, .96 - .1 * (np.sin(X / .003 * 2 * math.pi) > .3) * step(.5, .55, y), .0003 * step(-.2, .2, np.sin(X / .003 * 2 * math.pi)) * step(.45, .55, y), ROUND / x.shape[1], .008 / x.shape[0])
# Sock: upright ribs, a flat knit band at the ankle, two woven rings on the folded cuff.
x, y, at = area('B', 'sock'); X, Y = x * .27, y * .205; cuff = step(.772, .776, y); rib = abs(np.sin(X / (.27 / 84) * math.pi)) ** .7; w = knit(X, Y, .0014, .0012); ank = step(.30, .36, y)
h = rib * .00055 * (.35 + .65 * ank) + w * .00008; col = .86 + .11 * rib + .04 * w - .05 * np.exp(-((y - .775) / .003) ** 2)
draw('B', at, col, h, .27 / x.shape[1], .205 / x.shape[0])
x, y, at = area('B', 'lining'); X, Y = x * ROUND, y * .035; w = knit(X, Y, .0016, .0014); draw('B', at, .90 + .08 * w, w * .00014, ROUND / x.shape[1], .035 / x.shape[0])
x, y, at = area('B', 'lace'); X, Y = x * .34, (y * 8 % 1) * .0135; w = abs(np.sin((X + abs(((Y / .0027) % 1) - .5) * .0027) / .0011 * math.pi)); draw('B', at, .84 + .15 * w, w * .00016, .34 / x.shape[1], .0135 * 8 / x.shape[0])


def image(name, a, data):
    im = bpy.data.images.new(name, SIZE, SIZE, alpha=False); im.colorspace_settings.name = 'Non-Color' if data else 'sRGB'; a = np.clip(a, 0, 1); a = np.dstack([a] * 3) if a.ndim == 2 else a
    im.pixels.foreach_set(np.dstack([a, np.ones(a.shape[:2])]).astype(np.float32).ravel()); im.filepath_raw = os.path.join(WORK, name + '.png'); im.file_format = 'PNG'; im.save(); return im


scene.render.engine = 'CYCLES'
try:
    pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'METAL'; pr.get_devices()
    for d in pr.devices: d.use = True
    scene.cycles.device = 'GPU'
except Exception as e_: print('GPU off', e_)
scene.cycles.samples = 64; scene.world = bpy.data.worlds.new('w'); scene.world.light_settings.distance = .035
SHEET = dict(upper='A', overlay='A', accent='A', midsole='A', outsole='B', lace='B', lining='B', sock='B'); AO = {k: bpy.data.images.new('ao' + k, 1024, 1024, alpha=False) for k in 'AB'}; mats = {}
for n in NAMES:
    old = bpy.data.materials.get(n)
    if old: old.name = n + '.old'
    m = mats[n] = bpy.data.materials.new(n); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); t = nt.nodes.new('ShaderNodeTexImage'); t.image = AO[SHEET[n]]; t.image.colorspace_settings.name = 'Non-Color'; nt.nodes.active = t; o = nt.nodes.new('ShaderNodeOutputMaterial'); b = nt.nodes.new('ShaderNodeBsdfDiffuse'); nt.links.new(b.outputs[0], o.inputs[0]); me.materials.append(m)
bpy.ops.object.bake(type='AO', margin=6)
IMG = {}
for k in 'AB':
    a = np.empty(1024 * 1024 * 4, np.float32); AO[k].pixels.foreach_get(a); a = a.reshape(1024, 1024, 4)[..., 0]; a = np.kron(a, np.ones((2, 2))); a = (a + np.roll(a, 1, 0) + np.roll(a, 1, 1) + np.roll(a, (1, 1), (0, 1))) / 4
    IMG[k] = image('shoes_color' + k, COL[k] * (.30 + .70 * np.clip(a * 1.08, 0, 1)), False), image('shoes_normal' + k, NOR[k], True)
ROUGH = dict(upper=.88, overlay=.42, accent=.40, midsole=.72, outsole=.6, lace=.85, lining=.92, sock=.95)
for n, m in mats.items():
    nt = m.node_tree; nt.nodes.clear(); b = nt.nodes.new('ShaderNodeBsdfPrincipled'); o = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(b.outputs[0], o.inputs[0]); b.inputs['Roughness'].default_value = ROUGH[n]
    c = nt.nodes.new('ShaderNodeTexImage'); c.image = IMG[SHEET[n]][0]; nt.links.new(c.outputs[0], b.inputs['Base Color']); t = nt.nodes.new('ShaderNodeTexImage'); t.image = IMG[SHEET[n]][1]; q = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(t.outputs[0], q.inputs['Color']); nt.links.new(q.outputs[0], b.inputs['Normal'])

# --- Second shoe, weights, file -------------------------------------------------------------------------------------
right = shoe.copy(); right.data = me.copy(); scene.collection.objects.link(right); bm = bmesh.new(); bm.from_mesh(right.data)
for v in bm.verts: v.co.x = -v.co.x
bmesh.ops.reverse_faces(bm, faces=bm.faces); bm.to_mesh(right.data); bm.free()
arm = bpy.data.objects['rig'].copy(); arm.data = arm.data.copy(); scene.collection.objects.link(arm); arm.name = 'shoeRig'
bpy.context.view_layer.objects.active = arm; bpy.ops.object.mode_set(mode='EDIT')
for s, m in (('L', 1), ('R', -1)):
    b = arm.data.edit_bones.new('toe.' + s); b.parent = arm.data.edit_bones['foot.' + s]; b.head, b.tail = [(m * x, y, .012) for x, y in (HEEL + D * .165, HEEL + D * .240)]
bpy.ops.object.mode_set(mode='OBJECT')
for ob, s in ((shoe, 'L'), (right, 'R')):
    f, sh = ob.vertex_groups.new(name='foot.' + s), ob.vertex_groups.new(name='shin.' + s); to = ob.vertex_groups.new(name='toe.' + s)
    uppers = {i for p in ob.data.polygons if p.material_index == NAMES.index('upper') for i in p.vertices}
    socks = {i for p in ob.data.polygons if p.material_index == NAMES.index('sock') for i in p.vertices}
    for v in ob.data.vertices:
        q = np.array([abs(v.co.x), v.co.y, v.co.z]); a, side_v = (q[:2] - HEEL) @ D, (q[:2] - HEEL) @ N2
        w = float(bend(q, v.index in socks, v.index in uppers and a > .078 and q[2] > .09 and abs(side_v - VC) < .0275)); front = toe_part(q) * (1 - w)
        if 1 - w - front > .002: f.add([v.index], 1 - w - front, 'REPLACE')
        if front > .002: to.add([v.index], front, 'REPLACE')
        if w > .002: sh.add([v.index], w, 'REPLACE')
bpy.ops.object.select_all(action='DESELECT'); right.select_set(True); shoe.select_set(True); bpy.context.view_layer.objects.active = shoe; bpy.ops.object.join()
shoe.parent = arm; shoe.modifiers.new('rig', 'ARMATURE').object = arm; arm.select_set(True)
for im in IMG['B']: im.scale(SIZE // 2, SIZE // 2)
for n in 'AB':
    for im in IMG[n]: im.pack()
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'shoes.glb'), use_selection=True, export_format='GLB', export_yup=True, export_skins=True, export_animations=False, export_image_format='WEBP', export_image_quality=78, export_tangents=False, export_vertex_color='NONE', export_morph=False)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(WORK, 'shoes.blend'), copy=True)
print('DONE triangles', len(shoe.data.polygons), 'bytes', os.path.getsize(os.path.join(OUT, 'shoes.glb')))
