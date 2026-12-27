"""The strength corner of the gym: power rack, loaded barbell, flat bench and two loose bumper plates. All of it faces -y."""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from common import *

CX, XU, YF, YR, H, U = -3.3, .5875, 3.62, 4.90, 2.45, .075   # rack: middle, half the width between uprights, front and rear uprights, height, tube size
BZ, YB = 1.32, YF - .0375 - .04                              # barbell: height, distance from the wall
FONT = '/System/Library/Fonts/Supplemental/DIN Alternate Bold.ttf'
PI = math.pi
G = {}                                                       # one mesh per material: points, faces, smooth or not


# ---------------------------------------------------------------- materials
def knurled():
    """Steel with a fine diamond pattern pressed in, around the bar's own axis."""
    m = mat('rack knurl', '#aaa6a0', .36, 1., vary=(24, .06)); nt = m.node_tree; N, L = nt.nodes, nt.links.new; b = N['Principled BSDF']
    if b.inputs['Normal'].is_linked: return m
    p = N.new('ShaderNodeNewGeometry'); s = N.new('ShaderNodeSeparateXYZ'); L(p.outputs['Position'], s.inputs[0])
    def op(k, a, c=None):
        n = N.new('ShaderNodeMath'); n.operation = k
        for i, q in enumerate((a, c)):
            if q is None: continue
            if isinstance(q, (int, float)): n.inputs[i].default_value = q
            else: L(q, n.inputs[i])
        return n.outputs[0]
    turn = op('MULTIPLY', op('ARCTAN2', op('SUBTRACT', s.outputs[2], BZ), op('SUBTRACT', s.outputs[1], YB)), .014)
    a, c = (op('ABSOLUTE', op('SINE', op('MULTIPLY', op(k, s.outputs[0], turn), 1100.))) for k in ('ADD', 'SUBTRACT')); h = op('MINIMUM', a, c)
    bp = N.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = .3; bp.inputs['Distance'].default_value = .0002; L(h, bp.inputs['Height']); L(bp.outputs[0], b.inputs['Normal']); return m


def scuffed():
    """Black rubber, with paler patches where it has been dropped and dragged."""
    m = mat('rack rubber', '#1b1c1e', .62, vary=(11, .18), bump=('noise', 380, .00022)); nt = m.node_tree; N, L = nt.nodes, nt.links.new; b = N['Principled BSDF']
    if b.inputs['Roughness'].is_linked: return m
    old = b.inputs['Base Color'].links[0].from_socket; g = N.new('ShaderNodeNewGeometry'); n = N.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = 46; n.inputs['Detail'].default_value = 8; n.inputs['Roughness'].default_value = .78; L(g.outputs['Position'], n.inputs['Vector'])
    k = N.new('ShaderNodeMapRange'); k.inputs['From Min'].default_value = .50; k.inputs['From Max'].default_value = .78; k.inputs['To Max'].default_value = .5; L(n.outputs[0], k.inputs['Value'])
    x = N.new('ShaderNodeMix'); x.data_type = 'RGBA'; L(k.outputs[0], x.inputs['Factor']); L(old, x.inputs[6]); x.inputs[7].default_value = (*rgb('#353433'), 1); L(x.outputs[2], b.inputs['Base Color'])
    q = N.new('ShaderNodeMapRange'); q.inputs['To Min'].default_value = .52; q.inputs['To Max'].default_value = .92; q.inputs['From Max'].default_value = .55; L(k.outputs[0], q.inputs['Value']); L(q.outputs[0], b.inputs['Roughness']); return m


def pit():
    """The dark inside of a hole: nothing shines back."""
    m = mat('rack hole', (.0008, .0008, .0009), 1.); m.node_tree.nodes['Principled BSDF'].inputs['Specular IOR Level'].default_value = 0; return m


