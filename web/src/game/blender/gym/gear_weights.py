"""Weights along the back wall: dumbbell rack, kettlebells on a low shelf, plyo boxes, medicine balls on a stand, foam rollers."""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from common import *
import common
from mathutils import Euler
from mathutils.geometry import tessellate_polygon
P = 'weights '; OUT = []; M = {}
pi, sin, cos, rad = math.pi, math.sin, math.cos, math.radians


def keep(o): OUT.append(o); return o


# ---------------------------------------------------------------- materials
class G:
    """Short way to write shader nodes."""
    def __init__(s, name, rough=.5, metal=0., coat=0.):
        s.m = bpy.data.materials.new(P + name); s.m.use_nodes = True; s.nt = s.m.node_tree; s.b = s.nt.nodes['Principled BSDF']
        s.b.inputs['Roughness'].default_value = rough; s.b.inputs['Metallic'].default_value = metal; s.b.inputs['Coat Weight'].default_value = coat; s.b.inputs['Coat Roughness'].default_value = .35
        s.pos = s.nt.nodes.new('ShaderNodeNewGeometry').outputs['Position']
    def put(s, v, sock):
        if hasattr(v, 'is_output'): s.nt.links.new(v, sock)
        else: sock.default_value = v
    def f(s, op, a, b=None, c=None):
        n = s.nt.nodes.new('ShaderNodeMath'); n.operation = op
        for i, v in enumerate((a, b, c)):
            if v is not None: s.put(v, n.inputs[i])
        return n.outputs[0]
    def v(s, op, a, b=None, scale=None):
        n = s.nt.nodes.new('ShaderNodeVectorMath'); n.operation = op; s.put(a, n.inputs[0])
        if b is not None: s.put(b, n.inputs[1])
        if scale is not None: s.put(scale, n.inputs['Scale'])
        return n.outputs[0]
    def local(s, mid, turn=0., euler=None):
        n = s.nt.nodes.new('ShaderNodeVectorRotate'); n.rotation_type = 'EULER_XYZ' if euler else 'Z_AXIS'; s.put(s.v('SUBTRACT', s.pos, tuple(mid)), n.inputs['Vector'])
        if euler: n.inputs['Rotation'].default_value = euler
        else: n.inputs['Angle'].default_value = -turn
        return n.outputs[0]
    def xyz(s, v): n = s.nt.nodes.new('ShaderNodeSeparateXYZ'); s.put(v, n.inputs[0]); return n.outputs
    def noise(s, v, scale=1., detail=4, dist=0., rough=.55):
        n = s.nt.nodes.new('ShaderNodeTexNoise'); s.put(v, n.inputs['Vector']); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = detail; n.inputs['Distortion'].default_value = dist; n.inputs['Roughness'].default_value = rough; return n.outputs[0]
    def cells(s, v, scale): n = s.nt.nodes.new('ShaderNodeTexVoronoi'); s.put(v, n.inputs['Vector']); n.inputs['Scale'].default_value = scale; return n.outputs['Distance']
    def fit(s, x, a, b, c, d, soft=False):
        n = s.nt.nodes.new('ShaderNodeMapRange'); n.interpolation_type = 'SMOOTHSTEP' if soft else 'LINEAR'; s.put(x, n.inputs[0])
        for i, k in enumerate((a, b, c, d)): n.inputs[i + 1].default_value = k
        return n.outputs[0]
    def ramp(s, x, stops, hard=False):
        n = s.nt.nodes.new('ShaderNodeValToRGB'); r = n.color_ramp; r.interpolation = 'CONSTANT' if hard else 'LINEAR'; s.put(x, n.inputs[0])
        while len(r.elements) < len(stops): r.elements.new(.5)
        for e, (p, c) in zip(r.elements, stops): e.position = p
        for e, (p, c) in zip(r.elements, stops): e.color = (*rgb(c), 1)
        return n.outputs[0]
    def done(s, color=None, height=None, rough=None):
        if color is not None: s.put(color, s.b.inputs['Base Color'])
        if rough is not None: s.put(rough, s.b.inputs['Roughness'])
        if height is not None:
            n = s.nt.nodes.new('ShaderNodeBump'); n.inputs['Strength'].default_value = 1; n.inputs['Distance'].default_value = 1; s.put(height, n.inputs['Height']); s.nt.links.new(n.outputs[0], s.b.inputs['Normal'])
        return s.m


def materials():
    M.clear()
    M['steel'] = mat(P + 'steel', '#27282b', .46, 0, vary=(5, .14), bump=('noise', 700, .00018))
    M['graphite'] = mat(P + 'graphite', '#3a3b3f', .44, .25, vary=(5, .12), bump=('noise', 700, .00015))
    M['titan'] = mat(P + 'titanium', '#b3aba0', .42, .82, vary=(9, .08), bump=('noise', 900, .00012))
    M['cap'] = mat(P + 'brushed cap', '#c2beb8', .3, .9, vary=(30, .1), bump=('noise', 1500, .0001))
    M['chrome'] = mat(P + 'knurled chrome', '#b9b9ba', .27, .95, bump=('cells', 620, .0006))
    M['bolt'] = mat(P + 'bolt', '#8e8c89', .32, .9)
    M['urethane'] = mat(P + 'urethane', '#1d1e20', .4, 0, vary=(14, .16), bump=('noise', 420, .00016), coat=.12)
    M['rubber'] = mat(P + 'rubber', '#1b1c1e', .72, 0, vary=(20, .14), bump=('noise', 500, .0004))
    M['cast'] = mat(P + 'cast powder coat', '#222326', .5, 0, vary=(11, .16), bump=('noise', 520, .0005))
    M['white'] = mat(P + 'off white', '#f4f1ec', .5)
    M['orange'] = mat(P + 'orange', '#ff7a1f', .42)
    M['ink'] = mat(P + 'black print', '#1c1c1e', .55)
    M['dark'] = mat(P + 'inside', '#0b0b0c', .9)


