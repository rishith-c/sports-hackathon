"""Builds the athletes in Blender. Each one has their own body, face, skin, hair and kit.

Uses the MakeHuman body through MPFB, shaped after Blender's sculpted bodies by fit_sculpt.py. The bodies, skins, hair and shoes are CC0.
The results are in public/people, so this is only needed to change them. See README.md for the setup.

    python blender/make_people.py public/people <work folder of fit_sculpt.py> [name ...]
"""
import glob
import json
import math
import os
import random
import struct
import faulthandler
import sys
import tempfile

import bpy  # Must come before the other Blender modules.
import bmesh
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hair  # noqa: E402
import paint  # noqa: E402
import shoes  # noqa: E402

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.preferences.addon_enable(module='bl_ext.user_default.mpfb')
from bl_ext.user_default.mpfb.services.humanservice import HumanService  # noqa: E402
from bl_ext.user_default.mpfb.services.locationservice import LocationService  # noqa: E402
from bl_ext.user_default.mpfb.services.targetservice import TargetService  # noqa: E402

DATA = LocationService.get_user_data()
TARGETS = LocationService.get_mpfb_data('targets')
WORK = tempfile.mkdtemp()
faulthandler.enable()  # Blender can stop without a word.
BONE = 'mixamorig:'
SCULPT = os.path.abspath(sys.argv[2])
# Which shapes of MakeHuman make up each kind of strength.
STRONG = {'back': ['torso/torso-muscle-dorsi-incr', 'torso/torso-vshape-incr'], 'chest': ['torso/torso-muscle-pectoral-incr'], 'waist': ['torso/measure-waist-circ-decr', 'stomach/stomach-tone-incr'],
          'shoulders': ['arms/?-upperarm-shoulder-muscle-incr'], 'arms': ['arms/?-upperarm-muscle-incr', 'arms/?-lowerarm-muscle-incr'], 'thighs': ['legs/?-upperleg-muscle-incr'],
          'calves': ['legs/?-lowerleg-muscle-incr'], 'neck': ['neck/measure-neck-circ-incr']}
# Where the head sits in the skin picture: left, bottom, right, top. It gets a picture of its own, so that pores fit in.
HEAD, HEAD_SIZE = (0.6395, 0.1475, 0.9955, 0.8195), (1088, 2048)

# tall: metres. body: gender, age (0.5 is 25), muscle, weight, height and proportions, each from 0 to 1.
# fit: where this athlete's sport has made them strong, each from 0 to 1. Everyone is lean and trained, and nobody is built the same.
# face: seed for the features. buzz and beard: how thick the hair is that gets painted on the skin.
PEOPLE = {
    # Sprints and long jump.
    'leo': dict(tall=1.84, body=(1, 0.50, 0.92, 0.36, 0.62, 0.95), fit=dict(back=0.5, chest=0.45, waist=0.45, shoulders=0.35, arms=0.40, thighs=0.65, calves=0.32), race=(0.05, 0.1, 0.85), face=11, skin='middleage_african_male', tone='#6b4533', lips='#7a4a41', eyes='brown',
                hair=(None, '#15110f'), buzz=0.95, beard=0.8, brows='mindfront_eyebrows_05', shoe='#ff5a36', number='10',
                kit=dict(main='#dfe5f2', side='#16235f', trim='#ff5a36', ink='#16235f'), shorts=dict(main='#16235f', side='#0d153d', trim='#ff5a36', ink='#ffffff'), sleeve=0.52, leg=0.50),
    # Gymnastics.
    'maya': dict(tall=1.63, body=(0, 0.48, 0.86, 0.34, 0.45, 0.95), fit=dict(back=0.35, waist=0.12, shoulders=0.50, arms=0.45, thighs=0.45, calves=0.32), race=(0.9, 0.1, 0.0), face=23, skin='young_asian_female', tone='#dfb28f', lips='#c27a6c', eyes='brown',
                 hair=('ponytail', '#241a17'), brows='mindfront_eyebrows_03', shoe='#1fd0b4', number='7',
                 kit=dict(main='#12a594', side='#0a4f52', trim='#ffd84d', ink='#ffffff'), shorts=dict(main='#142a36', side='#0a4f52', trim='#ffd84d', ink='#ffffff'), sleeve=0.10, leg=1.66, tight=True),
    # Soccer.
    'dev': dict(tall=1.75, body=(1, 0.47, 0.76, 0.33, 0.5, 0.88), fit=dict(back=0.35, chest=0.25, waist=0.40, shoulders=0.35, arms=0.25, thighs=0.60, calves=0.42), race=(0.35, 0.6, 0.05), face=37, skin='middleage_asian_male', tone='#a87552', lips='#9c6353', eyes='brown',
                hair=('waves', '#1f1714'), beard=0.42, brows='mindfront_eyebrows_04', shoe='#2b6cff', number='23',
                kit=dict(main='#f4b41a', side='#1b1d2b', trim='#ffffff', ink='#1b1d2b', sash=True), shorts=dict(main='#1b1d2b', side='#11121c', trim='#f4b41a', ink='#ffffff'), sleeve=0.55, leg=0.58),
    # High jump and volleyball.
    'nia': dict(tall=1.80, body=(0, 0.5, 0.88, 0.32, 0.6, 0.95), fit=dict(back=0.35, waist=0.15, shoulders=0.40, arms=0.35, thighs=0.55, calves=0.40), race=(0.0, 0.1, 0.9), face=41, skin='young_african_female', tone='#5d3b2b', lips='#7d4540', eyes='brownlight',
                hair=('afro', '#2a1d17'), brows='eyebrow004', shoe='#ffd84d', number='4',
                kit=dict(main='#e2365b', side='#7a1030', trim='#ffffff', ink='#ffffff'), shorts=dict(main='#7a1030', side='#4c0a1f', trim='#ffffff', ink='#ffffff'), sleeve=0.10, leg=0.42),
    # Rowing.
    'sam': dict(tall=1.88, body=(1, 0.56, 0.90, 0.46, 0.6, 0.85), fit=dict(back=0.55, chest=0.40, waist=0.30, shoulders=0.42, arms=0.55, thighs=0.55, calves=0.30), race=(0.0, 1.0, 0.0), face=53, skin='young_caucasian_male', tone='#dfae92', lips='#bf7a6c', freckles=0.6, eyes='blue',
                hair=('crop', '#9a5a30'), beard=0.85, brows='mindfront_eyebrows_09', shoe='#2e7d4f', number='31',
                kit=dict(main='#2e7d4f', side='#e9e6da', trim='#e9e6da', ink='#ffffff', hoops=True), shorts=dict(main='#e9e6da', side='#2e7d4f', trim='#2e7d4f', ink='#2e7d4f'), sleeve=0.58, leg=0.62),
    # Swimming.
    'ana': dict(tall=1.71, body=(0, 0.55, 0.84, 0.36, 0.55, 0.92), fit=dict(back=0.55, waist=0.12, shoulders=0.50, arms=0.45, thighs=0.40, calves=0.30), race=(0.3, 0.6, 0.1), face=67, skin='onlytheghosts_young_eurasian_female', tone='#c08a66', lips='#ad6658', eyes='green',
                hair=('low', '#4a2e20'), brows='mindfront_eyebrows_12', shoe='#8a5cf0', number='16',
                kit=dict(main='#5b35c4', side='#23124f', trim='#b9f3ff', ink='#ffffff'), shorts=dict(main='#23124f', side='#160a35', trim='#b9f3ff', ink='#ffffff'), sleeve=0.46, leg=0.42),
    # Rugby and shot put.
    'tane': dict(tall=1.93, body=(1, 0.54, 1.0, 0.60, 0.6, 0.82), fit=dict(back=0.50, chest=0.55, waist=0.25, shoulders=0.45, arms=0.70, thighs=0.65, calves=0.35, neck=0.6), race=(0.55, 0.25, 0.2), face=79, skin='middleage_caucasian_male', tone='#94624a', lips='#8c5648', eyes='brown',
                 hair=('bun', '#231916'), beard=0.9, brows='mindfront_eyebrows_07', shoe='#e23b3b', number='1',
                 kit=dict(main='#1d1f27', side='#b3202c', trim='#f0f0f0', ink='#f0f0f0'), shorts=dict(main='#b3202c', side='#1d1f27', trim='#f0f0f0', ink='#ffffff'), sleeve=0.40, leg=0.52),
    # Marathons, at 62.
    'rosa': dict(tall=1.58, body=(0, 0.74, 0.76, 0.34, 0.45, 0.85), fit=dict(back=0.25, waist=0.12, shoulders=0.25, arms=0.20, thighs=0.40, calves=0.40), race=(0.1, 0.85, 0.05), face=97, skin='old_caucasian_female', tone='#deb299', lips='#b97c70', spots=0.22, eyes='grey',
                 hair=('bob', '#aba59f'), brows='mindfront_eyebrows_02', shoe='#f08a24', number='61',
                 kit=dict(main='#f08a24', side='#253858', trim='#fdf3e4', ink='#ffffff'), shorts=dict(main='#253858', side='#182640', trim='#f08a24', ink='#ffffff'), sleeve=0.82, leg=1.30, tight=True),
}


