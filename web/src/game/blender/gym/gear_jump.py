"""Jump gear along the wall x = +7.2: wall bars, a vertical jump tester, a cart of basketballs, a battle rope and speed ropes."""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from common import *
import common
from mathutils import Euler

TO_ROOM = (math.pi / 2, 0, -math.pi / 2)   # a text or plate that faces -x


# ---------------------------------------------------------------- small node helpers
class G:
    """Short way to write shader maths."""
    def __init__(s, name):
        s.m = bpy.data.materials.new(name); s.m.use_nodes = True; s.nt = s.m.node_tree; s.N = s.nt.nodes; s.L = s.nt.links.new; s.b = s.N['Principled BSDF']
    def _in(s, sock, v):
        if v is None: return
        if hasattr(v, 'links'): s.L(v, sock)
        else: sock.default_value = v
    def f(s, op, a, b=None, c=None, clamp=False):
        n = s.N.new('ShaderNodeMath'); n.operation = op; n.use_clamp = clamp
        for i, v in enumerate((a, b, c)): s._in(n.inputs[i], v)
        return n.outputs[0]
    def v(s, op, a, b=None, out=0):
        n = s.N.new('ShaderNodeVectorMath'); n.operation = op; s._in(n.inputs[0], a); s._in(n.inputs[1], b); return n.outputs[out]
    def scale(s, a, k): n = s.N.new('ShaderNodeVectorMath'); n.operation = 'SCALE'; s._in(n.inputs[0], a); s._in(n.inputs['Scale'], k); return n.outputs[0]
    def xyz(s, a): n = s.N.new('ShaderNodeSeparateXYZ'); s._in(n.inputs[0], a); return n.outputs
    def pos(s): return s.N.new('ShaderNodeNewGeometry').outputs['Position']
    def attr(s, name): n = s.N.new('ShaderNodeAttribute'); n.attribute_type = 'GEOMETRY'; n.attribute_name = name; return n.outputs['Vector']
    def noise(s, vec, scale=1., detail=4., rough=.55): n = s.N.new('ShaderNodeTexNoise'); s._in(n.inputs['Vector'], vec); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = detail; n.inputs['Roughness'].default_value = rough; return n.outputs[0]
    def cells(s, vec, scale): n = s.N.new('ShaderNodeTexVoronoi'); s._in(n.inputs['Vector'], vec); n.inputs['Scale'].default_value = scale; return n.outputs['Distance']
    def ramp(s, x, a, b, lo=0., hi=1., smooth=True):
        n = s.N.new('ShaderNodeMapRange'); n.interpolation_type = 'SMOOTHSTEP' if smooth else 'LINEAR'; s._in(n.inputs['Value'], x)
        for k, q in (('From Min', a), ('From Max', b), ('To Min', lo), ('To Max', hi)): n.inputs[k].default_value = q
        return n.outputs[0]
    def mix(s, t, a, b):
        n = s.N.new('ShaderNodeMix'); n.data_type = 'RGBA'; s._in(n.inputs[0], t)
        for i, q in ((6, a), (7, b)): s._in(n.inputs[i], (*q, 1) if isinstance(q, tuple) else q)
        return n.outputs[2]
    def bump(s, h): n = s.N.new('ShaderNodeBump'); n.inputs['Strength'].default_value = 1; n.inputs['Distance'].default_value = 1; s._in(n.inputs['Height'], h); s.L(n.outputs[0], s.b.inputs['Normal'])
    def done(s, color=None, rough=None, coat=0.):
        s._in(s.b.inputs['Base Color'], (*color, 1) if isinstance(color, tuple) else color); s._in(s.b.inputs['Roughness'], rough); s.b.inputs['Coat Weight'].default_value = coat; s.b.inputs['Coat Roughness'].default_value = .28
        MATS[s.m.name] = s.m; return s.m


def have(name): return MATS[name] if name in MATS and MATS[name].name in bpy.data.materials else None


def ash(axis, k):
    """Oiled ash. axis: the way the grain runs. k: which of six tones."""
    name = f'jump ash {axis} {k}'
    if have(name): return have(name)
    tone = (1., .80, 1.14, .90, 1.06, .72)[k]; g = G(name); st = {'y': (1, .045, 1), 'z': (1, 1, .045)}[axis]
    p = g.v('ADD', g.v('MULTIPLY', g.pos(), st), (k * 3.7, k * 1.3, k * 2.1))
    rings = g.f('MULTIPLY_ADD', g.f('SINE', g.f('MULTIPLY', g.noise(p, 9, 2, .5), 74)), .5, .5); rings = g.f('POWER', rings, 1.7)
    streak = g.ramp(g.noise(p, 95, 5, .6), .32, .70); pores = g.ramp(g.noise(p, 420, 2, .5), .56, .70); broad = g.noise(g.pos(), 2.2, 2)
    light, mid, dark = [tuple(c * tone for c in q) for q in ((.60, .355, .150), (.345, .170, .060), (.155, .066, .022))]
    c = g.mix(g.f('MULTIPLY', rings, .72), light, mid); c = g.mix(g.f('MULTIPLY', streak, .50), c, mid); c = g.mix(g.f('MULTIPLY', pores, .55), c, dark)
    c = g.scale(c, g.ramp(broad, .3, .7, .86, 1.12))
    g.bump(g.f('MULTIPLY', g.f('ADD', g.f('MULTIPLY', pores, -1), g.f('MULTIPLY', rings, -.4)), .00022))
    return g.done(c, g.ramp(streak, 0, 1, .34, .50), .22)


