"""Builds the arena: a full-size court, two decks of stands with a crowd, light-up boards and the roof lights.

blender -b --factory-startup --disable-autoexec -P arena.py -- <human_base_meshes_bundle.blend> <work folder> <assets folder> [look | wood | room | pack | light | shapes ...]

The page gets: a picture of the stands seen from the shooter (arena-room.webp), the simple shapes it is projected on (arena.glb), the light that
falls on the player (arena.hdr), the light on the floor (arena-floor.webp) and the maple boards (maple.webp).

Blender space: z is up, the shooter stands at the origin and the basket is toward -y, which three.js reads as +z. Metres.
"""
import bpy, math, os, sys, time
import numpy as np
from mathutils import Vector

SRC, WORK, OUT, *JOBS = sys.argv[sys.argv.index('--') + 1:]
rng = np.random.default_rng(11)
RIM, FT = 7.5, .3048
BASE = RIM + 5.25 * FT                                   # baseline, 5 ft 3 in behind the middle of the rim
HALF_L, HALF_W = 47 * FT, 25 * FT                        # an NBA court is 94 x 50 ft
MID_Y = -(BASE - HALF_L)                                 # middle of the court
A, B, R = HALF_W + 3.0, HALF_L + 3.6, 2.0                # where the stands begin
EYE = (0, 0, 1.5)                                        # the picture of the stands is taken from here

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene; sc.render.engine = 'CYCLES'
p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'METAL'; p.get_devices()
for d in p.devices: d.use = d.type != 'CPU'
sc.cycles.device = 'GPU'; sc.cycles.use_denoising = True; sc.cycles.max_bounces = 5; sc.cycles.diffuse_bounces = 3
sc.world = bpy.data.worlds.new('w'); sc.world.color = (0, 0, 0)
if sc.world.node_tree and 'Background' in sc.world.node_tree.nodes: sc.world.node_tree.nodes['Background'].inputs[0].default_value = (.004, .005, .008, 1)


# --- Materials ------------------------------------------------------------------------------------------------------------
def material(name, color=(.5, .5, .5), rough=.6, metal=0., glow=0.):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if glow: b.inputs['Emission Color'].default_value = (*color, 1); b.inputs['Emission Strength'].default_value = glow
    return m


def crowd_material(name, colors, k, rough=.8):
    """A colour picked at random for every person, so one model gives thousands of different people."""
    m = material(name, rough=rough); nt = m.node_tree; info = nt.nodes.new('ShaderNodeObjectInfo')
    mul = nt.nodes.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'; mul.inputs[1].default_value = k; nt.links.new(info.outputs['Random'], mul.inputs[0])
    fr = nt.nodes.new('ShaderNodeMath'); fr.operation = 'FRACT'; nt.links.new(mul.outputs[0], fr.inputs[0])
    ramp = nt.nodes.new('ShaderNodeValToRGB'); ramp.color_ramp.interpolation = 'CONSTANT'; el = ramp.color_ramp.elements
    while len(el) < len(colors): el.new(1)
    for i, c in enumerate(colors): el[i].position = i / len(colors); el[i].color = (*c, 1)
    nt.links.new(fr.outputs[0], ramp.inputs[0]); nt.links.new(ramp.outputs[0], nt.nodes['Principled BSDF'].inputs['Base Color']); return m


hexes = lambda *h: [tuple(((int(c[i:i + 2], 16) / 255 + .055) / 1.055) ** 2.4 for i in (0, 2, 4)) for c in h]
TOP = crowd_material('top', hexes('1f4fb0', 'e9e7e2', '16181c', '2a5fc4', 'c8262b', 'f0efe9', '24272e', '8a8f98', '1a3f94', 'd9b13c', '45505e', 'ffffff', '7d1f28', '3c6f5a', '101216', '5b83c9'), 1.)
LEGS = crowd_material('legs', hexes('1d2430', '2b3a55', '15161a', '3b4a66', '6b6256', '22252b', '8c8474'), 7.31)
SKIN = crowd_material('skin', hexes('8d5b3f', 'c99a78', '5b3725', 'e0b698', 'a8734f', 'd6a685', '43281b', 'b98561'), 13.7, .55)
HAIR = crowd_material('hair', hexes('17110d', '2a1d14', '0d0b0a', '4a3320', '7d5c38', '1b1512', '8f8a84'), 23.1, .7)
SHOE = material('shoes', (.12, .12, .13), .7)
SEAT = material('seat', (.012, .022, .06), .5)
STEP = material('step', (.05, .052, .06), .85)
DARK = material('dark', (.02, .021, .025), .8)