def asset(kind, name):
    return os.path.join(DATA, kind, name, name + '.mhclo')


def texture_of(kind, name):
    """The colour picture that the material file of this asset points to. None when it has no picture."""
    folder = os.path.join(DATA, kind, name)
    with open(glob.glob(os.path.join(folder, '*.mhmat'))[0], encoding='utf-8') as f:
        names = [line.split(None, 1)[1].strip() for line in f if line.startswith('diffuseTexture ')]
    return os.path.join(folder, names[0]) if names else None


def relax_eyes(body, at, degrees=9):
    """Lets the upper eyelids rest on the iris, as they do on a calm face. They slide over the eyeball."""
    group = {g.name: g.index for g in body.vertex_groups}
    has = lambda name: [v.index for v in body.data.vertices if any(g.group == group[name] and g.weight > 0 for g in v.groups)]
    skin = np.zeros(len(at), bool)
    skin[has('body')] = True
    for side in 'lr':
        ball = at[has(f'helper-{side}-eye')]
        c, r = (ball.max(0) + ball.min(0)) / 2, np.ptp(ball, 0).mean() / 2
        d = at - c
        far, up = np.linalg.norm(d, axis=1) / r, np.degrees(np.arctan2(d[:, 2], -d[:, 1]))
        much = paint.step(-6, 8, up) * (1 - paint.step(24, 62, up)) * (1 - paint.step(1.25, 1.9, far)) * (np.abs(d[:, 0]) < r * 1.6) * (d[:, 1] < 0) * skin
        a = np.radians(degrees) * much
        y, z = d[:, 1].copy(), d[:, 2].copy()
        at[:, 1], at[:, 2] = c[1] + y * np.cos(a) - z * np.sin(a), c[2] + y * np.sin(a) + z * np.cos(a)