def materials():
    return dict(
        steel=mat('rack steel', '#28292c', .43, vary=(5, .1), bump=('noise', 1300, .00007)),
        titan=mat('rack titanium', '#8e8983', .33, 1., vary=(9, .08), bump=('brush', 420, .00004)),
        chrome=mat('rack chrome', '#a8a49e', .30, 1., vary=(24, .06)),
        knurl=knurled(),
        rubber=scuffed(),
        edge=mat('rack edge', '#4a4a4d', .30, .25, vary=(16, .3)),
        liner=mat('rack liner', '#141517', .36, vary=(40, .15)),
        hole=pit(),
        rim=mat('rack rim', '#8d8a86', .42, .55, vary=(18, .2)),
        white=mat('rack letters', '#f4f1ec', .55, vary=(50, .07)),
        orange=mat('rack orange', '#ff7a1f', .48),
        leather=mat('rack leather', '#1d1d1f', .44, vary=(7, .16), bump=('cells', 240, .0007)),
        thread=mat('rack thread', '#8a8680', .7))


# ---------------------------------------------------------------- gathering parts
def add(key, V, F, smooth=True):
    g = G.setdefault(key, ([], [], [])); n = len(g[0]); g[0].extend(tuple(map(float, p)) for p in V); g[1].extend(tuple(int(i) + n for i in q) for q in F)
    g[2].extend(smooth if isinstance(smooth, (list, tuple)) else [smooth] * len(F))


def take(key, o, flat=None, edge=None):
    """Moves a helper's object into the one mesh of its material. flat: faces larger than this stay truly flat. edge: another material for the rounded edges."""
    M = Matrix.Translation(o.location) @ o.rotation_euler.to_matrix().to_4x4(); me = o.data
    V = [M @ v.co for v in me.vertices]; big = [bool(flat and max(abs(c) for c in p.normal) > .999) for p in me.polygons]
    for k, want in ((key, None),) if not edge else ((key, True), (edge, False)): I = [i for i in range(len(big)) if want is None or big[i] == want]; add(k, V, [me.polygons[i].vertices[:] for i in I], [me.polygons[i].use_smooth and not big[i] for i in I])
    bpy.data.objects.remove(o); bpy.data.meshes.remove(me)


_blank = lambda: mat('rack steel', '#28292c')


def bx(key, at, size, bevel=.003, seg=2, drop=(), tip=None, soft=False, edge=None):
    o = box('t', at, size, _blank(), bevel, 0., seg, drop)
    if tip: o.rotation_euler = tip
    take(key, o, None if soft else 1, edge)


def turned(key, prof, at, axis, sides): take(key, lathe('t', prof, _blank(), at, axis, sides))


def rod(key, a, b, r, sides=14, bevel=.002): take(key, cyl('t', a, b, r, _blank(), sides, bevel))


def frame(at, w, spin=0.):
    """A flat place to put things on: right, up, out. w is the direction it faces."""
    w = Vector(w).normalized(); u = Vector((0, 0, 1)).cross(w).normalized(); v = w.cross(u); c, s = math.cos(spin), math.sin(spin); a, b = u * c + v * s, v * c - u * s
    return Matrix(((a.x, b.x, w.x, at[0]), (a.y, b.y, w.y, at[1]), (a.z, b.z, w.z, at[2]), (0, 0, 0, 1)))


def slab(key, pts, thick, M, b=.0015, both=False):
    """A flat steel plate cut from an outline (anticlockwise), with a small bevel all round. both: it also has a visible back."""
    P = np.array(pts, float); n = len(P); d1 = P - np.roll(P, 1, 0); d2 = np.roll(P, -1, 0) - P; d1 /= np.linalg.norm(d1, axis=1)[:, None]; d2 /= np.linalg.norm(d2, axis=1)[:, None]
    n1 = np.c_[-d1[:, 1], d1[:, 0]]; n2 = np.c_[-d2[:, 1], d2[:, 0]]; mid = n1 + n2; I = P + mid * (b / np.maximum(.3, 1 + (n1 * n2).sum(1)))[:, None]
    R = ([(I, 0), (P, b)] if both else [(P, 0)]) + [(P, thick - b), (I, thick)]; V = [M @ Vector((x, y, z)) for q, z in R for x, y in q]; F, S = [], []
    for k in range(len(R) - 1): F += [(k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i) for i in range(n)]
    F.append(tuple(range((len(R) - 1) * n, len(R) * n)))
    if both: F.append(tuple(range(n))[::-1])
    add(key, V, F, False)


