"""Builds the bare body: Blender's CC0 human base mesh with a full hand rig, baked skin detail, eyes and a scalp for the hair.

blender -b --factory-startup --disable-autoexec -P body.py -- <human_base_meshes_bundle.blend> <work folder> <assets folder> [rig]
With 'rig' it stops after writing <work folder>/../rig.npz, the weights that clothes copy.
"""
import bpy, bmesh, json, os, struct, sys
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ARGS = sys.argv[sys.argv.index('--') + 1:]
SRC, WORK, OUT = ARGS[:3]

# Blender space: +x is the player's left, -y is forward, z is up. Metres.
L = dict(shoulder=(.166, .008, 1.345), elbow=(.294, 0, 1.091), wrist=(.376, -.063, .882), index=(.41, -.13, .805), collar=(.022, -.020, 1.372),
         hip=(.092, -.008, .895), knee=(.139, .012, .448), ankle=(.172, .056, .07), heel=(.160, .098, .022), toe=(.222, -.118, .012))
MID = dict(pelvis=(0, -.008, .895), waist=(0, -.012, 1.06), chest=(0, .008, 1.345), neck=(0, .004, 1.425), head=(0, -.040, 1.552), crown=(0, -.045, 1.684))
R = {k: (-x, y, z) for k, (x, y, z) in L.items()}
SIDES = (('L', L, 1), ('R', R, -1))
# Sculpt face sets of each finger, thumb first: root, middle, end, nail.
FINGERS = {'L': [(80, 81, 82, 83), (76, 77, 78, 79), (72, 73, 74, 75), (68, 69, 70, 71), (64, 65, 66, 67)],
           'R': [(84, 85, 86, 87), (88, 89, 90, 91), (92, 93, 94, 95), (96, 97, 98, 99), (100, 101, 102, 103)]}
KNUCKLES = [(.372, -.095, .860), (.414, -.129, .811), (.425, -.111, .795), (.432, -.090, .785), (.417, -.063, .783)]
FEET = [13, 14] + list(range(25, 64))

bpy.ops.wm.open_mainfile(filepath=SRC, load_ui=False, use_scripts=False)
src = bpy.data.objects['GEO-body_male_realistic']
scene = bpy.data.scenes.new('body'); bpy.context.window.scene = scene


def evaluated(level, name, weights=None):
    """A copy of the body with the sculpt applied at one detail level, centred on the origin. Weights are subdivided with it."""
    o = src.copy(); o.data = src.data.copy(); scene.collection.objects.link(o)
    o.location = (0, 0, 0); m = o.modifiers[0]
    m.levels = m.render_levels = m.sculpt_levels = level
    if level == 0: o.modifiers.clear()
    if weights is not None:
        o.vertex_groups.clear()
        for k in range(weights.shape[1]):
            g = o.vertex_groups.new(name=str(k))
            for i in np.where(weights[:, k] > 1e-4)[0]: g.add([int(i)], float(weights[i, k]), 'REPLACE')
    dg = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    bpy.data.objects.remove(o); me.materials.clear(); me.name = name
    n = bpy.data.objects.new(name, me); scene.collection.objects.link(n)
    return n


def get(me, what='vertices', attr='co', k=3, dtype=np.float64):
    a = np.zeros(len(getattr(me, what)) * k, dtype); getattr(me, what).foreach_get(attr, a)
    return a.reshape(-1, k) if k > 1 else a


def put(me, co): me.vertices.foreach_set('co', co.ravel()); me.update()
def sets(me): a = np.zeros(len(me.polygons), np.int32); me.attributes['.sculpt_face_set'].data.foreach_get('value', a); return a
def shade(o): o.data.polygons.foreach_set('use_smooth', np.ones(len(o.data.polygons), bool)); o.data.update()
def unit(v): return v / np.linalg.norm(v, axis=-1, keepdims=True)
def ramp(x, a, b): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


