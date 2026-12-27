"""Builds the gym that every page of the app shows: a black hardwood court with a maple jump lane, concrete, oak and real equipment.

blender -b --factory-startup --disable-autoexec -P gym.py -- <work folder> <assets folder> [look | bake | light | pack | export ...]

The page gets: the shapes (arena.glb), one picture with the light and colour of everything but the floor (arena-room.webp), one of the floor
(arena-floor.webp) and the light that falls on the athletes (arena.hdr). Pictures hold sqrt(light / 7), the page reads them back.

Blender space: z is up, the athlete stands at the origin and the basket is toward -y, which three.js reads as +z. Metres.
"""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from common import *

WORK, OUT, *JOBS = sys.argv[sys.argv.index('--') + 1:]
X, BACK, HOOP, TOP = 7.2, 5.2, -8.0, 5.4                 # walls at x = +-X, y = BACK, y = HOOP; the ceiling
RIM = 7.5
sc = fresh(); rng = np.random.default_rng(4)
w = sc.world; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (0, 0, 0, 1)


# --- Materials ------------------------------------------------------------------------------------------------------------
class Nodes:
    """A short way to write shader maths. Everything reads the place in the room, so nothing needs its own picture."""
    def __init__(s, m): s.nt = m.node_tree; s.N = s.nt.nodes; s.L = s.nt.links.new; s.b = s.N['Principled BSDF']; s.pos = s.N.new('ShaderNodeNewGeometry').outputs['Position']
    def math(s, op, a, b=0., c=0.):
        n = s.N.new('ShaderNodeMath'); n.operation = op
        for i, v in enumerate((a, b, c)): s.L(v, n.inputs[i]) if hasattr(v, 'links') else setattr(n.inputs[i], 'default_value', v)
        return n.outputs[0]
    def noise(s, size, stretch=(1, 1, 1), detail=5, rough=.55, off=0.):
        v = s.N.new('ShaderNodeVectorMath'); v.operation = 'MULTIPLY_ADD'; s.L(s.pos, v.inputs[0]); v.inputs[1].default_value = stretch; v.inputs[2].default_value = (off,) * 3
        n = s.N.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = size; n.inputs['Detail'].default_value = detail; n.inputs['Roughness'].default_value = rough; s.L(v.outputs[0], n.inputs['Vector']); return n.outputs[0]
    def cells(s, size):
        n = s.N.new('ShaderNodeTexVoronoi'); n.inputs['Scale'].default_value = size; s.L(s.pos, n.inputs['Vector']); return n.outputs['Distance']
    def around(s, v, amount): return s.math('MULTIPLY_ADD', s.math('SUBTRACT', v, .5), amount * 2, 1.)      # noise as a factor near 1
    def each(s, name): n = s.N.new('ShaderNodeAttribute'); n.attribute_name = name; return n.outputs['Fac']  # one number per object
    def tint(s, color, *factors):
        f = factors[0]
        for g in factors[1:]: f = s.math('MULTIPLY', f, g)
        v = s.N.new('ShaderNodeVectorMath'); v.operation = 'SCALE'; v.inputs[0].default_value = color; s.L(f, v.inputs['Scale']); s.L(v.outputs[0], s.b.inputs['Base Color'])
    def bump(s, h, depth): n = s.N.new('ShaderNodeBump'); n.inputs['Strength'].default_value = 1; n.inputs['Distance'].default_value = depth; s.L(h, n.inputs['Height']); s.L(n.outputs[0], s.b.inputs['Normal'])


def concrete():
    m = mat('concrete', (.2, .19, .18), .62); s = Nodes(m)
    cloud, spots, grain, run = s.noise(.62, detail=7, rough=.6), s.noise(3.4, detail=6, rough=.62, off=9.), s.noise(70, detail=3), s.noise(4.5, (1, 1, .10), 6, .6, 3.)
    pore = s.math('SUBTRACT', 1., s.math('MULTIPLY', s.math('LESS_THAN', s.cells(19), .13), s.math('GREATER_THAN', s.noise(2.2, off=20.), .52)))   # small air holes, in patches
    s.tint((.285, .270, .250), s.around(cloud, .40), s.around(spots, .20), s.around(grain, .22), s.around(run, .26), s.math('MULTIPLY_ADD', pore, .5, .5), s.math('MULTIPLY_ADD', s.each('rand'), .20, .90))
    s.bump(s.math('ADD', s.math('MULTIPLY', grain, .35), s.math('ADD', s.math('MULTIPLY', spots, .5), pore)), .0022); return m


def oak():
    m = mat('smoked oak', (.2, .11, .06), .5); s = Nodes(m); fine, broad = s.noise(150, (1, 1, .022), 4, .6), s.noise(38, (1, 1, .03), 5, .6, 5.)
    s.tint((.300, .172, .092), s.around(fine, .34), s.around(broad, .36), s.math('MULTIPLY_ADD', s.each('rand'), .62, .66)); s.bump(fine, .0006); return m


def sky():
    """Dusk outside: warm at the bottom of the windows, deep blue at the top."""
    m = mat('sky', (0, 0, 0), 1); s = Nodes(m); z = s.N.new('ShaderNodeSeparateXYZ'); s.L(s.pos, z.inputs[0]); r = s.N.new('ShaderNodeValToRGB'); e = r.color_ramp.elements
    e[0].position, e[0].color = 0., (.62, .30, .15, 1); e[1].position, e[1].color = 1., (.045, .085, .20, 1); q = e.new(.32); q.color = (.36, .27, .27, 1); q = e.new(.6); q.color = (.12, .17, .31, 1)
    k = s.N.new('ShaderNodeMapRange'); k.inputs['From Min'].default_value = 2.3; k.inputs['From Max'].default_value = 4.9; s.L(s.math('MULTIPLY_ADD', s.noise(.5, (1, .5, 2.)), .5, s.math('SUBTRACT', z.outputs[2], .25)), k.inputs['Value'])
    s.L(k.outputs[0], r.inputs[0]); s.L(r.outputs[0], s.b.inputs['Emission Color']); s.b.inputs['Emission Strength'].default_value = 1.15; return m