# --- The crowd: Blender's human base meshes, dressed by region and posed in their seats -----------------------------------
def person_parts():
    bpy.ops.wm.append  # keeps the operator module loaded in background mode
    with bpy.data.libraries.load(SRC) as (a, b): b.objects = [n for n in a.objects if n in ('GEO-body_male_realistic', 'GEO-body_female_realistic')]
    return [o for o in b.objects if o]


REST = dict(shoulder=(.166, .008, 1.345), elbow=(.294, 0, 1.091), wrist=(.376, -.063, .882), tip=(.41, -.13, .805), hip=(.092, -.008, .895), knee=(.139, .012, .448), ankle=(.172, .056, .07), toe=(.222, -.118, .012))
BONES = ['trunk', 'head'] + [n + s for s in 'LR' for n in ('arm', 'fore', 'thigh', 'shin', 'foot')]


def turn(a, b):
    """The smallest rotation from direction a to direction b."""
    return np.array(Vector(a).rotation_difference(Vector(b)).to_matrix())


def prepare(o):
    """Weights every vertex to the nearest bones of a simple skeleton and works out what it wears."""
    me = o.data; n = len(me.vertices); co = np.zeros(n * 3); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3); co -= [(co[:, 0].max() + co[:, 0].min()) / 2, 0, co[:, 2].min()]
    k = 1.684 / co[:, 2].max(); co = co * k; co[:, 1] -= np.median(co[co[:, 2] > 1.0][:, 1]) - .01
    f = np.array([(list(q.vertices) + [q.vertices[-1]] * 4)[:4] for q in me.polygons]); no = np.zeros(n * 3); me.vertices.foreach_get('normal', no); no = no.reshape(-1, 3)
    seg = {'trunk': ((0, 0, .92), (0, 0, 1.40)), 'head': ((0, -.01, 1.50), (0, -.03, 1.64))}
    for s, x in (('L', 1), ('R', -1)):
        j = {a: np.array(b) * [x, 1, 1] for a, b in REST.items()}
        seg |= {'arm' + s: (j['shoulder'], j['elbow']), 'fore' + s: (j['elbow'], j['tip']), 'thigh' + s: (j['hip'], j['knee']), 'shin' + s: (j['knee'], j['ankle']), 'foot' + s: (j['ankle'], j['toe'])}
    fat = {'trunk': .13, 'head': .085, 'arm': .045, 'fore': .035, 'thigh': .075, 'shin': .05, 'foot': .04}; W = np.zeros((n, len(BONES)))
    for i, b in enumerate(BONES):
        a, c = map(np.array, seg[b]); t = np.clip(((co - a) @ (c - a)) / ((c - a) @ (c - a)), 0, 1)[:, None]; d = np.linalg.norm(co - a - t * (c - a), axis=1) - fat[b.rstrip('LR') if b != 'trunk' else b]
        if b[-1] in 'LR' and b != 'trunk': d += np.where(co[:, 0] * (1 if b[-1] == 'L' else -1) < -.005, .5, 0)
        W[:, i] = np.exp(-np.clip(d, -.02, 1) / .017)
    W /= W.sum(1, keepdims=True)
    return dict(co=co, no=no, f=f, W=W, seg=seg)


