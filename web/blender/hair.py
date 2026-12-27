"""Grows hair: thousands of thin ribbons with strands painted on them, that start at the scalp and follow a haircut."""
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

import paint

unit = lambda v: v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-9)


def strands(size=1024, tiles=8, seed=5, curl=0.0):
    """The picture on the ribbons: `tiles` bundles of single hairs beside each other. Grey is brightness, the last channel says where hair is."""
    rng = np.random.default_rng(seed)
    out = np.zeros((size, size, 2), np.float32)
    wide = size // tiles
    v = np.linspace(0, 1, size)[:, None]
    for t in range(tiles):
        x = np.arange(wide)[None]
        for _ in range(26 if t % 2 else 34):
            mid = rng.uniform(0.14, 0.86) * wide
            sway = (rng.normal(0, 0.05) * v + 0.028 * np.sin(v * rng.uniform(3, 7) + rng.uniform(0, 6)) + curl * np.sin(v * rng.uniform(34, 44) + rng.uniform(0, 6))) * wide
            end = rng.uniform(0.70, 1.0)
            thick = rng.uniform(0.9, 1.9) * np.clip((end - v) / 0.35, 0, 1) ** 0.6 * np.clip(v / 0.02 + 0.6, 0, 1)
            pull = 1 - 0.55 * v ** 1.5 * (t % 4 == 0)
            line = np.clip(thick + 0.5 - np.abs(x + 0.5 - wide / 2 - (mid - wide / 2 + sway) * pull), 0, 1)
            shade = rng.uniform(0.62, 1.25)
            at = slice(t * wide, (t + 1) * wide)
            out[:, at, 0] = out[:, at, 0] * (1 - line) + shade * line
            out[:, at, 1] = np.maximum(out[:, at, 1], line)
    # Bleed the brightness into the gaps, so edges do not turn dark when the picture is shrunk.
    grey = paint.spread(out[..., :1], out[..., 1] > 0.3, 10)[..., 0]
    grey[grey == 0] = 0.9
    return np.stack([grey, out[..., 1]], -1)


class Head:
    """The scalp as a surface: where hair starts, and how far a point is from the skin."""

    def __init__(self, body):
        mesh, groups = body.data, {g.name: g.index for g in body.vertex_groups}
        has = lambda v, n: any(g.group == groups[n] and g.weight > 0 for g in v.groups)
        self.v = np.array([v.co for v in mesh.vertices])
        skin = np.array([has(v, 'body') for v in mesh.vertices])
        scalp = np.array([has(v, 'scalp') for v in mesh.vertices])
        faces = [tuple(f.vertices) for f in mesh.polygons if all(skin[i] for i in f.vertices) and self.v[list(f.vertices)][:, 2].min() > self.v[scalp][:, 2].min() - 0.25]
        self.tree = BVHTree.FromPolygons([Vector(c) for c in self.v], faces)
        tri = np.array([(f[0], f[k], f[k + 1]) for f in faces if all(scalp[i] for i in f) for k in range(1, len(f) - 1)])
        self.tri, self.points = tri, self.v[scalp]
        lo, hi = self.points.min(0), self.points.max(0)
        self.top, self.front, self.back, self.wide = hi[2], lo[1], hi[1], hi[0]
        self.mid = np.array([0, (lo[1] + hi[1]) / 2, hi[2] - 0.095])
        # The border of the hair, to thin it out there.
        edges = {}
        for f in faces:
            if all(scalp[i] for i in f):
                for a, b in zip(f, f[1:] + f[:1]):
                    edges[min(a, b), max(a, b)] = edges.get((min(a, b), max(a, b)), 0) + 1
        self.rim = np.array([(self.v[a] + self.v[b]) / 2 for (a, b), n in edges.items() if n == 1])

    def roots(self, count, rng):
        a, b, c = (self.v[self.tri[:, k]] for k in range(3))
        area = np.linalg.norm(np.cross(b - a, c - a), axis=1)
        pick = rng.choice(len(area), count, p=area / area.sum())
        r, s = np.sqrt(rng.random(count))[:, None], rng.random(count)[:, None]
        return a[pick] * (1 - r) + b[pick] * r * (1 - s) + c[pick] * r * s

    def near(self, p):
        """Closest skin and the way it faces, for every point."""
        got = [self.tree.find_nearest(Vector(q)) for q in p]
        return np.array([g[0] for g in got]), np.array([g[1] for g in got])

    def border(self, p):
        return np.min(np.linalg.norm(p[:, None] - self.rim[None], axis=2), 1)