def person(p):
    gender, age, muscle, weight, height, proportions = p['body']
    asian, caucasian, african = p['race']
    body = HumanService.create_human(macro_detail_dict=dict(
        gender=gender, age=age, muscle=muscle, weight=weight, height=height, proportions=proportions, cupsize=0.38, firmness=0.75,
        race=dict(asian=asian, caucasian=caucasian, african=african)))
    # Small changes to the features, the same on both sides, so nobody shares a face.
    r = random.Random(p['face'])
    for part, count in (('nose', 4), ('mouth', 2), ('chin', 2), ('cheek', 2), ('eyes', 3), ('head', 2), ('forehead', 1), ('ears', 2)):
        files = sorted(os.path.basename(f) for f in glob.glob(os.path.join(TARGETS, part, '*.target.gz')))
        files = [f for f in files if not f.startswith('r-') and not any(k in f for k in ('age', 'angle', 'trans', 'epicanthus', 'bag', 'open', 'expression'))]
        for f in r.sample(files, min(count, len(files))):
            amount = r.uniform(0.12, 0.42)
            for one in ([f, 'r-' + f[2:]] if f.startswith('l-') else [f]):
                TargetService.load_target(body, os.path.join(TARGETS, part, one), weight=amount)
    for kind, amount in p['fit'].items():
        for shape in STRONG[kind]:
            for one in ([shape.replace('?', s) for s in 'lr'] if '?' in shape else [shape]):
                TargetService.load_target(body, os.path.join(TARGETS, *one.split('/')) + '.target.gz', weight=amount)
    TargetService.bake_targets(body)
    # The same step for everyone, from the plain MakeHuman body to the sculpted one. What makes each person different stays.
    move = np.load(os.path.join(SCULPT, 'sculpt.npz'))['male' if gender > 0.5 else 'female'] * p.get('sculpt', 0.9)
    at = np.zeros(len(body.data.vertices) * 3, np.float32)
    body.data.vertices.foreach_get('co', at)
    at = (at + move.ravel()).reshape(-1, 3)
    relax_eyes(body, at)
    body.data.vertices.foreach_set('co', at.ravel())
    skin = body.vertex_groups['body'].index
    heights = [v.co.z for v in body.data.vertices if skin in [g.group for g in v.groups]]
    for v in body.data.vertices:
        v.co = (v.co - Vector((0, 0, min(heights)))) * p['tall'] / (max(heights) - min(heights))
    rig = HumanService.add_builtin_rig(body, 'mixamo')
    return body, rig


def follow_skin(cloth, body):
    """Cloth moves exactly with the skin under it. With weights of its own it would slide over the body, and skin would show through."""
    bones = [g for g in body.vertex_groups if g.name.startswith(BONE)]
    column, skin, me = {g.index: k for k, g in enumerate(bones)}, body.vertex_groups['body'].index, body.data
    share, real = np.zeros((len(me.vertices), len(bones)), np.float32), np.zeros(len(me.vertices), bool)
    for v in me.vertices:
        for g in v.groups:
            if g.group in column:
                share[v.index, column[g.group]] = g.weight
            real[v.index] |= g.group == skin
    faces = [tuple(f.vertices) for f in me.polygons if real[list(f.vertices)].all()]
    tree, at = BVHTree.FromPolygons([v.co for v in me.vertices], faces), np.array([v.co for v in me.vertices])
    mine = np.zeros((len(cloth.data.vertices), len(bones)), np.float32)
    for v in cloth.data.vertices:
        near, _, i, _ = tree.find_nearest(v.co)
        corners = list(faces[i])
        w = 1 / (np.linalg.norm(at[corners] - np.array(near), axis=1) + 1e-4)
        mine[v.index] = (share[corners] * (w / w.sum())[:, None]).sum(0)
    edges = np.array([e.vertices[:] for e in cloth.data.edges])
    count = np.maximum(1, np.bincount(edges.ravel(), minlength=len(mine)))[:, None]
    for _ in range(4):
        total = np.zeros_like(mine)
        np.add.at(total, edges[:, 0], mine[edges[:, 1]])
        np.add.at(total, edges[:, 1], mine[edges[:, 0]])
        mine = 0.5 * mine + 0.5 * total / count
    mine = np.where(mine < np.sort(mine, 1)[:, -4:-3], 0, mine)  # Four bones for each point, as in the browser.
    mine /= mine.sum(1, keepdims=True)
    cloth.vertex_groups.clear()
    for k, g in enumerate(bones):
        group = cloth.vertex_groups.new(name=g.name)
        for i in np.flatnonzero(mine[:, k] > 0.003):
            group.add([int(i)], float(mine[i, k]), 'REPLACE')


def even_rims(bm, times):
    """Rounds off the cut edges, which follow the squares of the mesh too closely. Every second step grows them back, so they do not shrink."""
    rims = [v for v in bm.verts if v.is_boundary and sum(e.is_boundary for e in v.link_edges) == 2]
    for i in range(times * 2):
        soft = {v: sum((e.other_vert(v).co for e in v.link_edges if e.is_boundary), Vector()) / 2 for v in rims}
        for v, co in soft.items():
            v.co = v.co.lerp(co, 0.5 if i % 2 == 0 else -0.40)


