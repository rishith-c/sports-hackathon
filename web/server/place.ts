// The player's own place in 3D: one photo in, a cloud of soft 3D dots out, made on this Mac by Apple's SHARP research model.
// The model may only be used for research and not for money. It lives outside this repo, in ~/.cache/somatic/sharp, and is never
// fetched from here: without it, placeState() says so and the page tells the player.
import { existsSync, statSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from './run';

const HOME = join(homedir(), '.cache/somatic/sharp');
const PYTHON = join(HOME, 'env/bin/python'), CODE = join(HOME, 'code/src'), MODEL = join(HOME, 'model/sharp_2572gikvuh.pt'), MODEL_BYTES = 2_809_738_232;
/** Dots fainter than this add nothing to the picture. */
const FAINT = 0.02;

export type PlaceState = 'ready' | 'missing';
/** Is the model on this Mac? A half finished download counts as no. */
export function placeState(): PlaceState {
  return existsSync(PYTHON) && existsSync(join(CODE, 'sharp')) && existsSync(MODEL) && statSync(MODEL).size === MODEL_BYTES ? 'ready' : 'missing';
}

/** A JPEG, PNG or WebP, by its first bytes. Nothing else is given to Python. */
export function isPhoto(b: Buffer): boolean {
  return b.length > 1000 && ((b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) || b.toString('latin1', 1, 4) === 'PNG' || (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP'));
}

/**
 * Only the predicting half of ml-sharp, so nothing here needs CUDA. The dots are written as the usual 3D Gaussian .ply, with
 * the photo's size and lens after them, as SHARP itself does. Arguments: code folder, model, photo, .ply, faint, device.
 */
const PREDICT = `
import math, sys
sys.path.insert(0, sys.argv[1])
import numpy as np, torch, torch.nn.functional as F
from PIL import Image, ImageOps
from sharp.models import PredictorParams, create_predictor
from sharp.utils.color_space import linearRGB2sRGB
from sharp.utils.gaussians import unproject_gaussians

Image.MAX_IMAGE_PIXELS = 60_000_000
_, _, model, photo, out, faint, dev = sys.argv
faint = float(faint); S = 1536
im = Image.open(photo); exif = im.getexif().get_ifd(0x8769)
# The lens as on 35 mm film. SHARP takes 30 mm when a photo does not say.
mm = float(exif.get(0xA405) or 0) or 30.0
im = ImageOps.exif_transpose(im).convert('RGB'); im.thumbnail((3072, 3072)); w, h = im.size
f = mm * math.hypot(w, h) / math.hypot(36, 24)
net = create_predictor(PredictorParams())
net.load_state_dict(torch.load(model, weights_only=True, mmap=True, map_location='cpu'), assign=True)
net.eval().to(dev)
with torch.inference_mode():
    x = torch.from_numpy(np.array(im)).float().to(dev).permute(2, 0, 1)[None] / 255
    x = F.interpolate(x, size=(S, S), mode='bilinear', align_corners=True)
    g = net(x, torch.tensor([f / w], dtype=torch.float32, device=dev))
    g = type(g)(*[a.float().cpu() for a in g])
    K = torch.tensor([[f * S / w, 0, S / 2, 0], [0, f * S / h, S / 2, 0], [0, 0, 1, 0], [0, 0, 0, 1]], dtype=torch.float32)
    g = unproject_gaussians(g, torch.eye(4), K, (S, S))
    solid = g.opacities.flatten().clamp(1e-6, 1 - 1e-6)
    rows = torch.cat([g.mean_vectors.flatten(0, 1), (linearRGB2sRGB(g.colors.flatten(0, 1)) - 0.5) / 0.28209479177387814,
                      torch.logit(solid)[:, None], torch.log(g.singular_values.flatten(0, 1)), g.quaternions.flatten(0, 1)], dim=1)
    rows = rows[(solid > faint) & torch.isfinite(rows).all(dim=1)].numpy().astype('<f4')
if len(rows) < 1000: sys.exit('empty')
names = ['x', 'y', 'z', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3']
head = 'ply\\nformat binary_little_endian 1.0\\nelement vertex %d\\n' % len(rows) + ''.join('property float %s\\n' % n for n in names)
head += 'element intrinsic 9\\nproperty float intrinsic\\nelement image_size 2\\nproperty uint image_size\\nend_header\\n'
with open(out, 'wb') as o:
    o.write(head.encode()); o.write(rows.tobytes())
    o.write(np.array([f, 0, w / 2, 0, f, h / 2, 0, 0, 1], '<f4').tobytes()); o.write(np.array([w, h], '<u4').tobytes())
`;

/** Makes the 3D place. The photo and the result are in a folder of their own that is gone when this is done. */
export async function place(photo: Buffer, signal: AbortSignal): Promise<Buffer> {
  if (!isPhoto(photo)) throw new Error('bad-request');
  if (placeState() !== 'ready') throw new Error('place-missing');
  // Starts like the film folders in api.ts, so a folder left by a crash is swept away with them.
  const dir = await mkdtemp(join(tmpdir(), 'somatic-coach-place-'));
  try {
    const from = join(dir, 'photo'), to = join(dir, 'place.ply');
    await writeFile(from, photo);
    // Offline, so that no library can fetch anything by itself.
    const env = { PATH: '/usr/bin:/bin', HOME: homedir(), TMPDIR: tmpdir(), HF_HUB_OFFLINE: '1', PYTORCH_ENABLE_MPS_FALLBACK: '1' };
    const go = (device: string) => run(PYTHON, ['-I', '-c', PREDICT, CODE, MODEL, from, to, String(FAINT), device], { cwd: dir, env, signal });
    // The graphics chip first. When it gives up, for example with no memory left, the processor is slow but sure.
    try { await go('mps'); } catch (e) { if (signal.aborted) throw e; await go('cpu'); }
    return await readFile(to);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