def pose(m, seated, arms, lean=8., look=0., hair='short', sleeve=.45, wide=1.):
    """One spectator. `arms` gives the direction of each upper arm and forearm for the left side and the right side."""
    co, no, W = m['co'], m['no'], m['W']; z, x = co[:, 2], np.abs(co[:, 0]); seg = m['seg']
    down = np.array(REST['elbow']) - REST['shoulder']; along = ((np.c_[x, co[:, 1:]] - REST['shoulder']) @ down) / (down @ down); armv = W[:, [BONES.index(b) for b in ('armL', 'armR', 'foreL', 'foreR')]].sum(1) > .5
    face = (co[:, 1] < -.055) & (z < 1.615) & (z > 1.44)
    kind = np.full(len(co), 2)                                                     # 0 top, 1 legs, 2 skin, 3 hair, 4 shoes
    kind[(z < 1.40) & (z > .90) & ~armv] = 0; kind[armv & (along < sleeve)] = 0; kind[(z <= .90) & ~armv] = 1; kind[(z < .075) & ~armv] = 4
    kind[(z > 1.535) & ~face] = 3
    if hair == 'long': kind[(z > 1.36) & (co[:, 1] > .0) & (x < .10) & ~armv] = 3
    if hair == 'none': kind[kind == 3] = 2
    v = co + no * np.select([kind == 0, kind == 1, kind == 3, kind == 4], [.017 + .012 * (z < 1.1), .013, .014 + .022 * (hair == 'long') * (z < 1.6), .012], 0)[:, None]; v[:, 0] *= np.where(armv, 1, wide)
    la = math.radians(lean); up = np.array([0, -math.sin(la), math.cos(la)]); hip = np.array([0, 0, .55 if seated else .915]); T = {}
    T['trunk'] = (turn((0, 0, 1), up), np.array([0, 0, .92]), hip); at = lambda b, q: T[b][0] @ (np.array(q) - T[b][1]) + T[b][2]
    c, s = math.cos(look), math.sin(look); T['head'] = (np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]]) @ turn((0, 0, 1), up * .4 + [0, 0, .6]), np.array([0, 0, 1.46]), at('trunk', (0, 0, 1.46)))
    for side, k in (('L', 1), ('R', -1)):
        a, b = seg['arm' + side]; u, w = [np.array(q) / np.linalg.norm(q) * 1. for q in arms[0 if side == 'L' else 1]]
        T['arm' + side] = (turn(b - a, u), a, at('trunk', a)); a2, b2 = seg['fore' + side]; T['fore' + side] = (turn(b2 - a2, w), a2, at('arm' + side, a2))
        h, kn = seg['thigh' + side]; T['thigh' + side] = (turn(kn - h, (k * .22, -1, -.06) if seated else (k * .06, -.02, -1)), h, hip + [k * .092, 0, -.02]); an = seg['shin' + side]
        T['shin' + side] = (turn(an[1] - an[0], (k * .02, .10, -1) if seated else (k * .03, .04, -1)), an[0], at('thigh' + side, an[0])); T['foot' + side] = (np.eye(3), an[1], at('shin' + side, an[1]))
    out = sum(W[:, i:i + 1] * ((v - T[b][1]) @ T[b][0].T + T[b][2]) for i, b in enumerate(BONES)); out[:, 2] -= out[:, 2].min()
    me = bpy.data.meshes.new('person'); me.from_pydata(out.tolist(), [], [list(dict.fromkeys(q)) for q in m['f'].tolist()])
    for q in (TOP, LEGS, SKIN, HAIR, SHOE): me.materials.append(q)
    me.polygons.foreach_set('material_index', np.array([np.bincount(kind[q], minlength=5).argmax() for q in m['f']], np.int32)); me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), bool))
    o = bpy.data.objects.new('person', me); sc.collection.objects.link(o); d = o.modifiers.new('d', 'DECIMATE'); d.ratio = .16
    me2 = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(o); return me2


def crowd():
    rest = lambda k: ((k * .35, -.35, -1), (-k * .25, -1, -.12)); clap = lambda k: ((k * .35, -.55, -1), (-k * .62, -.75, .55)); up = lambda k: ((k * .75, -.25, 1), (k * .05, -.12, 1))
    phone = lambda k: ((k * .25, -.8, -.5), (-k * .10, -.45, 1)); fold = lambda k: ((k * .30, -.35, -1), (-k * 1, -.6, .12)); knees = lambda k: ((k * .25, -.8, -.8), (-k * .35, -.8, -.4)); half = lambda k: ((k * .9, -.2, .2), (k * .1, -.2, 1))
    seated, standing = [], []
    for i, m in enumerate(prepare(o) for o in person_parts()):
        hair = 'short' if i == 0 else 'long'; w = 1.10 if i == 0 else 1.0
        for a, lean, look in ((rest, 2, .1), (clap, 6, -.1), (knees, 24, .05), (fold, 0, -.25), (phone, 4, 0), (rest, -4, .35), (up, 2, 0)): seated.append(pose(m, True, (a(1), a(-1)), lean, look, hair, .5 if look < .2 else .97, w))
        seated.append(pose(m, True, (phone(1), rest(-1)), 6, .2, 'none' if i == 0 else 'long', .97, w))
        for a, b, lean in ((up, up, -4), (clap, clap, 4), (up, half, -2), (half, up, 0)): standing.append(pose(m, False, (a(1), b(-1)), lean, 0, hair, .5, w))
    return seated, standing


