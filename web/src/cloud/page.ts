import '@fontsource-variable/saira/wdth.css';
import type { FromStage, ToStage } from '../../../mobile/src/link';
import { CourtStage } from './scene';

type Shell = { ReactNativeWebView?: { postMessage(s: string): void } };
const say = (m: FromStage) => (window as Shell).ReactNativeWebView?.postMessage(JSON.stringify(m));
const folder = import.meta.env.DEV ? '/src/cloud/assets/' : './';

window.addEventListener('error', (e) => say({ k: 'error', text: e.message }));
window.addEventListener('unhandledrejection', (e) => say({ k: 'error', text: String(e.reason) }));

const stage = new CourtStage(document.body, say);
stage.load(folder).then(() => {
  window.addEventListener('message', (e) => { if (typeof e.data === 'string') stage.take(JSON.parse(e.data) as ToStage); });
  say({ k: 'ready' });
  if (!(window as Shell).ReactNativeWebView) stage.tryout(new URLSearchParams(location.search));
});