def rounded(w, h, r, k=3):
    return [(sx * (w / 2 - r) + r * math.cos(t), sy * (h / 2 - r) + r * math.sin(t)) for sx, sy, a in ((1, -1, -PI / 2), (1, 1, 0), (-1, 1, PI / 2), (-1, -1, PI)) for t in np.linspace(a, a + PI / 2, k + 1)]


def bolt(at, w, r=.0105, key='titan', washer=True):
    """A hex bolt on its washer."""
    M = frame(at, w, .3); a = np.linspace(0, 2 * PI, 10, endpoint=False); R = r * 1.55
    if washer: add(key, [M @ Vector((q * math.cos(t), q * math.sin(t), z)) for q, z in ((R, 0), (R * .96, .0022)) for t in a], [(i, (i + 1) % 10, 10 + (i + 1) % 10, 10 + i) for i in range(10)] + [tuple(range(10, 20))], False)
    a = a[:6] * 10 / 6; add(key, [M @ Vector((q * math.cos(t), q * math.sin(t), z)) for q, z in ((r, .002), (r, .0085), (r * .82, .0105)) for t in a], [(k * 6 + i, k * 6 + (i + 1) % 6, k * 6 + 6 + (i + 1) % 6, k * 6 + 6 + i) for k in (0, 1) for i in range(6)] + [tuple(range(12, 18))], False)


def hole(at, w, r=.0125, n=8):
    """A laser-cut hole: a bright bevelled edge around the dark."""
    M = frame(at, w); a = np.linspace(0, 2 * PI, n, endpoint=False) + PI / n; ring = lambda q, z: [M @ Vector((q * math.cos(t), q * math.sin(t), z)) for t in a]
    add('rim', ring(r * 1.2, .0002) + ring(r, .0009), [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], True); add('hole', ring(r * 1.02, .0007), [tuple(range(n))], False)


_glyphs = {}


def letters(key, body, size, M, arc=0., high=0., gap=1.08, res=2, lift=.0004):
    """Lettering, size = height of a capital. arc > 0 bends it over a circle of that radius, arc < 0 along the bottom of one. high: how far it stands out."""
    if (body, gap, res) not in _glyphs:
        c = bpy.data.curves.new('t', 'FONT'); c.body = body; c.size = 1; c.align_x = 'CENTER'; c.resolution_u = res; c.space_character = gap
        if os.path.exists(FONT): c.font = bpy.data.fonts.load(FONT, check_existing=True)
        o = bpy.data.objects.new('t', c); bpy.context.scene.collection.objects.link(o); me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(o)
        bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4); bm.verts.index_update(); P = np.array([v.co[:2] for v in bm.verts]); P[:, 0] -= (P[:, 0].min() + P[:, 0].max()) / 2; P[:, 1] -= P[:, 1].min(); P /= P[:, 1].max(); P[:, 1] -= .5
        F = [tuple(v.index for v in (f.verts if f.normal.z > 0 else reversed(f.verts))) for f in bm.faces]; n = {}
        for f in F:
            for a, b in zip(f, f[1:] + f[:1]): n[(a, b)] = 1
        _glyphs[(body, gap, res)] = P, F, [e for e in n if (e[1], e[0]) not in n]; bm.free(); bpy.data.meshes.remove(me)
    P, F, E = _glyphs[(body, gap, res)]; x, y = P[:, 0] * size, P[:, 1] * size
    if arc: t = (PI / 2 - x / arc) if arc > 0 else (-PI / 2 - x / arc); q = abs(arc) + (y if arc > 0 else -y); x, y = q * np.cos(t), q * np.sin(t)
    z = lift + high; V = [M @ Vector((a, b, z)) for a, b in zip(x, y)]; f = list(F)
    if high: k = len(V); V += [M @ Vector((a, b, 0)) for a, b in zip(x, y)]; f += [(b, a, a + k, b + k) for a, b in E]
    add(key, V, f, False)