# --- Stands -----------------------------------------------------------------------------------------------------------------
def ring(d, n=None, step=.5):
    """Points round the court, d metres outside the first row, with the direction that faces the court."""
    a, b, r = A + d, B + d, max(.3, R + d); parts = [((a, -(b - r)), (0, 1), 2 * (b - r)), ((a - r, b - r), 0), ((a - r, b), (-1, 0), 2 * (a - r)), ((-(a - r), b - r), 1), ((-a, b - r), (0, -1), 2 * (b - r)), ((-(a - r), -(b - r)), 2), ((-(a - r), -b), (1, 0), 2 * (a - r)), ((a - r, -(b - r)), 3)]
    size = [q[2] if len(q) == 3 else r * math.pi / 2 for q in parts]; total = sum(size); n = n or int(total / step); s = (np.arange(n) + .5) / n * total; out = []
    for t in s:
        for q, l in zip(parts, size):
            if t <= l: break
            t -= l
        if len(q) == 3: x, y, dx, dy = q[0][0] + q[1][0] * t, q[0][1] + q[1][1] * t, q[1][0], q[1][1]
        else: w = q[1] * math.pi / 2 + t / r; x, y, dx, dy = q[0][0] + r * math.cos(w), q[0][1] + r * math.sin(w), -math.sin(w), math.cos(w)
        out.append((x, y + MID_Y, -dy, dx))
    return np.array(out)


def loft(name, profile, mat, n=240, close=False):
    """A surface swept round the court from a list of (distance, height)."""
    rows = [np.c_[ring(d, n)[:, :2], np.full(n, z)] for d, z in profile]; v = np.concatenate(rows); f = []
    for k in range(len(rows) - 1): f += [(k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i) for i in range(n)]
    if close: f.append(tuple(range((len(rows) - 1) * n, len(rows) * n)))
    me = bpy.data.meshes.new(name); me.from_pydata(v.tolist(), [], f); me.materials.append(mat); o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); return o


def box(at, size, mat, turn_=0.):
    if 'cube' not in bpy.data.meshes:
        me = bpy.data.meshes.new('cube'); q = [(x, y, z) for x in (-.5, .5) for y in (-.5, .5) for z in (-.5, .5)]; me.from_pydata(q, [], [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)])
    me = bpy.data.meshes['cube'].copy(); me.materials.append(mat); o = bpy.data.objects.new('box', me); o.location = at; o.scale = size; o.rotation_euler[2] = turn_; sc.collection.objects.link(o); return o


LOW = [(.9 * k, .28 + .30 * k + .0065 * k * k) for k in range(22)]
HIGH = [(20.4 + .85 * k, 14.0 + .54 * k) for k in range(19)]


