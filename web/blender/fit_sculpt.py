"""Carries the anatomy of Blender's sculpted bodies over to the MakeHuman body that our people are made of.

Both are CC0. The sculpts (GEO-body_male_realistic and GEO-body_female_realistic, from the Human Base Meshes bundle 1.4.1) have real lips, eyelids,
collarbones and muscles. The MakeHuman body can become anyone and has skin, eyes and clothes. This lays one onto the other, to about half a millimetre, and saves
how far every point has to move, and the finest detail as a normal map and a map of the creases.

    python blender/fit_sculpt.py <human_base_meshes_bundle.blend> <work folder>
"""
import os
import re
import sys

import bpy  # Must come before the other Blender modules.
import numpy as np
from scipy.sparse import coo_matrix, diags
from scipy.sparse.linalg import splu
from scipy.spatial import cKDTree

SOURCE, WORK = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
SIZE = 4096
# Joints of the male sculpt, measured by Mario for src/game/blender/athlete.py. The female sculpt is the same mesh in another shape, so they carry over.
JOINTS = dict(shoulder=(.166, .008, 1.345), elbow=(.294, 0, 1.091), wrist=(.376, -.063, .882), index=(.41, -.13, .805), hip=(.092, -.008, .895),
              knee=(.139, .012, .448), ankle=(.172, .056, .07), toe=(.222, -.118, .012))
CHAIN = {'Arm': ('shoulder', 'elbow', 'ForeArm'), 'ForeArm': ('elbow', 'wrist', 'Hand'), 'Hand': ('wrist', 'index', 'HandMiddle1'), 'UpLeg': ('hip', 'knee', 'Leg'), 'Leg': ('knee', 'ankle', 'Foot'), 'Foot': ('ankle', 'toe', 'ToeBase')}
# Heights below the tip of the nose, on our face and on the sculpt: groove above the lips, both lips, crease of the chin, chin. In metres.
PROFILE = ((0, 0), (.013, .0165), (.022, .031), (.038, .0445), (.048, .052), (.058, .0625))
CORNER = dict(male=(.0300, .0395), female=(.0285, .0410))  # Corner of the mouth: to the side, and below the nose.


def unit(v):
    return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-12)


def normals(v, t):
    n, out = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]), np.zeros_like(v)
    for k in range(3):
        np.add.at(out, t[:, k], n)
    return unit(out)


def between(a, b):
    a, b = unit(a), unit(b)
    v = np.cross(a, b)
    k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + k + k @ k / (1 + a @ b)


def shape_of(mesh):
    mesh.calc_loop_triangles()
    v, t = np.zeros(len(mesh.vertices) * 3), np.zeros(len(mesh.loop_triangles) * 3, np.int32)
    mesh.vertices.foreach_get('co', v)
    mesh.loop_triangles.foreach_get('vertices', t)
    return v.reshape(-1, 3), t.reshape(-1, 3)


def sculpts():
    """Both sculpts, once coarse and once with all their detail, and the place and size of the eyes."""
    bpy.ops.wm.open_mainfile(filepath=SOURCE, load_ui=False, use_scripts=False)
    scene, out = bpy.data.scenes.new('read'), {}
    bpy.context.window.scene = scene
    for g in ('male', 'female'):
        src = bpy.data.objects[f'GEO-body_{g}_realistic']
        for level in (1, 3):
            o = src.copy()
            o.data = src.data.copy()
            scene.collection.objects.link(o)
            o.parent = None
            o.matrix_world.identity()
            m = next(m for m in o.modifiers if m.type == 'MULTIRES')
            m.levels = m.render_levels = m.sculpt_levels = level
            bpy.context.view_layer.update()
            out[g, level] = shape_of(o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh())
            bpy.data.objects.remove(o)
        for side in 'LR':
            e = bpy.data.objects[f'GEO-body_{g}_realistic.eye.{side}']
            c = np.array([e.matrix_world @ v.co for v in e.data.vertices]) - np.array(src.matrix_world.translation)
            out[g, side] = (c.max(0) + c.min(0)) / 2, np.ptp(c, 0).mean() / 2
    return out


def ours(gender):
    from bl_ext.user_default.mpfb.services.humanservice import HumanService
    from bl_ext.user_default.mpfb.services.targetservice import TargetService
    body = HumanService.create_human(macro_detail_dict=dict(gender=gender, age=0.5, muscle=0.62, weight=0.48, height=0.5, proportions=0.7, cupsize=0.38, firmness=0.75,
                                                            race=dict(asian=1 / 3, caucasian=1 / 3, african=1 / 3)))
    TargetService.bake_targets(body)
    rig = HumanService.add_builtin_rig(body, 'mixamo')
    names = [g.name.replace('mixamorig:', '') for g in body.vertex_groups]
    w = np.zeros((len(body.data.vertices), len(names)))
    for v in body.data.vertices:
        for g in v.groups:
            w[v.index, g.group] = g.weight
    bones = [(b.name.replace('mixamorig:', ''), b.parent.name.replace('mixamorig:', '') if b.parent else None, np.array(b.head_local)) for b in rig.data.bones]
    return body, w, names, bones