def drape(bm, body, kind, at, frames=50):
    """Lets the cloth hang and fold. It is a little too big for the body, held at the collar and shoulders, or at the waistband."""
    scene, made = bpy.context.scene, []

    def temporary(name, fill):
        mesh = bpy.data.meshes.new(name)
        fill(mesh)
        o = bpy.data.objects.new(name, mesh)
        scene.collection.objects.link(o)
        made.append(o)
        return o

    def only_skin(mesh):
        b = bmesh.new()
        b.from_mesh(body.data)
        deform, skin = b.verts.layers.deform.active, body.vertex_groups['body'].index
        bmesh.ops.delete(b, geom=[v for v in b.verts if skin not in v[deform]], context='VERTS')
        b.to_mesh(mesh)
        b.free()
    hard = temporary('hard', only_skin)
    hard.modifiers.new('c', 'COLLISION')
    hard.collision.thickness_outer, hard.collision.cloth_friction = 0.003, 6
    cloth = temporary('cloth', bm.to_mesh)
    pin = cloth.vertex_groups.new(name='pin')
    rims = [v.co.copy() for v in bm.verts if v.is_boundary and v.co.z > at['LeftArm'].z + 0.02]
    for i, v in enumerate(bm.verts):
        if kind == 'shirt':
            w = max((1 - max(0, min((v.co - r).length for r in rims) - 0.02) / 0.03) if rims else 0, (v.co.z - at['LeftArm'].z - 0.012) / 0.03)
        else:
            w = (v.co.z - at['Hips'].z - 0.018) / 0.02
        if w > 0:
            pin.add([i], min(1, w), 'REPLACE')
    m = cloth.modifiers.new('cloth', 'CLOTH')
    c = m.settings
    c.quality, c.mass, c.vertex_group_mass, c.air_damping = 8, 0.22, 'pin', 2
    c.tension_stiffness = c.compression_stiffness = 16
    c.shear_stiffness, c.bending_stiffness = 3, 0.02
    c.tension_damping = c.compression_damping = 12
    c.shrink_min = -0.035 if kind == 'shirt' else -0.05
    m.collision_settings.distance_min, m.collision_settings.collision_quality = 0.004, 4
    m.point_cache.frame_end = frames
    for f in range(1, frames + 1):
        scene.frame_set(f)
    done = cloth.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    hung = [v.co.copy() for v in done.vertices]
    # Cloth that is close to the body can be thrown off by the simulation. Then it stays the way it was cut.
    if max((new - v.co).length for v, new in zip(bm.verts, hung)) < 0.06:
        for v, new in zip(bm.verts, hung):
            v.co = new
    else:
        print(f'{kind} did not hang well and keeps its cut', flush=True)
    scene.frame_set(1)
    for o in made:
        bpy.data.objects.remove(o)
    bmesh.ops.smooth_vert(bm, verts=[v for v in bm.verts if not v.is_boundary], factor=0.12, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.normal_update()


def garment(body, rig, name, kind, p):
    """Cuts a shirt or shorts out of the body suit that comes with the base mesh, loosens it and gives it hems."""
    at = {b.name.replace(BONE, ''): b.head_local.copy() for b in rig.data.bones}
    obj = body.copy()
    obj.data = body.data.copy()
    obj.name = obj.data.name = name
    bpy.context.collection.objects.link(obj)
    obj.modifiers.clear()
    suit = obj.vertex_groups['helper-tights'].index
    arms = {obj.vertex_groups[BONE + s + b].index for s in ('Left', 'Right') for b in ('Arm', 'ForeArm', 'Hand')}
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    deform = bm.verts.layers.deform.active
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if suit not in v[deform]], context='VERTS')

    def is_arm(f):
        return sum(w for v in f.verts for g, w in v[deform].items() if g in arms) / len(f.verts) > 0.5

    def cut(faces, point, normal):
        """Keeps the side the normal points away from."""
        geom = list({x for f in faces for x in (*f.verts, *f.edges, f)})
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=point, plane_no=normal, clear_outer=False)
        gone = [f for f in bm.faces if f.is_valid and f in keepable and (f.calc_center_median() - point).dot(normal) > 0]
        bmesh.ops.delete(bm, geom=gone, context='FACES')

    hips, crotch = at['Hips'], at['LeftUpLeg'].z - 0.075
    if kind == 'shirt':
        for s in ('Left', 'Right'):
            a, b = at[s + 'Arm'], at[s + 'ForeArm']
            sign = 1 if s == 'Left' else -1
            if p['sleeve'] < 0.2:
                # No sleeve: cut straight down at the shoulder.
                bmesh.ops.bisect_plane(bm, geom=[*bm.verts, *bm.edges, *bm.faces], plane_co=(a.x + 0.012 * sign, 0, 0), plane_no=(sign, 0, 0), clear_outer=True)
                continue
            point = a.lerp(b, p['sleeve'])
            mine = [f for f in bm.faces if f.calc_center_median().x * sign > 0 and (is_arm(f) or f.calc_center_median().x * sign > abs(a.x) - 0.03 and f.calc_center_median().z > a.z - 0.16)]
            geom = list({x for f in mine for x in (*f.verts, *f.edges, f)})
            axis = (b - a).normalized()
            bmesh.ops.bisect_plane(bm, geom=geom, plane_co=point, plane_no=axis)
            gone = [f for f in bm.faces if f.calc_center_median().x * sign > 0 and (f.calc_center_median() - point).dot(axis) > 0
                    and (is_arm(f) or f.calc_center_median().x * sign > abs(a.x) - 0.03 and f.calc_center_median().z > a.z - 0.16)]
            bmesh.ops.delete(bm, geom=gone, context='FACES')
        planes = [(Vector((0, 0, crotch + 0.045)), Vector((0, 0, -1))), (at['Neck'] + Vector((0, -0.01, -0.012)), Vector((0, -0.52, 1)).normalized())]
    else:
        planes = [(Vector((0, 0, hips.z + 0.055)), Vector((0, 0, 1)))]
        for s in ('Left', 'Right'):
            a, b = at[s + 'UpLeg'], at[s + 'Leg']
            planes.append((a.lerp(b, p['leg']), Vector((0, 0, -1))))
        planes = planes[:2]
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if is_arm(f)], context='FACES')
    for point, normal in planes:
        bmesh.ops.bisect_plane(bm, geom=[*bm.verts, *bm.edges, *bm.faces], plane_co=point, plane_no=normal, clear_outer=True)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0015)
    # Drop loose scraps and close pinholes that the cuts can leave.
    left, biggest = set(bm.verts), set()
    while left:
        piece, edge = set(), [left.pop()]
        while edge:
            v = edge.pop()
            piece.add(v)
            near = {e.other_vert(v) for e in v.link_edges} & left
            left -= near
            edge.extend(near)
        biggest = max(biggest, piece, key=len)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v not in biggest], context='VERTS')
    bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=14)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges, cuts=1, use_grid_fill=True, smooth=0.6)
    inner = [v for v in bm.verts if not v.is_boundary]
    for _ in range(10 if kind == 'shirt' else 8):
        bmesh.ops.smooth_vert(bm, verts=inner, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)

    even_rims(bm, 12)

    # Loosen it: close at the shoulders and waistband, wide at the hems. Then keep it outside the skin.
    bm.normal_update()
    skin = body.data
    faces = [f.vertices for f in skin.polygons if all(body.vertex_groups['body'].index in [g.group for g in skin.vertices[i].groups] for i in f.vertices)]
    tree = BVHTree.FromPolygons([v.co for v in skin.vertices], faces)
    top = at['LeftArm'].z
    moved = {}
    for v in bm.verts:
        if kind == 'shirt':
            low = min(1, max(0, (top - v.co.z) / (top - crotch)))
            ease = 0.004 + 0.012 * low ** 1.1
            if abs(v.co.x) > abs(at['LeftArm'].x):
                ease = 0.004 + 0.007 * min(1, max(0, (abs(v.co.x) - abs(at['LeftArm'].x)) / 0.09)) * (p['sleeve'] > 0.2)
        else:
            low = min(1, max(0, (hips.z + 0.055 - v.co.z) / 0.30))
            ease = 0.003 if p.get('tight') else 0.004 + 0.020 * low
        co = v.co + v.normal * ease
        near, normal, _, _ = tree.find_nearest(co)
        # The shirt hangs over the shorts, so it stays further out there.
        gap = 0.0045 if kind == 'shorts' else 0.0048 + 0.0037 * min(1, max(0, (top - v.co.z) / 0.15)) + 0.013 * min(1, max(0, (hips.z + 0.09 - v.co.z) / 0.04))
        if (co - near).dot(normal) < gap:
            co = near + normal * gap
        if kind == 'shorts' and co.z < crotch + 0.02:
            co.x = math.copysign(max(0.004, abs(co.x)), v.co.x)
        moved[v] = co
    for v, co in moved.items():
        v.co = co
    bmesh.ops.smooth_vert(bm, verts=[v for v in bm.verts if not v.is_boundary], factor=0.4, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    if not (kind == 'shorts' and p.get('tight')):
        drape(bm, body, kind, at)
        even_rims(bm, 10)
    # Turn the cloth in at every edge, so it has thickness.
    edges = [e for e in bm.edges if e.is_boundary]
    lines = {v: v.normal.copy() for e in edges for v in e.verts}
    new = bmesh.ops.extrude_edge_only(bm, edges=edges)['geom']
    fresh = {v for v in new if isinstance(v, bmesh.types.BMVert)}
    old = {tuple(round(c, 6) for c in v.co): n for v, n in lines.items()}
    for v in fresh:
        v.co = v.co - old[tuple(round(c, 6) for c in v.co)] * 0.0022
    bm.normal_update()
    # How far every point is from the nearest hem. The trim and the stitching follow it.
    rim = KDTree(len(lines))
    for i, v in enumerate(lines):
        rim.insert(v.co, i)
    rim.balance()
    hem = bm.verts.layers.float.new('hem')
    for v in bm.verts:
        v[hem] = 0 if v in fresh else rim.find(v.co)[2]
    bm.to_mesh(obj.data)
    bm.free()
    for poly in obj.data.polygons:
        poly.use_smooth = True
    follow_skin(obj, body)
    obj.parent = rig
    obj.modifiers.new('Armature', 'ARMATURE').object = rig

    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(70), island_margin=0.004)
    bpy.ops.object.mode_set(mode='OBJECT')
    return obj, at, crotch