def grow(head, roots, length, steps, way, rng, lift, stay, fall=0.0, curl=0.0, stiff=0.5, rough=0.10, most=None):
    """Lets hairs grow from their roots. `way(p, n, t)` is where the haircut wants a hair to go. `lift` is how far it stands off the skin, `stay` keeps it there."""
    p, at = roots.copy(), [roots.copy()]
    _, n = head.near(p)
    d = unit(way(p, n, 0.0) + n * lift)
    wild = rng.normal(0, rough, p.shape)
    phase = rng.uniform(0, 6.28, (len(p), 1))
    step = (length / steps)[:, None]
    for i in range(steps):
        t = (i + 1) / steps
        want = unit(way(p, n, t) + n * lift * (1 - t) + wild)
        d = unit(d * stiff + want * (1 - stiff) + np.array([0, 0, -1.0]) * fall * t)
        if curl:
            side = unit(np.cross(d, n))
            d = unit(d + (side * np.cos(phase + i * 2.1) + n * np.sin(phase + i * 2.1)) * curl)
        p = p + d * step
        q, n = head.near(p)
        off = ((p - q) * n).sum(1)
        least = stay(t) if callable(stay) else stay
        low = np.maximum(least - off, 0)
        p = p + n * low[:, None]
        if most is not None:  # Hair with weight lies against the head.
            p = p - n * (np.maximum(off - most, 0) * 0.6)[:, None]
        at.append(p.copy())
    return np.stack(at, 1)


def ribbons(paths, wide, head, rng, tiles=8, shorten=None, twist=0.35):
    """Flat ribbons along the paths. They lie along the head, and their light comes from the head shape, so hair looks soft and not like paper."""
    count, points = paths.shape[:2]
    along = unit(np.gradient(paths, axis=1))
    out = unit(paths - head.mid * [0, 1, 1] * [1, 1, 1])
    side = unit(np.cross(along, out) + rng.normal(0, twist, (count, 1, 3)))
    taper = np.interp(np.linspace(0, 1, points), [0, 0.12, 0.6, 1], [0.75, 1, 0.9, 0.45])[None, :, None]
    half = side * (np.broadcast_to(np.asarray(wide), (count,)) / 2)[:, None, None] * taper
    v = np.stack([paths - half, paths + half], 2).reshape(-1, 3)
    normal = np.repeat(unit(out + 0.25 * unit(np.cross(side, along))), 2, 1).reshape(-1, 3)
    tile = rng.integers(0, tiles, count)
    flip = rng.random(count) < 0.5
    u = np.stack([tile + np.where(flip, 0.97, 0.03), tile + np.where(flip, 0.03, 0.97)], -1) / tiles
    uv = np.stack([np.repeat(u[:, None], points, 1), np.broadcast_to(np.linspace(0.01, 0.99, points)[None, :, None], (count, points, 2))], -1).reshape(-1, 2)
    base = (np.arange(count)[:, None] * points + np.arange(points - 1)[None]).reshape(-1, 1) * 2
    return v, normal, uv, np.concatenate([base, base + 1, base + 3, base + 2], 1)


def along_skin(w, n, much=0.92):
    """A direction without its part into or away from the skin."""
    return w - n * (w * n).sum(1, keepdims=True) * much


def pulled_back(head, tie):
    """Hair that is combed over the skin toward one spot."""
    return lambda p, n, t: unit(tie - p) - n * (unit(tie - p) * n).sum(1, keepdims=True) * 0.9