def stands():
    seated, standing = crowd(); seat = bpy.data.meshes.new('seat'); q = []
    for (x, y, z), (w, d, h) in (((0, .05, .42), (.46, .44, .06)), ((0, .27, .68), (.46, .05, .52))): q += [(x + sx * w / 2, y + sy * d / 2, z + sz * h / 2) for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]
    seat.from_pydata(q, [], [tuple(i + k for i in f) for k in (0, 8) for f in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3))]); seat.materials.append(SEAT)
    people = 0
    for deck, rows in (('low', LOW), ('high', HIGH)):
        prof = []
        for d, h in rows: prof += [(d - .42, h), (d + (.48 if deck == 'low' else .43), h)]
        loft('steps ' + deck, [(rows[0][0] - .42, 0 if deck == 'low' else rows[0][1] - 1)] + prof, STEP)
        for d, h in rows:
            for x, y, nx, ny in ring(d, step=.54):
                far = (math.atan2(x, -(y - MID_Y)) * 21 / math.pi) % 1  # stairs cut the stands into blocks
                if far < .055: continue
                w = math.atan2(ny, nx) + math.pi / 2; s = bpy.data.objects.new('seat', seat); s.location = (x, y, h); s.rotation_euler[2] = w; sc.collection.objects.link(s)
                if rng.random() > (.95 if deck == 'low' else .86): continue
                up_ = rng.random() < (.13 if deck == 'low' else .06); me = (standing if up_ else seated)[rng.integers(len(standing if up_ else seated))]
                o = bpy.data.objects.new('p', me); o.location = (x + nx * (.28 if up_ else .02) + rng.normal(0, .03), y + ny * (.28 if up_ else .02), h); o.rotation_euler[2] = w + rng.normal(0, .16); g = rng.normal(1.03, .055); o.scale = (g, g, g); sc.collection.objects.link(o); people += 1
    print('people', people)


def words(text, mat, size):
    c = bpy.data.curves.new('t', 'FONT'); c.body = text; c.size = size; c.align_x = c.align_y = 'CENTER'; c.extrude = .004; c.space_character = 1.12
    o = bpy.data.objects.new('t', c); sc.collection.objects.link(o); me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); me.materials.append(mat); bpy.data.objects.remove(o); return me


def sign(me, x, y, z, nx, ny, off=.03):
    o = bpy.data.objects.new('sign', me); o.location = (x + nx * off, y + ny * off, z); o.rotation_euler = (math.pi / 2, 0, math.atan2(ny, nx) + math.pi / 2); sc.collection.objects.link(o)


def building():
    blue, white, navy = material('led blue', (.012, .085, .60), glow=1.5), material('led white', (.85, .92, 1), glow=1.7), material('led navy', (.004, .016, .10), glow=1.5)
    warm, glass = material('suite', (1, .72, .42), glow=.13), material('glass', (.02, .03, .04), .1)
    # Boards beside the court, the ribbon between the decks, and the boxes under it.
    loft('board back', [(-.62, 0), (-.62, .92), (-.45, .92), (-.45, 0)], DARK); small = words('SOMATIC', white, .50); pts = ring(-.62, 44)
    for i, (x, y, nx, ny) in enumerate(pts):
        if abs(x) < 1.7 and abs(y - MID_Y) > HALF_L: continue  # the basket's base stands here
        w = math.atan2(ny, nx) + math.pi / 2; l = np.hypot(*(pts[1][:2] - pts[0][:2])) - .04
        box((x + nx * .02, y + ny * .02, .47), (l, .03, .84), blue if i % 2 else navy, w)
        if min(abs(nx), abs(ny)) < .05: sign(small, x, y, .47, nx, ny, .045)
    loft('facade', [(19.6, 9.3), (20.8, 9.3), (20.8, 13.2), (19.9, 13.2), (19.9, 14.1)], DARK); loft('ribbon', [(19.87, 13.22), (19.87, 14.05)], navy); big = words('SOMATIC', white, .72)
    for i, (x, y, nx, ny) in enumerate(ring(19.86, 40)): sign(big, x, y, 13.62, nx, ny, .06)
    for x, y, nx, ny in ring(20.7, 74): box((x, y, 11.2), (1.9, .05, 1.7), warm if rng.random() < .62 else glass, math.atan2(ny, nx) + math.pi / 2)
    loft('shell', [(35.9, 23.6), (36.6, 23.7), (36.6, 28)], DARK, close=True)
    # Roof: steel, then the rows of lamps. The lamps you see are dim; the spots beside them do the lighting.
    for y in np.arange(-24, 36, 6.): box((0, y, 25.2), (80, .25, .5), DARK); box((0, y, 26.4), (80, .15, .2), DARK)
    for x in np.arange(-30, 31, 7.5): box((x, 5, 25.6), (.2, 100, .4), DARK)
    lamp = material('lamp', (1, .97, .92), glow=20); disc = bpy.data.meshes.new('disc'); disc.from_pydata([(.30 * math.cos(a), .30 * math.sin(a), 0) for a in np.linspace(0, 2 * math.pi, 20, endpoint=False)], [], [tuple(range(20))]); disc.materials.append(lamp)
    spots = [(sx * 15.5, y) for sx in (-1, 1) for y in np.arange(-11.5, 24, 2.2)] + [(x, y) for y in (MID_Y - 21, MID_Y + 21) for x in np.arange(-9, 10, 3.)]
    for i, (x, y) in enumerate(spots):
        aim = Vector((np.clip(-x * .12, -4, 4), MID_Y + (y - MID_Y) * .72, 0)); at = Vector((x, y, 23.4)); q = (aim - at).to_track_quat('-Z', 'Y').to_euler()
        l = bpy.data.lights.new('spot', 'SPOT'); l.energy = 1050; l.spot_size = math.radians(46); l.spot_blend = .55; l.shadow_soft_size = .3; l.color = (1, .965, .91); o = bpy.data.objects.new('spot', l); o.location = at; o.rotation_euler = q; sc.collection.objects.link(o)
        for k in range(3): d = bpy.data.objects.new('disc', disc); d.location = at + Vector((0, (k - 1) * .72, .1)); d.rotation_euler = q; sc.collection.objects.link(d)
        box(at + Vector((0, 0, .5)), (.5, 2.2, .35), DARK)
    for x, y, nx, ny in ring(9, 26):  # house lights over the stands
        l = bpy.data.lights.new('house', 'AREA'); l.energy = 210; l.size = 2.5; l.color = (.80, .88, 1); o = bpy.data.objects.new('house', l); o.location = (x, y, 24.5); o.rotation_euler = (Vector((x - nx * 6, y - ny * 6, 5)) - o.location).to_track_quat('-Z', 'Y').to_euler(); o.visible_camera = False; sc.collection.objects.link(o)
    # The scoreboard hangs over the middle of the court.
    for z, h, a in ((13.2, 4.2, 6.4), (10.7, .7, 6.0), (15.8, .7, 6.0)):
        box((0, MID_Y, z), (a, a, h), DARK)
        for nx, ny in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            box((nx * (a / 2 + .02), MID_Y + ny * (a / 2 + .02), z), (.04 if nx else a - .3, .04 if ny else a - .3, h - .25), navy if h > 1 else blue); sign(words('SOMATIC', white, 1.05 if h > 1 else .42), nx * a / 2, MID_Y + ny * a / 2, z, nx, ny, .08)