def birch(name, mid, turn, grain):
    """Pale birch veneer. grain: 0 = along the box's x, 1 = along its y."""
    g = G(name, .46, coat=.12); v = g.local(mid, turn); s = [24., 24., 24.]; s[grain] = 1.15; k = [150., 150., 150.]; k[grain] = 2.6
    big = g.noise(g.v('MULTIPLY', v, tuple(s)), 1., 5, .9); fine = g.noise(g.v('MULTIPLY', v, tuple(k)), 1., 3); wide = g.noise(v, 2.6, 2)
    c = g.ramp(big, [(.26, '#b88f60'), (.42, '#cfac7e'), (.56, '#dcbf95'), (.78, '#e6d0ad')]); c = g.v('SCALE', c, scale=g.f('MULTIPLY', g.fit(fine, .3, .7, .82, 1.1), g.fit(wide, .3, .7, .9, 1.08)))
    return g.done(c, g.f('MULTIPLY', fine, .00025))


def ply(name, mid, turn, axis, half, t):
    """The cut edge of plywood: light and dark layers. axis: the direction through the sheet."""
    g = G(name, .6); v = g.local(mid, turn); c = g.xyz(v)[axis]; d = g.f('DIVIDE', g.f('SUBTRACT', half, g.f('ABSOLUTE', c)), t); band = g.f('MODULO', g.f('FLOOR', g.f('MULTIPLY', d, 7.)), 2.)
    c = g.ramp(band, [(0, '#c69c68'), (.5, '#6f4826')], True); n = g.noise(v, 160, 3); return g.done(g.v('SCALE', c, scale=g.fit(n, .3, .7, .78, 1.12)), g.f('MULTIPLY', band, -.0004))


def ballmat(name, mid, euler, kind):
    g = G(name, .62 if kind == 'grip' else .5, coat=.05); v = g.local(mid, euler=euler); x, y, z = (g.f('ABSOLUTE', k) for k in g.xyz(v)); xx, yy, zz = g.xyz(v)
    if kind == 'grip':   # moulded rubber: pebbled, with two smooth channels around it
        seam = g.f('MINIMUM', x, z); groove = g.fit(seam, .002, .0065, 0, 1, True); peb = g.fit(g.cells(v, 95), .1, .55, 1, 0, True); n = g.noise(v, 9, 3)
        c = g.v('SCALE', g.ramp(peb, [(0, '#17181a'), (1, '#2a2b2e')]), scale=g.f('MULTIPLY', g.fit(n, .3, .7, .86, 1.14), g.fit(groove, 0, 1, .4, 1)))
        return g.done(c, g.f('ADD', g.f('MULTIPLY', groove, .0035), g.f('MULTIPLY', g.f('MULTIPLY', peb, groove), .0016)))
    seam = g.f('MINIMUM', x, g.f('MINIMUM', y, z)); groove = g.fit(seam, .0008, .0055, 0, 1, True)   # stitched leather: eight panels in two tones
    tone = g.f('GREATER_THAN', g.f('MULTIPLY', xx, g.f('MULTIPLY', yy, zz)), 0.); dash = g.f('GREATER_THAN', g.f('SINE', g.f('MULTIPLY', g.f('ADD', xx, g.f('ADD', yy, zz)), 620.)), -.2)
    line = g.f('MULTIPLY', g.f('LESS_THAN', g.f('ABSOLUTE', g.f('SUBTRACT', seam, .0095)), .0011), dash); n = g.noise(v, 11, 4); grain = g.noise(v, 240, 3)
    c = g.v('SCALE', g.ramp(tone, [(0, '#202123'), (.5, '#3b3c40')], True), scale=g.f('MULTIPLY', g.fit(n, .3, .7, .84, 1.14), g.fit(groove, 0, 1, .35, 1)))
    c = g.v('ADD', c, g.v('SCALE', (.13, .127, .12), scale=line)); return g.done(c, g.f('ADD', g.f('MULTIPLY', groove, .004), g.f('ADD', g.f('MULTIPLY', grain, .0008), g.f('MULTIPLY', line, .0006))))


def rollmat(name, mid, color, blocks):
    g = G(name, .7); v = g.local(mid); x, y, z = g.xyz(v); n = g.cells(v, 210); w = g.noise(v, 8, 3); c = g.ramp(n, [(.0, color), (.55, color), (.9, '#4a4b4f')]); h = g.f('MULTIPLY', n, -.0007)
    if blocks:
        a = g.f('MULTIPLY', g.f('ARCTAN2', y, x), blocks / (2 * pi)); d = g.f('ABSOLUTE', g.f('SUBTRACT', g.f('FRACT', g.f('ADD', a, 10.)), .5)); k = g.fit(d, .05, .1, 0, 1, True); c = g.v('SCALE', c, scale=g.fit(k, 0, 1, .4, 1)); h = g.f('ADD', h, g.f('MULTIPLY', k, .004))
    return g.done(g.v('SCALE', c, scale=g.fit(w, .3, .7, .85, 1.15)), h)


