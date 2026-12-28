import { feel } from '../feel';
import { speak } from '../feel/speak';
import type { FormActions, FormState } from '../form/types';
import { button, el, icon } from './formUI';
import { devices } from './devices';
import { quantity, target, timeLabel } from './formStats';

type Phase<P extends FormState['phase']> = Extract<FormState, {phase: P}>;

export function back(name: string, a: FormActions) {
  const link = button(name, () => a.back(), 'back', 'back');
  link.title = 'Back to lesson path';
  return link;
}

/** A fresh selection of the same clip must still fire change after a read error. */
export function upload(a: FormActions) {
  const box = el('div', 'upload');
  const input = el('input');
  input.type = 'file';
  input.hidden = true;
  input.accept = 'video/*,.mp4,.mov,.webm,.m4v';
  input.onchange = () => {
    const file = input.files?.[0];
    input.value = '';
    if (file) a.clip(file);
  };
  box.append(input, button('Upload a clip', () => input.click(), 'button', 'upload'));
  return box;
}

function setup(text: string) {
  const row = el('div', 'setup');
  row.append(icon('camera'),el('p','',text));
  return row;
}

export function lessonPanel(panel: HTMLElement, s: Phase<'lesson'>, a: FormActions) {
  const { lesson, skill } = s;
  if (s.match) {
    panel.append(el('p','cue',s.match.event.tip), el('p','guide','Best of your first three attempts. Record or upload one clip per turn.'));
    const settings = devices(panel,a);
    const buttons = el('div','actions');
    const record = button('Record', () => a.openCamera(),'primary','camera'), clip = upload(a);
    buttons.append(record,clip);
    panel.append(buttons,el('p','privacy','This match stays here. It won’t change your training progress.'));
    return (next: FormState) => {
      settings(next);
      const missing = s.match?.event.id === 'broadjump' && !next.height;
      record.disabled = missing;
      clip.querySelector('button')!.disabled = missing;
    };
  }
  const whole = lesson.id === skill.id + '-check';
  const heading = el('div','heading');
  const description = whole ? quantity(lesson.attempts, skill) + ' · ' + lesson.stats.length + (lesson.stats.length === 1 ? ' form check' : ' form checks')
    : quantity(lesson.attempts,skill) + ' · Up to ' + lesson.xp + ' XP';
  heading.append(el('span','kicker',description), el('h1','',lesson.title));
  if (!whole) heading.append(el('p','cue', lesson.teaches));
  panel.append(heading);
  if (!whole) {
    const steps = el('ol','how');
    for (const line of lesson.how) steps.append(el('li','',line));
    panel.append(steps);
  }
  const focus = el('div','focus');
  const details = el('details','targets');
  const lines = el('div','lines');
  for (const stat of lesson.stats) {
    const row = el('div','line');
    row.append(el('span','',stat.label), el('strong','',target(stat)));
    lines.append(row);
  }
  if (lesson.stats.length > 1) {
    details.append(el('summary','','What we measure'),lines);
    focus.append(details);
  } else focus.append(lines);
  panel.append(focus,setup(lesson.skill === 'pushup'
    ? 'Face the camera for depth and reps. Film your whole body from the side for a full form grade.'
    : skill.setup));
  const settings = devices(panel,a);
  const buttons = el('div','actions');
  buttons.append(button('Record', () => a.openCamera(),'primary','camera'),upload(a));
  panel.append(buttons,el('p','privacy','Your film stays on this laptop.'));
  return settings;
}

