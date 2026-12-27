"""Builds the athlete: dresses and rigs Blender's CC0 human base mesh, bakes its muscle detail, and samples the particles.

blender -b --factory-startup --disable-autoexec -P athlete.py -- <human_base_meshes_bundle.blend> <work folder> <assets folder>
"""
import bpy, bmesh, json, math, os, sys
import numpy as np
from mathutils import Vector, noise
from mathutils.bvhtree import BVHTree

SRC, WORK, OUT = sys.argv[sys.argv.index('--') + 1:][:3]
POINTS = 100_000
rng = np.random.default_rng(7)

# Blender space: +x is the player's left, -y is forward, z is up. Metres.
L = dict(shoulder=(.166, .008, 1.345), elbow=(.294, 0, 1.091), wrist=(.376, -.063, .882), index=(.41, -.13, .805),
         hip=(.092, -.008, .895), knee=(.139, .012, .448), ankle=(.172, .056, .07), heel=(.160, .098, .022), toe=(.222, -.118, .012))
MID = dict(pelvis=(0, -.008, .895), waist=(0, -.012, 1.06), chest=(0, .008, 1.345), neck=(0, .004, 1.425), head=(0, -.040, 1.552), crown=(0, -.045, 1.684))
R = {k: (-x, y, z) for k, (x, y, z) in L.items()}

bpy.ops.wm.open_mainfile(filepath=SRC, load_ui=False, use_scripts=False)
src = bpy.data.objects['GEO-body_male_realistic']
scene = bpy.data.scenes.new('athlete'); bpy.context.window.scene = scene


def evaluated(level, name):
    """A copy of the body with the sculpt applied at one detail level, centred on the origin."""
    o = src.copy(); o.data = src.data.copy(); scene.collection.objects.link(o)
    o.location = (0, 0, 0); m = o.modifiers[0]
    m.levels = m.render_levels = m.sculpt_levels = level
    if level == 0:
        o.modifiers.clear()
    dg = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), depsgraph=dg)
    bpy.data.objects.remove(o); me.materials.clear(); me.name = name
    n = bpy.data.objects.new(name, me); scene.collection.objects.link(n)
    return n


def get(me, what='vertices', attr='co', k=3, dtype=np.float64):
    a = np.zeros(len(getattr(me, what)) * k, dtype); getattr(me, what).foreach_get(attr, a)
    return a.reshape(-1, k) if k > 1 else a


def put(me, co): me.vertices.foreach_set('co', co.ravel()); me.update()


def sets(me):
    a = np.zeros(len(me.polygons), np.int32); me.attributes['.sculpt_face_set'].data.foreach_get('value', a); return a


def smooth(co, edges, rounds, mask=None, amount=.5):
    n = len(co); a, b = edges[:, 0], edges[:, 1]; deg = np.maximum(1, np.bincount(np.r_[a, b], minlength=n))[:, None]
    co = co.copy(); w = amount if mask is None else amount * mask[:, None]
    for _ in range(rounds):
        s = np.stack([np.bincount(a, co[b, k], n) + np.bincount(b, co[a, k], n) for k in range(3)], 1) / deg
        co += (s - co) * w
    return co