# ---------------------------------------------------------------- shapes
def fillet(pts, r, n=3, closed=False):
    """A line of points with its corners rounded."""
    P_ = [np.array(p, float) for p in pts]; out = []; N = len(P_)
    for i, c in enumerate(P_):
        if not closed and i in (0, N - 1): out.append(c); continue
        a, b = P_[i - 1], P_[(i + 1) % N]; q = min(r, np.linalg.norm(a - c) * .49, np.linalg.norm(b - c) * .49); s = c + q * (a - c) / np.linalg.norm(a - c); e = c + q * (b - c) / np.linalg.norm(b - c)
        out += [(1 - t) ** 2 * s + 2 * t * (1 - t) * c + t * t * e for t in np.linspace(0, 1, n + 1)]
    return np.array(out)


def strip(path, t):
    """The outline of a bent sheet of thickness t."""
    p = np.array(path, float); d = np.gradient(p, axis=0); d /= np.linalg.norm(d, axis=1, keepdims=True); n = np.stack([-d[:, 1], d[:, 0]], 1) * t / 2; return np.concatenate([p + n, (p - n)[::-1]])


def sweep(name, sec, x0, x1, m, ends=True, angle=40):
    """A cross section of (y, z) points pulled along x."""
    bm = bmesh.new(); A = [bm.verts.new((x0, *p)) for p in sec]; B = [bm.verts.new((x1, *p)) for p in sec]; n = len(sec)
    for i in range(n): bm.faces.new((A[i], A[(i + 1) % n], B[(i + 1) % n], B[i]))
    if ends: bm.faces.new(A[::-1]); bm.faces.new(B)
    o = common._finish(bm, P + name, m, True, (0, 0, 0), None); return keep(o)


def bx(name, at, size, m, bevel=.004, lean=0., turn=0., seg=1, drop=()):
    o = box(P + name, at, size, m, bevel, turn, seg, drop); o.rotation_euler = (lean, 0, turn); return keep(o)


def bar(name, a, b, w, d, m, bevel=.005, drop=()):
    """A square tube from a to b in the y-z plane. w: along x."""
    a, b = Vector(a), Vector(b); v = b - a; return bx(name, (a + b) / 2, (w, d, v.length), m, bevel, lean=-math.atan2(v.y, v.z), drop=drop)


def bolt(at, axis, r=.009):
    """Washer and hex head in one."""
    keep(lathe(P + 'washer', [(r * 1.5, .001), (r * .9, .0024)], M['bolt'], at, axis, 9)); keep(lathe(P + 'bolt', [(r, .0022), (r, .0075), (r * .8, .009), (0, .009)], M['bolt'], at, axis, 6))


def glyphs(body, size, res=2):
    c = bpy.data.curves.new('t', 'FONT'); c.body = body; c.size = size; c.align_x = c.align_y = 'CENTER'; c.resolution_u = res; c.font = bpy.data.fonts.load('/System/Library/Fonts/Supplemental/Arial Bold.ttf', check_existing=True)
    o = bpy.data.objects.new('t', c); bpy.context.scene.collection.objects.link(o); me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(o); bpy.data.curves.remove(c); bm = bmesh.new(); bm.from_mesh(me); bpy.data.meshes.remove(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6); xs, ys = [v.co.x for v in bm.verts], [v.co.y for v in bm.verts]; bmesh.ops.translate(bm, verts=bm.verts, vec=(-(min(xs) + max(xs)) / 2, -(min(ys) + max(ys)) / 2, 0)); return bm


def _text(bm, name, m):
    me = bpy.data.meshes.new(P + name); bm.to_mesh(me); bm.free(); me.materials.clear(); me.materials.append(m); o = bpy.data.objects.new(P + name, me); bpy.context.scene.collection.objects.link(o); return keep(o)


def word(name, body, size, at, R, m, res=2):
    """Flat print. R: 3x3 rotation, print looks along its z."""
    bm = glyphs(body, size, res); bm.transform(Matrix.Translation(at) @ R.to_4x4()); return _text(bm, name, m)


def wrap(name, body, size, x, z, sdf, m, base, y0, step=.013, off=.0011, res=2):
    """Print laid on a rounded front. sdf is in the thing's own space, base its place in the room."""
    bm = glyphs(body, size, res)
    for ax in (0, 1):
        for k in np.arange(-8, 9) * step:
            no = [0, 0, 0]; no[ax] = 1; co = [0, 0, 0]; co[ax] = k; bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no, dist=1e-5)
    q = np.array([(v.co.x + x, y0, v.co.y + z) for v in bm.verts])
    for _ in range(50): q[:, 1] += sdf(q) * .95
    for v, p in zip(bm.verts, q): v.co = (p[0] + base[0], p[1] - off + base[1], p[2] + base[2])
    return _text(bm, name, m)


