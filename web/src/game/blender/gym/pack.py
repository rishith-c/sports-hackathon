"""Cleans the baked light with Open Image Denoise (it ships with Blender) and writes the pictures the page loads.
blender -b --factory-startup -P pack.py -- <work folder> <assets folder> [strength of the light]"""
import bpy, ctypes, os, subprocess, sys, time
import numpy as np
WORK, OUT, *REST = sys.argv[sys.argv.index('--') + 1:]
GAIN = float(REST[0]) if REST else 1.
lib = ctypes.CDLL(os.path.join(os.path.dirname(os.path.dirname(bpy.app.binary_path)), 'Resources/lib/libOpenImageDenoise.dylib'))
for f, r, a in (('oidnNewDevice', ctypes.c_void_p, [ctypes.c_int]), ('oidnCommitDevice', None, [ctypes.c_void_p]), ('oidnNewFilter', ctypes.c_void_p, [ctypes.c_void_p, ctypes.c_char_p]), ('oidnSetSharedFilterImage', None, [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_void_p, ctypes.c_int] + [ctypes.c_size_t] * 5),
                ('oidnSetFilterBool', None, [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_bool]), ('oidnCommitFilter', None, [ctypes.c_void_p]), ('oidnExecuteFilter', None, [ctypes.c_void_p]), ('oidnGetDeviceError', ctypes.c_int, [ctypes.c_void_p, ctypes.POINTER(ctypes.c_char_p)])): fn = getattr(lib, f); fn.restype = r; fn.argtypes = a
dev = lib.oidnNewDevice(1); lib.oidnCommitDevice(dev)


def clean(color, albedo=None):
    h, w = color.shape[:2]; c = np.ascontiguousarray(color, np.float32); out = np.zeros_like(c); f = lib.oidnNewFilter(dev, b'RT'); keep = [c, out]
    lib.oidnSetSharedFilterImage(f, b'color', c.ctypes.data, 3, w, h, 0, 0, 0); lib.oidnSetSharedFilterImage(f, b'output', out.ctypes.data, 3, w, h, 0, 0, 0)
    if albedo is not None: a = np.ascontiguousarray(np.clip(albedo, 0, 1), np.float32); keep.append(a); lib.oidnSetSharedFilterImage(f, b'albedo', a.ctypes.data, 3, w, h, 0, 0, 0); lib.oidnSetFilterBool(f, b'cleanAux', True)
    lib.oidnSetFilterBool(f, b'hdr', True); lib.oidnCommitFilter(f); lib.oidnExecuteFilter(f); e = ctypes.c_char_p(); n = lib.oidnGetDeviceError(dev, ctypes.byref(e)); assert not n, e.value; return out


def fill(a, mask):
    """Empty space takes the colour around it, so small copies of the picture have no dark seams."""
    if min(a.shape[:2]) < 2: return a
    h, w = a.shape[0] // 2, a.shape[1] // 2; m = mask[:h * 2, :w * 2].reshape(h, 2, w, 2); s = (a[:h * 2, :w * 2] * mask[:h * 2, :w * 2, None]).reshape(h, 2, w, 2, 3).sum((1, 3)); n = m.sum((1, 3)); small = fill(s / np.maximum(n, 1e-6)[..., None], (n > 0).astype(np.float32)) if h > 1 and w > 1 else s
    big = small.repeat(2, 0).repeat(2, 1); out = a.copy(); hole = mask[:h * 2, :w * 2] == 0; out[:h * 2, :w * 2][hole] = big[hole]; return out


def write(light, name, top, quality=None):
    """Lossless by default: the walls are dark, and a lossy picture turns their soft shades into blocks. Smooth places get a little noise, so they show no steps."""
    h, w = light.shape[:2]; r = np.random.default_rng(1); a = np.sqrt(np.clip(light * GAIN, 0, top) / 7) * 255; g = a.mean(2); d = np.zeros((h, w), np.float32); d[:, 1:] += np.abs(np.diff(g, axis=1)); d[1:] += np.abs(np.diff(g, axis=0)); smooth = (d < .55) & (g > 3)
    a += np.where(smooth, r.random((h, w), np.float32), .5)[..., None]; p = os.path.join(OUT, name)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{w}x{h}', '-i', '-', '-frames:v', '1', '-c:v', 'libwebp', '-compression_level', '4', *(['-lossless', '1'] if quality is None else ['-quality', str(quality)]), p], input=np.clip(a, 0, 255).astype(np.uint8)[::-1].tobytes(), check=True)
    print('saved', name, w, h, round(os.path.getsize(p) / 1e6, 2), 'MB', 'mean', light.mean((0, 1)).round(3), 'smooth', round(float(smooth.mean()), 2))


def larger(a, h, w):
    y, x = (np.arange(h) + .5) / h * a.shape[0] - .5, (np.arange(w) + .5) / w * a.shape[1] - .5; iy, ix = np.clip(np.floor(y).astype(int), 0, a.shape[0] - 2), np.clip(np.floor(x).astype(int), 0, a.shape[1] - 2); fy, fx = np.clip(y - iy, 0, 1)[:, None, None].astype(np.float32), np.clip(x - ix, 0, 1)[None, :, None].astype(np.float32)
    rows = a[iy] * (1 - fy) + a[iy + 1] * fy; return rows[:, ix] * (1 - fx) + rows[:, ix + 1] * fx


t = time.time(); load = lambda n: np.load(os.path.join(WORK, n)).astype(np.float32)
lit = clean(load('floor-light.npy')[..., :3]); wood = load('court.npy'); print('light on the floor: at the athlete', lit[int(8 / 13.2 * lit.shape[0]), lit.shape[1] // 2].round(3), 'mean', lit.mean((0, 1)).round(3)); write(larger(lit, *wood.shape[:2]) * wood, 'arena-floor.webp', 7, 97)
raw, guide = load('room-light.npy'), load('room-color.npy')[..., :3]; mask = (raw[..., 3] > .5).astype(np.float32); raw = clean(np.minimum(raw[..., :3], 60), guide); write(fill(raw, mask), 'arena-room.webp', 3.4); print('packed', round(time.time() - t), 's')
if os.path.exists(os.path.join(WORK, 'light.exr')):
    def read(p): im = bpy.data.images.load(p); w, h = im.size; a = np.zeros(w * h * 4, np.float32); im.pixels.foreach_get(a); return a.reshape(h, w, 4)[..., :3]
    a = read(os.path.join(WORK, 'light.exr')); a = a.reshape(256, 2, 512, 2, 3).mean((1, 3)); s = np.sin((np.arange(256) + .5) / 256 * np.pi)[:, None, None]; print('light around the athlete', ((a * s).sum((0, 1)) / (s.sum() * 512)).round(3), 'max', a.max().round(1))
    im = bpy.data.images.new('hdr', 512, 256, float_buffer=True); im.colorspace_settings.name = 'Non-Color'; im.pixels.foreach_set(np.concatenate([a, np.ones((256, 512, 1), np.float32)], 2).ravel()); im.update(); im.file_format = 'HDR'; bpy.context.scene.render.image_settings.file_format = 'HDR'; bpy.context.scene.view_settings.view_transform = 'Raw'; im.save_render(filepath=os.path.join(OUT, 'arena.hdr'), scene=bpy.context.scene); print('saved arena.hdr', os.path.getsize(os.path.join(OUT, 'arena.hdr')))