def tail(head, tie, rng, count, length, down, wave=0.0, spread=0.016):
    """A bundle of hair that leaves the tie, arches, and hangs down behind the head."""
    start = tie + rng.normal(0, 1, (count, 3)) * spread * [0.6, 0.5, 0.6]
    fan, reach = rng.normal(0, 0.16, (count, 3)), length * rng.uniform(0.72, 1.0, count)
    p, at, d = start, [start], unit(np.array(down) + fan * 0.5)
    phase, steps = rng.uniform(0, 0.8, (count, 1)), 12
    for i in range(steps):
        d = unit(d + np.array([0, 0, -0.34]) + fan * 0.035)
        p = p + d * (reach / steps)[:, None] + np.array([1, 0.3, 0]) * wave * np.sin(phase + i * 1.15)
        q, n = head.near(p)
        p = p + n * np.maximum(0.020 - ((p - q) * n).sum(1), 0)[:, None]
        at.append(p)
    return np.stack(at, 1)


def cut(head, style, rng):
    """All ribbons of one haircut, as groups of (paths, width)."""
    side = lambda p: np.sign(p[:, :1] + 1e-6)
    high = lambda p: np.clip((p[:, 2] - (head.top - 0.10)) / 0.07, 0, 1)
    if style == 'crop':  # Short on the sides, longer and brushed forward and a little up on top.
        r = head.roots(5600, rng)
        k, edge = high(r), np.clip(head.border(r) / 0.012, 0.35, 1)

        def way(p, n, t):
            up = high(p)[:, None]
            w = np.array([[0.30, -1.0, 0.0]]) * up + np.array([[0, 0.45, -1.0]]) * (1 - up)
            return along_skin(w, n) + n * 0.30 * up
        return [(grow(head, r, (0.010 + 0.030 * k) * edge * rng.uniform(0.75, 1.15, len(r)), 4, way, rng, 0.35, lambda t: 0.0015 + 0.004 * t, rough=0.16), 0.0050 + 0.0030 * k)]
    if style == 'waves':  # Longer on top, combed to one side.
        r = head.roots(5200, rng)
        k, edge = high(r), np.clip(head.border(r) / 0.012, 0.35, 1)

        def way(p, n, t):
            up = high(p)[:, None]
            w = np.array([[0.85, -0.55, 0.0]]) * up + np.array([[0, 0.55, -1.0]]) * (1 - up)
            return along_skin(w, n) + n * 0.35 * up * (1 - t)
        return [(grow(head, r, (0.012 + 0.048 * k) * edge * rng.uniform(0.75, 1.15, len(r)), 5, way, rng, 0.55, lambda t: 0.002 + 0.008 * t, curl=0.22, rough=0.16), 0.0056 + 0.0034 * k)]
    if style == 'afro':
        r = head.roots(5600, rng)
        edge = np.clip(head.border(r) / 0.020, 0.30, 1)
        way = lambda p, n, t: n + 0.25 * unit(p - head.mid)
        return [(grow(head, r, 0.050 * edge * rng.uniform(0.78, 1.04, len(r)), 5, way, rng, 1.0, 0.001, curl=0.95, rough=0.45, stiff=0.35), np.full(len(r), 0.0066))]
    if style in ('ponytail', 'bun', 'low'):
        tie = {'ponytail': np.array([0, head.back + 0.012, head.top - 0.050]), 'bun': np.array([0, head.back - 0.030, head.top - 0.004]), 'low': np.array([0, head.back - 0.004, head.top - 0.175])}[style]
        r = head.roots(3600, rng)
        far = np.linalg.norm(tie - r, axis=1)
        if style == 'low':  # Parted in the middle, over the ears.
            def way(p, n, t):
                w = np.concatenate([side(p) * 0.9 * np.clip(1 - np.abs(p[:, :1]) / 0.06, 0, 1), np.zeros((len(p), 2))], 1) * (1 - t) ** 2 + unit(tie - p)
                return w - n * (w * n).sum(1, keepdims=True) * 0.9
        else:
            way = pulled_back(head, tie)
        cap = grow(head, r, np.minimum(far * 1.12, 0.17) * rng.uniform(0.85, 1, len(r)), 8, way, rng, 0.12, lambda t: 0.0025 + 0.004 * t, rough=0.05, stiff=0.35)
        baby = head.roots(9000, rng)
        baby = baby[head.border(baby) < 0.008][:420]
        wisps = grow(head, baby, rng.uniform(0.012, 0.030, len(baby)), 4, way, rng, 0.5, 0.002, rough=0.5)
        groups = [(cap, np.full(len(cap), 0.0098)), (wisps, np.full(len(wisps), 0.0030))]
        if style == 'bun':
            m = tie + np.array([0, 0.020, 0.020])
            a, turn = rng.uniform(0, 6.28, 900), rng.uniform(1.6, 3.4, 900)
            tilt = rng.normal(0, 0.55, 900)
            paths = []
            for i in range(9):
                w = a + turn * i / 8
                flat = np.stack([np.cos(w) * np.cos(tilt), np.sin(w) * np.cos(tilt), np.sin(tilt + 0.25 * np.sin(w * 2))], 1)
                paths.append(m + flat * np.array([0.036, 0.034, 0.029]) * rng.uniform(0.90, 1.05, (900, 1)))
            groups.append((np.stack(paths, 1), np.full(900, 0.0095)))
        else:
            wave = 0.0 if style == 'ponytail' else 0.0035
            groups.append((tail(head, tie, rng, 520, 0.36 if style == 'ponytail' else 0.30, (0, 0.95, 0.28) if style == 'ponytail' else (0, 0.75, -0.5), wave), np.full(520, 0.0105)))
            ring = rng.uniform(0, 6.28, 90)
            band = np.stack([tie + np.stack([np.cos(ring + i * 0.35) * 0.015, np.full(90, 0.004), np.sin(ring + i * 0.35) * 0.015], 1) for i in range(5)], 1)
            groups.append((band, np.full(90, 0.010)))
        return groups
    if style == 'bob':  # Side parting. Lies on the head, falls to the jaw and turns in a little.
        r = head.roots(3000, rng)
        part = 0.022

        def way(p, n, t):
            s = np.where(p[:, :1] > part, 1.0, -1.0)
            over = np.clip((p[:, 2:] - (head.top - 0.075)) / 0.07, 0, 1)
            face = np.clip((head.mid[1] - p[:, 1:2]) / 0.09, 0, 1)
            return along_skin(np.concatenate([s * 1.2 * over - s * 0.25 * t ** 4, 0.35 * face, -1.1 + 0.6 * over], 1), n)
        drop = r[:, 2] - (head.top - 0.232)
        return [(grow(head, r, np.clip(drop + 0.055, 0.03, 0.28) * rng.uniform(0.90, 1.0, len(r)), 9, way, rng, 0.25, lambda t: 0.004 + 0.008 * min(1, t * 2), fall=0.25, rough=0.05, stiff=0.40, most=0.020), np.full(len(r), 0.0135))]
    raise ValueError(style)


