import '@fontsource-variable/saira/wdth.css';
import './style.css';
import { Camera, type CameraState } from './camera';
import { CourtStage } from './cloud/scene';
import { createPoseReader } from './pose';
import type { PoseFrame } from './types';

const params = new URLSearchParams(location.search);
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** ?shot is Aadi's basketball page. It has its own 3D view, so it starts instead of this one. */
if (params.has('shot')) void import('./shot');
else start();

function start() {
  document.title = 'Somatic';
  $('sheet').remove();
  const main = document.querySelector('main')!, video = $<HTMLVideoElement>('video'), caption = $('camera-status');
  main.style.display = 'block';
  $('stage').style.height = '100%';

  const stage = new CourtStage($('stage'), (m) => { if (m.k === 'error') console.error(m.text); if (m.k === 'fps') bar.fps = m.v; });
  $('stage').querySelector('canvas')!.style.cssText += 'width:100%;height:100%';
  void stage.load(import.meta.env.DEV ? '/src/cloud/assets/' : './figure/').then(() => stage.take({ k: 'scene', name: 'ready' }));

  const bar = controls((id) => void camera.choose(id));
  let read: Awaited<ReturnType<typeof createPoseReader>> | null = null, seenAt = 0, bodies = 0;

  const camera = new Camera(video, (t) => { const f = read?.(video, t); if (f) body(f); }, (s) => { caption.textContent = s.text; bar.show(s); });

  function body(f: PoseFrame) {
    seenAt = performance.now();
    bodies++;
    stage.take({ k: 'pose', f });
  }

  setInterval(() => {
    const live = camera.state.phase === 'live';
    $('prompt').textContent = !live ? '' : !read ? 'Loading body tracking' : performance.now() - seenAt > 1000 ? 'Stand side on, head to feet in view' : '';
  }, 250);

  void createPoseReader(params.get('model') === 'lite' ? 'lite' : 'full').then((r) => { read = r; }, (e) => { caption.textContent = `Body tracking did not load: ${e}`; });
  const film = params.get('video');
  void (film ? camera.film(film) : camera.start());
  // For the checks in tests/page.check.ts.
  Object.assign(window, { somatic: { camera, stage, get bodies() { return bodies; } } });
}

/** Plain controls until the screens have their own: which camera, and how fast it really is. */
function controls(choose: (id: string) => void) {
  const box = document.createElement('div'), pick = document.createElement('select'), note = document.createElement('span');
  box.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:20;display:flex;gap:10px;align-items:center;padding:8px 12px;background:#fff;border-radius:8px;font-size:15px';
  pick.setAttribute('aria-label', 'Camera');
  pick.onchange = () => choose(pick.value);
  box.append(pick, note);
  document.body.append(box);
  let names = '';
  return {
    fps: 0,
    show(s: CameraState) {
      const now = JSON.stringify(s.cameras);
      if (now !== names) { names = now; pick.replaceChildren(...s.cameras.map((c) => new Option(c.label || 'Camera', c.id))); }
      if (s.current) pick.value = s.current.id;
      pick.hidden = !s.cameras.length;
      note.textContent = s.arriving === null ? '' : `Camera ${s.arriving} a second, tracked ${s.read}, 3D ${this.fps}, ${s.delay} ms late`;
    },
  };
}