export function recordPanel(root: HTMLElement, panel: HTMLElement, s: Phase<'record'>, a: FormActions, message: HTMLElement) {
  const preview = el('div','camera');
  const placeholder = el('div','placeholder');
  const status = el('span','camera-status');
  status.setAttribute('role','status');
  const guide = el('p','guide');
  const counter = el('strong','timer');
  const bigCount = el('div','countdown');
  bigCount.setAttribute('aria-live','assertive');
  const live = el('div','live');
  const count = el('strong','attempt-count');
  const unit = el('span','attempt-unit');
  const label = el('div','attempt-label');
  const cue = el('p','live-cue');
  cue.setAttribute('role','status');
  cue.setAttribute('aria-atomic','true');
  label.append(count,unit);
  live.append(cue);
  root.append(bigCount,live);
  const enableVoice = () => { if (feel.on) feel.prepare(); };
  const voice = button('', () => {
    feel.setOn(!feel.on);
    updateVoice();
    if (feel.on) { enableVoice(); speak('Ready'); }
  }, 'voice');
  const updateVoice = () => {
    voice.textContent = feel.on ? 'Voice on' : 'Voice off';
    voice.setAttribute('aria-pressed', String(feel.on));
  };
  updateVoice();
  const control = button('Record', () => {
    enableVoice();
    // The first utterance is part of the click so browsers can unlock sound.
    speak('Get ready');
    a.record();
  },'primary','camera');
  const stop = button('Stop and grade', () => a.stop(),'primary','stop');
  const retry = button('Try again', () => a.openCamera(),'primary','retry');
  const pick = upload(a);
  const cancel = button('Cancel recording', () => a.again(),'button');
  const controls = el('div','actions');
  controls.append(control,stop,retry,cancel,pick);
  const title = el('h1','capture-title');
  placeholder.append(icon('camera'));
  preview.append(placeholder,status,counter,voice);
  const errorIcon = el('div','camera-blocked');
  errorIcon.append(icon('camera'));
  panel.append(errorIcon,title,message,label,preview,guide);
  const settings = devices(panel,a);
  const privacy = el('p','privacy','Your film stays on this laptop.');
  panel.append(controls,privacy);
  let video: HTMLVideoElement | null = null;

  return (next: FormState) => {
    if (next.phase !== 'record') return;
    settings(next);
    const { seconds, countdown, camera, inView, found } = next;
    const recording = seconds !== null, counting = countdown !== null, started = recording || counting;
    const blocked = camera === 'blocked';
    root.dataset.camera = camera;
    root.classList.toggle('sf-recording',recording);
    errorIcon.hidden = !blocked;
    preview.hidden = blocked;
    title.hidden = recording;
    label.hidden = !recording;
    privacy.hidden = started;
    if (next.video !== video) {
      video?.remove();
      video = next.video;
      if (video) {
        video.muted = true;
        video.playsInline = true;
        video.setAttribute('aria-label','Live camera');
        preview.prepend(video);
      }
    }
    placeholder.hidden = !!video;
    status.hidden = camera !== 'on';
    status.textContent = inView ? 'In view' : 'Move into view';
    status.classList.toggle('sf-visible',inView);
    title.textContent = blocked ? 'Camera unavailable' : camera === 'starting' ? 'Opening camera…' : 'Get ready';
    counter.hidden = !recording;
    counter.textContent = timeLabel(seconds ?? 0);
    guide.hidden = (blocked && !!next.message) || (recording && !next.hint);
    guide.textContent = blocked ? 'Allow camera access in the browser or upload a video.'
      : next.hint || (s.lesson.skill === 'pushup' ? 'Keep your shoulders and arms in view.'
        : s.match?.event.tip || (!inView || s.skill.group === 'Handles' || s.skill.id === 'shot' ? s.skill.setup : 'Record ' + quantity(s.lesson.attempts,s.skill) + ' with your whole body in view.'));
    live.hidden = !recording;
    count.textContent = String(found);
    unit.textContent = next.clean !== undefined && found
      ? next.unverified === found ? 'done · form partly seen' : 'done · ' + next.clean + ' clean'
      : s.skill.noun[found === 1 ? 0 : 1] + ' found';
    cue.textContent = next.hint?.startsWith('Step back') ? 'Step back'
      : !inView ? 'Move into view'
      : next.correction ? next.correction
      : s.lesson.id === s.skill.id + '-check' ? 'Keep going'
      : s.lesson.teaches.length <= 32 ? s.lesson.teaches : s.lesson.title;
    bigCount.hidden = !counting;
    bigCount.textContent = counting ? String(countdown) : '';
    control.hidden = camera === 'blocked' || started;
    // A solo player has to start the countdown before stepping away from the laptop.
    control.disabled = camera !== 'on' || started;
    stop.hidden = !recording;
    retry.hidden = camera !== 'blocked';
    cancel.hidden = !started;
  };
}

export function readingPanel(panel: HTMLElement, s: Phase<'reading'>, a: FormActions) {
  const title = el('h1','', 'Reading your video');
  const progress = el('progress','reading');
  progress.max = 1;
  progress.setAttribute('aria-label','Video analysis');
  const value = el('strong');
  const found = el('span','muted');
  const label = el('div','line');
  label.append(found,value);
  panel.append(title,progress,label,button('Cancel',()=>a.again(),'button'));
  return (next: FormState) => {
    if (next.phase !== 'reading') return;
    progress.value = Math.min(1,Math.max(0,next.done));
    value.textContent = Math.round(progress.value * 100) + '%';
    found.textContent = quantity(next.found,s.skill) + ' found';
  };
}
