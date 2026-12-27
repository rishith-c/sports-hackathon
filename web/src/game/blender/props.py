"""Builds the ball and the basket at regulation size. blender -b --factory-startup -P props.py -- <work folder> <assets folder>

Ball: size 7, 29.5 in around. Hoop: 72 x 42 in glass, 18 in rim whose inner edge is 6 in from the glass, 24 x 18 in target, 18 in net with 12 loops.
The basket stands on a padded base behind the baseline, with a boom arm and a shot clock, as in an arena.
Blender space: z is up. The rim's centre is the origin and the backboard is toward -y, which three.js reads as +z.
"""
import bpy, math, os, sys
import numpy as np
from mathutils import Vector

WORK, OUT = sys.argv[sys.argv.index('--') + 1:][:2]
IN = .0254
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene; scene.render.engine = 'CYCLES'; scene.cycles.samples = 16
rng = np.random.default_rng(3)


def material(name, color, rough, metal=0., alpha=1.):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal; b.inputs['Alpha'].default_value = alpha
    return m


def add(name, m, bevel=0.):
    o = bpy.context.object; o.name = o.data.name = name; o.data.materials.append(m)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if bevel: b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = 3
    bpy.ops.object.shade_smooth_by_angle(angle=.7) if bevel or 'tube' in name or 'rim' in name else None
    return o


def box(name, m, at, size, bevel=.002):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at); bpy.context.object.scale = size; return add(name, m, bevel)


def tube(name, m, pts, r, sides=10, closed=False):
    c = bpy.data.curves.new(name, 'CURVE'); c.dimensions = '3D'; c.bevel_depth = r; c.bevel_resolution = max(0, sides // 4 - 1); c.use_fill_caps = not closed
    s = c.splines.new('POLY'); s.points.add(len(pts) - 1); s.use_cyclic_u = closed
    for p, q in zip(s.points, pts): p.co = (*q, 1)
    o = bpy.data.objects.new(name, c); scene.collection.objects.link(o); bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.convert(target='MESH'); o = bpy.context.object; o.data.materials.append(m); bpy.ops.object.shade_smooth(); return o


# --- Ball: leather pebbles and sunken black seams, baked to a colour and a bump picture ------------------------------
R = 29.5 * IN / (2 * math.pi); W, H = 2048, 1024
bpy.ops.mesh.primitive_uv_sphere_add(segments=96, ring_count=64, radius=R); ball = bpy.context.object; ball.name = ball.data.name = 'ball'; bpy.ops.object.shade_smooth()
me = ball.data; uv = np.zeros(len(me.loops) * 2); me.uv_layers.active.data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
v = np.zeros(len(me.vertices) * 3); me.vertices.foreach_get('co', v); lv = np.zeros(len(me.loops), np.int32); me.loops.foreach_get('vertex_index', lv); p = v.reshape(-1, 3)[lv] / R
side = np.abs(p[:, 2]) < .9; turn = np.angle(np.exp(1j * (np.arctan2(p[side, 1], p[side, 0]) - uv[side, 0] * 2 * np.pi)).mean())  # where the picture's left edge sits on the ball
lon, lat = np.meshgrid((np.arange(W) + .5) / W * 2 * np.pi + turn, ((np.arange(H) + .5) / H - .5) * np.pi)
P = np.stack([np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat)], -1)
polar = np.arccos(np.clip(np.abs(P[..., 0]), 0, 1)); round_ = np.arctan2(P[..., 2], P[..., 1])
seam = np.minimum(np.minimum(np.abs(P[..., 0]), np.abs(P[..., 2])), np.abs(polar - np.radians(47 + 9 * np.cos(2 * round_)))) * R  # metres from the nearest seam
im = bpy.data.images.new('seam', W, H, float_buffer=True); im.colorspace_settings.name = 'Non-Color'
t = np.clip((seam - .0022) / .0016, 0, 1); t = t * t * (3 - 2 * t); im.pixels.foreach_set(np.repeat(t.astype(np.float32).ravel(), 4)); im.update()