def active(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o


def shade(o): o.data.polygons.foreach_set('use_smooth', np.ones(len(o.data.polygons), bool)); o.data.update()


hi = evaluated(3, 'hi'); mid = evaluated(1, 'mid'); body = evaluated(0, 'body')
base_n = len(body.data.vertices)
put(body.data, get(hi.data)[:base_n])  # Subdivision keeps the first vertices, so the light mesh sits on the sculpted surface.
print('hi', len(hi.data.vertices), 'mid', len(mid.data.vertices), 'low', base_n)


def garment(name, face_sets, cuts, loose, rounds, thickness, pin, grow, frames):
    """Cuts a piece of clothing out of the body surface with flat cuts, then lets a cloth simulation drape it."""
    o = mid.copy(); o.data = mid.data.copy(); o.name = o.data.name = name; scene.collection.objects.link(o)
    me = o.data; fs = sets(me)
    bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table(); tag = bm.faces.layers.int.new('set')
    for f in bm.faces: f[tag] = int(fs[f.index])
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f[tag] not in face_sets], context='FACES')
    for where, at, normal in cuts:
        faces = [f for f in bm.faces if where(f[tag], f.calc_center_median())]
        geom = list({v for f in faces for v in f.verts}) + list({e for f in faces for e in f.edges}) + faces
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=at, plane_no=normal, clear_outer=True)
    # Keep one connected piece.
    big = max(bm.faces, key=lambda f: f.calc_area()); left = {big}; todo = [big]
    while todo:
        for e in todo.pop().edges:
            for f in e.link_faces:
                if f not in left: left.add(f); todo.append(f)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f not in left], context='FACES')
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=1, use_grid_fill=True)
    bm.to_mesh(me); rim = np.array([v.is_boundary for v in bm.verts]); bm.free()
    co = get(me); edges = get(me, 'edges', 'vertices', 2, np.int32)
    co = smooth(co, edges, rounds * 4, (~rim).astype(float)); put(me, co)
    no = get(me, attr='normal'); out = np.array([loose(Vector(c)) for c in co]); jitter = np.array([noise.noise(Vector(c) * 17) for c in co]) * .002
    co2 = co + no * (out + jitter)[:, None]; cross = co[:, 0] * co2[:, 0] < 0; co2[cross, 0] = np.sign(co[cross, 0]) * .0015
    put(me, co2); active(o)
    o.vertex_groups.clear(); g = o.vertex_groups.new(name='pin')
    for i, c in enumerate(co2):
        w = pin(Vector(c))
        if w > 0: g.add([i], min(1, w), 'REPLACE')
    c = o.modifiers.new('cloth', 'CLOTH'); t = c.settings; t.quality = 8; t.mass = .18; t.vertex_group_mass = 'pin'
    t.tension_stiffness = t.compression_stiffness = 18; t.shear_stiffness = 6; t.bending_stiffness = .06; t.tension_damping = t.compression_damping = 12; t.shrink_min = -grow; t.air_damping = 3
    c.collision_settings.distance_min = .003; c.collision_settings.collision_quality = 4; c.point_cache.frame_end = frames
    for f in range(1, frames + 1): scene.frame_set(f)
    bpy.ops.object.modifier_apply(modifier='cloth'); scene.frame_set(1); o.vertex_groups.clear()
    edges = get(me, 'edges', 'vertices', 2, np.int32); put(me, smooth(get(me), edges, 3))
    m = o.modifiers.new('d', 'DECIMATE'); m.ratio = min(1, 9000 / len(me.polygons) / 2); bpy.ops.object.modifier_apply(modifier='d'); shade(o)
    s = o.modifiers.new('hem', 'SOLIDIFY'); s.thickness = thickness; s.offset = -1; s.use_rim = True
    bpy.ops.object.modifier_apply(modifier='hem')
    return o


hard = mid.copy(); hard.data = mid.data.copy(); hard.name = 'hard'; scene.collection.objects.link(hard); hard.modifiers.new('c', 'COLLISION')
hard.collision.thickness_outer = .002; hard.collision.cloth_friction = 8; hard.hide_render = True
arm_dir = (Vector(L['elbow']) - Vector(L['shoulder'])).normalized(); cuff = Vector(L['shoulder']).lerp(Vector(L['elbow']), .60)
flip = lambda v: Vector((-v.x, v.y, v.z))
shirt = garment('shirt', {1, 17, 18, 19, 20, 21}, [
    (lambda f, c: f in (1, 17), (0, -.078, 1.412), (0, -.30, .954)), (lambda f, c: f in (18, 19), (0, 0, .925), (0, 0, -1)),
    (lambda f, c: f == 21, cuff, arm_dir), (lambda f, c: f == 20, flip(cuff), flip(arm_dir))],
    lambda p: .007 + .012 * max(0, min(1, (1.16 - p.z) / .22)) + .010 * max(0, min(1, (abs(p.x) - .18) / .06)), 5, .0022,
    lambda p: max(0, min(1, (p.z - 1.36) / .03)), .035, 34)