def leather(k):
    """Pebbled ball leather with its black seams, worked out from the ball's own coordinates (kept in the mesh as 'ball')."""
    name = f'jump leather {k}'
    if have(name): return have(name)
    base = ((.50, .158, .044), (.43, .128, .036), (.56, .188, .056))[k]; g = G(name); p = g.v('NORMALIZE', g.attr('ball')); x, y, z = g.xyz(p)[:3]
    ax, az = g.f('ABSOLUTE', x), g.f('ABSOLUTE', z); y2, z2 = g.f('MULTIPLY', y, y), g.f('MULTIPLY', z, z)
    turn = g.f('DIVIDE', g.f('SUBTRACT', y2, z2), g.f('MAXIMUM', g.f('ADD', y2, z2), 1e-4)); curve = g.f('MULTIPLY_ADD', turn, -.20, .57)
    d = g.f('MINIMUM', g.f('MINIMUM', ax, az), g.f('MULTIPLY', g.f('ABSOLUTE', g.f('SUBTRACT', ax, curve)), .93))
    skin = g.ramp(d, .021, .034); dip = g.ramp(d, .016, .060); peb = g.ramp(g.cells(p, 46), .1, .62, 1, 0)
    wear = g.noise(p, 2.6, 5, .6); c = g.scale(base, g.f('MULTIPLY', g.ramp(wear, .3, .7, .80, 1.16), g.ramp(peb, 0, 1, .66, 1.08)))
    c = g.mix(skin, (.011, .010, .010), c)
    g.bump(g.f('ADD', g.f('MULTIPLY', dip, .0022), g.f('MULTIPLY', g.f('MULTIPLY', peb, skin), .00042)))
    return g.done(c, g.f('ADD', g.ramp(wear, .3, .7, .40, .56), g.f('MULTIPLY', g.f('SUBTRACT', 1, skin), .12)))


def rope_mat():
    """Three thick black strands laid around each other, one with an orange thread in it. Reads 'rope' = (around 0..1, metres along)."""
    if have('jump rope'): return have('jump rope')
    g = G('jump rope'); u, v, _ = g.xyz(g.attr('rope'))[:3]; ph = g.f('SUBTRACT', g.f('MULTIPLY', u, 3), g.f('DIVIDE', v, .135)); s = g.f('FRACT', ph); which = g.f('FLOORED_MODULO', g.f('FLOOR', ph), 3)
    h = g.f('POWER', g.f('SINE', g.f('MULTIPLY', s, math.pi)), .55); fib = g.f('MULTIPLY_ADD', g.f('SINE', g.f('MULTIPLY', g.f('ADD', g.f('MULTIPLY', s, 9), g.f('MULTIPLY', v, 260)), 2)), .5, .5)
    line = g.f('MULTIPLY', g.f('LESS_THAN', which, .5), g.f('LESS_THAN', g.f('ABSOLUTE', g.f('SUBTRACT', s, .5)), .055))
    c = g.scale((.030, .030, .032), g.f('MULTIPLY', g.ramp(h, .15, 1, .22, 1.25), g.ramp(fib, 0, 1, .82, 1.15))); c = g.mix(g.f('MULTIPLY', line, .8), c, rgb('#e8661a'))
    g.bump(g.f('ADD', g.f('MULTIPLY', h, .0075), g.f('MULTIPLY', fib, .0004)))
    return g.done(c, .62)


def powder(): return mat('jump powder', '#26272a', .43, vary=(8, .16), bump=('noise', 1100, .00010))
def bare(): return mat('jump bare metal', (.47, .455, .43), .33, 1., vary=(16, .13), bump=('brush', 800, .00005))
def rubber(): return mat('jump rubber', '#1c1d1f', .74, vary=(26, .2), bump=('noise', 700, .0002))
def white(): return mat('jump white', (.80, .775, .735), .42, vary=(20, .05))
def orange(): return mat('jump orange', '#ff7a1f', .42, vary=(20, .06))
def ink(): return mat('jump ink', (.012, .011, .011), .5)