# ---------------------------------------------------------------- bumper plates
def plate(at, axis, kg, thick, spin=0., show=(1, -1), name=(1, -1), ring=False, sides=40, high=.0012):
    """A 450 mm bumper plate. show: which of its two faces can be seen at all. name: which of them carry lettering."""
    h = thick / 2; w = Vector(axis).normalized()
    face = [(.046, h - .003), (.073, h - .003), (.087, h - .0135), (.166, h - .0145), (.178, h - .003), (.183, h), (.211, h), (.2205, h - .0035), (.225, h - .011)]; shut = [(.196, h), (.211, h), (.2205, h - .0035), (.225, h - .011)]
    top = face if 1 in show else shut; low = face if -1 in show else shut
    turned('rubber', [(r, -z) for r, z in low] + top[::-1], at, w, sides)
    for s in show:
        turned('titan', [(.0256, h - .012), (.0268, h), (.0435, h), (.0465, h - .0035)], at, w * s, 20)
        if ring: turned('orange', [(.1868, h + .0007), (.1938, h + .0007)], at, w * s, sides)
        if s in name: M = frame(Vector(at) + w * s * (h - .0142), w * s, spin * s); letters('white', 'SOMATIC', .034, M, .124, high); letters('white', f'{kg} KG', .034, M, -.130, high)
    if ring: turned('orange', [(.2256, -.003), (.2256, .003)], at, w, sides)


# ---------------------------------------------------------------- the rack
def gusset(x, y, z, sy, sz):
    """A corner plate on a side that faces +x, where an upright meets a rail. sy, sz: which way the rail and the upright go."""
    P = [(-.032, -.032), (.175, -.032), (.175, .030), (.150, .036), (.036, .175), (.030, .2), (-.032, .2)]; P = [(a * sy, b * sz) for a, b in P]
    slab('steel', P if sy * sz > 0 else P[::-1], .006, frame((x, y, z), (1, 0, 0)))
    for a, b in ((0, .165), (0, .065), (.085, 0), (.145, 0)): bolt((x + .006, y + a * sy, z + b * sz), (1, 0, 0))


