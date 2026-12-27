// A page of its own for looking at the film study without the rest of the app. The check puts the film in: it is private and never in the repo.
import { loadAvatar } from '../cloud/avatar';
import { CourtStage } from '../cloud/scene';
import { studyScreen } from './study';

const stage = new CourtStage(document.getElementById('stage')!, () => {}), q = new URLSearchParams(location.search);
let tall = Number(q.get('tall')) || null;
// The check can hand in a film that plays as if it were the camera.
const camera: MediaStream | null = (await (window as unknown as { camera?: Promise<MediaStream> }).camera) ?? null;
let page: ReturnType<typeof studyScreen> | undefined;
page = studyScreen(document.getElementById('screens')!, { height: () => tall, onHeight(cm) { tall = cm; }, stream: () => camera, astra: () => q.has('astra'), onPractise: (s) => { document.title = s; }, onInset: () => inset(), onBack() {} });
function inset() { if (page) stage.take({ k: 'inset', ...page.inset() }); }
void stage.load().then(() => { stage.wear(loadAvatar()); stage.show(page!.view); inset(); });
Object.assign(window, { stage, page, view: page.view });
