import { defineConfig, type Plugin } from 'vite';

/** The phone app opens this page as a file, where separate module scripts are refused. So the script goes inside the page. */
const oneFile: Plugin = {
  name: 'one-file', enforce: 'post',
  generateBundle(_, bundle) {
    const page = Object.values(bundle).find((f) => f.type === 'asset' && f.fileName.endsWith('.html'));
    if (page?.type !== 'asset') return;
    let html = String(page.source), code = '';
    for (const [name, f] of Object.entries(bundle)) {
      if (f.type === 'chunk') { code += f.code; delete bundle[name]; }
      else if (name.endsWith('.css')) { html = html.replace('</head>', () => `<style>${String(f.source)}</style></head>`); delete bundle[name]; }
    }
    html = html.replace(/<script[^>]*src=[^>]*><\/script>/g, '').replace(/<link[^>]*rel="(stylesheet|modulepreload)"[^>]*>/g, '');
    page.source = html.replace('</body>', () => `<script>${code.replaceAll('</script', '<\\/script')}</script></body>`);
  },
};

// npm run stage: builds the 3D page and its model into the phone app.
export default defineConfig({
  root: 'src/cloud', base: './', publicDir: 'assets', plugins: [oneFile],
  build: { outDir: process.env.STAGE_OUT ?? '../../../mobile/assets/stage', emptyOutDir: false, assetsInlineLimit: 1e7, modulePreload: false, chunkSizeWarningLimit: 3000, rolldownOptions: { output: { format: 'iife' } } },
});