def nets(sdf, lo, hi, cell):
    """Surface nets: a clean skin of quads around a distance function."""
    n = np.ceil((np.array(hi) - lo) / cell).astype(int) + 1; ax = [lo[i] + np.arange(n[i]) * cell for i in range(3)]; g = np.stack(np.meshgrid(*ax, indexing='ij'), -1); D = sdf(g.reshape(-1, 3)).reshape(n); cn = n - 1
    S = np.zeros((int(np.prod(cn)), 3)); C = np.zeros(int(np.prod(cn))); Q = []; cid = lambda i, j, k: (i * cn[1] + j) * cn[2] + k
    for a in range(3):
        b, c = (a + 1) % 3, (a + 2) % 3; s0 = [slice(None)] * 3; s1 = list(s0); s0[a] = slice(0, -1); s1[a] = slice(1, None); d0, d1 = D[tuple(s0)], D[tuple(s1)]; I = np.argwhere((d0 < 0) != (d1 < 0)); I = I[(I[:, b] > 0) & (I[:, c] > 0) & (I[:, b] < cn[b]) & (I[:, c] < cn[c])]
        e0, e1 = d0[tuple(I.T)], d1[tuple(I.T)]; p = np.array(lo) + I * cell; p[:, a] += e0 / (e0 - e1) * cell; q = []
        for db, dc in ((1, 1), (0, 1), (0, 0), (1, 0)): J = I.copy(); J[:, b] -= db; J[:, c] -= dc; k = cid(*J.T); np.add.at(S, k, p); np.add.at(C, k, 1); q.append(k)
        q = np.stack(q, 1); fl = e0 > 0; q[fl] = q[fl][:, ::-1]; Q.append(q)
    Q = np.concatenate(Q); u, inv = np.unique(Q, return_inverse=True); return S[u] / C[u][:, None], inv.reshape(Q.shape)


def grad(sdf, p, e=5e-4): g = np.stack([sdf(p + e * np.eye(3)[i]) - sdf(p - e * np.eye(3)[i]) for i in range(3)], 1); return g / (np.linalg.norm(g, axis=1, keepdims=True) + 1e-12)


def smin(a, b, k): h = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b * (1 - h) + a * h - k * h * (1 - h)


# ---------------------------------------------------------------- dumbbells
def dumbbell(kg, x, y0, z0, a, roll, lift):
    k = .8 + .3 * kg / 36; R = (kg / 5200 / (2 * pi * k)) ** (1 / 3); Lh = k * R; Lg = .128; U = Vector((0, cos(a), sin(a))); W = Vector((0, -sin(a), cos(a))); at = lambda u: Vector((x, y0, z0)) + u * U + (R + lift) * W; u0 = .016; n = 24 if R > .08 else 22
    Rc, Ri = .8 * R, .6 * R; front, rear = at(u0 + Lh), at(u0 + Lh + Lg); r = .0142 + .003 * kg / 36
    keep(lathe(P + 'dumbbell head', [(R - .009, 0), (R - .002, .002), (R, .009), (R, Lh - .011), (R - .0032, Lh - .0032), (R - .011, Lh), (Rc + .0009, Lh - .0004)], M['urethane'], front, -U, n))
    keep(lathe(P + 'dumbbell ring', [(Rc, Lh - .002), (Rc - .0028, Lh + .0024), (Ri + .0028, Lh + .0024), (Ri, Lh - .002)], M['cap'], front, -U, n)); keep(lathe(P + 'dumbbell face', [(0, Lh - .0012), (Ri, Lh - .0012)], M['urethane'], front, -U, n))
    keep(lathe(P + 'dumbbell back head', [(.02, 0), (R - .009, 0), (R - .002, .002), (R, .009), (R, Lh)], M['urethane'], rear, U, 20))
    keep(lathe(P + 'dumbbell handle', [(r, .001), (r * 1.09, Lg / 2), (r, Lg - .009), (.027, Lg - .006), (.027, Lg)], M['chrome'], front, U, 10))
    word('dumbbell number', str(kg), Ri * (1.02 if kg > 9 else 1.2), at(u0 - .0004), Matrix.Rotation(pi / 2 + a, 3, 'X') @ Matrix.Rotation(roll, 3, 'Z'), M['white'])


