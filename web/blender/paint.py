"""Paints fabric and skin detail. Everything is worked out from where each pixel sits on the body, in metres."""
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont


def rgb(code):
    return np.array([int(code[i:i + 2], 16) / 255 for i in (1, 3, 5)], np.float32)


def step(low, high, x):
    t = np.clip((x - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def noise(p, size, seed):
    """Smooth random values, 0 to 1. `p` is n x 3 in metres, `size` is the width of one blob."""
    table = np.random.default_rng(seed).random((64, 64, 64)).astype(np.float32)
    q = p / size + 1000
    c = np.floor(q).astype(np.int32)
    f = q - c
    f = f * f * (3 - 2 * f)
    out = np.zeros(len(p), np.float32)
    for k in range(8):
        i, j, l = k & 1, k >> 1 & 1, k >> 2 & 1
        w = (f[:, 0] if i else 1 - f[:, 0]) * (f[:, 1] if j else 1 - f[:, 1]) * (f[:, 2] if l else 1 - f[:, 2])
        out += w * table[(c[:, 0] + i) % 64, (c[:, 1] + j) % 64, (c[:, 2] + l) % 64]
    return out


def unwrap(values, uvs, size):
    """Lays values that belong to corners of triangles out over the texture. Three rows in a row are one triangle."""
    wide, high = (size, size) if isinstance(size, int) else size
    out = np.zeros((high, wide, values.shape[1]), np.float32)
    used = np.zeros((high, wide), bool)
    for i in range(0, len(uvs), 3):
        t = uvs[i:i + 3] * np.array([wide, high], np.float32)
        x0, y0 = np.maximum(np.floor(t.min(0)).astype(int) - 1, 0)
        x1, y1 = np.minimum(np.ceil(t.max(0)).astype(int) + 2, (wide, high))
        gx, gy = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5)
        (ax, ay), (bx, by), (cx, cy) = t
        area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
        if abs(area) < 1e-9:
            continue
        v = ((gx - ax) * (cy - ay) - (cx - ax) * (gy - ay)) / area
        w = ((bx - ax) * (gy - ay) - (gx - ax) * (by - ay)) / area
        u = 1 - v - w
        inside = (u > -0.12) & (v > -0.12) & (w > -0.12)
        rows, cols = np.nonzero(inside)
        out[rows + y0, cols + x0] = np.stack([u, v, w], -1)[inside] @ values[i:i + 3]
        used[rows + y0, cols + x0] = True
    return out, used


def spread(image, used, rounds=6):
    """Bleeds colour past the edges of each piece, so no seam shows when the texture is shrunk."""
    image, used = image.copy(), used.copy()
    for _ in range(rounds):
        for axis, move in ((0, 1), (0, -1), (1, 1), (1, -1)):
            near, ok = np.roll(image, move, axis), np.roll(used, move, axis)
            fill = ok & ~used
            image[fill] = near[fill]
            used |= fill
    return image


def bumps(height, pixel):
    """Turns a height map in metres into a normal map. `pixel` is the width of one pixel in metres."""
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / (2 * pixel)
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) / (2 * pixel)
    n = np.stack([-dx, -dy, np.ones_like(dx)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5


def save(path, pixels):
    """Texture rows run upward, picture rows run downward."""
    Image.fromarray((np.clip(pixels[::-1], 0, 1) * 255 + 0.5).astype(np.uint8)).save(path)
    return path


def lettering(text, width, height, size=1024):
    """A mask with the text filling a box of this shape."""
    im = Image.new('L', (size, max(1, int(size * height / width))))
    font = next(f for f in ('bahnschrift.ttf', 'arialbd.ttf', 'DejaVuSans-Bold.ttf') if os.path.exists(f'C:/Windows/Fonts/{f}') or 'DejaVu' in f)
    d = ImageDraw.Draw(im)
    big = ImageFont.truetype(font, 400)
    if hasattr(big, 'set_variation_by_axes') and 'bahn' in font:
        big.set_variation_by_axes([700, 78])
    x0, y0, x1, y1 = d.textbbox((0, 0), text, font=big)
    whole = Image.new('L', (x1 - x0, y1 - y0))
    ImageDraw.Draw(whole).text((-x0, -y0), text, font=big, fill=255)
    k = min(im.width / whole.width, im.height / whole.height)
    whole = whole.resize((max(1, int(whole.width * k)), max(1, int(whole.height * k))), Image.LANCZOS)
    im.paste(whole, ((im.width - whole.width) // 2, (im.height - whole.height) // 2))
    return np.asarray(im, np.float32) / 255


def stamp(text, p, n, front, centre_z, width, height):
    """How much ink each pixel gets when the text is printed flat on the front or the back."""
    mask = lettering(text, width, height)
    side = 1 if front else -1
    u = 0.5 + side * p[:, 0] / width
    v = 0.5 - (p[:, 2] - centre_z) / height
    ok = (u > 0) & (u < 1) & (v > 0) & (v < 1) & ((n[:, 1] < -0.15) if front else (n[:, 1] > 0.15))
    out = np.zeros(len(p), np.float32)
    out[ok] = mask[(v[ok] * (mask.shape[0] - 1)).astype(int), (u[ok] * (mask.shape[1] - 1)).astype(int)]
    return out


def fabric(where, facing, used, look, cut, seed):
    """Colour, normal and roughness for one garment. `cut` holds distances to each hem, in metres."""
    p, n = where[used], facing[used]
    size = used.shape[0]
    edge = np.concatenate([where[:, 1:] - where[:, :-1]], 1)[used[:, 1:] & used[:, :-1]]
    pixel = float(np.median(np.linalg.norm(edge, axis=-1)))
    ink = np.tile(rgb(look['main']), (len(p), 1))

    def lay(color, mask):
        nonlocal ink
        ink = ink * (1 - mask[:, None]) + rgb(color) * mask[:, None]

    # Side panels with a thin line of piping where they meet the front and back.
    across = np.maximum(n[:, 0] * np.sign(p[:, 0]), 0) + 0.10 * np.sin(p[:, 2] * 9)
    panel = step(0.70, 0.73, across) * cut['trunk']
    lay(look['side'], panel)
    lay(look['trim'], step(0.655, 0.67, across) * (1 - step(0.70, 0.715, across)) * cut['trunk'])
    if look.get('hoops'):
        lay(look['side'], step(0.35, 0.5, np.sin(p[:, 2] * 2 * np.pi / 0.105)) * cut['trunk'] * (1 - panel))
    if look.get('sash'):
        band = np.abs((p[:, 2] - look['chest']) * 0.8 + p[:, 0] * 0.9 + 0.03)
        lay(look['trim'], (1 - step(0.052, 0.055, band)) * cut['trunk'] * (n[:, 1] < 0.2))
    near = cut['hem']
    lay(look['trim'], 1 - step(0.018, 0.0195, near))
    for text, front, z, w, h in look.get('print', ()):
        lay(look['ink'], stamp(text, p, n, front, z, w, h))

    # The knit: tiny holes in rows, more open on the side panels.
    flat = np.where((np.abs(n[:, 0]) > np.abs(n[:, 1]))[:, None], p[:, [1, 2]], p[:, [0, 2]])
    cell = 0.0042
    row = np.floor(flat[:, 1] / (cell * 0.866))
    hx, hy = flat[:, 0] / cell + 0.5 * (row % 2), flat[:, 1] / (cell * 0.866)
    hole = np.exp(-(((hx % 1) - 0.5) ** 2 + ((hy % 1) - 0.5) ** 2) / 0.045)
    knit = hole * (0.35 + 0.65 * panel)
    # Folds: long ridges that hang down and pull toward the joints.
    lean = p.copy()
    lean[:, 2] = lean[:, 2] * 0.32 + 0.45 * np.abs(lean[:, 0])
    ridge = 1 - np.abs(2 * noise(lean, 0.034, seed) - 1)
    soft = noise(lean, 0.075, seed + 1)
    folds = (ridge ** 3 * 0.0009 + soft * 0.0016) * look.get('loose', 1.0)  # The big folds come from the cloth simulation.
    seam = np.exp(-((near - 0.0205) / 0.0011) ** 2) + np.exp(-((across - 0.70) / 0.006) ** 2) * cut['trunk']
    stitch = np.exp(-((near - 0.0165) / 0.0009) ** 2) * (np.sin(2 * np.pi * (flat[:, 0] + flat[:, 1]) / 0.004) > -0.2)
    height = np.zeros((size, size), np.float32)
    height[used] = folds - knit * 0.00028 - seam * 0.0007 + stitch * 0.0004
    height = spread(height, used)

    # Light gathers on top of folds and dirt in them. Sweat darkens the chest, the spine and the waistband.
    speckle = noise(p, 0.0016, seed + 2) - 0.5
    ink = ink * (1 - 0.22 * knit[:, None]) * (0.93 + 0.10 * soft + 0.04 * ridge ** 2)[:, None] * (1 + 0.07 * speckle)[:, None]
    ink *= (1 - 0.30 * np.clip(seam, 0, 1))[:, None]
    wet = 0.35 * step(0.52, 0.72, noise(p, 0.05, seed + 3) * 0.55 + 0.45 * np.exp(-(p[:, 0] / 0.07) ** 2)) * cut['sweat']
    ink *= (1 - 0.26 * wet)[:, None]
    color = np.zeros((size, size, 3), np.float32)
    color[used] = ink
    rough = np.zeros((size, size), np.float32)
    rough[used] = np.clip(0.80 - 0.24 * wet - 0.08 * step(0.5, 1, 1 - knit) * panel, 0.35, 1)
    return spread(color, used), bumps(height, pixel), spread(rough, used)


# A cheek in the skin picture: left, bottom, right, top. Both the head and the body are compared to it, so the neck has no edge.
CHEEK = (0.845, 0.415, 0.875, 0.445)


def part_of(path, box, shape, mode='RGB'):
    """One part of a picture, at the size we need. `box` is left, bottom, right, top, from 0 to 1."""
    im = Image.open(path).convert(mode)
    w, h = im.size
    im = im.resize(shape, Image.LANCZOS, box=(box[0] * w, (1 - box[3]) * h, box[2] * w, (1 - box[1]) * h))
    return np.asarray(im, np.float32)[::-1] / 255


def skin(photo, box, shape, look, where, used, marks, sculpt, seed):
    """Skin with pores, blood, oil and hair roots. Colour, normal and roughness.

    `photo` gives the lips, creases and moles. `look['tone']` is the colour of the cheek. `where` is the place of every pixel on the body in metres.
    `marks` says how much each pixel is scalp, beard, lips and face. `sculpt` holds the baked detail: a normal map and the creases."""
    p = where[used]
    edge = (where[:, 1:] - where[:, :-1])[used[:, 1:] & used[:, :-1]]
    pixel = float(np.median(np.linalg.norm(edge, axis=-1)))
    scalp, beard, lips, face, ears, hands = (marks[used][:, i] for i in range(6))
    picture = part_of(photo, box, shape)[used]
    ratio = picture / np.median(part_of(photo, CHEEK, (64, 64)), (0, 1))
    level = ratio.mean(1, keepdims=True)
    # Keep the light and dark of the photo, and only some of its colour, so every tone stays natural.
    color = rgb(look['tone']) * level ** 0.9 * (ratio / level) ** 0.7

    # Pores and the fine lines between them, bigger on the nose and cheeks.
    def cells(size, s):
        q = p / size
        c = np.floor(q).astype(np.int64)
        near = np.full(len(p), 9.0, np.float32)
        for k in range(27):
            g = c + np.array([k % 3 - 1, k // 3 % 3 - 1, k // 9 - 1])
            h = (g * np.array([73856093, 19349663, 83492791])).sum(1) + s
            o = np.stack([((h * m) % 1009) / 1009 for m in (7919, 104729, 1299709)], 1)
            near = np.minimum(near, np.linalg.norm(g + o - q, axis=1))
        return near
    head = box != (0, 0, 1, 1)
    grain = 0.0011 if head else 0.0019
    pore = np.exp(-(cells(grain, seed) / 0.34) ** 2)
    lines = 1 - np.abs(2 * noise(p, grain * 0.8, seed + 1) - 1)
    creases = np.maximum(0, 1 - np.abs(noise(p * np.array([1, 1, 2.4], np.float32), 0.0060, seed + 2) - 0.5) * 12)
    height = -pore * 0.000050 - lines ** 4 * 0.000016 - creases * 0.000012 + (noise(p, 0.0042, seed + 3) - 0.5) * 0.00010

    # Blood under the skin: uneven patches, and redder cheeks, nose, ears, elbows, knees and knuckles.
    red = np.array([1.075, 0.955, 0.945], np.float32)
    patches = 0.6 * noise(p, 0.020, seed + 4) + 0.4 * noise(p, 0.0055, seed + 5)
    color *= 0.945 + 0.11 * patches[:, None]
    color *= red ** (1.3 * (noise(p, 0.012, seed + 6) - 0.4))[:, None]
    for at, wide, much in look['flush']:
        d = np.linalg.norm((np.abs(p * [1, 0, 0]) + p * [0, 1, 1] - np.array(at)) / wide, axis=1)
        color *= red ** (much * np.exp(-d ** 2))[:, None]
    color *= (1 - 0.10 * pore * np.clip(level[:, 0], 0, 1))[:, None]
    spots = step(0.72, 0.86, noise(p, 0.0013, seed + 7)) * step(0.35, 0.65, noise(p, 0.016, seed + 8)) * look.get('freckles', 0)
    color *= 1 - spots[:, None] * np.array([0.13, 0.24, 0.30], np.float32)
    age = look.get('spots', 0) * step(0.74, 0.80, noise(p, 0.0062, seed + 9))
    color *= 1 - age[:, None] * np.array([0.14, 0.22, 0.26], np.float32)

    # Lips: their own colour, with lines that run up and down.
    fold = 1 - np.abs(2 * noise(p * np.array([1, 0.25, 0.25], np.float32), 0.0011, seed + 10) - 1)
    much = np.clip(lips * 1.15, 0, 1)[:, None]
    color = color * (1 - much) + rgb(look['lips']) * (0.72 + 0.28 * level) * (1 - 0.22 * fold ** 3)[:, None] * much
    height = height * (1 - 0.7 * lips) - fold ** 2 * 0.00012 * lips

    # Creases gather shadow, and it is red, because light shines through skin.
    # The sculpt has other fingers, so hands get their creases from the photo only.
    crease = np.maximum(part_of(sculpt + '_ao.png', box, shape, 'L')[used], step(0.02, 0.4, hands))
    color *= np.clip(crease, 0.05, 1)[:, None] ** np.array([0.42, 0.72, 0.78], np.float32)
    rough = 0.60 - 0.13 * step(0.3, 0.8, noise(p, 0.03, seed + 11)) * (face > 0.5) - 0.24 * lips + 0.10 * pore + 0.06 * lines ** 3

    # Hair roots and short hair: single hairs, each a short streak.
    for much, amount, s, start in ((scalp, look.get('buzz', 0), 20, 0.62 if look.get('rooted') else 0.10), (beard, look.get('beard', 0), 30, 0.10)):
        if not amount:
            continue
        hairs = noise(p * np.array([1, 1, 0.30], np.float32), 0.00052, seed + s)
        thick = step(start, start + 0.65, much + (0.55 if start < 0.5 else 0.2) * (noise(p, 0.0040, seed + s + 1) - 0.5)) * amount
        cover = np.clip(thick * (0.50 + 0.75 * step(0.40, 0.66, hairs)), 0, 0.97)[:, None]
        color = color * (1 - cover) + rgb(look['hair']) * (0.35 + 1.1 * hairs)[:, None] * cover
        height += hairs * thick * 0.00035
        rough = rough + 0.18 * cover[:, 0]

    lay = lambda v, empty: spread(np.where(used.reshape(used.shape + (1,) * (v.ndim - 1)), put(v, used), empty).astype(np.float32), used)
    fine = bumps(lay(height, 0), pixel) * 2 - 1
    big = part_of(sculpt + '_normal.png', box, shape) * 2 - 1
    big = big * (1 - lay(step(0.02, 0.4, hands), 0))[..., None] + np.array([0, 0, 1], np.float32) * lay(step(0.02, 0.4, hands), 0)[..., None]
    n = np.concatenate([big[..., :2] / np.maximum(big[..., 2:], 0.25) + fine[..., :2] / fine[..., 2:], np.ones(big.shape[:2] + (1,), np.float32)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return lay(np.clip(color, 0, 1), 0), n * 0.5 + 0.5, lay(np.clip(rough, 0.28, 0.95), 0.6)


def put(values, used):
    out = np.zeros(used.shape + values.shape[1:], np.float32)
    out[used] = values
    return out