# ---------------------------------------------------------------- shapes
def slab(name, pts, h, m, bevel=.002, seg=1, at=(0, 0, 0), rot=None, angle=40):
    """A flat outline (x, y), made h thick along z, with its two rims rounded."""
    bm = bmesh.new(); lo = [bm.verts.new((x, y, 0)) for x, y in pts]; hi = [bm.verts.new((x, y, h)) for x, y in pts]; n = len(pts); bm.faces.new(lo[::-1]); bm.faces.new(hi)
    for i in range(n): j = (i + 1) % n; bm.faces.new((lo[i], lo[j], hi[j], hi[i]))
    if bevel: bmesh.ops.bevel(bm, geom=[e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-6], offset=bevel, segments=seg, profile=.5, affect='EDGES', clamp_overlap=True)
    return common._finish(bm, name, m, True, at, rot)


def corners(pts, n=4):
    """Rounds the corners of an outline. pts: (x, y, radius)."""
    out = []
    for i, (x, y, r) in enumerate(pts):
        if r <= 0: out.append((x, y)); continue
        p = Vector((x, y)); a = Vector(pts[i - 1][:2]) - p; b = Vector(pts[(i + 1) % len(pts)][:2]) - p; a.normalize(); b.normalize(); half = a.angle(b) / 2; t = r / math.tan(half); c = p + (a + b).normalized() * (r / math.sin(half)); s, e = p + a * t - c, p + b * t - c; w = s.angle_signed(e)
        for k in range(n + 1): q = -w * k / n; out.append((c.x + s.x * math.cos(q) - s.y * math.sin(q), c.y + s.x * math.sin(q) + s.y * math.cos(q)))
    return out


def bend(pts, r, n=5):
    """A path of straight bars with round bends, in 3D."""
    P = [Vector(p) for p in pts]; out = [P[0]]
    for a, p, b in zip(P, P[1:], P[2:]):
        u, v = (a - p).normalized(), (b - p).normalized(); half = u.angle(v) / 2; t = r / math.tan(half); c = p + (u + v).normalized() * (r / math.sin(half)); s, e = p + u * t - c, p + v * t - c
        for k in range(n + 1): q = s if k == 0 else e if k == n else s.slerp(e, k / n).normalized() * r; out.append(c + q)
    return out + [P[-1]]


def curve(pts, n):
    """A smooth line through points."""
    P = np.array(pts, float); Q = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]]); out = []
    for i in range(len(P) - 1):
        a, b, c, d = Q[i:i + 4]
        for t in np.linspace(0, 1, n, endpoint=False): out.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return np.array(out + [P[-1]])


def merge(name, objs):
    """Many small parts of one material as one object."""
    bm = bmesh.new(); m = objs[0].data.materials[0]
    for o in objs:
        me = o.data; me.transform(Matrix.LocRotScale(o.location, o.rotation_euler, o.scale)); bm.from_mesh(me); bpy.data.objects.remove(o); bpy.data.meshes.remove(me)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); me.materials.clear(); me.materials.append(m); o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); return o


def bolt(at, axis, r=.008, m=None, washer=True):
    h = r * .75; out = [lathe('jump bolt', [(r, 0), (r, h * .75), (r * .86, h), (0, h)], m or bare(), at, axis, 6)]
    if washer: out.append(lathe('jump bolt', [(r * 1.65, 0), (r * 1.6, r * .22), (r * .8, r * .24)], m or bare(), at, axis, 10))
    return out


def flat(name, body, size, at, rot, m, bold=True, res=1):
    """Printed letters: no thickness, few points."""
    c = bpy.data.curves.new(name, 'FONT'); c.body = body; c.size = size; c.align_x = c.align_y = 'CENTER'; c.resolution_u = res
    if bold: c.font = bpy.data.fonts.load('/System/Library/Fonts/Supplemental/Arial Bold.ttf', check_existing=True)
    o = bpy.data.objects.new(name, c); bpy.context.scene.collection.objects.link(o); me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(o); me.materials.clear(); me.materials.append(m)
    q = bpy.data.objects.new(name, me); q.location = at; q.rotation_euler = rot; bpy.context.scene.collection.objects.link(q); return q