shorts = garment('shorts', {18, 19, 23, 24}, [
    (lambda f, c: f in (18, 19), (0, 0, .982), (0, 0, 1)), (lambda f, c: f in (23, 24), (0, 0, .575), (0, -.10, -.995))],
    lambda p: .006 + .020 * max(0, min(1, (.93 - p.z) / .28)), 16, .0026,
    lambda p: max(0, min(1, (p.z - .935) / .02)), .03, 34)
bpy.data.objects.remove(hard)

# Shoes: inflate the foot, fuse the toes together, then cut a flat sole and flare it.
FEET = [13, 14] + list(range(25, 64))


def shoe(side):
    o = mid.copy(); o.data = mid.data.copy(); o.name = o.data.name = f'shoe.{side}'; scene.collection.objects.link(o)
    s = 1 if side == 'L' else -1; me = o.data; fs = sets(me); c = get(me, 'polygons', 'center')
    drop = np.where(~((np.isin(fs, FEET + [15, 16])) & (c[:, 0] * s > 0) & (c[:, 2] < .112)))[0]
    bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.faces[i] for i in drop], context='FACES')
    bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary]); bm.to_mesh(me); bm.free()
    put(me, get(me) + get(me, attr='normal') * .0095); active(o)
    for kind, kw in (('REMESH', dict(mode='VOXEL', voxel_size=.0042)), ('SMOOTH', dict(factor=.6, iterations=26)), ):
        m = o.modifiers.new(kind, kind)
        for k, v in kw.items(): setattr(m, k, v)
        bpy.ops.object.modifier_apply(modifier=kind)
    co = get(me); no = get(me, attr='normal')
    low = np.clip((.030 - co[:, 2]) / .012, 0, 1); flat = np.stack([no[:, 0], no[:, 1]], 1); ln = np.linalg.norm(flat, axis=1, keepdims=True)
    co[:, :2] += flat / np.maximum(ln, .2) * (low * .0055)[:, None]          # sole sticks out past the upper
    toe = np.clip((-.075 - co[:, 1]) / .05, 0, 1)
    co[:, 2] = np.where(co[:, 2] < .004 + toe * .008, .002 + toe * .008, co[:, 2])   # flat under, lifted at the toe
    put(me, co); m = o.modifiers.new('d', 'DECIMATE'); m.ratio = .34; bpy.ops.object.modifier_apply(modifier='d')
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, .024), plane_no=(0, -.05, 1)); bm.to_mesh(me); bm.free(); shade(o)
    return o


shoes = [shoe('L'), shoe('R')]