def rack():
    zb, zt = .0525, H - .0525; my, ly = (YF + YR) / 2, YR - YF - U; lx = 2 * XU - U
    for sx in (-1, 1):
        x = CX + sx * XU
        for y in (YF, YR):
            bx('steel', (x, y, H / 2), (U, U, H), .006, 2, ('-z',), edge='edge'); bx('steel', (x, y, .005), (.135, .138, .01), .002, 1, ('-z',))
            for a in (-1, 1):
                for b in (-1, 1): bolt((x + a * .052, y + b * .053, .008), (0, 0, 1), .0095, washer=False)
            hz = np.arange(.30, 2.16, .05)
            for z in hz:
                if not (y == YF and abs(z - 1.35) < .11): hole((x, y - U / 2, z), (0, -1, 0))
                if not (y == YR and sx > 0 and (abs(z - .45) < .07 or abs(z - 1.) < .07)): hole((x + U / 2, y, z), (1, 0, 0))
            if y == YF:
                for k, z in enumerate(hz[2::5]):
                    if abs(z - 1.35) > .11: letters('white', str(k + 1), .0125, frame((x - .026, y - U / 2, z), (0, -1, 0)), res=1)
            gusset(x + U / 2, y, zb, 1 if y == YF else -1, 1); gusset(x + U / 2, y, zt, 1 if y == YF else -1, -1)
        for z in (zb, zt): bx('steel', (x, my, z), (U, ly, U), .006, 2, edge='edge')
    for z in (zb, zt): bx('steel', (CX, YR, z), (lx, U, U), .006, 2, edge='edge')
    bx('steel', (CX, YF, zt), (lx, .05, .07), .005, 2)
    # name plate
    M = frame((CX, YF - U / 2, H - .072), (0, -1, 0)); slab('steel', rounded(2 * XU + U - .004, .138, .012), .007, M, .002)
    letters('white', 'SOMATIC', .066, frame((CX, YF - U / 2 - .007, H - .072), (0, -1, 0)), high=.003, gap=1.45, res=3)
    for sx in (-1, 1):
        for z in (-.038, .038): bolt((CX + sx * XU, YF - U / 2 - .007, H - .072 + z), (0, -1, 0), .012)
    # pull-up bar
    e = XU - U / 2; z = 2.2; rod('titan', (CX - e, YF, z), (CX + e, YF, z), .016, 18, 0)
    for s in (-1, 1): turned('steel', [(.016, .024), (.022, .022), (.024, .010), (.044, .008), (.0455, .006), (.0455, 0)], (CX + s * e, YF, z), (-s, 0, 0), 20)
    # J-cups
    for sx in (-1, 1):
        x = CX + sx * XU; y0 = YF - U / 2; T = lambda P: [(y0 - a, BZ + b) for a, b in P]; side = lambda w: Matrix(((0, 0, 1, x - w / 2), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
        J = [(0, .1), (0, -.088), (.018, -.088), (.082, -.050), (.100, -.038), (.102, .028), (.098, .034), (.092, .034), (.0895, .028), (.0895, -.0245), (.008, -.0245), (.008, .1)]
        slab('steel', T(J), .066, side(.066), .0016, True)
        A = [(.008, .086), (.008, -.0245), (.0895, -.0245), (.0895, .024), (.080, .024), (.079, -.004), (.071, -.014), (.026, -.014), (.018, -.005), (.0175, .086)]
        slab('liner', T(A), .072, side(.072), .0016, True)
        bx('steel', (x, y0 - .003, BZ + .02), (U + .014, .007, .15), .002, 1)
        for s in (-1, 1): bx('steel', (x + s * (U / 2 + .0035), YF - .012, BZ + .02), (.007, .062, .15), .002, 1)
        rod('titan', (x - .058, YF, BZ + .03), (x + .058, YF, BZ + .03), .0115, 12); turned('titan', [(0, .008), (.014, .008), (.017, .005), (.017, 0)], (x + .054, YF, BZ + .03), (1, 0, 0), 14)
    # safety bars inside
    for sx in (-1, 1):
        x = CX + sx * (XU - U / 2 - .032); z = .80; bx('steel', (x, my, z), (.05, YR - YF + .05, .07), .005, 2, edge='edge'); bx('liner', (x, my, z + .040), (.044, YR - YF - U - .06, .012), .003, 1)
        for y in (YF, YR):
            bx('steel', (CX + sx * (XU - U / 2 - .004), y, z + .03), (.008, .084, .17), .002, 1); q = CX + sx * XU + U / 2
            rod('titan', (q, y, z + .05), (q + .03, y, z + .05), .011, 12, .001); turned('orange', [(0, .024), (.013, .024), (.0165, .020), (.0165, .003), (.0145, 0)], (q + .016, y, z + .05), (1, 0, 0), 16)
    # band pegs on the lower rails
    for sx in (-1, 1):
        for y in (my - .22, my + .22): q = CX + sx * (XU + U / 2); rod('titan', (q, y, zb), (q + sx * .095, y, zb), .0125, 12); turned('steel', [(0, .008), (.018, .008), (.021, .005), (.021, 0)], (q + sx * .092, y, zb), (sx, 0, 0), 14)
    # storage pins with plates
    load = {(1, .45): ((25, .065, .4), (20, .054, -.5)), (1, 1.): ((15, .045, .2), (10, .034, .9)), (-1, .45): ((25, .065, -.7), (20, .054, .2)), (-1, 1.): ((20, .054, .35), (15, .045, 0))}
    for (sx, z), P in load.items():
        q = CX + sx * (XU + U / 2); bx('steel', (q + sx * .004, YR, z), (.008, .07, .13), .002, 1); turned('titan', [(0, .30), (.021, .30), (.0245, .2965), (.0245, 0)], (q, YR, z), (sx, 0, 0), 20); d = .012
        for i, (kg, t, spin) in enumerate(P):
            out, inn = sx, -sx; show = [1] if (i if sx > 0 else not i) else [-1] if sx < 0 else []; plate((q + sx * (d + t / 2), YR, z - .0015), (1, 0, 0), kg, t, spin, show, (1,), kg == 25, 36, 0.); d += t + .001


def barbell():
    A = lambda a: (CX + a, YB, BZ); X = Vector((1, 0, 0)); pipe = lambda key, a, b, r, n=16: turned(key, [(r, 0), (r, b - a)], A(a), X, n)
    for a, b, k in ((-.655, -.41, 1), (-.41, -.40, 0), (-.40, -.23, 1), (-.23, -.06, 0), (-.06, .06, 1), (.06, .23, 0), (.23, .40, 1), (.40, .41, 0), (.41, .655, 1)): pipe('knurl' if k else 'chrome', a, b, .0143 if k else .0138)
    for s in (-1, 1):
        w = X * s; turned('titan', [(.014, 0), (.031, 0), (.0365, .004), (.0365, .010), (.0345, .012), (.0345, .017), (.0365, .019), (.0365, .026), (.034, .030), (.025, .030)], A(s * .655), w, 28)
        turned('chrome', [(.025, 0), (.025, .4095), (.0235, .4135), (.0205, .415), (.0200, .4125)], A(s * .685), w, 24); turned('liner', [(.0202, .4128), (0, .4128)], A(s * .685), w, 20)
        plate(A(s * (.685 + .0325)), (1, 0, 0), 25, .065, .25 * s, [-s], [-s], True, 44, .0012 if s < 0 else 0.); plate(A(s * (.685 + .066 + .0225)), (1, 0, 0), 15, .045, -.35, [s], [s], sides=44, high=.0012 if s > 0 else 0.)
        q = .685 + .112; turned('liner', [(.0255, 0), (.040, 0), (.0425, .0025), (.0425, .0295), (.040, .032), (.0255, .032)], A(s * q), w, 24); turned('titan', [(.0426, .011), (.0436, .012), (.0436, .020), (.0426, .021)], A(s * q), w, 24)
        bx('titan', (CX + s * (q + .016), YB - .043, BZ + .012), (.018, .012, .052), .003, 1)


# ---------------------------------------------------------------- bench and loose plates
def bench(x=-1.25, y=4.15):
    W, L, T, top = .30, 1.22, .085, .445; bx('leather', (x, y, top - T / 2), (W, L, T), .030, 5, soft=True); bx('liner', (x, y, top - T - .008), (W - .03, L - .05, .018), .003, 1)
    for z, o in ((top - .0275, .0012), (top - T + .0275, .0012)):
        P = [(x + a, y + b, z) for a, b in rounded(W + o, L + o, .031, 5)]; take('leather', tube('t', P, .0042, _blank(), 6, True))
    i = .040; a, b = W / 2 - i, L / 2 - i; run = [((-a, t), (0, 1)) for t in np.arange(-b, b, .019)] + [((a, t), (0, 1)) for t in np.arange(-b, b, .019)] + [((t, s * b), (1, 0)) for s in (-1, 1) for t in np.arange(-a, a, .019)] + [((t, s * .2), (1, 0)) for s in (-1, 1) for t in np.arange(-a, a, .019)]
    for (p, q), (dx, dy) in run: e, f = (.006 if dx else .0011), (.006 if dy else .0011); add('thread', [(x + p + g * e, y + q + h * f, top + .0004) for g, h in ((-1, -1), (1, -1), (1, 1), (-1, 1))], [(0, 1, 2, 3)], False)
    zs = .285; bx('steel', (x, y, zs), (.06, L - .16, .07), .005, 2, edge='edge')
    for s in (-1, 1):
        q = y + s * .43; bx('steel', (x, q, .16), (.06, .06, .20), .005, 2, edge='edge'); bx('steel', (x, q, .035), (.42, .07, .05), .005, 2, edge='edge')
        for t in (-1, 1): bx('rubber', (x + t * .205, q, .0315), (.045, .080, .063), .006, 2, ('-z',))
        bx('steel', (x, q - s * .105, .175), (.04, .045, .26), .004, 1, tip=(s * .72, 0, 0)); bx('steel', (x, q, top - T - .021), (.20, .07, .008), .002, 1)
        for z in (.10, .20): bolt((x + .03, q, z), (1, 0, 0), .009)
        for t in (-1, 1): bolt((x + t * .10, q, .06), (0, 0, 1), .009)
    letters('white', 'SOMATIC', .030, frame((x + .03, y, zs - .004), (1, 0, 0)), gap=1.3, res=3)
    e = y - L / 2 + .085; take('titan', tube('t', [(x - .05, e + .01, zs), (x - .05, e - .05, zs), (x - .044, e - .066, zs), (x - .03, e - .072, zs), (x + .03, e - .072, zs), (x + .044, e - .066, zs), (x + .05, e - .05, zs), (x + .05, e + .01, zs)], .0105, _blank(), 10)); bx('steel', (x, e + .01, zs), (.13, .04, .035), .003, 1)
    for t in (-1, 1): rod('rubber', (x + t * .10, y + .507, .042), (x + t * .124, y + .507, .042), .040, 18, .004); bx('steel', (x + t * .129, y + .480, .045), (.007, .085, .034), .002, 1); bolt((x + t * .1325, y + .507, .042), (t, 0, 0), .008)


def leaning(x=-.1):
    """Two plates that rest on the floor and against the wall. Each one is moved until it just touches."""
    global G
    keep, G, wall = G, {}, None
    for kg, t, turn, tilt, spin, dx in ((20, .054, .10, .20, .5, -.07), (15, .045, -.16, .30, -.35, .10)):
        w = Vector((math.sin(turn) * math.cos(tilt), -math.cos(turn) * math.cos(tilt), math.sin(tilt))); part, G = G, {}; plate((x + dx, 0, 0), w, kg, t, spin, (1,), (1,), sides=44)
        turned('titan', [(.0256, -t / 2), (.0256, t / 2 - .012)], (x + dx, 0, 0), w, 24); turned('rubber', [(.0256, -t / 2 + .001), (.21, -t / 2 + .001)], (x + dx, 0, 0), w, 24)
        P = np.array([p for g in G.values() for p in g[0]]); P[:, 2] -= P[:, 2].min(); dz = -np.array([p for g in G.values() for p in g[0]])[:, 2].min()
        if wall is None: dy = 5.188 - P[:, 1].max()
        else: n, c = wall; dy = ((P @ n).min() - c) / -n[1]
        off = np.array((0, dy, dz)); wn = np.array(w); wall = wn, (np.array((x + dx, 0, 0)) + off + wn * (t / 2 + .0015)) @ wn
        for k, (V, F, S) in G.items(): add_to(part, k, [np.array(p) + off for p in V], F, S)
        G = part
    for k, (V, F, S) in G.items(): add_to(keep, k, V, F, S)
    G = keep


def add_to(g, key, V, F, S):
    global G
    G, old = g, G; add(key, V, F, S); G = old


def build():
    G.clear(); _glyphs.clear(); M = materials(); rack(); barbell(); bench(); leaning(); out = []
    for k, (V, F, S) in G.items():
        me = bpy.data.meshes.new('rack ' + k); me.from_pydata(V, [], F); me.materials.append(M[k]); me.polygons.foreach_set('use_smooth', S); me.validate(); me.set_sharp_from_angle(angle=math.radians(40)); me.update(); o = bpy.data.objects.new('rack ' + k, me); bpy.context.scene.collection.objects.link(o); out.append(o)
    return out


if __name__ == '__main__':
    t = time.time(); fresh(); objs = build(); print('built in', round(time.time() - t, 1), 's'); print('tris', tris(objs))
    for o in objs: print('  ', o.name, tris([o]))
    P = np.array([v.co[:] for o in objs for v in o.data.vertices]); print('from', P.min(0).round(3), 'to', P.max(0).round(3))
    put('look wall', [(-20, 5.2, 0), (20, 5.2, 0), (20, 5.2, 5.4), (-20, 5.2, 5.4)], [(0, 1, 2, 3)], mat('look wall', (.022, .022, .024), .7))
    d = os.path.join(HERE, 'look', 'gear_rack-'); only = os.environ.get('LOOK', '123')
    if '1' in only: look(d + '1.png', (.4, -1.8, 1.65), (-2.15, 4.4, 1.12), 38, (1200, 760), 64)
    if '2' in only: look(d + '2.png', (-1.1, 1.1, 1.6), (-3.15, 3.9, 1.3), 40, (1200, 860), 64)
    if '3' in only: look(d + '3.png', (.7, 2.0, 1.25), (-.85, 4.6, .36), 36, (1200, 760), 64)
    if '4' in only: look(d + '4.png', (-1.35, 2.35, 1.62), (-2.62, 3.62, 1.30), 34, (1200, 860), 64)