m = material('ball', (.55, .17, .045), .58); ball.data.materials.append(m); nt = m.node_tree; N, link = nt.nodes, nt.links.new; bsdf = N['Principled BSDF']
tex = N.new('ShaderNodeTexImage'); tex.image = im
co = N.new('ShaderNodeTexCoord'); peb = N.new('ShaderNodeTexVoronoi'); peb.feature = 'SMOOTH_F1'; peb.inputs['Scale'].default_value = 430; peb.inputs['Smoothness'].default_value = .35; link(co.outputs['Object'], peb.inputs['Vector'])
blot = N.new('ShaderNodeTexNoise'); blot.inputs['Scale'].default_value = 26; blot.inputs['Detail'].default_value = 5; link(co.outputs['Object'], blot.inputs['Vector'])
ramp = N.new('ShaderNodeValToRGB'); ramp.color_ramp.elements[0].color = (.40, .105, .024, 1); ramp.color_ramp.elements[0].position = .3; ramp.color_ramp.elements[1].color = (.62, .205, .055, 1); ramp.color_ramp.elements[1].position = .7; link(blot.outputs['Fac'], ramp.inputs['Fac'])
dim = N.new('ShaderNodeMapRange'); dim.inputs['From Max'].default_value = .75; dim.inputs['To Min'].default_value = 1.08; dim.inputs['To Max'].default_value = .62; link(peb.outputs['Distance'], dim.inputs['Value'])
mul = N.new('ShaderNodeVectorMath'); mul.operation = 'SCALE'; link(ramp.outputs['Color'], mul.inputs[0]); link(dim.outputs[0], mul.inputs['Scale'])
mix = N.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.inputs[6].default_value = (.008, .007, .007, 1); link(tex.outputs['Color'], mix.inputs['Factor']); link(mul.outputs[0], mix.inputs[7]); link(mix.outputs[2], bsdf.inputs['Base Color'])
h = N.new('ShaderNodeMath'); h.operation = 'MULTIPLY_ADD'; inv = N.new('ShaderNodeMath'); inv.operation = 'SUBTRACT'; inv.inputs[0].default_value = 1; link(peb.outputs['Distance'], inv.inputs[1])
flat = N.new('ShaderNodeMath'); flat.operation = 'MULTIPLY'; link(inv.outputs[0], flat.inputs[0]); link(tex.outputs['Color'], flat.inputs[1]); link(flat.outputs[0], h.inputs[0]); h.inputs[1].default_value = .0006
deep = N.new('ShaderNodeMath'); deep.operation = 'MULTIPLY'; deep.inputs[1].default_value = .0016; link(tex.outputs['Color'], deep.inputs[0]); link(deep.outputs[0], h.inputs[2])
bump = N.new('ShaderNodeBump'); bump.inputs['Distance'].default_value = 1; bump.inputs['Strength'].default_value = 1; link(h.outputs[0], bump.inputs['Height']); link(bump.outputs[0], bsdf.inputs['Normal'])
out = {}
for kind, args in (('DIFFUSE', dict(pass_filter={'COLOR'})), ('NORMAL', {})):
    out[kind] = bpy.data.images.new('ball_' + kind.lower(), W, H); out[kind].colorspace_settings.name = 'sRGB' if kind == 'DIFFUSE' else 'Non-Color'
    n = N.new('ShaderNodeTexImage'); n.image = out[kind]; N.active = n; bpy.ops.object.bake(type=kind, margin=8, **args); n.label = kind; out[kind].pack()
baked = {n.label: n for n in N if n.label in out}
link(baked['DIFFUSE'].outputs[0], bsdf.inputs['Base Color']); nm = N.new('ShaderNodeNormalMap'); link(baked['NORMAL'].outputs[0], nm.inputs['Color']); link(nm.outputs[0], bsdf.inputs['Normal'])