def spread_out(mesh, columns, size, slot=None):
    """Lays numbers that belong to vertices out over the texture of this mesh, or of one material on it."""
    mesh.calc_loop_triangles()
    uv = mesh.uv_layers.active.data
    loops = [i for t in mesh.loop_triangles if slot is None or t.material_index == slot for i in t.loops]
    return paint.unwrap(columns[[mesh.loops[i].vertex_index for i in loops]], np.array([uv[i].uv for i in loops], np.float32), size)


def dress(obj, at, crotch, kind, p, name, size):
    hems = obj.data.attributes['hem'].data
    laid, used = spread_out(obj.data, np.array([(*v.co, *v.normal, hems[v.index].value) for v in obj.data.vertices], np.float32), size)
    where, facing, hem = laid[..., :3], laid[..., 3:6], laid[used][:, 6]
    facing = facing / np.maximum(np.linalg.norm(facing, axis=-1, keepdims=True), 1e-6)
    q = where[used]
    arm = np.array(at['LeftArm'])
    look = dict(p['kit'] if kind == 'shirt' else p['shorts'], chest=float(arm[2]) - 0.12, loose=1.0 if kind == 'shirt' else 0.25 if p.get('tight') else 1.25)
    if kind == 'shirt':
        trunk = 1 - paint.step(arm[0] - 0.012, arm[0] - 0.009, np.abs(q[:, 0]) + 0.3 * np.maximum(0, q[:, 2] - arm[2]))
        cut = dict(hem=hem, trunk=trunk, sweat=np.exp(-((q[:, 2] - arm[2] + 0.10) / 0.10) ** 2))
        top = float(arm[2])
        look['print'] = [(p['number'], True, top - 0.150, 0.13, 0.105), (name.upper(), False, top - 0.045, 0.19, 0.040), (p['number'], False, top - 0.195, 0.23, 0.215)]
    else:
        cut = dict(hem=hem, trunk=np.ones(len(q), np.float32), sweat=np.zeros(len(q), np.float32))
    color, normal, rough = paint.fabric(where, facing, used, look, cut, p['face'] + (0 if kind == 'shirt' else 100))
    material(obj, f'{name}_{kind}', color, normal, rough)