def rack():
    X0, X1, a = 1.2, 3.5, rad(11); rng = np.random.default_rng(4); st, tt = M['steel'], M['titan']; T = .004
    for s, x in ((-1, X0 + .03), (1, X1 - .03)):
        bx('rack foot', (x, 4.8, .034), (.06, .6, .046), st, .006, drop=('-z',)); [bx('rack pad', (x, y, .0065), (.066, .075, .013), M['rubber'], .003, drop=('-z',)) for y in (4.538, 5.062)]
        lo, hi = Vector((x, 4.69, .055)), Vector((x, 4.92, 1.045)); bar('rack upright', lo, hi, .05, .085, st, .007); bar('rack brace', (x, 5.045, .05), (x, 4.845, .66), .036, .04, st, .005); b = math.atan2(hi.y - lo.y, hi.z - lo.z)
        bx('rack upright cap', hi + Vector((0, sin(b), cos(b))) * .002, (.052, .087, .008), M['rubber'], .003, lean=-b)
        bx('rack weld plate', (x, 4.69, .0605), (.058, .16, .008), st, .003); [bolt((x, y, .0645), (0, 0, 1), .008) for y in (4.625, 4.765)]
        nrm = Vector((0, -cos(b), sin(b)))   # a line of holes down the front of the post
        for i in range(13): c = lo.lerp(hi, .1 + i * .068) + nrm * .0431; keep(lathe(P + 'rack hole', [(0, 0), (.0095, 0)], M['dark'], c, nrm, 8)); keep(lathe(P + 'rack hole edge', [(.0095, 0), (.0112, .0004)], M['bolt'], c, nrm, 8))
    for y, z in ((5.0, .2), (4.985, .62)): bx('rack rear beam', (2.35, y, z), (2.2, .03, .06), st, .005)
    for (y0, z0, L, kgs) in ((4.535, .195, .39, (36, 32, 28, 24)), (4.61, .505, .335, (20, 18, 16, 14)), (4.68, .79, .3, (12, 10, 8, 6))):
        R = (kgs[0] / 5200 / (2 * pi * (.8 + .3 * kgs[0] / 36))) ** (1 / 3); lip = .3 * R + .016; to = lambda p: [(y0 + u * cos(a) - w * sin(a), z0 + u * sin(a) + w * cos(a)) for u, w in p]
        sec = strip(fillet([(-.012, lip - .002), (-.002, lip), (0, 0), (L, 0), (L, .034)], .009, 3), T); sweep('rack tray', to(sec), X0 + .063, X1 - .063, st)
        for s, x in ((-1, X0 + .0555), (1, X1 - .0555)):
            plate = fillet([(-.022, -.03), (L + .012, -.03), (L + .012, .05), (.6 * L, .055), (.3 * L, lip + .012), (-.022, lip + .012)], .016, 3, True); sweep('rack end plate', to(plate), x - .0035, x + .0035, tt)
            for du in (-.022, .022):   # bolts through the post
                u = .47 * L; yy, zz = to([(u, .012)])[0]; t = (zz - .055) / .99; bolt((X0 + .0052 if s < 0 else X1 - .0052, 4.69 + .23 * t + du * .9, zz + du * .35), (s, 0, 0), .009)
        for u, d in ((.055, .07), (L - .075, .07)): yy, zz = to([(u, T / 2 + .0025)])[0]; bx('rack liner', (2.35, yy, zz), (X1 - X0 - .14, d, .005), M['rubber'], 0, lean=a, drop=('-z',))
        n = len(kgs) * 2; w = X1 - X0 - .15
        for i in range(n):
            pair, side = divmod(i, 2); x = X0 + .075 + (pair + .5) * w / len(kgs) + (side - .5) * (w / len(kgs) * .47); dumbbell(kgs[pair], x, y0, z0, a, rng.uniform(-.09, .09), T / 2 + .005)
        if z0 > .7: yy, zz = to([(-.0092, lip * .52)])[0]; word('rack name', 'SOMATIC', .033, (2.35, yy - .0012, zz), Matrix.Rotation(pi / 2 + a - .12, 3, 'X'), M['white'])


# ---------------------------------------------------------------- kettlebells
def kettlebell(kg, R, H, rb, x, y, z0, band=False):
    zc = .85 * R; hw = .715 * R; zb = zc + .5 * R; hh = H - rb - zb; e = 2 / 2.75; th = np.linspace(0, pi, 27); s = np.abs(np.sin(th)) ** e; px = hw * np.sign(np.cos(th)) * np.abs(np.cos(th)) ** e * (1 - .09 * (1 - s)); pz = zb + hh * s; pr = rb * (1 + .3 * (1 - s) ** 2); path = np.stack([px, 0 * px, pz], 1)
    def sdf(p):
        body = np.linalg.norm((p - (0, 0, zc)) * (1, 1, 1.02), axis=1) - R; h = np.full(len(p), 9.)
        for i in range(len(path) - 1): d = path[i + 1] - path[i]; t = np.clip((p - path[i]) @ d / (d @ d), 0, 1); h = np.minimum(h, np.linalg.norm(p - path[i] - t[:, None] * d, axis=1) - (pr[i] + t * (pr[i + 1] - pr[i])))
        return -smin(-smin(body, h, .017), p[:, 2], .01)
    v, f = nets(sdf, (-R - .014, -R - .014, -.016), (R + .014, R + .014, H + .016), .0068); v -= sdf(v)[:, None] * grad(sdf, v); o = put(P + f'kettlebell {kg}', v, f, M['cast'])
    d = o.modifiers.new('d', 'DECIMATE'); d.ratio = 1200 / (2 * len(f)); bpy.context.view_layer.update(); me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); o.modifiers.clear(); old = o.data; o.data = me; bpy.data.meshes.remove(old); me.name = o.name
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.delete(bm, geom=[q for q in bm.faces if all(k.co.z < .0012 for k in q.verts)], context='FACES'); bm.to_mesh(me); bm.free()
    v = np.array([k.co for k in me.vertices]); v -= .9 * sdf(v)[:, None] * grad(sdf, v); me.vertices.foreach_set('co', v.ravel()); me.shade_smooth(); me.normals_split_custom_set_from_vertices(grad(sdf, v).tolist()); me.update(); o.location = (x, y, z0); keep(o)
    wrap(f'kettlebell number {kg}', str(kg), .66 * R, 0, zc - .02 * R, sdf, M['white'], (x, y, z0), -R - .03)
    if band:
        n = 48; q = np.array([(cos(k), sin(k), zc + b * R) for b in (.315, .35, .385) for k in np.linspace(0, 2 * pi, n, endpoint=False)]); d = np.full(len(q), R + .05)
        for _ in range(40): d -= .9 * sdf(q * np.stack([d, d, d * 0 + 1], 1))
        v = q * np.stack([d + .0011, d + .0011, d * 0 + 1], 1); keep(put(P + 'kettlebell band', v, [(a * n + k, a * n + (k + 1) % n, a * n + n + (k + 1) % n, a * n + n + k) for a in (0, 1) for k in range(n)], M['orange'], True, (x, y, z0)))