def active(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o


def in_sets(me, wanted):
    """Vertices that touch a face of one of these sets."""
    loop_v = get(me, 'loops', 'vertex_index', 1, np.int32); size = get(me, 'polygons', 'loop_total', 1, np.int32)
    hit = np.zeros(len(me.vertices), bool); hit[loop_v[np.repeat(np.isin(sets(me), wanted), size)]] = True
    return hit


hi = evaluated(3, 'hi'); donor = evaluated(0, 'donor'); base_n = len(donor.data.vertices)
rest = get(hi.data)[:base_n]  # Subdivision keeps the first vertices, so the light mesh sits on the sculpted surface.
cage = get(donor.data)

# --- Skeleton ----------------------------------------------------------------------------------------------------
MAIN = [('pelvis', MID['pelvis'], MID['waist'], None), ('spine', MID['waist'], MID['chest'], 'pelvis'), ('neck', MID['neck'], MID['head'], 'spine'), ('head', MID['head'], MID['crown'], 'neck')]
for s, j, _ in SIDES:
    MAIN += [(f'upperArm.{s}', j['shoulder'], j['elbow'], 'spine'), (f'foreArm.{s}', j['elbow'], j['wrist'], f'upperArm.{s}'), (f'hand.{s}', j['wrist'], j['index'], f'foreArm.{s}'),
             (f'thigh.{s}', j['hip'], j['knee'], 'pelvis'), (f'shin.{s}', j['knee'], j['ankle'], f'thigh.{s}'), (f'foot.{s}', j['heel'], j['toe'], f'shin.{s}')]
BONES = [(n, a, b) for n, a, b, _ in MAIN]
for s, j, _ in SIDES:
    BONES += [(f'clavicle.{s}', j['collar'], j['shoulder']), (f'half.shoulder.{s}', j['shoulder'], j['elbow']), (f'half.elbow.{s}', j['elbow'], j['wrist']),
              (f'half.wrist.{s}', j['wrist'], j['index']), (f'twist.wrist.{s}', j['elbow'], j['wrist']), (f'half.hip.{s}', j['hip'], j['knee']), (f'half.knee.{s}', j['knee'], j['ankle'])]

# Fingers: the joints are the rings where the sculpt's own face sets meet, and the pad is on the side away from the nail.
hands = {}
for s, j, k in SIDES:
    hands[s] = []
    for f, (a, b, c, nail) in enumerate(FINGERS[s]):
        ring = lambda p, q: rest[in_sets(donor.data, [p]) & in_sets(donor.data, list(q))].mean(0)
        base = np.array(KNUCKLES[f]) * [k, 1, 1]; j1, j2 = ring(a, (b,)), ring(b, (c, nail)); end = rest[in_sets(donor.data, [c, nail])]
        d = unit(j2 - j1); reach = (end - j2) @ d; tip = j2 + d * (reach.max() - .004); near = end[reach > reach.max() - .008].mean(0); tip = tip * .3 + near * .7
        loops = np.isin(sets(donor.data), [nail]); pad = -unit(get(donor.data, 'polygons', 'normal')[loops].mean(0))
        axis = unit(tip - base); pad = unit(pad - axis * (pad @ axis))
        hands[s].append(dict(joints=[base, j1, j2, tip], pad=pad))
        for q, (p0, p1) in enumerate(zip([base, j1, j2], [j1, j2, tip])): BONES.append((f'finger.{f + 1}.{"abc"[q]}.{s}', tuple(p0), tuple(p1)))
        if s == 'L': print('finger', f + 1, *[p.round(4) for p in hands[s][-1]['joints']], 'pad', pad.round(2))
names = [b[0] for b in BONES]; ix = {n: i for i, n in enumerate(names)}

arm = bpy.data.objects.new('rig', bpy.data.armatures.new('rig')); scene.collection.objects.link(arm); active(arm); bpy.ops.object.mode_set(mode='EDIT')
for name, a, b, parent in MAIN:
    e = arm.data.edit_bones.new(name); e.head, e.tail = a, b
    if parent: e.parent = arm.data.edit_bones[parent]
bpy.ops.object.mode_set(mode='OBJECT')

# --- Weights -----------------------------------------------------------------------------------------------------
active(donor); arm.select_set(True); bpy.context.view_layer.objects.active = arm
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
W = np.zeros((base_n, len(names))); order = {donor.vertex_groups[n].index: ix[n] for n, *_ in MAIN}
for v in donor.data.vertices:
    for g in v.groups: W[v.index, order[g.group]] = g.weight
edges = get(donor.data, 'edges', 'vertices', 2, np.int32); ea, eb = edges.T; deg = np.bincount(np.r_[ea, eb], minlength=base_n)[:, None]
lost = W.sum(1) < 1e-4; near = cage[:, None, :] - np.array([(np.array(a) + np.array(b)) / 2 for _, a, b, _ in MAIN])[None]
W[lost, np.argmin((near[lost] ** 2).sum(2), 1)] = 1


def soften(W, rounds, mask=1.0):
    for _ in range(rounds):
        s = np.stack([np.bincount(ea, W[eb, k], base_n) + np.bincount(eb, W[ea, k], base_n) for k in range(W.shape[1])], 1) / deg
        W = W + .5 * mask * (s - W)
    return W


W = soften(W, 4)
# The inside of the mouth, the eye sockets and all of the skull move as one piece.
skull = ramp(rest[:, 2] - .35 * rest[:, 1], 1.484, 1.512) * (rest[:, 2] > 1.42); W *= (1 - skull)[:, None]; W[:, ix['head']] += skull
W /= W.sum(1, keepdims=True)

for s, j, k in SIDES:
    x = rest[:, 0] * k
    # Chest, back and ribs stay with the trunk when the arm goes up. Only the skin next to the shoulder and armpit follows it.
    z = rest[:, 2]; near_arm = 1 - (1 - ramp(x, .07, .165)) * ramp(z, 1.42, 1.37); ribs = np.where(x < .195, ramp(z, 1.10, 1.23), 1); u = ix[f'upperArm.{s}']
    part = W[:, u] * (1 - near_arm * ribs); W[:, ix['spine']] += part; W[:, u] -= part
    # The collar bone takes the top corner of the chest and back.
    c = ramp(x, .035, .14) * ramp(rest[:, 2], 1.20, 1.34); part = W[:, ix['spine']] * c; W[:, ix[f'clavicle.{s}']] += part; W[:, ix['spine']] -= part

    def halve(parents, child, half):
        P = W[:, [ix[p] for p in parents]]; total = P.sum(1); m = np.minimum(total, W[:, ix[child]])
        W[:, [ix[p] for p in parents]] -= P * (m / np.maximum(total, 1e-9))[:, None]; W[:, ix[child]] -= m; W[:, ix[half]] += 2 * m

    halve([f'clavicle.{s}', 'spine'], f'upperArm.{s}', f'half.shoulder.{s}'); halve([f'upperArm.{s}'], f'foreArm.{s}', f'half.elbow.{s}')
    halve([f'foreArm.{s}'], f'hand.{s}', f'half.wrist.{s}'); halve(['pelvis'], f'thigh.{s}', f'half.hip.{s}'); halve([f'thigh.{s}'], f'shin.{s}', f'half.knee.{s}')
    # The forearm turns gradually from the elbow to the wrist, as its two bones cross.
    a, b = np.array(j['elbow']), np.array(j['wrist']); t = ((rest - a) @ (b - a)) / ((b - a) @ (b - a)); part = W[:, ix[f'foreArm.{s}']] * ramp(t, .12, .95)
    W[:, ix[f'twist.wrist.{s}']] += part; W[:, ix[f'foreArm.{s}']] -= part

    # Fingers. Each vertex belongs to one finger only: its face set, or the nearest finger line for the knuckles.
    F = np.zeros((base_n, 15)); share = np.zeros(base_n); owner = np.full(base_n, -1)
    for f, group in enumerate(FINGERS[s]): owner[in_sets(donor.data, list(group))] = f
    palm = in_sets(donor.data, [9 if s == 'L' else 10]) & (owner < 0); best = np.full(base_n, 9.)
    for f, h in enumerate(hands[s]):
        p0, p1 = h['joints'][:2]; d = p1 - p0; u = ((rest - p0) @ d) / (d @ d); dist = np.linalg.norm(rest - p0 - np.clip(u, -.4, 1)[:, None] * d, axis=1)
        take = palm & (dist < best); best[take] = dist[take]; owner[take] = f
    for f, h in enumerate(hands[s]):
        mine = owner == f; J_ = h['joints']; p = rest[mine]
        bend = [unit(J_[1] - J_[0]), unit(unit(J_[1] - J_[0]) + unit(J_[2] - J_[1])), unit(unit(J_[2] - J_[1]) + unit(J_[3] - J_[2]))]
        wide = (.012 if f else .016, .0045, .004); s_ = [ramp((p - J_[q]) @ bend[q], -wide[q], wide[q]) for q in range(3)]
        F[mine, f * 3] = s_[0] * (1 - s_[1]); F[mine, f * 3 + 1] = s_[0] * s_[1] * (1 - s_[2]); F[mine, f * 3 + 2] = s_[0] * s_[1] * s_[2]
    # Blur only over the palm, where neighbouring knuckles share skin.
    F = soften(F, 5, (palm * 1.0)[:, None]); hand = W[:, ix[f'hand.{s}']].copy()
    on = (owner >= 0) & ~palm; W[on] = 0; hand[on] = 1
    cols = [ix[f'finger.{f + 1}.{q}.{s}'] for f in range(5) for q in 'abc']; W[:, cols] = F * hand[:, None]; W[:, ix[f'hand.{s}']] = hand * (1 - F.sum(1))

W = np.clip(W, 0, None); W /= W.sum(1, keepdims=True)
# The armpit folds up when the arm goes overhead, so its weights change more slowly there. The cloth is simulated on the same weights.
pit = lambda p: np.clip(2 * np.exp(-(((np.c_[np.abs(p[:, 0]), p[:, 1:]] - (.172, .020, 1.235)) / (.070, .130, .085)) ** 2).sum(1)), 0, 1)[:, None]
W = soften(W, 60, pit(rest)); W /= W.sum(1, keepdims=True)
donor.data.calc_loop_triangles(); tris = get(donor.data, 'loop_triangles', 'vertices', 3, np.int32)
np.savez(os.path.join(WORK, '..', 'rig.npz'), names=np.array(names), rest=rest.astype(np.float32), tris=tris, W=W.astype(np.float32))
print('RIG', len(names), W.shape, 'most bones on a vertex', int((W > .002).sum(1).max()), 'over 4:', int(((W > .01).sum(1) > 4).sum()))
if 'rig' in ARGS: sys.exit()

# --- The visible skin: the first smooth level, pulled onto the finest one ---------------------------------------------
body = evaluated(1, 'skin', W); me = body.data; n = len(me.vertices)
WB = np.zeros((n, len(names)))
for v in me.vertices:
    for g in v.groups: WB[v.index, g.group] = g.weight
# A last smoothing between the new points of the finer mesh.
c0 = get(me); e0 = get(me, 'edges', 'vertices', 2, np.int32); a0, b0 = np.r_[e0[:, 0], e0[:, 1]], np.r_[e0[:, 1], e0[:, 0]]; d0 = np.bincount(a0, minlength=n)[:, None]
fold = pit(c0); cols = np.where(WB[fold[:, 0] > .05].max(0) > 0)[0]
for _ in range(16): WB[:, cols] += .6 * fold * (np.stack([np.bincount(a0, WB[b0, k], n) for k in cols], 1) / d0 - WB[:, cols])
print('subdivided weights', WB.shape, 'unweighted', int((WB.sum(1) < .5).sum()))
hi_co = get(hi.data); hi_n = get(hi.data, attr='normal'); shade(hi)
hi.data.calc_loop_triangles(); tree = BVHTree.FromPolygons(hi_co.tolist(), get(hi.data, 'loop_triangles', 'vertices', 3, np.int32).tolist())
co = get(me); moved = np.array([tree.find_nearest(Vector(p))[0] for p in co]); print('moved mm', (np.linalg.norm(moved - co, axis=1).max() * 1e3).round(2)); co = moved; put(me, co)
nor = get(me, attr='normal')
x, y, z = co.T; ax = np.abs(x); fwd = -y

eyes = []
for s in 'LR':
    e = bpy.data.objects[f'GEO-body_male_realistic.eye.{s}'].copy(); e.data = e.data.copy(); scene.collection.objects.link(e)
    w = e.matrix_world.copy(); w.translation -= src.matrix_world.translation; e.parent = None; e.data.transform(w); e.matrix_world.identity()
    e.data.materials.clear(); e.modifiers.clear(); shade(e); eyes.append(e)
EYE = [(get(e.data).max(0) + get(e.data).min(0)) / 2 for e in eyes]; EYE_R = float(np.ptp(get(eyes[0].data)[:, 0]) / 2); print('eyes', EYE, EYE_R)


def inside(px, py, line):
    """Signed distance to a closed outline, positive inside."""
    P = np.array(line); Q = np.roll(P, -1, 0); best = np.full(len(px), 9.); odd = np.zeros(len(px), bool)
    for (x0, y0), (x1, y1) in zip(P, Q):
        t = np.clip(((px - x0) * (x1 - x0) + (py - y0) * (y1 - y0)) / ((x1 - x0) ** 2 + (y1 - y0) ** 2), 0, 1)
        best = np.minimum(best, np.hypot(px - x0 - t * (x1 - x0), py - y0 - t * (y1 - y0)))
        if y0 != y1: odd ^= ((y0 > py) != (y1 > py)) & (px < x0 + (py - y0) / (y1 - y0) * (x1 - x0))
    return np.where(odd, best, -best)


# Hair and beard outlines, drawn from the side: (forward, up).
HAIR = [(.30, 1.646), (.108, 1.645), (.086, 1.632), (.076, 1.604), (.066, 1.592), (.062, 1.556), (.050, 1.552), (.044, 1.586), (.026, 1.590), (.016, 1.560), (.008, 1.528), (-.008, 1.507), (-.030, 1.498), (-.20, 1.494), (-.20, 1.80), (.30, 1.80)]
BEARD = [(.062, 1.560), (.071, 1.528), (.092, 1.513), (.100, 1.5285), (.30, 1.5285), (.30, 1.40), (.100, 1.447), (.082, 1.452), (.058, 1.482), (.048, 1.51), (.050, 1.556)]
ears = in_sets(me, [4, 5]); print('ear', fwd[ears].min().round(3), fwd[ears].max().round(3), z[ears].min().round(3), z[ears].max().round(3)); head = z > 1.42
hair = np.where(head, inside(fwd - .10 * np.clip(ax - .045, 0, 1) * (z > 1.60), z + .009 * np.clip(ax / .055, 0, 1) ** 2 * (fwd > .07) * (z > 1.60), HAIR), -.03); hair[ears] = np.minimum(hair[ears], -.004)
beard = np.where(head, inside(fwd, z, BEARD), -.03)
# Seen from the front: a moustache, then a line that dips past the mouth and climbs to the ear.
cheek = np.interp(ax, [0, .012, .024, .033, .040, .052, .062, .070], [1.5262, 1.5262, 1.5240, 1.5150, 1.5050, 1.5080, 1.5210, 1.5460])
beard = np.minimum(beard, (cheek - z) * .85); beard[ears] = np.minimum(beard[ears], -.004)

palm_side = np.zeros(n); nail = np.zeros(n); knuckle = np.zeros(n)
for s, j, k in SIDES:
    J_ = [h['joints'] for h in hands[s]]; across = unit(J_[1][0] - J_[4][0]); along = unit((J_[1][0] + J_[2][0] + J_[3][0] + J_[4][0]) / 4 - np.array(j['wrist']))
    p = unit(np.cross(across, along)) * k; hands[s] = dict(fingers=hands[s], palm=p if p[0] * k < 0 else -p, along=along); p = hands[s]['palm']
    hand = in_sets(me, [9 if s == 'L' else 10, *sum(FINGERS[s], ())]); reach = (co - np.array(j['wrist'])) @ along
    palm_side += hand * ramp(nor @ p, -.05, .45) * ramp(reach, -.012, .012)
    for f, h in enumerate(hands[s]['fingers']):
        back = ramp(-(nor @ (h['pad'] if f == 0 else p)), .2, .8)
        for q, size in ((0, .011), (1, .0075), (2, .006)):
            if f or q: knuckle = np.maximum(knuckle, back * np.exp(-((np.linalg.norm(co - h['joints'][q] + h['pad'] * .007, axis=1) / size) ** 2)) * (.75 if q == 0 else 1))
    nail = np.maximum(nail, in_sets(me, [g[3] for g in FINGERS[s]]) * 1.0)
    print(s, 'palm', p.round(3), 'along', along.round(3))
around = lambda p, r: np.exp(-(((co - np.array(p)) ** 2).sum(1) / r ** 2))
dark = np.maximum(knuckle, .8 * np.maximum(around((.300, .034, 1.085), .032), around((-.300, .034, 1.085), .032)))
dark = np.maximum(dark, .6 * np.maximum(around((.139, -.052, .455), .042), around((-.139, -.052, .455), .042)))
red = np.maximum.reduce([ears * .9, around((0, -.160, 1.540), .014), .7 * around((.017, -.140, 1.536), .010), .7 * around((-.017, -.140, 1.536), .010), .35 * around((.047, -.105, 1.540), .022), .35 * around((-.047, -.105, 1.540), .022)])
lid = np.zeros(n)
for c in EYE: d = np.linalg.norm(co - c, axis=1); lid = np.maximum(lid, ramp(d, EYE_R + .0030, EYE_R + .0010) * (y < c[1]))
fore = np.zeros(n)
for s, j, k in SIDES:
    a, b = np.array(j['elbow']), np.array(j['wrist']); t = ((co - a) @ (b - a)) / ((b - a) @ (b - a)); fore += ramp(t, -.1, .2) * ramp(t, 1.15, .95) * (x * k > .22)
sweat = np.maximum.reduce([ramp(z, 1.585, 1.605) * ramp(fwd, .06, .10), around((0, -.150, 1.553), .020), .7 * around((.05, -.10, 1.548), .024), .7 * around((-.05, -.10, 1.548), .024),
                           around((.165, -.01, 1.36), .07), around((-.165, -.01, 1.36), .07), .8 * fore, .3 * ramp(z, 1.44, 1.40) * ramp(z, 1.30, 1.36)])
MASK = np.stack([np.clip(hair / .06 + .5, 0, 1), np.clip(beard / .06 + .5, 0, 1), palm_side, nail], 1)
TONE = np.stack([dark, red, np.clip(sweat, 0, 1), lid], 1)

# Skin that is surely under the jersey, the shorts or a shoe is removed, so it cannot poke through.
fs = sets(me); c = get(me, 'polygons', 'center'); cx, cz = np.abs(c[:, 0]), c[:, 2]
core = np.isin(fs, [1, 18, 19, 20, 21, 23, 24]); size = get(me, 'polygons', 'loop_total', 1, np.int32)
gone = (core & (cx < .25) & (cz > .72) & ((cz < np.where(cx > .12, 1.06, 1.02)) | ((cx < .05) & (cz < 1.16)))) | (np.isin(fs, FEET) & (cz < .075)) | np.isin(fs, [2, 3])
hid = np.where(gone)[0]
keep_id = me.attributes.new('old', 'INT', 'POINT'); keep_id.data.foreach_set('value', np.arange(n, dtype=np.int32))
bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table(); bmesh.ops.delete(bm, geom=[bm.faces[i] for i in hid], context='FACES'); bm.to_mesh(me); bm.free(); shade(body)
old = np.zeros(len(me.vertices), np.int32); me.attributes['old'].data.foreach_get('value', old); fs = sets(me)
print('skin', len(old), 'of', n)

# --- UVs: head and hands get more of the picture than the legs ----------------------------------------------------------
active(body); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale(); bpy.ops.object.mode_set(mode='OBJECT')
loop_v = get(me, 'loops', 'vertex_index', 1, np.int32); uv = np.zeros(len(loop_v) * 2); me.uv_layers[0].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
corner = np.unique(np.c_[loop_v, np.round(uv * 1e5).astype(np.int64)], axis=0, return_inverse=True)[1].ravel(); par = np.arange(corner.max() + 1)


def root(i):
    while par[i] != i: par[i] = par[par[i]]; i = par[i]
    return i


start = get(me, 'polygons', 'loop_start', 1, np.int32); size = get(me, 'polygons', 'loop_total', 1, np.int32)
for a, k in zip(start, size):
    for i in range(1, k): par[root(corner[a + i])] = root(corner[a])
island = np.array([root(i) for i in range(len(par))])[corner]; poly = np.repeat(np.arange(len(size)), size); pz = get(me, 'polygons', 'center')[poly]
for i in np.unique(island):
    w = island == i; m_ = pz[w].mean(0); grow = 2.0 if m_[2] > 1.44 else 1.7 if abs(m_[0]) > .34 and m_[2] < .90 else 1
    uv[w] = (uv[w] - uv[w].mean(0)) * grow
me.uv_layers[0].data.foreach_set('uv', uv.ravel()); print('islands', len(np.unique(island)))
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.pack_islands(margin=.004); bpy.ops.object.mode_set(mode='OBJECT')

# --- Bakes ------------------------------------------------------------------------------------------------------------
scene.render.engine = 'CYCLES'
try:
    p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'METAL'; p.get_devices()
    for d in p.devices: d.use = True
    scene.cycles.device = 'GPU'
except Exception as e: print('GPU off', e)
mat = bpy.data.materials.new('skin'); mat.use_nodes = True; me.materials.append(mat); tex = mat.node_tree.nodes.new('ShaderNodeTexImage'); mat.node_tree.nodes.active = tex
donor.hide_render = arm.hide_render = True
for e in eyes: e.hide_render = True


def bake(kind, name, size, samples, quality, **kw):
    im = bpy.data.images.new(name, size, size, alpha=False); im.colorspace_settings.name = 'Non-Color'; tex.image = im; scene.cycles.samples = samples
    bpy.ops.object.select_all(action='DESELECT'); hi.select_set(True); body.select_set(True); bpy.context.view_layer.objects.active = body
    bpy.ops.object.bake(type=kind, use_selected_to_active=True, cage_extrusion=.0015, max_ray_distance=.004, margin=16, **kw)
    path = os.path.join(WORK, name + '.jpg'); s = scene.render.image_settings; s.file_format = 'JPEG'; s.quality = quality; s.color_mode = 'BW' if kind == 'AO' else 'RGB'
    scene.view_settings.view_transform = 'Raw'; im.save_render(path, scene=scene); print('baked', name, os.path.getsize(path)); return open(path, 'rb').read()


scene.world = bpy.data.worlds.new('w'); scene.world.light_settings.distance = .045
normal = bake('NORMAL', 'body_normal', 2048, 16, 90); shade_ = bake('AO', 'body_ao', 1024, 128, 88)

# --- One small file: whole numbers instead of floats wherever the eye cannot tell --------------------------------------------
yup = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1)  # three.js: y up, z toward the camera
blob, views, access, meshes, nodes = bytearray(), [], [], [], []


