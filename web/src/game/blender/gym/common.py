"""Small Blender helpers shared by the files that build the gym. Metres, z is up. Three.js later reads x, z, -y."""
import bpy, bmesh, math, os, sys, time
import numpy as np
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))


class gpu:
    """with gpu(): only one render at a time on this computer. Each one takes several gigabytes, and two at once are far slower than one after the other."""
    def __enter__(s): import fcntl; s.f = open(os.path.join(HERE, 'gpu.lock'), 'w'); fcntl.flock(s.f, fcntl.LOCK_EX)
    def __exit__(s, *_): s.f.close()


def rgb(h):
    """'#rrggbb' as linear light."""
    h = h.lstrip('#'); return tuple(((int(h[i:i + 2], 16) / 255 + .055) / 1.055) ** 2.4 if int(h[i:i + 2], 16) > 10 else int(h[i:i + 2], 16) / 255 / 12.92 for i in (0, 2, 4))


def fresh():
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.render.engine = 'CYCLES'
    p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'METAL'; p.get_devices()
    for d in p.devices: d.use = d.type != 'CPU'
    sc.cycles.device = 'GPU'; sc.cycles.use_denoising = True; sc.cycles.max_bounces = 6; sc.cycles.diffuse_bounces = 4; sc.cycles.glossy_bounces = 3
    sc.world = bpy.data.worlds.new('w'); return sc


MATS = {}


def mat(name, color, rough=.5, metal=0., glow=0., vary=None, bump=None, coat=0.):
    """A material. color: '#hex' or linear rgb. vary=(noise size per metre, amount 0..1) changes the tone from spot to spot.
    bump=('noise' | 'cells' | 'brush', size per metre, depth in metres). Made once per name."""
    if name in MATS and MATS[name].name in bpy.data.materials: return MATS[name]
    c = rgb(color) if isinstance(color, str) else tuple(color); m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; N, L = nt.nodes, nt.links.new; b = N['Principled BSDF']
    b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal; b.inputs['Coat Weight'].default_value = coat
    if glow: b.inputs['Emission Color'].default_value = (*c, 1); b.inputs['Emission Strength'].default_value = glow
    if vary or bump: co = N.new('ShaderNodeNewGeometry')
    if vary:
        n = N.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = vary[0]; n.inputs['Detail'].default_value = 6; n.inputs['Roughness'].default_value = .62; L(co.outputs['Position'], n.inputs['Vector'])
        r = N.new('ShaderNodeMapRange'); r.inputs['From Min'].default_value = .3; r.inputs['From Max'].default_value = .7; r.inputs['To Min'].default_value = 1 - vary[1]; r.inputs['To Max'].default_value = 1 + vary[1]; L(n.outputs[0], r.inputs['Value'])
        k = N.new('ShaderNodeVectorMath'); k.operation = 'SCALE'; k.inputs[0].default_value = c; L(r.outputs[0], k.inputs['Scale']); L(k.outputs[0], b.inputs['Base Color'])
    if bump:
        kind, size, deep = bump
        if kind == 'cells': t = N.new('ShaderNodeTexVoronoi'); t.feature = 'SMOOTH_F1'; t.inputs['Scale'].default_value = size; out = t.outputs['Distance']
        else: t = N.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value = size; t.inputs['Detail'].default_value = 4; out = t.outputs[0]
        if kind == 'brush': s = N.new('ShaderNodeVectorMath'); s.operation = 'MULTIPLY'; s.inputs[1].default_value = (1, 1, .03); L(co.outputs['Position'], s.inputs[0]); L(s.outputs[0], t.inputs['Vector'])
        else: L(co.outputs['Position'], t.inputs['Vector'])
        bp = N.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = 1; bp.inputs['Distance'].default_value = deep; L(out, bp.inputs['Height']); L(bp.outputs[0], b.inputs['Normal'])
    MATS[name] = m; return m


def put(name, v, f, m, smooth=False, at=None, rot=None):
    """A mesh object from points and faces."""
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(map(float, p)) for p in v], [], [tuple(map(int, q)) for q in f]); me.materials.append(m); me.validate(); o = bpy.data.objects.new(name, me)
    if smooth: me.shade_smooth()
    if at is not None: o.location = at
    if rot is not None: o.rotation_euler = rot
    bpy.context.scene.collection.objects.link(o); return o


def _finish(bm, name, m, smooth, at, rot):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); me.materials.append(m)
    if smooth: me.shade_smooth(); me.set_sharp_from_angle(angle=math.radians(40))
    o = bpy.data.objects.new(name, me); o.location = at
    if rot is not None: o.rotation_euler = rot
    bpy.context.scene.collection.objects.link(o); return o


def box(name, at, size, m, bevel=.003, turn=0., seg=2, drop=()):
    """A box with rounded edges. at: its middle. turn: around z. drop: sides to leave out, like ('-z', '+y'), for sides nobody can see."""
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel: bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(bevel, min(size) * .49), segments=seg, profile=.5, affect='EDGES', clamp_overlap=True)
    bm.normal_update()
    for d in drop: ax = 'xyz'.index(d[1]); s = 1 if d[0] == '+' else -1; bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal[ax] * s > .99 and abs(f.calc_center_median()[ax] * s - size[ax] / 2) < 1e-4], context='FACES')
    return _finish(bm, name, m, bool(bevel), at, (0, 0, turn))