# ---------------------------------------------------------------- 1. wall bars
def wall_bars():
    out, bolts = [], []; back, y0, y1, thick = 7.18, 1.70, 4.40, .042; rng = np.random.default_rng(4)
    ups = np.linspace(y0, y1 - thick, 4)
    side = corners([(0, 0, .004), (.12, 0, .012), (.12, 2.265, .09), (.205, 2.40, .07), (.205, 2.60, .035), (0, 2.60, .012)], 5)
    stand = Matrix(((-1, 0, 0), (0, 0, 1), (0, 1, 0))).to_euler()
    for i, y in enumerate(ups): out.append(slab(f'jump bars upright {i}', side, thick, ash('z', (0, 3, 4, 1)[i]), .005, 2, (back, y, 0), stand))
    n = 18; a = np.linspace(0, 2 * math.pi, n, endpoint=False)
    for s in range(3):
        lo, hi = ups[s] + thick - .004, ups[s + 1] + .004; zs = [(.135 + i * .160, back - .092, .0160, .0205) for i in range(14)] + [(2.492, back - .168, .0190, .0225)]
        for i, (z, x, rx, rz) in enumerate(zs):
            v = [(x + rx * math.cos(t), y, z + rz * math.sin(t)) for y in (lo, hi) for t in a]; f = [(k, k + n, (k + 1) % n + n, (k + 1) % n) for k in range(n)]
            o = put(f'jump bars rung {s} {i}', v, f, ash('y', int(rng.integers(0, 6)))); o.data.shade_smooth(); out.append(o)
    # black steel: three rails on the wall, a foot and two straps on every upright
    for z, h in ((.300, .06), (1.255, .06), (2.350, .092)): out.append(box('jump bars rail', (7.185, (y0 + y1) / 2, z), (.010, y1 - y0 - .01, h), powder(), .002, seg=1, drop=('+x',)))
    for y in ups:
        for sgn in (-1, 1):
            face = y if sgn < 0 else y + thick
            if True:
                out.append(box('jump bars foot', (back - .055, face + sgn * .026, .0030), (.076, .052, .006), powder(), .0015, seg=1, drop=('-z',)))
                out.append(box('jump bars foot', (back - .055, face + sgn * .003, .0465), (.076, .006, .087), powder(), .0015, seg=1, drop=('+y' if sgn < 0 else '-y',)))
                bolts += bolt((back - .055, face + sgn * .034, .006), (0, 0, 1), .0085, washer=False); bolts += bolt((back - .055, face + sgn * .006, .060), (0, sgn, 0), .0080, washer=False)
            for z in (1.255, 2.350):
                out.append(box('jump bars strap', (back - .034, face + sgn * .003, z), (.068, .006, .056), powder(), .0015, seg=1, drop=('+y' if sgn < 0 else '-y',)))
                bolts += bolt((back - .045, face + sgn * .006, z), (0, sgn, 0), .0080, washer=False)
    for s in range(3):
        for z in (.300, 1.255, 2.350):
            for t in (.13, .87): bolts += bolt((7.180, ups[s] + thick + (ups[s + 1] - ups[s] - thick) * t, z), (-1, 0, 0), .0085)
    # steel caps over the screws that hold the rungs, on the two outer sides
    for y, sgn in ((ups[0], -1), (ups[3] + thick, 1)):
        for i in range(14): bolts.append(lathe('jump bolt', [(.0062, 0), (.0055, .0016), (0, .0022)], bare(), (back - .092, y, .135 + i * .160), (0, sgn, 0), 8))
        bolts.append(lathe('jump bolt', [(.0075, 0), (.0066, .0018), (0, .0026)], bare(), (back - .168, y, 2.492), (0, sgn, 0), 8))
    out.append(flat('jump bars name', 'SOMATIC', .062, (7.1794, (y0 + y1) / 2, 2.350), TO_ROOM, white()))
    return out + [merge('jump bars bolts', bolts)]