def material(obj, name, color, normal=None, rough=0.6, alpha=False, shine=0.5, more=False):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    base = nodes['Principled BSDF']
    base.inputs['Specular IOR Level'].default_value = shine

    def picture(tag, pixels, data):
        node = nodes.new('ShaderNodeTexImage')
        node.image = bpy.data.images.load(paint.save(os.path.join(WORK, f'{name}_{tag}.png'), pixels))
        if data:
            node.image.colorspace_settings.name = 'Non-Color'
        return node
    c = picture('color', color, False)
    links.new(c.outputs['Color'], base.inputs['Base Color'])
    if alpha:
        links.new(c.outputs['Alpha'], base.inputs['Alpha'])
    if normal is not None:
        n, turn = picture('normal', normal, True), nodes.new('ShaderNodeNormalMap')
        links.new(n.outputs['Color'], turn.inputs['Color'])
        links.new(turn.outputs['Normal'], base.inputs['Normal'])
    if isinstance(rough, float):
        base.inputs['Roughness'].default_value = rough
    else:
        zero = np.zeros_like(rough)
        r, split = picture('rough', np.stack([zero, rough, zero], -1), True), nodes.new('ShaderNodeSeparateColor')
        links.new(r.outputs['Color'], split.inputs['Color'])
        links.new(split.outputs['Green'], base.inputs['Roughness'])
    if not more:
        obj.data.materials.clear()
    obj.data.materials.append(m)
    return m


def picture_of(path, size=None, tint=None):
    im = Image.open(path).convert('RGBA')
    if size:
        im = im.resize((size, size), Image.LANCZOS)
    a = np.asarray(im, np.float32)[::-1] / 255
    if tint:
        # Colour only the coloured parts of the shoe. The sole, the laces and the socks stay as they are.
        top, low = a[..., :3].max(-1), a[..., :3].min(-1)
        colored = paint.step(0.22, 0.42, (top - low) / np.maximum(top, 0.02))[..., None]
        level = a[..., :3].mean(-1)
        level = np.clip(level / max(0.05, float(np.median(level[colored[..., 0] > 0.5]))), 0.25, 1.7)[..., None]
        a = np.concatenate([a[..., :3] * (1 - colored) + paint.rgb(tint) * level * colored, a[..., 3:]], -1)
    return a


def hair_marks(body, at):
    """For every skin vertex: its place, how much it is scalp, and how much a beard grows there."""
    groups = {g.name: g.index for g in body.vertex_groups}
    have = lambda v, name: any(g.group == groups[name] and g.weight > 0 for g in v.groups)
    middle = lambda name: sum((v.co for v in body.data.vertices if have(v, name)), Vector()) / max(1, sum(have(v, name) for v in body.data.vertices))
    lips, ears = middle('lips'), middle('ears')
    out = np.zeros((len(body.data.vertices), 9), np.float32)
    hand = {g.index for g in body.vertex_groups if g.name.startswith(BONE) and 'Hand' in g.name}
    for v in body.data.vertices:
        x, y, z = v.co
        back = min(1, max(0, (y - lips.y) / (ears.y - lips.y)))
        line = lips.z + 0.013 + 0.030 * back ** 2 - 0.012 * math.exp(-((abs(x) - 0.036) / 0.012) ** 2)
        beard = min(1, max(0, (line - z) / 0.012)) * min(1, max(0, (z - lips.z + 0.066 - 0.022 * back) / 0.022)) * min(1, max(0, (ears.y + 0.004 - y) / 0.012))
        out[v.index] = (x, y, z, have(v, 'scalp'), 0 if have(v, 'lips') else beard, have(v, 'lips'), z > lips.z - 0.04, have(v, 'ears'), sum(g.weight for g in v.groups if g.group in hand))
    # Soft edges, so a hairline does not follow the squares of the mesh.
    edges = np.array([e.vertices[:] for e in body.data.edges])
    count = np.maximum(1, np.bincount(edges.ravel(), minlength=len(out)))[:, None]
    for _ in range(3):
        total = np.zeros_like(out[:, 3:])
        np.add.at(total, edges[:, 0], out[edges[:, 1], 3:])
        np.add.at(total, edges[:, 1], out[edges[:, 0], 3:])
        out[:, 3:5] = 0.5 * out[:, 3:5] + 0.5 * (total / count)[:, :2]
    nose = min((v.co for v in body.data.vertices if abs(v.co.x) < 0.006 and lips.z + 0.015 < v.co.z < lips.z + 0.07), key=lambda c: c.y)
    joints = [(at['LeftForeArm'] + Vector((0, 0.03, 0)), 0.05, 1.0), (at['LeftLeg'] + Vector((0, -0.05, 0)), 0.06, 0.8), (at['LeftHandMiddle1'], 0.03, 0.9)]
    return out, joints + [(nose, 0.017, 1.3), (nose + Vector((0.040, 0.035, -0.004)), 0.026, 1.1), (Vector((abs(ears.x), ears.y, ears.z)) if abs(ears.x) > 0.01 else Vector((0.08, ears.y, ears.z)), 0.03, 1.2), (nose + Vector((0, 0.02, -0.055)), 0.018, 0.5)]


def own_head(body):
    """Gives the head its own material, and stretches its part of the picture over the whole new one."""
    mesh, uv = body.data, body.data.uv_layers.active.data
    root = {}

    def find(k):
        while root.setdefault(k, k) != k:
            root[k] = root[root[k]]
            k = root[k]
        return k
    key = lambda i: (round(uv[i].uv.x * 1e5), round(uv[i].uv.y * 1e5))
    for f in mesh.polygons:
        first = find(key(f.loop_start))
        for i in f.loop_indices:
            root[find(key(i))] = first
    scalp = body.vertex_groups['scalp'].index
    top = next(f for f in mesh.polygons if all(any(g.group == scalp and g.weight > 0 for g in mesh.vertices[i].groups) for i in f.vertices))
    head, (x0, y0, x1, y1) = find(key(top.loop_start)), HEAD
    mine = [f for f in mesh.polygons if find(key(f.loop_start)) == head]
    for f in mine:
        f.material_index = 1
        for i in f.loop_indices:
            u = uv[i].uv
            uv[i].uv = ((u.x - x0) / (x1 - x0), (u.y - y0) / (y1 - y0))