def view(data, stride=None, target=None):
    while len(blob) % 4: blob.append(0)
    views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(data), **({'byteStride': stride} if stride else {}), **({'target': target} if target else {})}); blob.extend(data); return len(views) - 1


def accessor(a, kind, norm=False, pad=0):
    ctype = {'f4': 5126, 'i2': 5122, 'u2': 5123, 'u1': 5121, 'u4': 5125}[a.dtype.str[1:]]; full = np.c_[a, np.zeros((len(a), pad), a.dtype)] if pad else a
    v = view(full.tobytes(), full.dtype.itemsize * full.shape[1] if kind != 'SCALAR' else None, 34963 if kind == 'SCALAR' else 34962)
    access.append({'bufferView': v, 'componentType': ctype, 'count': len(a), 'type': kind, **({'normalized': True} if norm else {}), **({'min': a.min(0).tolist(), 'max': a.max(0).tolist()} if ctype == 5126 else {})}); return len(access) - 1


def mesh(name, co, nor, tri, W=None, uv=None, extra=None):
    p = {'POSITION': accessor(yup(co).astype('<f4'), 'VEC3'), 'NORMAL': accessor(np.round(yup(nor) * 32767).astype('<i2'), 'VEC3', True, 1)}
    if uv is not None: p['TEXCOORD_0'] = accessor(np.round(np.clip(np.c_[uv[:, 0], 1 - uv[:, 1]], 0, 1) * 65535).astype('<u2'), 'VEC2', True)
    if W is not None:
        keep = np.argsort(-W, 1)[:, :4]; top = np.take_along_axis(W, keep, 1); top /= top.sum(1, keepdims=True); q = np.round(top * 255).astype(int); q[:, 0] += 255 - q.sum(1)
        p['JOINTS_0'] = accessor(np.where(q > 0, keep, 0).astype('u1'), 'VEC4'); p['WEIGHTS_0'] = accessor(q.astype('u1'), 'VEC4', True)
    for k, a in (extra or {}).items(): p[k] = accessor(np.round(a * 255).astype('u1'), 'VEC4', True)
    i = accessor(tri.reshape(-1, 1).astype('<u2' if len(co) < 65536 else '<u4'), 'SCALAR')
    meshes.append({'name': name, 'primitives': [{'attributes': p, 'indices': i, **({'material': 0} if uv is not None else {})}]}); nodes.append({'name': name, 'mesh': len(meshes) - 1}); print(name, len(co), 'vertices', len(tri), 'triangles')