# --- Hoop ---------------------------------------------------------------------------------------------------------------
steel, orange = material('steel', (.10, .105, .115), .42, .8), material('rim', (.78, .13, .015), .34, .25)
glass, white, pad, cord = material('glass', (.80, .88, .90), .03, 0, .13), material('paint', (.86, .86, .84), .5), material('pad', (.012, .013, .016), .72), material('net', (.82, .81, .77), .88)
rod = 5 / 16 * IN; ring = 9 * IN + rod; face = -(9 + 6) * IN; bw, bh = 72 * IN, 42 * IN; low = -6 * IN; mid = low + bh / 2 # the target's bottom edge is level with the rim, 6 in above the glass's edge
bpy.ops.mesh.primitive_torus_add(major_radius=ring, minor_radius=rod, major_segments=96, minor_segments=16); add('rim ring', orange)
for i in range(12):  # hooks that hold the net
    a = (i + .5) / 12 * 2 * math.pi; c, s = math.cos(a), math.sin(a)
    tube('hook', orange, [(ring * c + .011 * math.sin(k) * -s, ring * s + .011 * math.sin(k) * c, -.012 - .009 * math.cos(k)) for k in np.linspace(0, 2 * math.pi, 14, endpoint=False)], .0022, 8, True)
box('mount', orange, (0, face + .012, -.045), (.20, .024, .19), .004); box('spring box', orange, (0, face + .075, -.035), (.13, .11, .062), .008)
for s in (-1, 1):  # the two braces under the rim
    tube('brace tube', orange, [(s * .085, face + .02, -.115), (s * .10, face + .10, -.085), (s * .155, -ring * .84 + .02, -.018), (s * ring * math.sin(.9), -ring * math.cos(.9), -.006)], .0065, 12)
    for z in (.02, -.11): tube('bolt tube', steel, [(s * .075, face + .022, z), (s * .075, face + .032, z)], .009, 12)
box('glass', glass, (0, face - .0095, mid), (bw - .03, .019, bh - .03), .001)
for s in (-1, 1):
    box('frame side', steel, (s * (bw / 2 - .012), face - .014, mid), (.028, .042, bh)); box('frame end', steel, (0, face - .014, mid + s * (bh / 2 - .012)), (bw, .042, .028))
    box('line side', white, (s * (bw / 2 - .026 - IN), face + .0008, mid), (2 * IN, .0016, bh - .052), 0); box('line end', white, (0, face + .0008, mid + s * (bh / 2 - .026 - IN)), (bw - .052, .0016, 2 * IN), 0)
    box('target side', white, (s * 11 * IN, face + .0008, 9 * IN), (2 * IN, .0016, 18 * IN), 0); box('target end', white, (0, face + .0008, 9 * IN + s * 8 * IN), (24 * IN, .0016, 2 * IN), 0)
    box('pad side', pad, (s * bw / 2, face - .014, low + .19), (.05, .075, .38), .012)
box('pad', pad, (0, face - .014, low - .004), (bw + .05, .075, .05), .014)


def beam(name, m, a, b, w, h, bevel=.012):
    """A straight box from a to b."""
    a, b = Vector(a), Vector(b); d = b - a
    bpy.ops.mesh.primitive_cube_add(size=1, location=(a + b) / 2); o = bpy.context.object; o.scale = (w, d.length, h); o.rotation_euler = d.to_track_quat('Y', 'Z').to_euler(); return add(name, m, bevel)