def boards(path=None, size=2048, tile=2.736, strip=.057):
    """Maple: 57 mm strips cut to random lengths, each with its own tone and grain. The picture repeats every 2.736 m."""
    n = round(tile / strip); px = size // 1; y = (np.arange(size) + .5) / size * tile; img = np.zeros((size, size, 3), np.float32); hgt = np.zeros((size, size), np.float32); r = np.random.default_rng(5)
    base = np.array([.605, .385, .195])
    def lines(count, m):  # smooth noise that repeats
        g = r.normal(size=count); x = np.arange(m) / m * count; i = x.astype(int); f = x - i; f = f * f * (3 - 2 * f); return g[i % count] * (1 - f) + g[(i + 1) % count] * f
    for s in range(n):
        a, b = round(s * size / n), round((s + 1) * size / n); w = b - a; cuts = np.sort(r.uniform(0, tile, r.integers(3, 6))); cuts = cuts[np.r_[True, np.diff(cuts) > .25]]; which = np.searchsorted(cuts, y) % len(cuts); u = (np.arange(w) + .5) / w
        for c in range(len(cuts)):
            rows = which == c; tone = 1 + r.normal(0, .075); warm = r.normal(0, .02); sway = lines(5, size)[rows] * .10 + lines(23, size)[rows] * .03; fine = lines(r.integers(14, 26), 4096)
            q = (u[None] + sway[:, None]) * r.uniform(.25, .6) + r.uniform(); grain = fine[(q * 4096).astype(int) % 4096]; streak = r.normal(size=(1, w)) * .4 + lines(700, size)[rows][:, None] * .25
            flat = 1 + .040 * grain + .018 * streak; col = base * tone * np.array([1 + warm, 1, 1 - warm * 1.6]); img[np.ix_(np.where(rows)[0], np.arange(a, b))] = flat[..., None] * col
        edge = np.minimum(u, 1 - u) * strip; gap = np.clip((edge - .0002) / .0009, 0, 1); img[:, a:b] *= (.62 + .38 * gap)[None, :, None]
        for c in cuts: d = np.abs((y - c + tile / 2) % tile - tile / 2); img[:, a:b] *= (.66 + .34 * np.clip((d - .0003) / .0012, 0, 1))[:, None, None]
    img = np.clip(img, 0, 1); im = bpy.data.images.new('maple', size, size); im.colorspace_settings.name = 'sRGB'
    s = np.where(img <= .0031308, img * 12.92, 1.055 * img ** (1 / 2.4) - .055); im.pixels.foreach_set(np.concatenate([s, np.ones((size, size, 1))], 2).astype(np.float32).ravel()); im.update()
    if path: im.file_format = 'WEBP'; im.save(filepath=path, quality=84); print('maple', os.path.getsize(path))
    return im