def make(body, rig, name, style, tint, seed, bone):
    """The finished hair as an object that moves with the head. Returns it with its pictures: colour with gaps, normal and roughness."""
    head, rng = Head(body), np.random.default_rng(seed)
    parts, start = [], 0
    for paths, wide in cut(head, style, rng):
        v, n, uv, f = ribbons(paths, wide, head, rng, twist={'afro': 0.9, 'waves': 0.45, 'crop': 0.45}.get(style, 0.28))
        parts.append((v, n, uv, f + start))
        start += len(v)
    v, n, uv, f = (np.concatenate([p[k] for p in parts]) for k in range(4))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(v.tolist(), [], f.tolist())
    layer = mesh.uv_layers.new(name='UVMap')
    loops = f.ravel()
    layer.data.foreach_set('uv', uv[loops].ravel().astype(np.float32))
    mesh.polygons.foreach_set('use_smooth', np.ones(len(mesh.polygons), bool))
    mesh.normals_split_custom_set(n[loops].tolist())
    o = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(o)
    o.vertex_groups.new(name=bone).add(range(len(v)), 1.0, 'REPLACE')
    o.parent = rig
    o.modifiers.new('Armature', 'ARMATURE').object = rig
    a = strands(seed=seed, curl=0.05 if style == 'afro' else 0)
    root = np.clip(np.linspace(0, 1, len(a))[:, None] / 0.45, 0, 1)
    tips = np.linspace(0, 1, len(a))[:, None] ** 2
    color = paint.rgb(tint) * (a[..., :1] * (0.50 + 0.50 * root + 0.16 * tips)[..., None])
    return o, np.concatenate([np.clip(color, 0, 1), a[..., 1:]], -1)