def sneaker(o, k):
    """Turns the plain upper into a basketball shoe: a thick flared midsole with a lifted toe, and real laces."""
    me = o.data; co = get(me); a, b = np.array(L['heel'])[:2] * [k, 1], np.array(L['toe'])[:2] * [k, 1]
    d = (b - a) / np.linalg.norm(b - a); n = np.array([d[1], -d[0]]) * k  # along the foot, and toward its outer side
    flat = np.c_[(co[:, :2] - a) @ d, (co[:, :2] - a) @ n][co[:, 2] < .05]
    pts, hull = sorted(map(tuple, flat.round(5))), []
    for line in (pts, pts[::-1]):  # outline of the foot seen from below
        part = []
        for q in line:
            while len(part) > 1 and (part[-1][0] - part[-2][0]) * (q[1] - part[-2][1]) - (part[-1][1] - part[-2][1]) * (q[0] - part[-2][0]) <= 0: part.pop()
            part.append(q)
        hull += part[:-1]
    hull = np.array(hull + hull[:1]); s_ = np.r_[0, np.cumsum(np.linalg.norm(np.diff(hull, axis=0), axis=1))]; at = np.linspace(0, s_[-1], 96, endpoint=False)
    ring = np.c_[np.interp(at, s_, hull[:, 0]), np.interp(at, s_, hull[:, 1])]
    for _ in range(4): ring = (np.roll(ring, 1, 0) + 2 * ring + np.roll(ring, -1, 0)) / 4
    u0, u1 = ring[:, 0].min(), ring[:, 0].max(); f = (ring[:, 0] - u0) / (u1 - u0)
    ring[:, 1] += .006 * np.exp(-((f - .42) / .14) ** 2) * (ring[:, 1] < 0)  # the arch
    tan = np.roll(ring, -1, 0) - np.roll(ring, 1, 0); out = np.c_[tan[:, 1], -tan[:, 0]]; out /= np.linalg.norm(out, axis=1)[:, None]
    if ((ring - ring.mean(0)) * out).sum() < 0: out = -out
    tall, lift_ = .037 - .011 * f, .012 * np.clip((f - .74) / .26, 0, 1) ** 2
    rings = [(-.007, 0), (-.001, .04), (.0035, .16), (.005, .42), (.0035, .62), (.0045, .82), (.003, .97), (-.004, 1.02)]
    bm = bmesh.new(); bm.from_mesh(me); loops = []
    for off, h in rings:
        q = ring + out * off; z = lift_ * (1 - h * .6) + tall * h; xy = a + q[:, :1] * d + q[:, 1:] * n
        loops.append([bm.verts.new((x, y, zz)) for (x, y), zz in zip(xy, z)])
    for r0, r1 in zip(loops, loops[1:]):
        for i in range(96): bm.faces.new((r0[i], r0[(i + 1) % 96], r1[(i + 1) % 96], r1[i])).material_index = 1
    bm.faces.new(loops[0][::-1]).material_index = 1
    tree_ = BVHTree.FromPolygons([Vector(c) for c in co], [tuple(p.vertices) for p in me.polygons])
    top = lambda u, v: tree_.ray_cast(Vector((*(a + d * u + n * v), .3)), Vector((0, 0, -1)))
    ridge = lambda u: max(np.linspace(-.03, .03, 25), key=lambda v: (top(u, v)[0] or Vector((0, 0, -1))).z)
    for i in range(7):
        u = .098 + i * .0135; mid_, half, slant = ridge(u) * .7, .021 - .0009 * i, .0035 * (-1) ** i; path = []
        for v in np.linspace(-half, half, 11):
            hit, nor_, *_ = top(u + slant * v / half, mid_ + v)
            if hit: path.append((hit, nor_ if nor_.z > 0 else -nor_))
        if len(path) < 8: continue
        prev = None
        for j, (hit, nor_) in enumerate(path):
            t_ = (path[min(j + 1, len(path) - 1)][0] - path[max(j - 1, 0)][0]).normalized(); side_ = t_.cross(nor_).normalized()
            sink = .0035 if j in (0, len(path) - 1) else -.0016
            cur = [bm.verts.new(hit - nor_ * sink + side_ * .0034 * math.cos(w) + nor_ * .0016 * math.sin(w)) for w in np.linspace(0, 2 * math.pi, 8, endpoint=False)]
            if prev:
                for q in range(8): bm.faces.new((prev[q], prev[(q + 1) % 8], cur[(q + 1) % 8], cur[q])).material_index = 2
            prev = cur
    new = [f_ for f_ in bm.faces if f_.material_index]; bmesh.ops.recalc_face_normals(bm, faces=new); bm.to_mesh(me); bm.free()
    for name in ('shoe', 'sole', 'lace'): me.materials.append(bpy.data.materials.get(name) or bpy.data.materials.new(name))
    shade(o)


for o, k in zip(shoes, (1, -1)): sneaker(o, k)

# Skin that the clothes hide is removed, so nothing can poke through when the body bends.
def along(c):
    """How far down the upper arm each point is: 0 at the shoulder, 1 at the elbow."""
    a, b = np.array(L['shoulder']), np.array(L['elbow']); return ((np.abs(c * [1, 0, 0]) + c * [0, 1, 1]) - a) @ (b - a) / ((b - a) @ (b - a))