STEEL = mat('steel black', '#222326', .42, .35, vary=(6, .12)); DARK = mat('felt', '#0d0d0f', .95); BLACK = mat('ceiling black', '#141416', .85, vary=(2, .15)); RUBBER = mat('base rubber', '#161618', .7)
TITAN = mat('titanium', '#cebfad', .34, .85, bump=('brush', 220, .0002)); LAMP = mat('lamp', (1, .93, .84), glow=112.); WASH = mat('wash', (1, .84, .66), glow=30.); HALO = mat('halo', (1, .88, .74), glow=10.)
SPOT = mat('spot face', (1, .90, .78), glow=20.)
CONCRETE, OAK, SKY = concrete(), oak(), sky()


# --- The room ---------------------------------------------------------------------------------------------------------------
def quad(name, p, m): return put(name, p, [(0, 1, 2, 3)], m)


def panels(name, at, along, face, long, high, z0=0., cell=(1.8, .9), skip=lambda u, z: False):
    """A wall of cast concrete: slabs with a thin joint between them and the four holes the moulds leave. along and face are directions."""
    out, along, face = [], np.array(along, float), np.array(face, float); n, k = max(1, round(long / cell[0])), max(1, round(high / cell[1])); a, b = long / n, high / k; g = .004; out.append(None)
    v, f = [], []
    for i in range(n):
        for j in range(k):
            u, z = (i + .5) * a, z0 + (j + .5) * b
            if skip(u, z): continue
            c = np.array(at, float) + along * u; o = _slab(name, c, along, face, z, a - 2 * g, b - 2 * g); out.append(o)
            for su in (-1, 1):
                for sz in (-1, 1): q = c + along * su * a * .27 + np.array((0, 0, z + sz * b * .27)); out.append(lathe('hole', [(.019, .0004), (.0165, .0006), (.0145, -.010), (0, -.011)], HOLE, q, face, 14))
    p = np.array(at, float) - face * .02; q = p + along * long; j = [(*p[:2], z0), (*q[:2], z0), (*q[:2], z0 + high), (*p[:2], z0 + high)]; out[0] = quad(name + ' joint', j if np.dot(np.cross(along, (0, 0, 1)), face) > 0 else j[::-1], DARK); return out


HOLE = mat('hole', '#2a2825', .8)


def _slab(name, c, along, face, z, w_, h_):
    e = .005; v = []
    for d, s in ((0., 0.), (-.005, 1.), (-.022, 1.)):
        for su, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1)): v.append(c + along * su * (w_ / 2 - e * (1 - s)) + face * d + np.array((0, 0, z + sz * (h_ / 2 - e * (1 - s)))))
    f = [(0, 1, 2, 3)] + [(r * 4 + i, r * 4 + 4 + i, r * 4 + 4 + (i + 1) % 4, r * 4 + (i + 1) % 4) for r in (0, 1) for i in range(4)]; back = np.dot(np.cross(along, (0, 0, 1)), face) < 0
    return put(name, v, [q[::-1] for q in f] if back else f, CONCRETE)