def fit(g, sculpt, body, w, names, bones):
    v, t = shape_of(body.data)
    edges = np.array([e.vertices[:] for e in body.data.edges])
    group = lambda n: w[:, names.index(n)] > 0
    skin = group('body')
    src, st = sculpt[g, 3]
    facing = normals(src, st)
    k = src[:, 2].max() / v[skin][:, 2].max()
    v0 = v * k

    def carry(p):
        a, b = sculpt['male', 1][0], sculpt[g, 1][0]
        d = np.linalg.norm(a - p, axis=1)
        near = np.exp(-(d / np.sort(d)[250]) ** 2 * 2)
        return p + (near[:, None] * (b - a)).sum(0) / near.sum()
    joints = {n: carry(np.array(p, float)) for n, p in JOINTS.items()}

    # Turn and stretch our arms and legs so that they lie on those of the sculpt.
    heads, above = {b: h * k for b, _, h in bones}, {b: p for b, p, _ in bones}
    turn, at, to = {}, {}, {}
    for b in heads:
        part, side = b.replace('Left', '').replace('Right', ''), 1 if b.startswith('Left') else -1
        if part not in CHAIN:
            continue
        a, e = (joints[n] * [side, 1, 1] for n in CHAIN[part][:2])
        along = heads[b.replace(part, CHAIN[part][2])] - heads[b]
        size = 1 if part in ('Hand', 'Foot') else np.linalg.norm(e - a) / np.linalg.norm(along)
        turn[b], at[b], to[b] = (np.eye(3) if part == 'Foot' else between(along, e - a)) * size, heads[b], a
    share = np.stack([w[:, names.index(b)] if b in names else np.zeros(len(v)) for b in heads], 1)
    share /= np.maximum(share.sum(1, keepdims=True), 1e-9)
    posed, turned = np.zeros_like(v0), np.zeros((len(v0), 3, 3))
    for i, b in enumerate(heads):
        u = b
        while u and u not in turn:
            u = above[u]
        limb = u and re.search('Arm|Hand|Leg|Foot|Toe', b)
        posed += share[:, i:i + 1] * ((v0 - at[u]) @ turn[u].T + to[u] if limb else v0)
        turned += share[:, i, None, None] * (turn[u] if limb else np.eye(3))
    loose = share.sum(1) < 0.5
    posed[loose], turned[loose] = v0[loose], np.eye(3)

    # Points of the face that must land on each other.
    eye_z = sculpt[g, 'L'][0][2]
    tip = lambda p: p[(np.abs(p[:, 0]) < .006) & (p[:, 2] < eye_z - .01) & (p[:, 2] > eye_z - .07)]
    nose, mine = (min(tip(p), key=lambda q: q[1]) for p in (src, v0[skin]))
    middle = lambda p: p[(np.abs(p[:, 0]) < .004) & (p[:, 1] < nose[1] + .05)]
    level = lambda p, z: min(p[np.abs(p[:, 2] - z) < .003], key=lambda q: q[1])
    pairs = [(level(middle(v0[skin]), mine[2] - a), level(middle(src), nose[2] - b) * [0, 1, 1]) for a, b in PROFILE]
    lips, (cx, cz) = v0[group('lips')], CORNER[g]
    for s in (1, -1):
        spot = src[(np.abs(src[:, 0] - cx * s) < .002) & (np.abs(src[:, 2] - nose[2] + cz) < .002) & (src[:, 1] < nose[1] + .06)]
        pairs.append((max(lips, key=lambda q: q[0] * s), spot.mean(0)))

    ids = np.flatnonzero(skin)
    mark, goal = np.zeros(len(ids)), np.zeros((len(ids), 3))
    for p, q in pairs:
        i = np.argmin(np.linalg.norm(v0[ids] - p, axis=1))
        mark[i], goal[i] = 1, q
    index = np.full(len(v), -1)
    index[ids] = np.arange(len(ids))
    e = index[edges[skin[edges].all(1)]]
    tri = index[t[skin[t].all(1)]]
    start = posed[ids]
    pull = np.clip(.006 / np.maximum(np.linalg.norm(start[e[:, 0]] - start[e[:, 1]], axis=1), 1e-4), .3, 3)
    rows = np.arange(len(e))
    lap = coo_matrix((np.r_[pull, -pull], (np.r_[rows, rows], np.r_[e[:, 0], e[:, 1]])), (len(e), len(ids))).tocsr()
    lap = lap.T @ lap
    fingers = sum(w[:, names.index(b)] for b in heads if b in names and re.search(r'Hand\w+|Toe', b))[ids] > .3
    trust = np.where(fingers, 0, 1) * np.where(group('ears')[ids], .25, 1)
    tree, x = cKDTree(src), start.copy()
    # Start stiff, so whole parts slide into place. End soft, so the skin takes the shape of the sculpt.
    for i, stiff in enumerate([60, 40, 25, 15, 10, 6, 4, 2.5, 1.6, 1, .7, .5, .35, .25, .2]):
        n = normals(x, tri)
        d, near = tree.query(x, k=12)
        d = np.where((facing[near] * n[:, None]).sum(2) > .55, d, 9)
        best = np.argmin(d, 1)
        ok = d[np.arange(len(x)), best] < max(.012, .05 - i * .004)
        q = near[np.arange(len(x)), best]
        flat = x - facing[q] * ((x - src[q]) * facing[q]).sum(1, keepdims=True)
        pin = mark * (30 if i < 6 else 8 if i < 10 else 1)
        much = ok * trust
        solve = splu((lap * stiff + diags(much + pin + 1e-4)).tocsc())
        x = start + solve.solve(much[:, None] * (flat * .85 + src[q] * .15 - start) + pin[:, None] * (goal - start))
    left = tree.query(x)[0][trust == 1]
    print(f'{g}: {np.median(left) * 1000:.2f} mm from the sculpt, 95 of 100 points within {np.percentile(left, 95) * 1000:.1f} mm', flush=True)

    delta = np.zeros_like(v)
    delta[ids] = np.einsum('nij,nj->ni', np.linalg.inv(turned[ids]), x - start)
    # Points that hold the eyes, hair and clothes move with the skin next to them. Eyeballs take the size of the sculpted ones.
    rest = np.flatnonzero(~skin)
    d, near = cKDTree(v0[ids]).query(v0[rest], k=16)
    d = 1 / (d + .004) ** 2
    delta[rest] = (delta[ids][near] * (d / d.sum(1, keepdims=True))[..., None]).sum(1)
    for side, name in (('L', 'helper-l-eye'), ('R', 'helper-r-eye')):
        m, (place, radius) = group(name), sculpt[g, side]
        c = (v0[m].max(0) + v0[m].min(0)) / 2
        delta[m] = (v0[m] - c) * (radius * 2 / np.ptp(v0[m], 0).mean()) + place - v0[m]
    full = v0.copy()
    full[ids] = x
    return delta / k, full, skin