# ---------------------------------------------------------------- 2. jump tester
def tester():
    """Built around the origin: its front looks to -y and the vanes point to +x. Then turned to the middle of the room."""
    out, bolts = [], []; rng = np.random.default_rng(9); front = (math.pi / 2, 0, 0); pw, uw = .070, .054
    def plate(name, cx, cy, w, d, r, z, h, m, b=.003): return slab(name, corners([(cx - w / 2, cy - d / 2, r), (cx + w / 2, cy - d / 2, r), (cx + w / 2, cy + d / 2, r), (cx - w / 2, cy + d / 2, r)], 5), h, m, b, 1, (0, 0, z))
    out += [plate('jump tester mat', .05, .02, .655, .615, .05, 0, .006, rubber(), .001), plate('jump tester base', .05, .02, .64, .60, .045, .006, .014, powder(), .004), plate('jump tester weight', 0, .165, .44, .22, .03, .020, .030, powder(), .005), plate('jump tester weight', 0, .165, .40, .18, .025, .0505, .030, powder(), .005)]
    for x in (-.15, .15): out.append(cyl('jump tester peg', (x, .165, .08), (x, .165, .105), .013, bare(), 14, .003));
    out.append(box('jump tester pole', (0, 0, 1.02), (pw, pw, 2.0), powder(), .007, seg=3, drop=('-z',)))
    out.append(plate('jump tester foot', 0, 0, .15, .15, .012, .020, .010, powder(), .003))
    for x, y in ((-.058, -.058), (.058, -.058), (-.058, .058), (.058, .058)): bolts += bolt((x, y, .030), (0, 0, 1), .009)
    for k in range(4):   # weld plates
        a = k * math.pi / 2; d = Vector((math.cos(a), math.sin(a), 0)); R = Matrix((d, (0, 0, 1), d.cross(Vector((0, 0, 1))))).transposed(); t = d.cross(Vector((0, 0, 1)))
        out.append(slab('jump tester gusset', [(0, 0), (.038, 0), (.038, .010), (.010, .13), (0, .13)], .008, powder(), .0015, 1, d * pw / 2 + Vector((0, 0, .030)) - t * .004, R.to_euler()))
    out.append(box('jump tester upper pole', (0, 0, 2.355), (uw, uw, .70), bare(), .006, seg=3, drop=('-z',)))
    out.append(box('jump tester collar', (0, 0, 2.000), (.088, .088, .085), powder(), .008, seg=3)); out.append(box('jump tester collar lip', (0, 0, 2.047), (.074, .074, .012), rubber(), .004, seg=2))
    out.append(lathe('jump tester knob', [(.008, 0), (.008, .012), (.017, .014), (.021, .020), (.021, .034), (.017, .040), (0, .042)], orange(), (0, -.044, 2.0), (0, -1, 0), 16)); bolts += bolt((.044, 0, 2.0), (1, 0, 0), .009)
    # wheels at the back edge
    for x in (-.19, .29):
        out.append(lathe('jump tester wheel', [(.018, -.016), (.040, -.016), (.0445, -.012), (.0460, -.004), (.0460, .004), (.0445, .012), (.040, .016), (.018, .016)], rubber(), (x, .365, .046), (1, 0, 0), 22))
        out.append(lathe('jump tester hub', [(0, -.019), (.014, -.019), (.020, -.015), (.020, .015), (.014, .019), (0, .019)], bare(), (x, .365, .046), (1, 0, 0), 14))
        for q in (-.027, .027): out.append(slab('jump tester fork', corners([(-.075, -.028, .006), (.016, -.016, .014), (.016, .016, .014), (-.075, .012, .006)], 3), .005, powder(), .001, 1, (x + q - .0025, .365, .046), Matrix(((0, 0, 1), (1, 0, 0), (0, 1, 0))).to_euler()))
    # height marks: every cm, longer at 5 and 10, a number every 10 cm
    for lo, hi, w, m, nm in ((120, 194, pw, white(), 'jump tester marks'), (207, 268, uw, ink(), 'jump tester marks up')):
        v, f, words = [], [], []; y = -w / 2 - .0004; left = -w / 2 + .008; wide = w > .06
        for c in range(lo, hi + 1):
            ln, th = (.021 if wide else .0125, .0024) if c % 10 == 0 else (.015 if wide else .0095, .0016) if c % 5 == 0 else (.009 if wide else .006, .0010); z = c / 100; b = len(v); v += [(left, y, z - th / 2), (left + ln, y, z - th / 2), (left + ln, y, z + th / 2), (left, y, z + th / 2)]; f.append((b, b + 1, b + 2, b + 3))
            if c % 10 == 0: words.append(flat('jump tester number', str(c), .0185 if wide else .0150, (.0120 if wide else .0072, y, z), front, m))
        out += [put(nm, v, f, m), merge(nm + ' numbers', words)]
    out.append(flat('jump tester name', 'SOMATIC', .046, (0, -pw / 2 - .0004, .72), Euler((0, -math.pi / 2, 0)).to_matrix().to_4x4().to_euler() if False else (Matrix.Rotation(-math.pi / 2, 3, 'Y') @ Matrix.Rotation(math.pi / 2, 3, 'X')).to_euler(), white()))
    for i in range(12): out.append(lathe('jump tester hole', [(0, 0), (.0062, 0)], ink(), (-uw / 2 - .0004, 0, 2.12 + i * .05), (-1, 0, 0), 10))
    # the head: a rod with the vanes on it
    out += [lathe('jump tester head', [(.027, 0), (.036, .003), (.036, .012), (.020, .017), (.013, .030), (0, .030)], powder(), (0, 0, 2.705), (0, 0, 1), 20), cyl('jump tester rod', (0, 0, 2.72), (0, 0, 3.372), .0075, bare(), 12, .001), lathe('jump tester cap', [(.008, 0), (.019, .001), (.021, .005), (.021, .016), (.016, .022), (0, .023)], powder(), (0, 0, 3.362), (0, 0, 1), 18)]
    tip = [(.288 + .010 * math.cos(t), .010 * math.sin(t)) for t in np.linspace(-math.pi / 2, math.pi / 2, 4)]; hub = [(.0155 * math.cos(t), .0155 * math.sin(t)) for t in np.linspace(math.radians(50), math.radians(310), 5)]; shape = tip + hub; swung = {24: 21, 25: 47, 26: 78, 27: 64, 28: 33, 31: -14}; kinds = {0: [], 1: []}
    for i in range(45): kinds[int(i % 5 == 4)].append(slab('jump vane', shape, .0074, orange() if i % 5 == 4 else white(), .0014, 1, (0, 0, 2.747 + i * .0135), (0, 0, math.radians(-swung.get(i, float(rng.normal(0, .9))))), 30))
    out += [merge('jump vanes white', kinds[0]), merge('jump vanes orange', kinds[1]), merge('jump tester bolts', bolts)]
    return move(out, (6.1, -5.3, 0), math.radians(229))