def floor():
    m = material('floor', (.5, .32, .17), .28); nt = m.node_tree; tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = boards(); co = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1 / 2.736,) * 3
    nt.links.new(co.outputs['Object'], mp.inputs[0]); nt.links.new(mp.outputs[0], tex.inputs[0]); nt.links.new(tex.outputs[0], nt.nodes['Principled BSDF'].inputs['Base Color'])
    apron = material('apron', (.010, .030, .13), .3)
    for name, a, b, z, mat in (('apron', A + .2, B + .2, 0, apron), ('court', HALF_W, HALF_L, .002, m)):
        me = bpy.data.meshes.new(name); me.from_pydata([(-a, MID_Y - b, z), (a, MID_Y - b, z), (a, MID_Y + b, z), (-a, MID_Y + b, z)], [], [(0, 1, 2, 3)]); me.materials.append(mat); me.uv_layers.new().data.foreach_set('uv', [0, 0, 1, 0, 1, 1, 0, 1]); o = bpy.data.objects.new(name, me); sc.collection.objects.link(o)
    # The far basket, from props.py.
    path = os.path.join(WORK, 'props.blend')
    if os.path.exists(path):
        with bpy.data.libraries.load(path) as (a, b): b.objects = [n for n in a.objects if n in ('rim', 'steel', 'glass', 'paint', 'pad', 'net')]
        for o in b.objects: o.location = (0, 2 * MID_Y + RIM, 3.05); o.rotation_euler[2] = math.pi; sc.collection.objects.link(o)