fs = sets(body.data); c = get(body.data, 'polygons', 'center')
hidden = (np.isin(fs, [1, 18, 19]) & (c[:, 2] < 1.36)) | (np.isin(fs, [20, 21]) & (along(c) < .36)) | (np.isin(fs, [23, 24]) & (c[:, 2] > .625)) | (np.isin(fs, FEET) & (c[:, 2] < .082))
bm = bmesh.new(); bm.from_mesh(body.data); bm.faces.ensure_lookup_table()
bmesh.ops.delete(bm, geom=[bm.faces[i] for i in np.where(hidden)[0]], context='FACES'); bm.to_mesh(body.data); bm.free(); shade(body)
eyes = []
for s in 'LR':
    e = bpy.data.objects[f'GEO-body_male_realistic.eye.{s}'].copy(); e.data = e.data.copy(); scene.collection.objects.link(e)
    w = e.matrix_world.copy(); w.translation -= src.matrix_world.translation; e.parent = None; e.data.transform(w); e.matrix_world.identity()
    e.data.materials.clear(); e.modifiers.clear(); eyes.append(e)

# --- UVs and bakes -----------------------------------------------------------------------------------------------
scene.render.engine = 'CYCLES'
try:
    p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'METAL'; p.get_devices()
    for d in p.devices: d.use = True
    scene.cycles.device = 'GPU'
except Exception as e: print('GPU off', e)
scene.cycles.samples = 48

active(body); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale(); bpy.ops.uv.pack_islands(margin=.006); bpy.ops.object.mode_set(mode='OBJECT')


def image(name, size, data=True):
    im = bpy.data.images.new(name, size, size, alpha=False, float_buffer=False); im.colorspace_settings.name = 'Non-Color' if data else 'sRGB'; return im


mat = bpy.data.materials.new('skin'); mat.use_nodes = True; nt = mat.node_tree; body.data.materials.append(mat)
tex = nt.nodes.new('ShaderNodeTexImage'); nt.nodes.active = tex


def bake(kind, im, **kw):
    tex.image = im; bpy.ops.object.select_all(action='DESELECT'); hi.select_set(True); body.select_set(True); bpy.context.view_layer.objects.active = body
    bpy.ops.object.bake(type=kind, use_selected_to_active=True, cage_extrusion=.012, max_ray_distance=.03, margin=12, **kw)
    im.filepath_raw = os.path.join(WORK, im.name + '.png'); im.file_format = 'PNG'; im.save(); print('baked', im.name)


shade(hi)
for o in [shirt, shorts, mid, *shoes, *eyes]: o.hide_render = True
normal = image('skin_normal', 2048); bake('NORMAL', normal)
ao = image('skin_ao', 1024); scene.world = bpy.data.worlds.new('w'); bake('AO', ao)

# --- Skeleton ----------------------------------------------------------------------------------------------------
arm = bpy.data.objects.new('rig', bpy.data.armatures.new('rig')); scene.collection.objects.link(arm); active(arm); bpy.ops.object.mode_set(mode='EDIT')
BONES = [('pelvis', MID['pelvis'], MID['waist'], None), ('spine', MID['waist'], MID['chest'], 'pelvis'), ('neck', MID['neck'], MID['head'], 'spine'), ('head', MID['head'], MID['crown'], 'neck')]
for s, j in (('L', L), ('R', R)):
    BONES += [(f'upperArm.{s}', j['shoulder'], j['elbow'], 'spine'), (f'foreArm.{s}', j['elbow'], j['wrist'], f'upperArm.{s}'), (f'hand.{s}', j['wrist'], j['index'], f'foreArm.{s}'),
              (f'thigh.{s}', j['hip'], j['knee'], 'pelvis'), (f'shin.{s}', j['knee'], j['ankle'], f'thigh.{s}'), (f'foot.{s}', j['heel'], j['toe'], f'shin.{s}')]
for name, a, b, parent in BONES:
    e = arm.data.edit_bones.new(name); e.head, e.tail = a, b
    if parent: e.parent = arm.data.edit_bones[parent]
bpy.ops.object.mode_set(mode='OBJECT')