def room():
    # Side wall toward which most cameras look: bare concrete from floor to ceiling, washed by a slot of light in the ceiling, with the name on it.
    panels('hero wall', (X, HOOP, 0), (0, 1, 0), (-1, 0, 0), BACK - HOOP, TOP - .12)
    # Wall behind the training corner: oak slats to 3 m, a steel ledge that hides the light, concrete above.
    ledge, n = 3.02, round(2 * X / .072)
    quad('felt wall', [(-X, BACK - .004, 0), (X, BACK - .004, 0), (X, BACK - .004, ledge), (-X, BACK - .004, ledge)], DARK)
    for i in range(n):
        x = -X + (i + .5) * 2 * X / n; w_, d = .044, .034
        put('slat', [(x + a, y, z) for a, y in ((-w_ / 2, BACK - .004), (-w_ / 2, BACK - d), (-w_ / 2 + .003, BACK - d - .003), (w_ / 2 - .003, BACK - d - .003), (w_ / 2, BACK - d), (w_ / 2, BACK - .004)) for z in (.10, ledge)], [(2 * k, 2 * k + 2, 2 * k + 3, 2 * k + 1) for k in range(5)], OAK)
    box('ledge', (0, BACK - .075, ledge + .03), (2 * X, .15, .012), STEEL, .002); box('ledge lip', (0, BACK - .146, ledge + .012), (2 * X, .008, .05), STEEL, .002)
    quad('wash down', [(-X + .05, BACK - .085, ledge + .020), (X - .05, BACK - .085, ledge + .020), (X - .05, BACK - .055, ledge + .020), (-X + .05, BACK - .055, ledge + .020)][::-1], WASH)
    quad('wash up', [(-X + .05, BACK - .085, ledge + .040), (X - .05, BACK - .085, ledge + .040), (X - .05, BACK - .055, ledge + .040), (-X + .05, BACK - .055, ledge + .040)], WASH)
    panels('upper wall', (-X, BACK, 0), (1, 0, 0), (0, -1, 0), 2 * X, TOP - ledge - .06, ledge + .06, (1.8, 1.16))
    # Wall behind the basket: concrete, black pads, a door.
    panels('basket wall', (-X, HOOP, 0), (1, 0, 0), (0, 1, 0), 2 * X, TOP)
    vinyl = mat('pad vinyl', '#26272b', .42, vary=(9, .15), bump=('noise', 240, .0004))
    for i in range(9): box('pad', ((i - 4) * .612, HOOP + .045, 1.10), (.600, .09, 1.96), vinyl, .028, seg=3, drop=('-y',))
    box('door frame', (5.3, HOOP + .02, 1.12), (1.98, .05, 2.24), STEEL, .004); leaf = mat('door', '#1d1e21', .5, .2, vary=(4, .1)); warm = mat('door glass', (1, .74, .48), glow=.9)
    for s in (-1, 1): box('door', (5.3 + s * .465, HOOP + .05, 1.075), (.91, .03, 2.13), leaf, .004); box('door light', (5.3 + s * .28, HOOP + .068, 1.52), (.14, .006, .80), warm, 0); cyl('push bar', (5.3 + s * .12, HOOP + .115, 1.02), (5.3 + s * .82, HOOP + .115, 1.02), .016, TITAN, 14)
    # Wall with the windows, behind most cameras.
    lo, hi, wins = 2.35, 4.85, (-5.6, -1.6, 2.4); wide = 3.3
    panels('window wall', (-X, HOOP, 0), (0, 1, 0), (1, 0, 0), BACK - HOOP, lo, 0, (1.8, 1.175)); panels('window head', (-X, HOOP, 0), (0, 1, 0), (1, 0, 0), BACK - HOOP, TOP - hi, hi, (1.8, .55))
    edges = [HOOP] + [e for c in wins for e in (c - wide / 2, c + wide / 2)] + [BACK]
    for a, b in zip(edges[::2], edges[1::2]): panels('window pier', (-X, a, 0), (0, 1, 0), (1, 0, 0), b - a, hi - lo, lo, (b - a, 1.25))
    for c in wins:
        a, b = c - wide / 2, c + wide / 2; quad('sky', [(-X - .30, a - .3, lo - .3), (-X - .30, b + .3, lo - .3), (-X - .30, b + .3, hi + .3), (-X - .30, a - .3, hi + .3)], SKY)
        for p, q in (((a, lo), (b, lo)), ((b, lo), (b, hi)), ((b, hi), (a, hi)), ((a, hi), (a, lo))): put('reveal', [(-X, *p), (-X, *q), (-X - .30, *q), (-X - .30, *p)], [(0, 1, 2, 3)], BLACK)
        for y in np.linspace(a, b, 5): box('mullion', (-X - .16, y, (lo + hi) / 2), (.07, .045, hi - lo), STEEL, .004)
        for z in (lo + .02, lo + .84, lo + 1.68, hi - .02): box('mullion', (-X - .16, c, z), (.06, wide, .04), STEEL, .004)
    # Skirting.
    for at, size in (((X - .012, (HOOP + BACK) / 2, .05), (.024, BACK - HOOP, .10)), ((-X + .012, (HOOP + BACK) / 2, .05), (.024, BACK - HOOP, .10)), ((0, BACK - .02, .05), (2 * X, .04, .10)), ((0, HOOP + .012, .05), (2 * X, .024, .10))): box('skirting', at, size, RUBBER, .004, drop=('-z',))
    ceiling(); sign()