def pano(path, w, samples, low=-90.):
    cam = bpy.data.objects.new('pano', bpy.data.cameras.new('pano')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.type = 'PANO'; cam.data.panorama_type = 'EQUIRECTANGULAR'; cam.data.clip_end = 300
    cam.location = EYE; cam.rotation_euler = (math.pi / 2, 0, -math.pi / 2)  # three.js keeps +x in the middle of the picture
    r = sc.render; r.resolution_x, r.resolution_y, r.resolution_percentage = w, w // 2, 100; sc.cycles.samples = samples; sc.view_settings.view_transform = 'Raw'; r.image_settings.file_format = 'OPEN_EXR'; r.image_settings.color_depth = '16'; r.use_border = r.use_crop_to_border = low > -90
    r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = 0, 1, (low + 90) / 180, 1; r.filepath = path; t = time.time(); bpy.ops.render.render(write_still=True); print('rendered', path, round(time.time() - t), 's')


def pixels(path):
    im = bpy.data.images.load(path); w, h = im.size; a = np.zeros(w * h * 4, np.float32); im.pixels.foreach_get(a); return a.reshape(h, w, 4)[..., :3]


def save(a, path, quality):
    h, w = a.shape[:2]; im = bpy.data.images.new('out', w, h); im.colorspace_settings.name = 'Non-Color'; im.pixels.foreach_set(np.concatenate([np.clip(a, 0, 1), np.ones((h, w, 1))], 2).astype(np.float32).ravel()); im.update(); im.file_format = 'WEBP'; im.save(filepath=path, quality=quality); print('saved', path, w, h, os.path.getsize(path))


def lens(a, r):
    """Blurs like an open lens: every bright lamp turns into a small disc."""
    h, w = a.shape[:2]; pad = np.pad(a, ((32, 32), (0, 0), (0, 0)), 'edge'); H = h + 64; y, x = np.mgrid[-32:33, -32:33]; k = np.clip(r + .5 - np.hypot(x, y), 0, 1); k /= k.sum(); K = np.zeros((H, w)); K[:65, :65] = k; K = np.fft.rfft2(np.roll(K, (-32, -32), (0, 1)))
    return np.stack([np.fft.irfft2(np.fft.rfft2(pad[..., c]) * K, (H, w)) for c in range(3)], -1)[32:-32]


LOWEST = -13.
if 'wood' in JOBS: boards(os.path.join(OUT, 'maple.webp'))
if {'look', 'room', 'light'} & set(JOBS):
    t0 = time.time(); floor(); building(); stands(); print('built', round(time.time() - t0), 's', len(sc.objects), 'objects')
if 'look' in JOBS:
    cam = bpy.data.objects.new('look', bpy.data.cameras.new('look')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.sensor_fit = 'VERTICAL'; sc.render.resolution_x, sc.render.resolution_y = 1100, 620; sc.cycles.samples = 40; sc.view_settings.view_transform = 'AgX'
    for i, (a, b, fov) in enumerate((((-4.4, 0, 1.45), (0, -.2, 1.3), 38), ((-3.2, 4.6, 1.2), (0, -3.6, 2.6), 46), ((1.5, -6.5, 1.6), (0, 0, 1.8), 40), ((-9, 17, 9), (3, -6, 3), 60))):
        cam.location = a; cam.data.angle = math.radians(fov); cam.rotation_euler = (Vector(b) - cam.location).to_track_quat('-Z', 'Y').to_euler(); sc.render.filepath = os.path.join(WORK, f'look-arena-{i}.png'); bpy.ops.render.render(write_still=True)
if 'room' in JOBS: pano(os.path.join(WORK, 'room.exr'), 6144, 64, LOWEST)
if {'room', 'pack'} & set(JOBS):  # the page reads this back with pow(v, 3) * 3, which keeps detail in the dark crowd
    a = np.maximum(lens(pixels(os.path.join(WORK, 'room.exr')), 3.), 0)
    save((a / 3) ** (1 / 3) + np.random.default_rng(1).uniform(-.5, .5, (*a.shape[:2], 1)) / 255, os.path.join(OUT, 'arena-room.webp'), 90)
if 'light' in JOBS:
    pano(os.path.join(WORK, 'light.exr'), 1024, 256); r = sc.render; r.use_border = False; r.image_settings.file_format = 'HDR'; im = bpy.data.images.load(os.path.join(WORK, 'light.exr')); im.scale(512, 256); im.file_format = 'HDR'; im.save_render(filepath=os.path.join(OUT, 'arena.hdr'), scene=sc)
    o = bpy.data.objects['court']; m = o.data.materials[0]; im = bpy.data.images.new('court light', 256, 480, float_buffer=True); im.colorspace_settings.name = 'Non-Color'; n = m.node_tree.nodes.new('ShaderNodeTexImage'); n.image = im; m.node_tree.nodes.active = n
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o; sc.cycles.samples = 200; bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, margin=0)
    a = np.zeros(256 * 480 * 4, np.float32); im.pixels.foreach_get(a); a = a.reshape(480, 256, 4)[..., :3]; print('court light', a.mean((0, 1)), a.min(), a.max(), 'at shooter', a[int((-MID_Y + HALF_L) / (2 * HALF_L) * 480), 128]); save(a / a.max(), os.path.join(OUT, 'arena-floor.webp'), 90)
# The shapes the picture of the stands is projected on.
if 'shapes' in JOBS:
    for o in list(sc.objects): bpy.data.objects.remove(o)
    loft('room', [(-.62, -.02), (-.62, .93), (.25, 1.45), (19.2, 10.2), (20.4, 10.4), (20.4, 13.1), (19.9, 13.2), (19.9, 14.3), (20.4, 15.2), (35.9, 24.9), (36.4, 28)], DARK, 120, close=True)
    bpy.ops.object.select_all(action='SELECT'); bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'arena.glb'), use_selection=True, export_format='GLB', export_yup=True, export_materials='NONE', export_normals=False, export_texcoords=False)
print('ARENA DONE', JOBS)