# Weights come from the whole, undressed body, then every visible piece copies them from the nearest point.
donor = evaluated(0, 'donor'); active(donor); arm.select_set(True); bpy.context.view_layer.objects.active = arm
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
names = [b[0] for b in BONES]; W = np.zeros((base_n, len(names)))
order = {donor.vertex_groups[n].index: i for i, n in enumerate(names)}
for v in donor.data.vertices:
    for g in v.groups: W[v.index, order[g.group]] = g.weight
print('unweighted', int((W.sum(1) < 1e-4).sum()))
donor_edges = get(donor.data, 'edges', 'vertices', 2, np.int32); co0 = get(donor.data)
near = co0[:, None, :] - np.array([(np.array(b[1]) + np.array(b[2])) / 2 for b in BONES])[None]
lost = W.sum(1) < 1e-4; W[lost, np.argmin((near[lost] ** 2).sum(2), 1)] = 1
for _ in range(3):  # a little smoothing takes the crease out of shoulders and hips
    a, b = donor_edges.T; deg = np.bincount(np.r_[a, b], minlength=base_n)[:, None]
    W = .5 * W + .5 * np.stack([np.bincount(a, W[b, k], base_n) + np.bincount(b, W[a, k], base_n) for k in range(W.shape[1])], 1) / deg
W /= W.sum(1, keepdims=True)
donor.data.calc_loop_triangles(); tris = np.array([t.vertices[:] for t in donor.data.loop_triangles])
tree = BVHTree.FromPolygons([Vector(c) for c in co0], [tuple(t) for t in tris])


def weights_at(points):
    out = np.zeros((len(points), len(names)))
    for i, p in enumerate(points):
        hit, _, f, _ = tree.find_nearest(Vector(p)); t = tris[f]; A, B, C = co0[t]; v0, v1, v2 = B - A, C - A, np.array(hit) - A
        d00, d01, d11, d20, d21 = v0 @ v0, v0 @ v1, v1 @ v1, v2 @ v0, v2 @ v1; den = d00 * d11 - d01 * d01 or 1e-12
        v = (d11 * d20 - d01 * d21) / den; w = (d00 * d21 - d01 * d20) / den; out[i] = np.clip([1 - v - w, v, w], 0, 1) @ W[t]
    keep = np.argsort(-out, 1)[:, :4]; top = np.take_along_axis(out, keep, 1); top /= top.sum(1, keepdims=True)
    return keep, top


parts = {'skin': body, 'shirt': shirt, 'shorts': shorts, 'shoe': shoes[0], 'shoe2': shoes[1], 'eye': eyes[0], 'eye2': eyes[1]}
for key, o in parts.items():
    co = get(o.data)
    if key.startswith('eye'): keep, top = np.tile([names.index('head')] + [0] * 3, (len(co), 1)), np.tile([1., 0, 0, 0], (len(co), 1))
    elif key.startswith('shoe'):
        s = 'L' if key == 'shoe' else 'R'; up = np.clip((co[:, 2] - .085) / .03, 0, .5)
        keep = np.tile([names.index(f'foot.{s}'), names.index(f'shin.{s}'), 0, 0], (len(co), 1)); top = np.stack([1 - up, up, up * 0, up * 0], 1)
    else: keep, top = weights_at(co)
    o.vertex_groups.clear(); groups = [o.vertex_groups.new(name=n) for n in names]
    for i in range(len(co)):
        for k, w in zip(keep[i], top[i]):
            if w > .002: groups[int(k)].add([i], float(w), 'REPLACE')
    if key != 'skin' and not key.startswith('shoe'):
        m = bpy.data.materials.new(key.rstrip('2')) if key.rstrip('2') not in bpy.data.materials else bpy.data.materials[key.rstrip('2')]
        o.data.materials.append(m)
    for a in [a.name for a in o.data.attributes if a.name.startswith('.sculpt')]: o.data.attributes.remove(o.data.attributes[a])
    o.parent = arm; o.modifiers.new('rig', 'ARMATURE').object = arm; o.hide_render = False