def kettlebells():
    st = M['steel']; x0, x1, y, top = 3.92, 5.68, 4.85, .285
    sec = strip(fillet([(y - .2, top - .062), (y - .2, top), (y + .19, top), (y + .19, top + .05)], .011, 3), .005); sweep('shelf', sec, x0, x1, st)
    bx('shelf mat', ((x0 + x1) / 2, y - .003, top + .0055), (x1 - x0 - .03, .35, .006), M['rubber'], .002, drop=('-z',))
    for x in (x0 + .06, x1 - .06):
        for yy in (y - .155, y + .15): bx('shelf leg', (x, yy, .145), (.05, .05, .272), st, .006); bx('shelf foot', (x, yy, .005), (.09, .085, .01), st, .003, drop=('-z',)); [bolt((x + k, yy, .01), (0, 0, 1), .006) for k in (-.034, .034)]
        bx('shelf side bar', (x, y, .1), (.036, .26, .036), st, .005)
    bx('shelf back bar', ((x0 + x1) / 2, y + .15, .1), (x1 - x0 - .17, .03, .036), st, .005); bx('shelf front bar', ((x0 + x1) / 2, y - .155, .24), (x1 - x0 - .17, .03, .05), st, .005)
    for x in (x0 + .06, x1 - .06): bolt((x, y - .2032, top - .036), (0, -1, 0), .008)
    z0 = top + .0085; S = ((8, .070, .206, .0148), (12, .078, .228, .0155), (16, .086, .25, .0162), (20, .092, .266, .0168), (24, .098, .28, .0172), (32, .108, .306, .018))
    gap = (1.62 - sum(2 * s[1] for s in S)) / 5; x = 3.99
    for kg, R, H, rb in S: kettlebell(kg, R, H, rb, x + R, y - .01, z0, kg == 24); x += 2 * R + gap


# ---------------------------------------------------------------- plywood boxes
def outline(u0, u1, v0, v1, t, right=(), top=(), left=(), bottom=()):
    """Around a rectangle, against the clock. Every (a, b) steps out by t (in, when t is below 0)."""
    p = [(u0, v0)]
    for a, b in bottom: p += [(a, v0), (a, v0 - t), (b, v0 - t), (b, v0)]
    p.append((u1, v0))
    for a, b in right: p += [(u1, a), (u1 + t, a), (u1 + t, b), (u1, b)]
    p.append((u1, v1))
    for a, b in sorted(top)[::-1]: p += [(b, v1), (b, v1 + t), (a, v1 + t), (a, v1)]
    p.append((u0, v1))
    for a, b in sorted(left)[::-1]: p += [(u0, b), (u0 - t, b), (u0 - t, a), (u0, a)]
    q = []
    for k in p:
        if not q or math.dist(k, q[-1]) > 1e-6: q.append(k)
    if math.dist(q[0], q[-1]) < 1e-6: q.pop()
    n = len(q); return np.array([q[i] for i in range(n) if abs((q[i][0] - q[i - 1][0]) * (q[(i + 1) % n][1] - q[i][1]) - (q[i][1] - q[i - 1][1]) * (q[(i + 1) % n][0] - q[i][0])) > 1e-12])


def inset(p, c):
    d = np.roll(p, -1, 0) - p; d /= np.linalg.norm(d, axis=1, keepdims=True); n = np.stack([-d[:, 1], d[:, 0]], 1); m = n + np.roll(n, 1, 0); return p + c * m / (1 + (n * np.roll(n, 1, 0)).sum(1))[:, None]


def panel(name, p, frame, t, face, edge, hole=None, gap=.0006, ch=.0016):
    """A sheet with an outline p in its own (u, v). frame(u, v, depth) gives the place in the room."""
    lo, hi = p.min(0), p.max(0); a = inset(p, gap); b = inset(p, gap + ch); loops = [b]; V = [frame(*k, ch) for k in a] + [frame(*k, 0) for k in b] + [frame(*k, t) for k in a]; n = len(p); F = []
    for i in range(n):
        j = (i + 1) % n; F.append((i, j, n + j, n + i))
        if any(abs(p[i][k] - e[k]) < 1e-6 and abs(p[j][k] - e[k]) < 1e-6 for k in (0, 1) for e in (lo, hi)): F.append((2 * n + i, 2 * n + j, j, i))
    if hole is not None:
        h1, h2, q, z = inset(hole, ch * 1.6), hole, len(hole), len(V); V += [frame(*k, 0) for k in inset(hole, -ch * 1.6)] + [frame(*k, ch * 1.6) for k in h2] + [frame(*k, t) for k in h2]; loops.append(inset(hole, -ch * 1.6))
        for i in range(q): j = (i + 1) % q; F += [(z + i, z + j, z + q + j, z + q + i), (z + q + i, z + q + j, z + 2 * q + j, z + 2 * q + i)]
    flat = [k for l in loops for k in l]; tri = tessellate_polygon([[Vector((*k, 0)) for k in l] for l in loops]); tri = [x if np.cross(flat[x[1]] - flat[x[0]], flat[x[2]] - flat[x[0]]) > 0 else x[::-1] for x in tri]
    keep(put(P + name + ' face', [frame(*k, 0) for k in flat], tri, face)); keep(put(P + name + ' edge', V, F, edge))