def ceiling():
    # Folded steel deck, beams, a round duct and cable trays, all black, so the lines of light do the talking.
    v, f, y = [], [], HOOP
    while y < BACK - 1e-6:
        for dy, z in ((0, TOP), (.10, TOP), (.12, TOP - .05), (.20, TOP - .05), (.22, TOP)):
            if y + dy <= BACK: v += [(-X, y + dy, z), (X, y + dy, z)]
        y += .22
    f = [(i, i + 1, i + 3, i + 2) for i in range(0, len(v) - 2, 2)]; put('deck', v, f, BLACK)
    for y in np.linspace(HOOP + 1.1, BACK - 1.0, 5):
        for z, d, h in ((TOP - .07, .20, .016), (TOP - .41, .20, .016), (TOP - .24, .012, .33)): box('beam', (0, y, z), (2 * X - .02, d, h), STEEL, .002, drop=('-x', '+x'))
    k = 33; duct = [(r_, 0) for r_ in ()]; L_ = BACK - HOOP - .3
    prof = []
    for i in range(k): h = i * L_ / k; prof += [(.235, h), (.235, h + L_ / k - .02), (.242, h + L_ / k - .012), (.242, h + L_ / k - .004)]
    lathe('duct', prof, STEEL, (-4.7, HOOP + .15, TOP - .72), (0, 1, 0), 30)
    for y in np.arange(HOOP + 1.4, BACK - .5, 2.2): lathe('duct strap', [(.246, -.02), (.250, -.018), (.250, .018), (.246, .02)], BLACK, (-4.7, y, TOP - .72), (0, 1, 0), 30); box('duct hanger', (-4.7, y, TOP - .24), (.03, .004, .5), STEEL, 0)
    for x in (4.9, 5.15): box('tray', (x, (HOOP + BACK) / 2, TOP - .50), (.012, BACK - HOOP - .2, .06), STEEL, 0)
    for y in np.arange(HOOP + .3, BACK, .30): box('tray rung', (5.025, y, TOP - .52), (.25, .02, .012), STEEL, 0)
    for i in range(4): tube('cable', [(4.95 + i * .045, y, TOP - .50 + .006 * math.sin(y * 3 + i)) for y in np.linspace(HOOP + .2, BACK - .2, 24)], .011, RUBBER, 6)
    # Two long lines of light along the lane, and the slot that washes the concrete wall.
    for x in (-2.35, 2.35):
        box('light body', (x, -1.4, TOP - .67), (.085, 11.2, .10), STEEL, .004)
        quad('light face', [(x - .032, -7.0 + .02, TOP - .7215), (x + .032, -7.0 + .02, TOP - .7215), (x + .032, 4.2 - .02, TOP - .7215), (x - .032, 4.2 - .02, TOP - .7215)][::-1], LAMP)
        for y in np.linspace(-6.6, 3.8, 6): cyl('light wire', (x, y, TOP - .62), (x, y, TOP - .02), .003, STEEL, 6, 0)
    box('slot body', (X - .33, (HOOP + BACK) / 2, TOP - .20), (.10, BACK - HOOP - .04, .22), STEEL, .004)
    quad('slot light', [(X - .275, HOOP + .1, TOP - .27), (X - .275, BACK - .1, TOP - .27), (X - .250, BACK - .1, TOP - .19), (X - .250, HOOP + .1, TOP - .19)][::-1], WASH)
    # Spots on a track, aimed at the lane.
    box('track', (0, -.8, TOP - .60), (.04, 7.2, .035), STEEL, .003)
    for y, ty in ((2.2, 1.0), (.9, .3), (-.4, -.6), (-1.7, -1.7), (-3.0, -2.6)):
        at, to = Vector((0, y, TOP - .80)), Vector((0, ty, 0)); d = (to - at).normalized(); cyl('spot', at - d * .10, at + d * .09, .048, STEEL, 22); lathe('spot face', [(0, 0), (.040, 0)], SPOT, at + d * .0915, d, 22); cyl('spot arm', at, (0, y, TOP - .61), .008, STEEL, 8)
        l = bpy.data.lights.new('spot', 'SPOT'); l.energy = 165; l.spot_size = math.radians(58); l.spot_blend = .8; l.shadow_soft_size = .09; l.color = (1, .885, .74); o = bpy.data.objects.new('spot light', l); o.location = at + d * .10; o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler(); sc.collection.objects.link(o)


def sign():
    """The name in brushed metal letters that stand off the concrete, lit from behind."""
    font = next((p for p in ('/System/Library/Fonts/HelveticaNeue.ttc', '/System/Library/Fonts/Supplemental/Arial Bold.ttf') if os.path.exists(p)), None); rot = (math.pi / 2, 0, -math.pi / 2); at = Vector((X - .085, .75, 3.50))
    for name, m, x, thick, grow in (('sign', TITAN, 0, .034, 0.), ('sign glow', HALO, .034, .004, -.012)):
        c = bpy.data.curves.new(name, 'FONT'); c.body = 'SOMATIC'; c.size = .98; c.align_x = c.align_y = 'CENTER'; c.space_character = 1.10; c.extrude = thick / 2; c.offset = grow + .012; c.resolution_u = 5
        c.font = bpy.data.fonts.load('/System/Library/Fonts/Supplemental/Arial Bold.ttf', check_existing=True)
        if name == 'sign': c.bevel_depth = .003; c.bevel_resolution = 1
        o = bpy.data.objects.new(name, c); sc.collection.objects.link(o); me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(o); me.materials.clear(); me.materials.append(m); q = bpy.data.objects.new(name, me); q.location = at + Vector((x, 0, 0)); q.rotation_euler = rot; sc.collection.objects.link(q)


# --- The floor ----------------------------------------------------------------------------------------------------------------
FW, FH = 6144, 5632


def boards():
    """Hardwood strips 57 mm wide along the room, each with its own length, tone and grain. Values near 1, as a factor on the stain."""
    r = np.random.default_rng(8); H_, W_ = FH, FW; L_, wide = BACK - HOOP, 2 * X; strip = .0571; n = round(wide / strip); y = (np.arange(H_) + .5) / H_ * L_; img = np.ones((H_, W_), np.float32); tone = np.ones((H_, W_), np.float32); warm = np.zeros((H_, W_), np.float32)
    def lines(count, m): g = r.normal(size=count + 2); x = np.linspace(0, count, m, endpoint=False); i = x.astype(int); f = x - i; f = f * f * (3 - 2 * f); return g[i] * (1 - f) + g[i + 1] * f
    for s in range(n):
        a, b = round(s * W_ / n), round((s + 1) * W_ / n); u = (np.arange(b - a) + .5) / (b - a); cuts = np.cumsum(r.uniform(.5, 1.9, 24)) - r.uniform(0, 1.2); which = np.searchsorted(cuts, y); sway = lines(9, H_) * .11 + lines(60, H_) * .03
        for c in np.unique(which):
            rows = np.where(which == c)[0]; fine = lines(int(r.integers(12, 24)), 2048); q = (u[None] + sway[rows][:, None]) * r.uniform(.25, .65) + r.uniform(); g = fine[(q * 2048).astype(int) % 2048]; flame = np.abs(np.sin(6.3 * (q * 2.2 + .35 * lines(6, len(rows))[:, None])))
            img[rows[0]:rows[-1] + 1, a:b] = 1 + .085 * g + .060 * (flame - .6) + r.normal(0, .022, (len(rows), b - a)); tone[rows[0]:rows[-1] + 1, a:b] = 1 + r.normal(0, .11); warm[rows[0]:rows[-1] + 1, a:b] = r.normal(0, .03)
        img[:, a] *= .52
        for c in cuts: k = int(c / L_ * H_); img[max(0, k):k + 1, a:b] *= .50 if 0 <= k < H_ else 1
    return img, tone, warm