# The stand: a padded base 2 m behind the baseline, one thick boom with two rods above it, and a frame that carries the glass.
cover = material('cover', (.010, .034, .16), .46); ground = -3.05; back = face - .46
box('base', cover, (0, -4.02, ground + .56), (1.18, 1.75, 1.00), .07); box('base foot', steel, (0, -4.02, ground + .035), (1.26, 1.9, .07), .01)
box('base top', steel, (0, -4.25, ground + 1.12), (.62, .95, .14), .02); box('motor', steel, (0, -4.52, ground + 1.32), (.40, .34, .30), .03)
beam('boom', steel, (0, -3.86, ground + 1.05), (0, back, -.02), .17, .23, .02); beam('boom pad', cover, (0, -3.52, ground + 1.30), (0, back - .62, -.42), .24, .10, .035)
for s in (-1, 1):
    tube('rod tube', steel, [(s * .13, -4.45, ground + 1.36), (s * .13, back, .66)], .030, 16); box('fork', steel, (s * .13, -4.45, ground + 1.27), (.035, .16, .26), .008)
    beam('arm', steel, (s * .05, back, .74), (s * .60, face - .06, .80), .05, .07, .008); beam('arm', steel, (s * .05, back, -.12), (s * .60, face - .06, -.04), .05, .07, .008)
    tube('back tube', steel, [(s * .60, face - .055, low + .05), (s * .60, face - .055, low + bh - .05)], .022, 16)
beam('mast', steel, (0, back, -.24), (0, back, .90), .15, .11, .015); beam('mount arm', steel, (0, back, -.02), (0, face - .03, -.02), .13, .15, .01)
tube('cross tube', steel, [(-.60, face - .055, .80), (.60, face - .055, .80)], .022, 16); tube('cross tube', steel, [(-.60, face - .055, -.04), (.60, face - .055, -.04)], .022, 16)
top_ = low + bh  # shot clock above the glass
for s in (-1, 1): tube('post tube', steel, [(s * .26, back + .02, .84), (s * .26, face - .20, top_ + .14)], .016, 12)
box('clock', pad, (0, face - .20, top_ + .36), (.86, .14, .50), .02)

# Net: 24 cords that zigzag down and are knotted where they meet, narrowing from the rim to a slightly open end.
rows, deep_ = 7, 18 * IN; radius = lambda k: (ring - .004) * (1 - .47 * math.sin(min(1, k / rows * 1.15) * math.pi / 2)) + .012 * max(0, k - rows + 1)
fall = lambda k: -.02 - deep_ * (k / rows) ** .92
for i in range(12):
    for s in (-1, 1):
        pts = []
        for k in np.linspace(0, rows, rows * 5 + 1):
            z = k % 2; w = z if z < 1 else 2 - z; a = (i + .5 + s * .5 * w) / 12 * 2 * math.pi; r = radius(k) + .0016 * s * math.cos(k * math.pi); pts.append((r * math.cos(a), r * math.sin(a), fall(k)))
        tube('cord', cord, pts, .0024, 6)
for k in range(1, rows):
    for i in range(12):
        a = (i + .5 + (.5 if k % 2 else 0)) / 12 * 2 * math.pi; bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=6, radius=.0048, location=(radius(k) * math.cos(a), radius(k) * math.sin(a), fall(k))); add('cord knot', cord); bpy.ops.object.shade_smooth()

# One object per material, so the page draws the whole hoop in a few calls.
groups = {}
for o in [o for o in scene.objects if o.type == 'MESH' and o.name != 'ball']: groups.setdefault(o.data.materials[0].name, []).append(o)
for name, objs in groups.items():
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True); bpy.context.view_layer.objects.active = o
        for mod in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=mod.name)
    if len(objs) > 1: bpy.ops.object.join()
    o = bpy.context.object; o.name = o.data.name = name; bpy.ops.object.transform_apply(location=True, rotation=True, scale=True); print(name, len(o.data.vertices))
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'basket.glb'), use_selection=True, export_format='GLB', export_yup=True, export_image_format='JPEG', export_image_quality=86, export_animations=False)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(WORK, 'props.blend'))
print('PROPS DONE', os.path.getsize(os.path.join(OUT, 'basket.glb')))