def fingers(L, start=0., size=.155): n = max(2, round((L - start) / size)); s = (L - start) / n; return [(start + (i + .27) * s, start + (i + .73) * s) for i in range(n)]


def plybox(name, W, D, H, at, turn, number):
    t = .022; B = Matrix.Translation(at) @ Matrix.Rotation(turn, 4, 'Z'); mid = Vector(at) + Vector((0, 0, H / 2)); w, d = W / 2, D / 2; f0 = birch(name + ' birch', mid, turn, 0); f1 = birch(name + ' birch side', mid, turn, 1); ex, ey, ez = (ply(name + ' ply ' + 'xyz'[i], mid, turn, i, (w, d, H / 2)[i], t) for i in range(3)); go = lambda x, y, z: tuple(B @ Vector((x, y, z)))
    up = fingers(H - t); across = [(a - w + t, b - w + t) for a, b in fingers(W - 2 * t)]; deep = [(a - d + t, b - d + t) for a, b in fingers(D - 2 * t)]; rest = []; k = -d + t
    for a, b in deep: rest.append((k, a)); k = b
    rest.append((k, d - t))
    def oval(u, v, l=.115, h=.036, n=7): a = np.linspace(-pi / 2, pi / 2, n); r = h / 2; return np.array([(u + (l / 2 - r) + r * cos(q), v + r * sin(q)) for q in a] + [(u - (l / 2 - r) - r * cos(q), v - r * sin(q)) for q in a])
    hz = H - .15
    panel(name + ' front', outline(-w, w, 0, H, -t, right=up, top=across, left=up), lambda u, v, e: go(u, -d + e, v), t, f0, ey, oval(0, hz))
    panel(name + ' right', outline(-d + t, d, 0, H - t, t, left=up, top=deep), lambda u, v, e: go(w - e, u, v), t, f1, ex, oval(0, hz)); panel(name + ' left', outline(-d, d - t, 0, H - t, t, right=[k for k in up], top=[(-b, -a) for a, b in deep][::-1]), lambda u, v, e: go(-w + e, -u, v), t, f1, ex)
    panel(name + ' top', outline(-w + t, w - t, -d + t, d - t, t, bottom=across, left=rest, right=rest), lambda u, v, e: go(u, v, H - e), t, f0, ez)
    keep(put(P + name + ' back', [go(w, d, 0), go(-w, d, 0), go(-w, d, H - t), go(w, d, H - t)], [(0, 1, 2, 3)], f0))
    keep(put(P + name + ' hole front', [go(-.13, -d + .05, hz - .08), go(.13, -d + .05, hz - .08), go(.13, -d + .05, hz + .08), go(-.13, -d + .05, hz + .08)], [(0, 1, 2, 3)], M['dark'])); keep(put(P + name + ' hole right', [go(w - .05, -.13, hz - .08), go(w - .05, .13, hz - .08), go(w - .05, .13, hz + .08), go(w - .05, -.13, hz + .08)], [(0, 1, 2, 3)], M['dark']))
    F, S = B.to_3x3() @ Vector((0, -1, 0)), B.to_3x3() @ Vector((1, 0, 0)); solid = [.5 * (a[1] + b[0]) for a, b in zip(up, up[1:])]; sa = [.5 * (a[1] + b[0]) for a, b in zip(across, across[1:])]
    spots = [((q * (w - t / 2), -d, z), F) for q in (-1, 1) for z in solid + [H - t / 2, .03]] + [((x, -d, H - t / 2), F) for x in sa] + [((w, -d + t + .02, .5 * (a + b)), S) for a, b in up] + [((w, d - .03, .5 * (a + b)), S) for a, b in up]
    for p, n in spots: c = Vector(go(*p)); keep(lathe(P + 'box screw rim', [(.0058, .0003), (.0036, .0006)], M['ink'], c, n, 7)); keep(lathe(P + 'box screw', [(.0037, .0007), (0, .0007)], M['bolt'], c, n, 7))
    z = H * .36; r = (Matrix.Rotation(turn, 3, 'Z') @ Matrix.Rotation(pi / 2, 3, 'X')); lab = fillet([(-.115, z - .058), (.115, z - .058), (.115, z + .058), (-.115, z + .058)], .012, 4, True); keep(put(P + name + ' label', [go(u, -d - .0007, v) for u, v in lab], [tuple(range(len(lab)))], M['ink']))
    word(name + ' number', number, .088, go(0, -d - .0016, z + .013), r, M['white'], 3); word(name + ' name', 'SOMATIC', .0225, go(0, -d - .0016, z - .038), r, M['white'], 2)


def boxes():
    plybox('box a', .76, .61, .51, (-6.2, 4.5, 0), rad(3), '50'); plybox('box b', .76, .51, .61, (-6.17, 4.49, .51), rad(-7), '60'); plybox('box c', .61, .51, .76, (-5.36, 4.42, 0), rad(14), '75')