# --- Particles: even samples of the sculpted skin and the clothes ---------------------------------------------------
KIND = {'skin': 0, 'shirt': 1, 'shorts': 2, 'shoe': 3, 'shoe2': 3}
P, N, K, A = [], [], [], []
fs_hi = sets(hi.data); c = get(hi.data, 'polygons', 'center')
hid = (np.isin(fs_hi, [1, 18, 19]) & (c[:, 2] < 1.40)) | (np.isin(fs_hi, [20, 21]) & (along(c) < .56)) | (np.isin(fs_hi, [23, 24]) & (c[:, 2] > .59)) | (np.isin(fs_hi, FEET) & (c[:, 2] < .10))
for key in KIND:
    me = (hi if key == 'skin' else parts[key]).data; me.calc_loop_triangles()
    n = len(me.loop_triangles); t = get(me, 'loop_triangles', 'vertices', 3, np.int32); ar = get(me, 'loop_triangles', 'area', 1); poly = get(me, 'loop_triangles', 'polygon_index', 1, np.int32)
    if key == 'skin': ar = np.where(hid[poly], 0, ar)
    v = get(me); nn = get(me, attr='normal'); A.append(ar.sum()); P.append((v, nn, t, ar))
total = sum(A); pos, nor, kind = [], [], []
for (v, nn, t, ar), (key, k), area in zip(P, KIND.items(), A):
    m = int(POINTS * area / total); f = rng.choice(len(t), m, p=ar / ar.sum()); r1, r2 = np.sqrt(rng.random(m)), rng.random(m)
    b = np.stack([1 - r1, r1 * (1 - r2), r1 * r2], 1)[..., None]
    pos.append((v[t[f]] * b).sum(1)); q = (nn[t[f]] * b).sum(1); nor.append(q / np.linalg.norm(q, axis=1, keepdims=True)); kind.append(np.full(m, k))
pos, nor, kind = np.concatenate(pos), np.concatenate(nor), np.concatenate(kind)
mix = rng.permutation(len(pos)); pos, nor, kind = pos[mix], nor[mix], kind[mix]  # any prefix is an even sample, so a slow laptop can draw fewer
keep, top = weights_at(pos)

yup = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1)  # three.js: y up, z toward the camera
q = np.round(top * 255).astype(np.int32); q[:, 0] += 255 - q.sum(1)
rec = np.zeros(len(pos), dtype=[('p', '<f4', 3), ('n', 'i1', 3), ('k', 'u1'), ('j', 'u1', 4), ('w', 'u1', 4)])
rec['p'], rec['n'], rec['k'], rec['j'], rec['w'] = yup(pos), np.round(yup(nor) * 127), kind, keep, q
rec.tofile(os.path.join(WORK, 'athlete-points.bin')); print('points', len(pos), rec.nbytes)

# --- Files ----------------------------------------------------------------------------------------------------------
nt.links.clear(); nt.nodes.clear()
bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled'); outn = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(bsdf.outputs[0], outn.inputs[0])
t2 = nt.nodes.new('ShaderNodeTexImage'); t2.image = normal; nm = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(t2.outputs[0], nm.inputs['Color']); nt.links.new(nm.outputs[0], bsdf.inputs['Normal'])
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(WORK, 'athlete.blend'), copy=True)
bpy.ops.object.select_all(action='DESELECT')
for o in [arm, *parts.values()]: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'athlete.glb'), use_selection=True, export_format='GLB', export_yup=True, export_skins=True, export_animations=False,
                          export_image_format='JPEG', export_image_quality=88, export_tangents=False, export_materials='EXPORT', export_vertex_color='NONE', export_morph=False)
g = lambda v: [round(v[0], 4), round(v[2], 4), round(-v[1], 4)]
json.dump({'bones': [{'name': n, 'from': g(a), 'to': g(b)} for n, a, b, _ in BONES], 'points': len(pos), 'stride': rec.dtype.itemsize}, open(os.path.join(OUT, 'athlete.json'), 'w'), indent=1)
for k, o in parts.items(): print(k, len(o.data.vertices))
print('DONE', {f: os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT)})