# ---------------------------------------------------------------- 3. balls on a cart
def ball_mesh(n=9, r=.12):
    ids, v, f = {}, [], []
    def vid(p):
        p = np.array(p, float); p /= np.linalg.norm(p); k = tuple(np.round(p, 5) + 0.)
        if k not in ids: ids[k] = len(v); v.append(p)
        return ids[k]
    t = np.tan(np.linspace(-1, 1, n + 1) * math.pi / 4)
    for ax in range(3):
        for s in (-1, 1):
            u, w = (ax + 1) % 3, (ax + 2) % 3
            for i in range(n):
                for j in range(n):
                    q = []
                    for a, b in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)): p = [0, 0, 0]; p[ax] = s; p[u] = t[a]; p[w] = t[b]; q.append(vid(p))
                    f.append(q if s > 0 else q[::-1])
    return np.array(v), f


def ball(i, at, rot, V, F, word):
    o = put(f'jump ball {i}', V * .12, F, leather(i % 3), True, at, rot); a = o.data.attributes.new('ball', 'FLOAT_VECTOR', 'POINT'); a.data.foreach_set('vector', V.astype('f').ravel())
    me = word.data.copy(); q = bpy.data.objects.new(f'jump ball print {i}', me); q.location = at; q.rotation_euler = rot; bpy.context.scene.collection.objects.link(q); return [o, q]


def cart():
    out, cx, cy = [], 6.45, -3.0; L, W, H = .525, .168, 1.075; V, F = ball_mesh(); rng = np.random.default_rng(12); pw = powder()
    for s in (-1, 1):
        out.append(tube('jump cart end', bend([(cx - W, cy + s * L, .118), (cx - W, cy + s * L, H), (cx + W, cy + s * L, H), (cx + W, cy + s * L, .118)], .055, 6), .0150, pw, 14))
        out.append(tube('jump cart grip', [(cx - W + .06, cy + s * L, H), (cx - W + .066, cy + s * L, H), (cx + W - .066, cy + s * L, H), (cx + W - .06, cy + s * L, H)], [.0165, .0192, .0192, .0165], rubber(), 14))
        out.append(tube('jump cart beam', [(cx + s * W, cy - L, .150), (cx + s * W, cy + L, .150)], .0135, pw, 12))
    shelves = (.215, .515, .815)
    for z in shelves:
        for s in (-1, 1): out += [tube('jump cart rail', [(cx + s * .086, cy - L, z), (cx + s * .086, cy + L, z)], .0095, bare(), 12), tube('jump cart cross', [(cx - W, cy + s * L, z), (cx + W, cy + s * L, z)], .0115, pw, 12)]
        for sx in (-1, 1):
            for sy in (-1, 1): out.append(lathe('jump cart weld', [(.0115, 0), (.0150, .002), (.0150, .006), (.0098, .012)], pw, (cx + sx * .086, cy + sy * (L - .009), z), (0, -sy, 0), 12))
    # casters
    parts = []
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = cx + sx * W, cy + sy * L; k = .030 * sy; out.append(lathe('jump cart wheel', [(.014, -.013), (.036, -.013), (.0405, -.009), (.0415, 0), (.0405, .009), (.036, .013), (.014, .013)], rubber(), (x, y - k, .0415), (1, 0, 0), 20)); out.append(lathe('jump cart hub', [(0, -.0155), (.011, -.0155), (.0165, -.0125), (.0165, .0125), (.011, .0155), (0, .0155)], bare(), (x, y - k, .0415), (1, 0, 0), 12))
            for q in (-.0205, .0205): parts.append(slab('jump cart fork', corners([(-.013, -.013, .010), (.013, -.013, .010), (.024 * (1 if sy > 0 else 1), .054, .003), (-.024, .054, .003)], 3), .004, bare(), .0008, 1, (x + q - .002, y - k, .0415), Matrix(((0, 0, 1), (1, 0, 0), (0, 1, 0))).to_euler()))
            parts += [box('jump cart fork', (x, y - k * .6, .0975), (.047, .062, .006), bare(), .001, seg=1), cyl('jump cart fork', (x, y, .100), (x, y, .122), .011, bare(), 12, .001)]
    out.append(merge('jump cart forks', parts))
    # a sign on the lower front beam
    out += [box('jump cart sign', (cx - W - .0165, cy, .150), (.006, .50, .072), pw, .002, seg=1), flat('jump cart name', 'SOMATIC', .052, (cx - W - .0199, cy, .150), TO_ROOM, white())]
    for s in (-1, 1): out += bolt((cx - W - .0195, cy + s * .225, .150), (-1, 0, 0), .006, washer=False)
    # the print, bent around the ball on its widest panel
    word = flat('jump word', 'SOMATIC', .0245, (0, 0, 0), (0, 0, 0), ink())
    for q in word.data.vertices: lo, la = q.co.x / .12, q.co.y / .12 + .30; q.co = Vector((math.cos(la) * math.cos(lo), math.cos(la) * math.sin(lo), math.sin(la))) * .1206
    lift = math.sqrt((.12 + .0095) ** 2 - .086 ** 2); i = 0
    for k, z in enumerate(shelves):
        for c in range(4):
            if (k, c) == (2, 1): continue   # one is in use
            y = cy + (c - 1.5) * .2475 + float(rng.normal(0, .0015)); rot = Euler(rng.uniform(-math.pi, math.pi, 3)) if i % 3 else Euler((float(rng.uniform(-.7, .7)), float(rng.uniform(-.35, .35)), math.pi + float(rng.uniform(-.6, .6)))); out += ball(i, (cx, y, z + lift), rot, V, F, word); i += 1
    bpy.data.objects.remove(word); return out