def bake(g, body, full, skin, sculpt):
    """The detail that our lighter mesh cannot hold, as pictures."""
    for o in list(bpy.data.objects):
        if o is not body:
            bpy.data.objects.remove(o)
    body.modifiers.clear()
    body.parent = None
    body.data.vertices.foreach_set('co', full.ravel())
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(body.data)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.verts[i] for i in np.flatnonzero(~skin)], context='VERTS')
    bm.to_mesh(body.data)
    v, t = sculpt[g, 3]
    mesh = bpy.data.meshes.new('fine')
    mesh.from_pydata(v.tolist(), [], t.tolist())
    fine = bpy.data.objects.new('fine', mesh)
    bpy.context.collection.objects.link(fine)
    for m in (body.data, mesh):
        m.polygons.foreach_set('use_smooth', [True] * len(m.polygons))
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'OPTIX'
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == 'OPTIX'
    scene.cycles.device = 'GPU'
    scene.world = bpy.data.worlds.new('sky')
    mat = bpy.data.materials.new('bake')
    mat.use_nodes = True
    node = mat.node_tree.nodes.new('ShaderNodeTexImage')
    mat.node_tree.nodes.active = node
    body.data.materials.clear()
    body.data.materials.append(mat)
    bpy.ops.object.select_all(action='DESELECT')
    fine.select_set(True)
    body.select_set(True)
    bpy.context.view_layer.objects.active = body
    for kind, samples in (('NORMAL', 4), ('AO', 64)):
        scene.cycles.samples = samples
        if kind == 'AO':
            scene.world.light_settings.distance = 0.03
        im = bpy.data.images.new(kind, SIZE, SIZE, alpha=False)
        im.colorspace_settings.name = 'Non-Color'
        node.image = im
        bpy.ops.object.bake(type=kind, use_selected_to_active=True, cage_extrusion=.004, max_ray_distance=.012, margin=8)
        im.filepath_raw = os.path.join(WORK, f'{g}_{kind.lower()}.png')
        im.file_format = 'PNG'
        im.save()


def main():
    os.makedirs(WORK, exist_ok=True)
    sculpt, out = sculpts(), {}
    for g, gender in (('male', 1), ('female', 0)):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.preferences.addon_enable(module='bl_ext.user_default.mpfb')
        body, w, names, bones = ours(gender)
        out[g], full, skin = fit(g, sculpt, body, w, names, bones)
        bake(g, body, full, skin, sculpt)
    np.savez(os.path.join(WORK, 'sculpt.npz'), **{g: d.astype(np.float32) for g, d in out.items()})


main()