me.calc_loop_triangles(); lt = get(me, 'loop_triangles', 'loops', 3, np.int32); uv = np.zeros(len(loop_v) * 2); me.uv_layers[0].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
key, first, back = np.unique(np.c_[loop_v, np.round(uv * 65535).astype(np.int64)], axis=0, return_index=True, return_inverse=True); back = back.ravel(); v = old[loop_v[first]]
mesh('skin', co[v], nor[v], back[lt], WB[v], uv[first], {'_MASK': MASK[v], '_TONE': TONE[v]})
ec, en, et = [], [], []
for e in eyes: e.data.calc_loop_triangles(); et.append(get(e.data, 'loop_triangles', 'vertices', 3, np.int32) + sum(map(len, ec))); ec.append(get(e.data)); en.append(get(e.data, attr='normal'))
mesh('eye', np.concatenate(ec), np.concatenate(en), np.concatenate(et))
vt = loop_v[lt]; vt = vt[(hair[old[vt]] > -.002).any(1)]; used, idx = np.unique(vt, return_inverse=True); v = old[used]
mesh('hair', co[v], nor[v], idx.reshape(-1, 3), WB[v], None, {'_MASK': MASK[v]})
images = [{'bufferView': view(b), 'mimeType': 'image/jpeg'} for b in (normal, shade_)]
while len(blob) % 4: blob.append(0)
doc = {'asset': {'version': '2.0', 'generator': 'body.py'}, 'extensionsUsed': ['KHR_mesh_quantization'], 'extensionsRequired': ['KHR_mesh_quantization'], 'scene': 0, 'scenes': [{'nodes': list(range(len(nodes)))}],
       'nodes': nodes, 'meshes': meshes, 'accessors': access, 'bufferViews': views, 'buffers': [{'byteLength': len(blob)}], 'images': images, 'samplers': [{'magFilter': 9729, 'minFilter': 9987}],
       'textures': [{'source': 0, 'sampler': 0}, {'source': 1, 'sampler': 0}], 'materials': [{'name': 'skin', 'normalTexture': {'index': 0}, 'pbrMetallicRoughness': {'baseColorTexture': {'index': 1}}}]}
text = json.dumps(doc, separators=(',', ':')).encode(); text += b' ' * (-len(text) % 4)
with open(os.path.join(OUT, 'body.glb'), 'wb') as f:
    f.write(struct.pack('<4sIIII', b'glTF', 2, 28 + len(text) + len(blob), len(text), 0x4E4F534A)); f.write(text); f.write(struct.pack('<II', len(blob), 0x004E4942)); f.write(blob)
g = lambda v: [round(float(v[0]), 5), round(float(v[2]), 5), round(float(-v[1]), 5)]
json.dump({'bones': [{'name': n_, 'from': g(a), 'to': g(b)} for n_, a, b in BONES],
           'hands': {s: {'along': g(h['along']), 'palm': g(h['palm']), 'pads': [g(f['pad']) for f in h['fingers']]} for s, h in hands.items()},
           'eyes': {'at': [g(c) for c in EYE], 'radius': round(EYE_R, 5)}}, open(os.path.join(OUT, 'body.json'), 'w'), indent=1)
print('DONE', os.path.getsize(os.path.join(OUT, 'body.glb')))