# ---------------------------------------------------------------- 4. ropes
def battle_rope():
    cx, cy, a, sides = 6.2, -.6, .0225, 9; R, turns, gap, up = .425, 2.0, .0490, .0410; pts = []; th0 = math.pi
    wob = lambda t: 1 + .014 * math.sin(2 * t + .7) + .007 * math.sin(3 * t + 2); per = 32; T = 0.; r_in = R - turns * gap
    # the first end lies on the floor and runs into the coil
    for k in np.linspace(1, 0, 12, endpoint=False): r = R * wob(th0); pts.append((cx - r - .10 * k * k, cy + .56 * k, a + .0045 * min(1, max(0, (k - .35) / .1))))
    for lay in range(4):
        n = int(per * turns); last = lay == 3
        for j in range(n):
            q = j / n; T0 = lay * turns + q * turns; th = th0 + T0 * 2 * math.pi; r = (R - gap * turns * q) if lay % 2 == 0 else (r_in + gap * turns * q); rise = max(0, (q - .93) / .07) if not last else 0; rise = rise * rise * (3 - 2 * rise)
            r = r * wob(th) + .0022 * math.sin(T0 * 11.3 + lay); pts.append((cx + r * math.cos(th), cy + r * math.sin(th), a + (lay + rise) * up + (.0022 * math.sin(T0 * 17 + 1) if lay else 0)))
    # and the last end drops over the outside to the floor
    th1 = th0 + 4 * turns * 2 * math.pi; n = 34
    for j in range(n):
        q = j / n; th = th1 + q * 1.0 * 2 * math.pi; r = (R + .055 * min(1, q * 3.2)) * wob(th); d = min(1, max(0, (q - .10) / .55)); d = d * d * (3 - 2 * d); pts.append((cx + r * math.cos(th), cy + r * math.sin(th), a + 3 * up * (1 - d) + 2.05 * a * math.exp(-((q - .925) / .042) ** 2)))   # it climbs over the first end
    r = (R + .055) * wob(th1); e = Vector((cx + r * math.cos(th1), cy + r * math.sin(th1), 0)); t = Vector((-math.sin(th1), math.cos(th1), 0)); o = Vector((math.cos(th1), math.sin(th1), 0))
    for k in np.linspace(0, 1, 11): p = e + t * .56 * k + o * .12 * k * k; pts.append((p.x, p.y, a + .0045 * min(1, max(0, (k - .5) / .1))))
    P = np.array(pts); s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]); body = tube('jump battle rope', P, a, rope_mat(), sides); m = len(P); co = []
    for i in range(m - 1):
        for k in range(sides): co += [(k / sides, s[i], 0), ((k + 1) / sides, s[i], 0), ((k + 1) / sides, s[i + 1], 0), (k / sides, s[i + 1], 0)]
    at = body.data.attributes.new('rope', 'FLOAT_VECTOR', 'CORNER'); buf = np.zeros((len(body.data.loops), 3), 'f'); buf[:len(co)] = co; at.data.foreach_set('vector', buf.ravel()); out = [body]
    print('battle rope', round(float(s[-1]), 1), 'm')
    for ends, nm in ((P[:7], 'a'), (P[::-1][:7], 'b')):   # rubber sleeves
        d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(ends, axis=0), axis=1))]); at_len = lambda q: np.array([np.interp(q, d, ends[:, k]) for k in range(3)]); head = ends[0] - (ends[1] - ends[0]) / np.linalg.norm(ends[1] - ends[0]) * .010
        q = [0, .004, .02, .055, .058, .064, .067, .10, .103, .109, .112, .145, .148, .154, .157, .20, .225, .232]; rr = [.0252, .0270, .0270, .0270, .0252, .0252, .0270, .0270, .0252, .0252, .0270, .0270, .0252, .0252, .0270, .0270, .0258, .0232]
        out.append(tube(f'jump rope grip {nm}', np.vstack([head, [at_len(x) for x in q]]), [.0190] + rr, rubber(), 14)); out.append(tube(f'jump rope band {nm}', [at_len(x) for x in (.176, .178, .192, .194)], [.0270, .0276, .0276, .0270], orange(), 14))
    return out


