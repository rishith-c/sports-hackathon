/** Somatic is page.ts. ?shot is Aadi's basketball page: it has its own 3D view, so only one of the two is ever loaded. */
void (new URLSearchParams(location.search).has('shot') ? import('./shot') : import('./page'));