def court():
    """The colour of the floor: black stained court, white lines, and the maple lane the athlete jumps on."""
    img, tone, warm = boards(); x = ((np.arange(FW) + .5) / FW * 2 - 1)[None] * X; z = (-HOOP - (np.arange(FH) + .5) / FH * (BACK - HOOP))[:, None]   # z as in three.js: toward the basket; the picture's first row is at y = HOOP
    px = 2 * X / FW; soft = lambda d: np.clip(.5 - d / px, 0, 1); t = (img * tone)[..., None]
    black = np.array((.0335, .0300, .0275)) * (1 + (t - 1) * 1.6) * np.stack([1 + warm, np.ones_like(warm), 1 - warm], -1); maple = np.array((.315, .176, .082)) * (1 + (t - 1) * 1.25) * np.stack([1 + warm, np.ones_like(warm), 1 - warm * 1.7], -1)
    a, z0, z1 = 1.45, -2.05, 3.27; lane = soft(np.maximum(np.abs(x) - a, np.maximum(z0 - z, z - z1)))[..., None]; c = black * (1 - lane) + maple * lane
    edge = np.abs(np.maximum(np.abs(x) - a, np.maximum(z0 - z, z - z1))); paint = soft(edge - .0125)
    r = np.hypot(x, z - RIM); arc = soft(np.abs(r - 7.24) - .025) * (z < 4.9) * (np.abs(x) < 6.72); corner = soft(np.maximum(np.abs(np.abs(x) - 6.71) - .025, 4.88 - z)); key = soft(np.maximum(np.abs(np.abs(x) - 2.415) - .025, 3.27 - z)); free = soft(np.maximum(np.abs(z - 3.295) - .025, np.abs(x) - 2.44))
    ring = np.hypot(x, z - 3.295); ang = np.arctan2(z - 3.295, x); circle = soft(np.abs(ring - 1.80) - .025) * np.where(z < 3.295, 1, (np.mod(ang * 1.80, .72) < .39)); half = soft(np.abs(r - 1.22) - .025) * (z < RIM)
    court_lines = np.maximum.reduce([arc, corner, key, circle, half]) * (1 - lane[..., 0]); line = np.maximum(np.maximum(court_lines, paint), free); rough = 1 + (img - 1) * .8
    c = c * (1 - line[..., None]) + np.array((.70, .675, .635)) * (rough * (.97 + .03 * tone))[..., None] * line[..., None]
    n = np.random.default_rng(2); wear = _cloud(n, (FH, FW), 7) * .10 + _cloud(n, (FH, FW), 40) * .05; return np.clip(c * (1 + wear)[..., None], .004, .9).astype(np.float32)


def _cloud(r, shape, count):
    """Soft random patches, about count of them across."""
    g = r.normal(size=(count + 3, count + 3)); out = np.zeros(shape, np.float32); y, x = np.linspace(0, count, shape[0]), np.linspace(0, count, shape[1]); iy, ix = y.astype(int), x.astype(int); fy, fx = y - iy, x - ix; fy, fx = fy * fy * (3 - 2 * fy), fx * fx * (3 - 2 * fx)
    a = g[iy][:, ix] * (1 - fx) + g[iy][:, ix + 1] * fx; b = g[iy + 1][:, ix] * (1 - fx) + g[iy + 1][:, ix + 1] * fx; return (a * (1 - fy)[:, None] + b * fy[:, None]).astype(np.float32)


def picture(name, a, color):
    im = bpy.data.images.new(name, a.shape[1], a.shape[0], float_buffer=True); im.colorspace_settings.name = 'Non-Color'; im.pixels.foreach_set(np.concatenate([a, np.ones((*a.shape[:2], 1), np.float32)], 2).ravel()); im.update(); return im