def speed_ropes():
    x0, yc, z0 = 7.186, .60, 1.90; out = [box('jump hook rail', (x0, yc, z0), (.008, .56, .056), bare(), .002, seg=1, drop=('+x',))]; hooks = []
    for y in (yc - .19, yc, yc + .19): hooks.append(tube('jump hook', bend([(x0 - .004, y, z0 - .012), (x0 - .062, y, z0 - .012), (x0 - .062, y, z0 + .024)], .014, 4), .0048, powder(), 8)); hooks.append(lathe('jump hook', [(0, 0), (.0065, .002), (.0075, .007), (.0050, .012), (0, .013)], powder(), (x0 - .062, y, z0 + .018), (0, 0, 1), 10))
    out.append(merge('jump hooks', hooks)); b = []
    for y in (yc - .255, yc + .255): b += bolt((x0 - .004, y, z0), (-1, 0, 0), .0075, powder())
    out.append(merge('jump hook bolts', b)); x = x0 - .038; grips, tips = [], []
    for i, y in enumerate((yc - .19, yc, yc + .19)):
        zt = z0 - .0045; w = (.030, .038, .026)[i]; a, b_, c = (.40, .47, .36)[i], (.66, .60, .72)[i], (.47, .38, .50)[i]
        P = curve([(x - .004, y - w - .012, zt - a), (x - .003, y - w, zt - a * .55), (x - .002, y - .013, zt - .06), (x, y, zt + .003), (x, y + .012, zt - .06), (x + .003, y + w * .9, zt - b_ * .55), (x + .004, y + w * .62, zt - b_ * .94), (x + .004, y + .002, zt - b_), (x + .004, y - w * .55, zt - b_ * .94), (x + .002, y - w * .7, zt - b_ * .5), (x - .006, y - .011, zt - .055), (x - .008, y + .002, zt + .004), (x - .009, y + .014, zt - .06), (x - .010, y + w * 1.25, zt - c * .55), (x - .010, y + w * 1.5, zt - c)], 3)
        out.append(tube(f'jump speed rope {i}', P, .0032, rubber(), 5))
        for e, n in ((P[0], P[1]), (P[-1], P[-2])):
            d = Vector(e - n).normalized(); e = Vector(e); grips.append(lathe('jump speed grip', [(.0120, .014), (.0135, .030), (.0118, .060), (.0148, .138), (.0148, .148), (0, .154)], rubber(), e, d, 11)); tips.append(lathe('jump speed tip', [(.0036, -.006), (.0100, -.002), (.0100, .013), (.0078, .016)], bare() if i != 1 else orange(), e, d, 11))
    out.append(merge('jump speed grips', grips)); out.append(merge('jump speed tips', [t for t in tips if t.data.materials[0].name == 'jump bare metal'])); out.append(merge('jump speed tips orange', [t for t in bpy.data.objects if t.name.startswith('jump speed tip') and t.data.materials[0].name == 'jump orange'])); return out


def build():
    return wall_bars() + tester() + cart() + battle_rope() + speed_ropes()


if __name__ == '__main__':
    fresh(); t0 = time.time(); objs = build(); print('build', round(time.time() - t0, 1), 's'); print('tris', tris(objs), 'objects', len(objs))
    by = {}
    for o in objs: k = ' '.join(o.name.split('.')[0].split()[1:2]); by[k] = by.get(k, 0) + tris([o])
    print(by); bad = [o.name for o in objs if len(o.data.materials) != 1 or not o.name.startswith('jump ') or o.parent]; print('bad', bad)
    bpy.context.view_layer.update(); parts = {}
    for o in objs:
        c = np.array([o.matrix_world @ q.co for q in o.data.vertices]); k = ' '.join(o.name.split('.')[0].split()[1:2]); lo, hi = parts.get(k, (c.min(0), c.max(0))); parts[k] = (np.minimum(lo, c.min(0)), np.maximum(hi, c.max(0)))
    for k, (lo, hi) in parts.items(): print('size', k, lo.round(3).tolist(), hi.round(3).tolist())
    S = os.path.join(HERE, 'look', 'gear_jump-'); want = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['1', '2', '3']
    def look(*a, **k):
        try: common.look(*a, **k)
        except RuntimeError: print('GPU is full, using the CPU'); bpy.context.scene.cycles.device = 'CPU'; common.look(*a, **{**k, 'samples': 32})
    if '1' in want: look(S + '1.png', (.2, 1.3, 1.65), (7.1, 2.75, 1.36), 40)
    if '2' in want: look(S + '2.png', (-.6, -2.2, 1.65), (6.4, -4.15, 1.62), 44)
    if '3' in want: look(S + '3.png', (3.6, -1.5, 1.65), (6.6, -.15, .62), 48)
    if '4' in want: look(S + '4.png', (4.5, -2.4, 1.45), (6.45, -3.0, .56), 42)
    if '5' in want: look(S + '5.png', (4.3, -3.8, 2.4), (6.0, -5.42, 2.86), 40)
    if '6' in want: look(S + '6.png', (4.9, -1.6, 1.2), (6.12, -.6, .06), 44)
    if '7' in want: look(S + '7.png', (4.7, -4.2, 1.1), (6.1, -5.3, .22), 40)
