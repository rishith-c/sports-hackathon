import { it } from 'vitest';
import { firefox, start } from './_bidi';
// How fast the fight is drawn in Firefox at 1440 x 900: the written fight of the lab, once warm and twice through. URL for another address.
it('times the fight in Firefox', async () => {
  const own = await start('/private/tmp/claude-501/s/381978212814/scratchpad/fight/ff', 9377);
  try {
    const f = await firefox(9377), { context } = await f.send('browsingContext.create', { type: 'tab' });
    await f.send('browsingContext.setViewport', { context, viewport: { width: 1440, height: 900 }, devicePixelRatio: Number(process.env.DPR ?? 2) });
    await f.send('browsingContext.navigate', { context, url: `${process.env.BASE ?? 'http://localhost:5173'}/src/fight/_stage.html?${process.env.QUERY ?? ''}`, wait: 'none' });
    console.log(await f.js(context, `
      for (let i = 0; i < 400 && !window.ready; i++) await new Promise((r) => setTimeout(r, 100));
      if (!window.ready) return 'never ready';
      const gl = stage.renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info'), name = gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER), out = [name + ', picture ' + gl.drawingBufferWidth + ' x ' + gl.drawingBufferHeight + ', window ' + innerWidth + ' x ' + innerHeight + ' at ' + devicePixelRatio];
      for (const round of ['first', 'second']) {
        again(); times.length = 0; await new Promise((r) => setTimeout(r, 12500));
        const all = times.slice(2), gap = all.map((x) => x[1]).sort((a, b) => a - b), work = all.map((x) => x[2]).sort((a, b) => a - b), at = (l, q) => l[Math.floor(l.length * q)].toFixed(1);
        out.push(round + ': ' + (1000 * all.length / gap.reduce((a, b) => a + b, 0)).toFixed(1) + ' pictures a second, gap middle ' + at(gap, .5) + ' 95 % ' + at(gap, .95) + ' 99 % ' + at(gap, .99) + ' ms, work in the script middle ' + at(work, .5) + ' 95 % ' + at(work, .95) + ' ms, over 25 ms: ' + all.filter((x) => x[1] > 25).map((x) => Math.round(x[0]) + ':' + Math.round(x[1])).join(' '));
      }
      const i = stage.renderer.info; out.push('draw calls ' + i.render.calls + ', triangles ' + i.render.triangles + ', programs ' + i.programs.length);
      return out.join('\\n');`));
    await f.undo();
  } finally { own.close(); }
}, 110000);