def lathe(name, profile, m, at=(0, 0, 0), axis=(0, 0, 1), sides=40):
    """Turns a line of (radius, height) points around an axis. Start and end at radius 0 to close it."""
    prof = np.array(profile, float); a = np.linspace(0, 2 * math.pi, sides, endpoint=False); v, f, ring = [], [], []
    for r, h in prof:
        if r < 1e-6: ring.append([len(v)]); v.append((0, 0, h))
        else: ring.append(list(range(len(v), len(v) + sides))); v += [(r * math.cos(t), r * math.sin(t), h) for t in a]
    for p, q in zip(ring, ring[1:]):
        for i in range(sides):
            j = (i + 1) % sides
            if len(p) == 1 and len(q) == 1: continue
            f.append((p[0], q[j], q[i]) if len(p) == 1 else (p[i], p[j], q[0]) if len(q) == 1 else (p[i], p[j], q[j], q[i]))
    bm = bmesh.new(); bv = [bm.verts.new(p) for p in v]
    for q in f: bm.faces.new([bv[i] for i in q])
    return _finish(bm, name, m, True, at, Vector((0, 0, 1)).rotation_difference(Vector(axis)).to_euler())


def cyl(name, a, b, r, m, sides=28, bevel=.002):
    """A solid cylinder from point a to point b."""
    a, b = Vector(a), Vector(b); h = (b - a).length; k = min(bevel, r * .45, h * .45)
    return lathe(name, [(0, 0), (r - k, 0), (r - k * .3, k * .3), (r, k), (r, h - k), (r - k * .3, h - k * .3), (r - k, h), (0, h)] if k else [(0, 0), (r, 0), (r, h), (0, h)], m, a, b - a, sides)


def tube(name, pts, r, m, sides=14, closed=False):
    """A round bar or rope along points. r can be one number or one per point."""
    P = np.array(pts, float); n = len(P); R = np.broadcast_to(np.asarray(r, float), (n,)); T = np.roll(P, -1, 0) - np.roll(P, 1, 0) if closed else np.gradient(P, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True) + 1e-12
    u = np.cross(T[0], (0, 0, 1) if abs(T[0][2]) < .9 else (1, 0, 0)); u /= np.linalg.norm(u); v = []; a = np.linspace(0, 2 * math.pi, sides, endpoint=False)
    for p, t, q in zip(P, T, R): u = u - t * (u @ t); u /= np.linalg.norm(u); w = np.cross(t, u); v += [p + q * (math.cos(k) * u + math.sin(k) * w) for k in a]
    f = [(i * sides + k, i * sides + (k + 1) % sides, ((i + 1) % n) * sides + (k + 1) % sides, ((i + 1) % n) * sides + k) for i in range(n if closed else n - 1) for k in range(sides)]
    if not closed: f += [tuple(range(sides))[::-1], tuple(range((n - 1) * sides, n * sides))]
    o = put(name, v, f, m); o.data.shade_smooth(); o.data.set_sharp_from_angle(angle=math.radians(50)); return o


def text(name, body, size, at, rot, m, thick=.004, bold=False):
    c = bpy.data.curves.new(name, 'FONT'); c.body = body; c.size = size; c.align_x = c.align_y = 'CENTER'; c.extrude = thick / 2; c.resolution_u = 4
    if bold and os.path.exists('/System/Library/Fonts/Supplemental/Arial Bold.ttf'): c.font = bpy.data.fonts.load('/System/Library/Fonts/Supplemental/Arial Bold.ttf', check_existing=True)
    o = bpy.data.objects.new(name, c); bpy.context.scene.collection.objects.link(o); me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(o); me.materials.clear(); me.materials.append(m)
    q = bpy.data.objects.new(name, me); q.location = at; q.rotation_euler = rot; bpy.context.scene.collection.objects.link(q); return q


def move(objs, at=(0, 0, 0), turn=0.):
    """Turns things around z at the origin, then moves them."""
    M = Matrix.Translation(at) @ Matrix.Rotation(turn, 4, 'Z')
    for o in objs: o.matrix_world = M @ (Matrix.Translation(o.location) @ o.rotation_euler.to_matrix().to_4x4() @ Matrix.Diagonal((*o.scale, 1)))
    return objs


def tris(objs): return sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs)


def look(path, eye, target, fov=30, size=(1000, 640), samples=48, walls=True):
    """A quick picture to check the models: dark floor and wall, soft light from above, as in the gym."""
    sc = bpy.context.scene
    if 'look floor' not in bpy.data.objects:
        dark = mat('look dark', (.03, .03, .032), .5); put('look floor', [(-20, -20, 0), (20, -20, 0), (20, 20, 0), (-20, 20, 0)], [(0, 1, 2, 3)], dark)
        for x, y, z, e, s in ((0, 0, 5.2, 520, 4.), (3, 3, 5.2, 260, 1.5), (-4, 1, 5.2, 260, 1.5)):
            l = bpy.data.lights.new('l', 'AREA'); l.energy = e; l.size = s; l.color = (1, .95, .88); o = bpy.data.objects.new('l', l); o.location = (target[0] + x * .6 + (eye[0] - target[0]) * .4, target[1] + y * .6 + (eye[1] - target[1]) * .4, z); sc.collection.objects.link(o)
        w = sc.world; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.035, .035, .04, 1)
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam; cam.location = eye; cam.data.angle = math.radians(fov); cam.rotation_euler = (Vector(target) - Vector(eye)).to_track_quat('-Z', 'Y').to_euler()
    r = sc.render; r.resolution_x, r.resolution_y = size; sc.cycles.samples = samples; sc.view_settings.view_transform = 'AgX'; r.filepath = path; t = time.time()
    with gpu(): bpy.ops.render.render(write_still=True)
    print('look', path, round(time.time() - t, 1), 's')