# ---------------------------------------------------------------- medicine balls and rollers
def balls():
    st = M['steel']; X, Y, YP = 6.35, 4.75, 5.0
    bx('stand post', (X, YP, .8), (.06, .06, 1.5), st, .007); bx('stand cap', (X, YP, 1.553), (.062, .062, .008), M['rubber'], .003)
    bx('stand foot', (X, 4.79, .037), (.06, .5, .05), st, .006); [(bx('stand cross foot', (X, y, .037), (l, .06, .05), st, .006), [bx('stand pad', (X + s * (l / 2 - .03), y, .0065), (.064, .066, .013), M['rubber'], .003, drop=('-z',)) for s in (-1, 1)]) for y, l in ((4.525, .5), (5.035, .5))]
    bx('stand weld plate', (X, YP - .005, .066), (.13, .13, .008), st, .003); [bolt((X + s * .05, YP - .055, .07), (0, 0, 1), .007) for s in (-1, 1)]
    for i, (R, z, kg, kind, e) in enumerate(((.175, .15, '10', 'grip', (.6, -.5, .62, .35)), (.165, .53, '8', 'panel', (.55, -.6, .58, -.3)), (.15, .89, '6', 'grip', (.66, -.45, .58, 1.2)), (.14, 1.22, '4', 'panel', (.6, -.55, .55, .8)))):
        to = Vector(e[:3]).normalized(); e = tuple((Matrix.Rotation(e[3], 3, to) @ Vector((0, -1, 0)).rotation_difference(to).to_matrix()).to_euler()); rr = .68 * R; c = (X, Y, z + math.sqrt((R + .008) ** 2 - rr ** 2)); th = np.linspace(0, 2 * pi, 26, endpoint=False); keep(tube(P + 'stand ring', [(X + rr * cos(k), Y + rr * sin(k), z) for k in th], .008, M['titan'], 6, True))
        bx('stand arm', (X, (Y + rr + YP - .03) / 2, z), (.05, YP - .03 - Y - rr + .01, .01), st, .003); q = [(YP - .03, z - .005), (YP - .03, z - .075), (Y + rr + .012, z - .005)]; sweep('stand gusset', q, X - .004, X + .004, st)
        for s in (-1, 1): bolt((X + s * .0305, YP, z - .02), (s, 0, 0), .007)
        prof = [(R * sin(k), -R * cos(k)) for k in np.linspace(0, pi, 17)]; prof[0] = (0, -R); prof[-1] = (0, R); keep(lathe(P + 'ball ' + kg, prof, ballmat('ball ' + kg, c, e, kind), c, sides=30))
        s = lambda p, R=R: np.linalg.norm(p, axis=1) - R; wrap('ball number ' + kg, kg, .46 * R, 0, .04 * R, s, M['white'], c, -R - .02, .015, .0022)
    for name, (x, y), R, H, col, blocks in (('roller a', (6.8, 4.83), .07, .46, '#1f2022', 10), ('roller b', (6.96, 4.69), .066, .33, '#303135', 0)):
        g = [(R - .006, 0), (R, .006)]
        if blocks:
            for k in range(1, 7): z = H * k / 7; g += [(R, z - .006), (R - .004, z - .003), (R - .004, z + .003), (R, z + .006)]
        g += [(R, H - .008), (R - .0025, H - .0025), (R - .008, H), (.05, H)]; keep(lathe(P + name, g, rollmat(name, (x, y, 0), col, blocks), (x, y, 0), sides=24))
        keep(lathe(P + name + ' core', [(.0505, H - .0004), (.049, H + .0012), (.045, H + .0012), (.044, H - .002)], M['orange' if blocks else 'graphite'], (x, y, 0), sides=28)); keep(lathe(P + name + ' inside', [(.044, H - .002), (.044, H - .12), (0, H - .12)], M['dark'], (x, y, 0), sides=20))


def build():
    OUT.clear(); materials(); t = time.time()
    for f in (rack, kettlebells, boxes, balls): f(); print(f.__name__, 'tris so far', tris(OUT), round(time.time() - t, 1), 's')
    return list(OUT)


if __name__ == '__main__':
    fresh().cycles.device = 'CPU'; objs = build(); print('objects', len(objs), 'tris', tris(objs)); print('bad', [o.name for o in objs if len(o.data.materials) != 1 or o.parent or o.modifiers or not o.name.startswith(P)])
    n = {}
    for o in objs: k = o.name[len(P):].split('.')[0].rstrip('0123456789 '); n[k] = n.get(k, 0) + tris([o])
    print(sorted(((v, k) for k, v in n.items()), reverse=True)[:22])
    L = os.path.join(HERE, 'look', 'gear_weights-%d.png'); wall = put('look wall', [(-9, 5.2, 0), (9, 5.2, 0), (9, 5.2, 5.4), (-9, 5.2, 5.4)], [(0, 1, 2, 3)], mat('look wall', '#3a3a3d', .8))
    def again():
        for o in list(bpy.data.objects):
            if o.name.startswith('look floor') or o.type == 'LIGHT': bpy.data.objects.remove(o)
    shots = {1: ((1.6, .6, 1.6), (2.35, 4.8, .55), 32), 2: ((4.2, .6, 1.6), (5.35, 4.8, .7), 34), 3: ((-4.6, .6, 1.6), (-5.85, 4.45, .6), 28), 4: ((1.9, 2.9, 1.1), (2.0, 4.7, .55), 32), 5: ((4.7, 3.2, 1.), (4.95, 4.85, .4), 34), 6: ((-5.1, 2.7, 1.3), (-5.7, 4.3, .6), 34), 7: ((6., 3., 1.3), (6.5, 4.8, .75), 40)}
    want = [int(k) for k in sys.argv[sys.argv.index('--') + 1:]] if '--' in sys.argv else [1, 2, 3]
    for i in want: again(); e, t, v = shots[i]; look(L % i, e, t, v, samples=32)