def hide_covered(body, at, crotch, p, sock):
    """Removes skin that nobody can see, so it can never poke through the cloth. Returns which vertices are left."""
    bm = bmesh.new()
    bm.from_mesh(body.data)
    number = bm.verts.layers.int.new('number')
    for i, v in enumerate(bm.verts):
        v[number] = i
    deform, keep = bm.verts.layers.deform.active, body.vertex_groups['body'].index
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if keep not in v[deform]], context='VERTS')
    arm, axis, reach = at['LeftArm'], (at['LeftForeArm'] - at['LeftArm']).normalized(), (at['LeftForeArm'] - at['LeftArm']).length
    leg_low = at['LeftUpLeg'].lerp(at['LeftLeg'], p['leg']).z + 0.06
    neck = at['Neck']

    def covered(v):
        q = Vector((abs(v.co.x), v.co.y, v.co.z))
        along = (q - arm).dot(axis)
        if q.z < sock:
            return True
        if p['sleeve'] < 0.2 and q.x > arm.x - 0.03:
            return False
        if q.x > arm.x - 0.03 and q.z > arm.z - 0.2 and along > reach * p['sleeve'] - 0.035:
            return False
        if q.x > arm.x + 0.03 and along > reach * p['sleeve'] - 0.035:
            return False
        return leg_low < q.z and (q.y - neck.y + 0.01) * -0.52 + (q.z - neck.z + 0.012) < -0.045
    hidden = {v for v in bm.verts if covered(v)}
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if all(v in hidden for v in f.verts)], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    left = [v[number] for v in bm.verts]
    bm.verts.layers.int.remove(number)
    bm.to_mesh(body.data)
    bm.free()
    return left


def clear_front(eyes, picture):
    """The eye has a clear dome in front of it. Browsers would draw that black, so it goes."""
    bm = bmesh.new()
    bm.from_mesh(eyes.data)
    uv, size = bm.loops.layers.uv.active, picture.shape[0]
    see = lambda l: picture[min(size - 1, int(l[uv].uv.y % 1 * size)), min(size - 1, int(l[uv].uv.x % 1 * size)), 3]
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if sum(see(l) for l in f.loops) / len(f.loops) < 0.5], context='FACES')
    bm.to_mesh(eyes.data)
    bm.free()


