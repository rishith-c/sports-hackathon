import { Court } from '../arena/court';
import { FormSession } from '../form/session';
import type { FormActions, FormState } from '../form/types';
import { END, shotFrame, START } from '../game/shot';
import { drawForm } from './form';
import { bestAttempt } from './formStats';
import './preview.css';

const host = document.getElementById('app')!;
const gym = document.getElementById('gym')!;
const court = new Court(gym);
const phases = ['Home', 'Lesson', 'Ready', 'Countdown', 'Recording', 'Camera blocked', 'Reading', 'Result', 'No attempts'] as const;
type Phase = typeof phases[number];
const picker = document.querySelector<HTMLSelectElement>('#phase')!;
for (const p of phases) picker.add(new Option(p));

// The same pair of rebuilt shots drives the preview count, grade and replay.
// Rotate the player side-on as if the camera were on the sideline.
const shots = Array.from({length: 2 * (END - START) * 30}, (_, i) => {
  const t = i / 30;
  const pose = shotFrame(t < END - START ? 'klay' : 'ray', START + t % (END - START)).pose;
  const joints = pose.joints.slice();
  for (let j = 0; j < joints.length; j += 3) {
    joints[j] = pose.joints[j + 2];
    joints[j + 2] = -pose.joints[j];
  }
  return { ...pose, joints, t: t * 1000 };
});

// No storage, camera permission, file access or AirPods bridge in this page.
const session = new FormSession({
  skill: 'shot', save: () => true,
  tools: {
    async open() { throw new Error('Sample data only'); },
    async read() { return { frames: [], film: null }; },
  },
});
let timer: number | undefined;
let stream: MediaStream | undefined;
let cameraPhase: Phase | undefined;
const video = document.createElement('video');
video.muted = video.playsInline = video.autoplay = true;
function clearSample() {
  cameraPhase = undefined;
  clearTimeout(timer);
  stream?.getTracks().forEach(track => track.stop());
  stream = undefined;
  video.srcObject = null;
}
function draw(s: FormState, phase: Phase) {
  picker.value = phase;
  if (s.phase === 'result' && s.attempts.length) {
    court.show({ attempt: s.attempts[bestAttempt(s.attempts)].attempt, beside: s.lesson.pro });
  } else if (s.phase === 'lesson' && s.lesson.pro) court.show({ pro: s.lesson.pro, skill: s.skill.id });
  else if (s.phase !== 'record') court.show({ demo: s.skill.id });
  court.inset(drawForm(host,s,actions,court));
}
function show(phase: Phase) {
  clearSample();
  session.pick('shot');
  const home = session.state;
  if (phase === 'Home' || home.phase !== 'home') return;
  session.choose(home.path[0].lesson.id);
  if (phase === 'Lesson') return;
  if (phase === 'Result' || phase === 'No attempts') {
    session.grade(phase === 'Result' ? shots : [],null);
    return;
  }
  if (phase === 'Reading') {
    const s = session.state;
    if (s.phase === 'lesson') draw({...s,phase:'reading',done:.55,found:1},phase);
    return;
  }
  recordView(phase);
}

function recordView(phase: Phase, countdown: number | null = phase === 'Countdown' ? 3 : null) {
  const s = session.state;
  if (s.phase !== 'lesson') return;
  cameraPhase = phase;
  const blocked = phase === 'Camera blocked', active = phase === 'Recording';
  const shot = s.skill.id === 'shot';
  const canvas = gym.querySelector('canvas');
  if (!blocked && !stream && canvas?.captureStream) {
    stream = canvas.captureStream(15);
    video.srcObject = stream;
  }
  draw({...s,phase:'record',video: blocked || !stream ? null : video, camera:blocked ? 'blocked' : 'on',
    message: blocked ? 'Allow camera access in your browser, or upload a clip from this laptop.' : null,
    inView:!blocked,countdown,seconds:active ? 8 : null,found:active && shot ? 2 : 0,
    cameras:[{id:'sample',label:'Sample camera'}],cameraId:'sample'},phase);
  if (countdown) timer = window.setTimeout(() => {
    if (countdown > 1) recordView('Countdown',countdown-1);
    else recordView('Recording');
  },1000);
}

const actions: FormActions = {
  pick: id => session.pick(id), choose: id => session.choose(id), copy: id => session.copy(id),
  check: () => {
    const s = session.state;
    if (s.phase === 'home' && s.path.length) {
      session.choose(s.current ?? s.path[0].lesson.id);
      recordView('Ready');
    }
  },
  back: () => { clearSample(); session.back(); },
  again: () => { clearSample(); session.again(); }, next: () => session.next(),
  openCamera: () => recordView('Ready'), record: () => recordView('Countdown'),
  useCamera() {}, setHeight: cm => session.setHeight(cm), wear: place => session.wear(place),
  clip: () => show('Reading'),
  stop: () => { clearSample(); session.grade(session.state.skill.id === 'shot' ? shots : [],null); },
};
session.subscribe(s => {
  if (s.phase === 'home') draw(s,'Home');
  // Camera setup is a preview of the lesson. Keep it open when wear or height changes.
  if (s.phase === 'lesson') {
    if (cameraPhase === 'Ready' || cameraPhase === 'Camera blocked') recordView(cameraPhase);
    else draw(s,'Lesson');
  }
  if (s.phase === 'result') draw(s,s.attempts.length ? 'Result' : 'No attempts');
});
picker.onchange = () => show(picker.value as Phase);
window.addEventListener('pagehide',clearSample);
void court.load();