def floor():
    path = os.path.join(WORK, 'court.npy')
    if 'court' in JOBS or not os.path.exists(path): t = time.time(); np.save(path, court()); print('court drawn', round(time.time() - t, 1), 's')
    m = mat('floor', (.1, .1, .1), .24, coat=.0); s = Nodes(m); n = s.N.new('ShaderNodeTexImage'); c = np.load(path, mmap_mode='r'); k = 2 if 'look' in JOBS else 4; n.image = picture('court', np.array(c[:FH // k * k, :FW // k * k]).reshape(FH // k, k, FW // k, k, 3).mean((1, 3), dtype=np.float32), True); uv = s.N.new('ShaderNodeUVMap'); uv.uv_map = 'bake'; s.L(uv.outputs[0], n.inputs[0]); s.L(n.outputs[0], s.b.inputs['Base Color'])
    o = quad('floor', [(-X, HOOP, 0), (X, HOOP, 0), (X, BACK, 0), (-X, BACK, 0)], m); o.data.uv_layers.new(name='bake').data.foreach_set('uv', [0, 0, 1, 0, 1, 1, 0, 1]); return o


def slide(o, left_of, dx):
    """Moves whatever stands left of a line."""
    me = o.data; co = np.zeros(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3); m = np.array(o.matrix_world); w = co @ m[:3, :3].T + m[:3, 3]; k = w[:, 0] < left_of
    if k.any(): w[k, 0] += dx; inv = np.linalg.inv(m); me.vertices.foreach_set('co', (w @ inv[:3, :3].T + inv[:3, 3]).astype(np.float32).ravel()); me.update()


def outward(objs):
    """The page draws only the front of a surface, so closed shapes made inside out are turned round."""
    turned = odd = 0
    for o in objs:
        me = o.data; me.calc_loop_triangles(); nv, nt = len(me.vertices), len(me.loop_triangles); co = np.zeros(nv * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3); tv = np.zeros(nt * 3, np.int32); me.loop_triangles.foreach_get('vertices', tv); tv = tv.reshape(-1, 3); tp = np.zeros(nt, np.int32); me.loop_triangles.foreach_get('polygon_index', tp)
        # parts that share corners belong together; corners at the same spot count as one
        _, same = np.unique(np.round(co, 5), axis=0, return_inverse=True); same = same.ravel(); t = same[tv]; lab = np.arange(same.max() + 1); e = np.concatenate([t[:, :2], t[:, 1:], t[:, ::2]]); 
        while True:
            m = np.minimum(lab[e[:, 0]], lab[e[:, 1]]); new = lab.copy(); np.minimum.at(new, lab[e[:, 0]], m); np.minimum.at(new, lab[e[:, 1]], m); new = new[new]; new = new[new]
            if (new == lab).all(): break
            lab = new
        part = lab[t[:, 0]]; k = lab.max() + 1; n = np.bincount(lab, minlength=k); u = np.zeros((same.max() + 1, 3)); u[same] = co; mid = np.stack([np.bincount(lab, u[:, i], k) for i in range(3)], 1) / np.maximum(n, 1)[:, None]
        a, b, c = (co[tv[:, i]] - mid[part] for i in range(3)); vol = np.bincount(part, np.einsum('ij,ij->i', a, np.cross(b, c)) / 6, k)
        key = np.sort(e, 1); key = key[:, 0].astype(np.int64) * (same.max() + 1) + key[:, 1]; uniq, inv, cnt = np.unique(key, return_inverse=True, return_counts=True); open_ = np.zeros(k, bool); np.logical_or.at(open_, np.tile(part, 3), cnt[inv.ravel()] != 2)
        bad = (vol < -1e-9) & ~open_; odd += int(((vol < -1e-7) & open_).sum())
        if bad.any():
            import bmesh
            bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table(); bmesh.ops.reverse_faces(bm, faces=[bm.faces[i] for i in np.unique(tp[bad[part]])]); bm.to_mesh(me); bm.free(); turned += int(bad.sum())
    print('  turned round', turned, 'parts, open ones that may be inside out:', odd)


def gear():
    import importlib; made = []
    for n in ('gear_rack', 'gear_weights', 'gear_jump'):
        if os.path.exists(os.path.join(HERE, n + '.py')) and not any(j == 'empty' for j in JOBS):
            try:
                t = time.time(); o = importlib.import_module(n).build(); made += o; outward(o)
                for q in o: q['file'] = n
                print(n, len(o), 'objects', tris(o), 'triangles', round(time.time() - t, 1), 's')
            except Exception as e: print('FAILED', n, repr(e))
    return made


def basket():
    """The basket the page puts at the rim's place, so its shadow and reflection are in the light."""
    p = os.path.join(OUT, 'props.glb')
    if not os.path.exists(p): return []
    before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=p); new = [o for o in bpy.data.objects if o not in before]
    for o in new:
        if o.name.startswith('ball') or o.name.startswith('net'): bpy.data.objects.remove(o)
        else: o.location = Vector(o.location) + Vector((0, -RIM, 3.05)); o['page'] = True
    return [o for o in bpy.data.objects if o not in before]


# --- One picture for the whole room ------------------------------------------------------------------------------------------
SAMPLES = next((int(j[1:]) for j in JOBS if j[:1] == 's' and j[1:].isdigit()), 32); SIZE = (2048, 1024) if 'small' in JOBS else (8192, 4096)
FINE = {'hero wall': 1., 'slat': 1., 'felt wall': .3, 'ledge': .8, 'upper wall': .62, 'basket wall': .62, 'window wall': .5, 'window head': .34, 'window pier': .5, 'sky': .18, 'reveal': .3, 'mullion': .45, 'deck': .13, 'beam': .22, 'duct': .25, 'tray': .2, 'cable': .2, 'light': .4, 'slot': .3, 'track': .3, 'spot': .5, 'sign': 1.1, 'skirting': .5, 'pad': .7, 'door': .8, 'push': .8, 'hole': .9}


def numbers(objs):
    """Keeps what a material may want to know about its own object, because everything becomes one mesh."""
    r = np.random.default_rng(12)
    for o in objs:
        if o.data.users > 1: o.data = o.data.copy()
        me = o.data; n = len(me.vertices); co = np.zeros(n * 3, np.float32); me.vertices.foreach_get('co', co); c = co.reshape(-1, 3); lo, hi = c.min(0), c.max(0)
        for name, kind, field, v in (('rand', 'FLOAT', 'value', np.full(n, r.random(), np.float32)), ('local', 'FLOAT_VECTOR', 'vector', co), ('gen', 'FLOAT_VECTOR', 'vector', ((c - lo) / np.maximum(hi - lo, 1e-6)).ravel()), ('place', 'FLOAT_VECTOR', 'vector', np.tile(np.array(o.matrix_world.translation, np.float32), n))):
            a = me.attributes.get(name) or me.attributes.new(name, kind, 'POINT'); a.data.foreach_set(field, v.astype(np.float32))
    for m in {m for o in objs for m in o.data.materials if m}:
        nt = m.node_tree
        for n in list(nt.nodes):
            swap = {'TEX_COORD': {'Object': ('local', 'Vector'), 'Generated': ('gen', 'Vector')}, 'OBJECT_INFO': {'Random': ('rand', 'Fac'), 'Location': ('place', 'Vector')}}.get(n.type, {})
            for out, (name, sock) in swap.items():
                links = list(n.outputs[out].links)
                if links:
                    a = nt.nodes.new('ShaderNodeAttribute'); a.attribute_name = name
                    for l in links: nt.links.new(a.outputs[sock], l.to_socket)


def unwrap(me, fine, size, gap=4):
    """Lays every surface flat in one picture: neighbours that face the same way stay together, packed in rows from tall to short."""
    nf, nl = len(me.polygons), len(me.loops); get = lambda c, k, t, n: (lambda a: (c.foreach_get(k, a), a)[1])(np.zeros(n, t))
    co = get(me.vertices, 'co', np.float32, len(me.vertices) * 3).reshape(-1, 3); no = get(me.polygons, 'normal', np.float32, nf * 3).reshape(-1, 3); start = get(me.polygons, 'loop_start', np.int32, nf); total = get(me.polygons, 'loop_total', np.int32, nf); lv = get(me.loops, 'vertex_index', np.int32, nl); le = get(me.loops, 'edge_index', np.int32, nl)
    axis = np.abs(no).argmax(1); side = axis * 2 + (no[np.arange(nf), axis] > 0); lf = np.repeat(np.arange(nf), total); k = np.argsort(le, kind='stable'); same = le[k][1:] == le[k][:-1]; a, b = lf[k][:-1][same], lf[k][1:][same]; ok = (side[a] == side[b]) & (np.abs(fine[a] - fine[b]) < 1e-6); a, b = a[ok], b[ok]; lab = np.arange(nf)
    while True:
        new = lab.copy(); m = np.minimum(lab[a], lab[b]); np.minimum.at(new, lab[a], m); np.minimum.at(new, lab[b], m); new = new[new]; new = new[new]
        if (new == lab).all(): break
        lab = new
    ids, isl = np.unique(lab, return_inverse=True); n = len(ids); p = co[lv]; ax = axis[lf]; uv = np.stack([np.where(ax == 0, p[:, 1], p[:, 0]), np.where(ax == 2, p[:, 1], p[:, 2])], 1); li = isl[lf]; lo, hi = np.full((n, 2), 1e9), np.full((n, 2), -1e9); np.minimum.at(lo, li, uv); np.maximum.at(hi, li, uv); ext = hi - lo; f = np.zeros(n); f[isl] = fine
    flip = ext[:, 1] > ext[:, 0]; w_, h_ = np.where(flip, ext[:, 1], ext[:, 0]) * f, np.where(flip, ext[:, 0], ext[:, 1]) * f; order = np.argsort(-h_); W_, H_ = size
    def pack(d):
        x = y = row = 0; at = np.zeros((n, 2)); pw, ph = np.ceil(w_ * d) + gap + 1, np.ceil(h_ * d) + gap + 1
        for i in order:
            if x + pw[i] > W_:
                y += row; x = row = 0
                if y + ph[i] > H_ or pw[i] > W_: return None
            at[i] = x, y; x += pw[i]; row = max(row, ph[i])
        return at if y + row <= H_ else None
    a_, b_ = 20., 900.
    for _ in range(13): c = (a_ * b_) ** .5; a_, b_ = (c, b_) if pack(c) is not None else (a_, c)
    at = pack(a_); q = (uv - lo[li]) * (f[li] * a_)[:, None]; q = np.where(flip[li][:, None], q[:, ::-1], q) + at[li] + gap / 2 + .5; q /= np.array(size); layer = me.uv_layers.get('bake') or me.uv_layers.new(name='bake'); layer.data.foreach_set('uv', q.astype(np.float32).ravel()); me.uv_layers.active = layer
    print('unwrapped', nf, 'faces in', n, 'pieces,', round(a_), 'dots a metre, used', round(float(((w_ * a_ + gap) * (h_ * a_ + gap)).sum() / (W_ * H_)), 2)); return a_


def gather():
    """Everything but the floor and the basket as one mesh, unwrapped."""
    objs = [o for o in sc.objects if o.type == 'MESH' and not o.get('page') and o.name != 'floor']
    for o in objs:
        f = next((v for k, v in FINE.items() if o.name.startswith(k)), 1.25); v = np.full(len(o.data.polygons), f, np.float32)
        if o.name.startswith('slat'): no = np.zeros(len(v) * 3, np.float32); o.data.polygons.foreach_get('normal', no); v[np.abs(no[::3]) > .9] = .5
        a = o.data.attributes.new('fine', 'FLOAT', 'FACE'); a.data.foreach_set('value', v)
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    base = quad('room', [(X + .05, 0, .01), (X + .05, .01, .01), (X + .05, .01, .02), (X + .05, 0, .02)], DARK); base.data.attributes.new('fine', 'FLOAT', 'FACE').data[0].value = .3; base.select_set(True); bpy.context.view_layer.objects.active = base; bpy.ops.object.join(); o = bpy.context.object; me = o.data
    fine = np.zeros(len(me.polygons), np.float32); me.attributes['fine'].data.foreach_get('value', fine); unwrap(me, fine, SIZE); return o


def bake(o, size, kind, passes, samples, path):
    im = bpy.data.images.new('to ' + kind, *size, float_buffer=True, alpha=True); im.colorspace_settings.name = 'Non-Color'
    for m in o.data.materials: n = m.node_tree.nodes.new('ShaderNodeTexImage'); n.image = im; m.node_tree.nodes.active = n
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o; o.data.uv_layers.active = o.data.uv_layers['bake']; sc.cycles.samples = samples; b = sc.render.bake; b.margin = 6; b.margin_type = 'EXTEND'; t = time.time()
    with gpu(): bpy.ops.object.bake(type=kind, pass_filter=passes, use_clear=True)
    a = np.zeros(size[0] * size[1] * 4, np.float32); im.pixels.foreach_get(a); a = a.reshape(size[1], size[0], 4); np.save(path, a.astype(np.float16)); print('baked', kind, size, samples, 'samples', round(time.time() - t), 's'); bpy.data.images.remove(im)


def pano(path, wide, samples, eye=(0, 0, 1.25)):
    cam = bpy.data.objects.new('pano', bpy.data.cameras.new('pano')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.type = 'PANO'; cam.data.panorama_type = 'EQUIRECTANGULAR'; cam.location = eye; cam.rotation_euler = (math.pi / 2, 0, -math.pi / 2)  # three.js keeps +x in the middle of the picture
    r = sc.render; r.resolution_x, r.resolution_y, r.resolution_percentage = wide, wide // 2, 100; sc.cycles.samples = samples; sc.view_settings.view_transform = 'Raw'; sc.view_settings.look = 'None'; r.image_settings.file_format = 'OPEN_EXR'; r.image_settings.color_depth = '32'; r.filepath = path
    with gpu(): bpy.ops.render.render(write_still=True)


def export(o, floor_):
    """The shapes, with one flat material each. Positions are stored at half size under a node that doubles them."""
    for a in [a.name for a in o.data.attributes if a.name in ('rand', 'local', 'gen', 'place', 'fine')]: o.data.attributes.remove(o.data.attributes[a])
    for q, name in ((o, 'room'), (floor_, 'floor')):
        me = q.data; me.transform(q.matrix_world); q.matrix_world = Matrix.Identity(4); me.transform(Matrix.Scale(.5, 4)); q.scale = (2, 2, 2); me.materials.clear(); me.materials.append(bpy.data.materials.new('x')); me.materials[0].name = name + '.new'
        me.polygons.foreach_set('material_index', np.zeros(len(me.polygons), np.int32))
        for u in [u.name for u in me.uv_layers if u.name != 'bake']: me.uv_layers.remove(me.uv_layers[u])
    for m in list(bpy.data.materials):
        if m.name in ('room', 'floor'): m.name = m.name + ' old'
    o.data.materials[0].name, floor_.data.materials[0].name = 'room', 'floor'; bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); floor_.select_set(True)
    p = os.path.join(OUT, 'arena.glb'); bpy.ops.export_scene.gltf(filepath=p, use_selection=True, export_format='GLB', export_yup=True, export_normals=False, export_attributes=False, export_animations=False); print('saved', p, os.path.getsize(p))


VIEWS = {'follow': ((-3.5, 1.35, 2.7), (0, 1.2, .1), 40), 'people': ((1.93, 1.5, 4.14), (0, .95, 0), 32), 'side': ((-4.6, 1.45, .4), (0, 1.3, .2), 40), 'back': ((-1.5, 1.9, -4.1), (0, 1.75, 1.6), 42), 'wide': ((-6.6, 2.4, 6.6), (1.6, 1.2, -1.2), 58), 'home': ((-5.4, 1.7, 2.2), (0, .9, .6), 40)}
if __name__ == '__main__':
    t0 = time.time(); room(); floor(); made = gear(); basket(); print('built', round(time.time() - t0, 1), 's', len(sc.objects), 'objects', tris([o for o in sc.objects if o.type == 'MESH']), 'triangles')
    numbers([o for o in sc.objects if o.type == 'MESH' and not o.get('page')])
    # The rack goes to the corner and the boxes beside it. After numbers(), so the patterns move along. The rack's parts are joined by material, so this goes by corner, not by object.
    for o in made: slide(o, -2.05, -2.3) if o['file'] == 'gear_rack' else slide(o, -4.6, 2.45) if o['file'] == 'gear_weights' else None
    if 'look' in JOBS:
        cam = bpy.data.objects.new('look', bpy.data.cameras.new('look')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.sensor_fit = 'VERTICAL'; sc.render.resolution_x, sc.render.resolution_y = 1280, 720; sc.cycles.samples = 64; sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'
        for n, (a, b, fov) in VIEWS.items():
            if any(j in VIEWS for j in JOBS) and n not in JOBS: continue
            a, b = Vector((a[0], -a[2], a[1])), Vector((b[0], -b[2], b[1])); cam.location = a; cam.data.angle = math.radians(fov); cam.rotation_euler = (b - a).to_track_quat('-Z', 'Y').to_euler(); sc.render.filepath = f'{WORK}/look/room-{n}.png'; t = time.time()
            with gpu(): bpy.ops.render.render(write_still=True)
            print('look', n, round(time.time() - t, 1), 's')
    if 'light' in JOBS: pano(os.path.join(WORK, 'light.exr'), 1024, 256); print('light rendered')
    if {'bake', 'export'} & set(JOBS):
        o, fl = gather(), bpy.data.objects['floor']; quick = 'quick' in JOBS
        if 'bake' in JOBS:
            bake(fl, (1536, 1408), 'DIFFUSE', {'DIRECT', 'INDIRECT'}, 48 if quick else 256, os.path.join(WORK, 'floor-light.npy'))
            bake(o, SIZE, 'DIFFUSE', {'COLOR'}, 2, os.path.join(WORK, 'room-color.npy')); bake(o, SIZE, 'COMBINED', {'DIRECT', 'INDIRECT', 'DIFFUSE', 'GLOSSY', 'EMIT'}, 24 if quick else SAMPLES, os.path.join(WORK, 'room-light.npy'))
        export(o, fl)
    print('GYM DONE', JOBS, round(time.time() - t0), 's')