def build(name, p, size=2048):
    body, rig = person(p)
    rig.name = name
    shirt, at, crotch = garment(body, rig, f'{name}_shirt', 'shirt', p)
    shorts, _, _ = garment(body, rig, f'{name}_shorts', 'shorts', p)
    dress(shirt, at, crotch, 'shirt', p, name, size)
    dress(shorts, at, crotch, 'shorts', p, name, size // 2)
    parts = {}
    style, tint = p['hair']
    wanted = [('eyes', 'high-poly', 'Eyes'), ('eyebrows', p['brows'], 'Eyebrows'), ('eyelashes', 'eyelashes01', 'Eyelashes')]
    for kind, which, label in wanted :
        parts[kind] = HumanService.add_mhclo_asset(asset(kind, which), body, asset_type=label, subdiv_levels=0, material_type='GAMEENGINE')
        parts[kind].name = f'{name}_{kind}'
    eye = picture_of(os.path.join(DATA, 'eyes', 'materials', p['eyes'] + '_eye.png'), 512)
    clear_front(parts['eyes'], eye)
    white = paint.step(0.55, 0.85, eye[..., :3].min(-1))[..., None]
    eye[..., :3] *= 1 - white * np.array([0.13, 0.19, 0.23], np.float32)
    material(parts['eyes'], f'{name}_eyes', eye[..., :3], rough=0.12, shine=0.6)
    for kind, which in (('eyebrows', p['brows']), ('eyelashes', 'eyelashes01')):
        path = texture_of(kind, which)
        # Some brows are modelled hair by hair and need no picture.
        a = picture_of(path, 512) if path else np.ones((4, 4, 4), np.float32)
        a[..., :3] = paint.rgb(tint) * 0.8
        material(parts[kind], f'{name}_{kind}', a if path else a[..., :3], rough=0.8, alpha=bool(path), shine=0.2)
    if style:
        parts['hair'], color = hair.make(body, rig, f'{name}_hair', style, tint, p['face'], BONE + 'Head')
        material(parts['hair'], f'{name}_hair', color, rough=0.45, alpha=True, shine=0.4)
    parts['shoes'], sock = shoes.make(body, rig, f'{name}_shoes', BONE, at)
    material(parts['shoes'], f'{name}_shoes', *shoes.look(p['shoe'], p['shorts']['side']))
    marks, flush = hair_marks(body, at)
    # Feet are never seen. Without this, toes come through the shoes when the foot bends.
    keep = hide_covered(body, at, crotch, p, sock - 0.016)
    for _ in range(2):
        body.data.materials.append(bpy.data.materials.new('empty'))
    for f in body.data.polygons:
        f.material_index = 0
    own_head(body)
    look, sculpt, skins = dict(p, hair=tint, flush=flush, buzz=p.get('buzz', 0.75), rooted=bool(p.get('hair'))), os.path.join(SCULPT, 'male' if p['body'][0] > 0.5 else 'female'), []
    pictures = []
    for slot, box, shape in ((0, (0, 0, 1, 1), (size, size)), (1, HEAD, HEAD_SIZE)):
        laid, used = spread_out(body.data, marks[keep], shape, slot)
        pictures.append(paint.skin(texture_of('skins', p['skin']), box, shape, look, laid[..., :3], used, laid[..., 3:], sculpt, p['face']))
    slots = [f.material_index for f in body.data.polygons]
    for i, (color, normal, rough) in enumerate(pictures):
        skins.append(material(body, f'{name}_{("skin", "head")[i]}', color, normal, rough, shine=0.4, more=i > 0))
    body.data.polygons.foreach_set('material_index', slots)
    for o in [body, *(o for k, o in parts.items() if k != 'hair')]:
        for poly in o.data.polygons:
            poly.use_smooth = True
    body.name = f'{name}_skin'
    return rig, [body, shirt, shorts, *parts.values()], skins


def studio():
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'OPTIX'
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == 'OPTIX'
    scene.cycles.device = 'GPU'
    scene.cycles.samples, scene.cycles.use_denoising = 96, True
    scene.view_settings.view_transform = 'AgX'
    world = scene.world or bpy.data.worlds.new('sky')
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (0.35, 0.42, 0.6, 1)
    world.node_tree.nodes['Background'].inputs[1].default_value = 0.45
    for at, power, size in (((1.8, -2.6, 2.9), 190, 1.2), ((-2.6, -1.6, 1.8), 55, 2.4), ((-1.4, 2.6, 2.7), 210, 1.0)):
        light = bpy.data.objects.new('light', bpy.data.lights.new('light', 'AREA'))
        light.data.energy, light.data.size, light.location = power, size, at
        light.rotation_euler = (Vector((0, 0, 1.0)) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
        scene.collection.objects.link(light)
    camera = bpy.data.objects.new('camera', bpy.data.cameras.new('camera'))
    scene.collection.objects.link(camera)
    scene.camera = camera
    return camera


def shoot(camera, path, at, target, lens, shape):
    camera.location, camera.data.lens = at, lens
    camera.rotation_euler = (Vector(target) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
    scene = bpy.context.scene
    scene.render.resolution_x, scene.render.resolution_y = shape
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def main():
    out, renders, names = os.path.abspath(sys.argv[1]), SCULPT, sys.argv[3:] or list(PEOPLE)
    for name in names:
        for block in (bpy.data.objects, bpy.data.meshes, bpy.data.materials, bpy.data.images, bpy.data.armatures):
            for item in list(block):
                block.remove(item)
        rig, objects, skin = build(name, PEOPLE[name])
        camera = studio()
        # Light passes a little way into skin. Only the test renders show it.
        for m in skin:
            m.node_tree.nodes['Principled BSDF'].inputs['Subsurface Weight'].default_value = 0.18
            m.node_tree.nodes['Principled BSDF'].inputs['Subsurface Radius'].default_value = (0.012, 0.004, 0.002)
        tall = max((o.matrix_world @ v.co).z for o in objects for v in o.data.vertices)
        shoot(camera, os.path.join(renders, f'{name}_body.png'), (1.5, -4.4, 1.15), (0, 0, tall * 0.5), 74, (720, 1100))
        shoot(camera, os.path.join(renders, f'{name}_face.png'), (0.32, -1.25, tall - 0.12), (0, 0, tall - 0.17), 85, (900, 900))
        for m in skin:
            m.node_tree.nodes['Principled BSDF'].inputs['Subsurface Weight'].default_value = 0
        bpy.ops.object.select_all(action='DESELECT')
        for o in [rig, *objects]:
            o.select_set(True)
        path = os.path.join(out, name + '.glb')
        bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=False, export_image_format='WEBP', export_image_quality=78,
                                  export_animations=False, export_skins=True, export_tangents=False, export_yup=True)
        shrink(path)
        print(f'{name}: {tall:.2f} m, {sum(len(o.data.loop_triangles) or len(o.data.polygons) * 2 for o in objects)} triangles, {os.path.getsize(path) / 1e6:.1f} MB', flush=True)


def shrink(path):
    """Stores directions, weights and picture positions in fewer bytes. Points stay exact, so nothing changes shape."""
    data = open(path, 'rb').read()
    size = struct.unpack('<I', data[12:16])[0]
    doc, body = json.loads(data[20:20 + size]), data[28 + size:]
    kinds = {5120: np.int8, 5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
    parts = [body[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']] for v in doc['bufferViews']]
    small = False
    for prim in (p for m in doc['meshes'] for p in m['primitives']):
        for key, wide in (('NORMAL', 3), ('WEIGHTS_0', 4), ('TEXCOORD_0', 2)):
            acc = doc['accessors'][prim['attributes'][key]]
            if acc['componentType'] != 5126:
                continue
            v = np.frombuffer(parts[acc['bufferView']], np.float32).reshape(-1, wide)
            if key == 'NORMAL':
                out = np.zeros((len(v), 4), np.int8)
                out[:, :3] = np.round(v * 127)
                doc['bufferViews'][acc['bufferView']]['byteStride'] = 4
                acc['componentType'], small = 5120, True
            elif key == 'WEIGHTS_0':
                out = np.round(v / v.sum(1, keepdims=True) * 255).astype(int)
                out[np.arange(len(v)), v.argmax(1)] += 255 - out.sum(1)  # The four still add up to one.
                out = out.astype(np.uint8)
                acc['componentType'] = 5121
            else:
                if v.min() < 0 or v.max() > 1:
                    continue
                out = np.round(v * 65535).astype(np.uint16)
                acc['componentType'] = 5123
            acc['normalized'] = True
            acc.pop('min', None), acc.pop('max', None)
            parts[acc['bufferView']] = out.tobytes()
    if small:
        for key in ('extensionsUsed', 'extensionsRequired'):
            doc[key] = sorted({*doc.get(key, []), 'KHR_mesh_quantization'})
    at, blob = 0, b''
    for view, part in zip(doc['bufferViews'], parts):
        view['byteOffset'], view['byteLength'] = at, len(part)
        part += b'\0' * (-len(part) % 4)
        blob += part
        at += len(part)
    doc['buffers'][0]['byteLength'] = len(blob)
    text = json.dumps(doc, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(text) + len(blob)) + struct.pack('<II', len(text), 0x4E4F534A) + text + struct.pack('<II', len(blob), 0x004E4942) + blob)


main()
