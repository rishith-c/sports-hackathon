/** Somatic is page.ts. ?shot is Aadi's basketball page: it has its own 3D view, so only one of the two is ever loaded. */
const ready = () => document.documentElement.classList.add('ready');
void (new URLSearchParams(location.search).has('shot') ? import('./shot').then(ready) : import('./page')).catch((e) => {
  document.body.textContent = 'Somatic could not load. Check the internet and reload the page.';
  document.body.style.cssText = 'padding: 48px; background: none; color: #8d877d; font: 20px/1.4 system-ui, sans-serif';
  ready();
  throw e;
});
