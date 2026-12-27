import type { FormActions, FormState } from '../form/types';
import { realOf } from '../form/build';
import { HEIGHTS } from '../form/session';
import { el } from './formUI';

function settingsLine(title: string, field: HTMLInputElement | HTMLSelectElement) {
  const row = el('label', 'field');
  row.append(el('span','',title), field);
  return row;
}

/** Settings survive countdowns, framing changes and bridge updates without replacing the inputs. */
export function devices(panel: HTMLElement, a: FormActions) {
  const group = el('div','devices');
  const cameras = el('select','select');
  const source = settingsLine('Camera', cameras);
  cameras.onchange = () => a.useCamera(cameras.value);

  const height = el('input','height');
  height.type = 'number';
  height.inputMode = 'decimal';
  height.placeholder = 'cm';
  height.step = 'any';
  height.min = String(HEIGHTS[0]);
  height.max = String(HEIGHTS[1]);
  height.onchange = () => {
    if (height.reportValidity()) {
      if (height.value) height.value = String(Math.round(height.valueAsNumber));
      a.setHeight(height.value ? height.valueAsNumber : null);
    }
  };
  height.onkeydown = e => { if (e.key === 'Enter') height.blur(); };
  const scale = settingsLine('Your height (cm)',height);
  const reason = el('p','footnote','Height lets us estimate broad jump distance.');

  const wear = el('select','select');
  wear.add(new Option('Off',''));
  wear.add(new Option('In my ears','ears'));
  const hand = new Option('In shooting hand','hand');
  wear.add(hand);
  wear.onchange = () => a.wear(wear.value === 'hand' || wear.value === 'ears' ? wear.value : null);
  const air = settingsLine('AirPods',wear);
  const status = el('p','pod-status');
  status.setAttribute('role','status');
  const placement = el('p','pod-tip');
  const grading = el('p','footnote','The camera grades your form. AirPods add extra measurements.');
  group.append(source,scale,reason,air,status,placement,grading);
  panel.append(group);

  let cameraKey = '';
  return (s: FormState) => {
    const recording = s.phase === 'record';
    const started = recording && (s.countdown !== null || s.seconds !== null);
    const choices = recording ? s.cameras ?? [] : [];
    source.hidden = !choices.length || started;
    if (!source.hidden && recording) {
      const key = JSON.stringify(choices);
      if (key !== cameraKey) {
        cameraKey = key;
        cameras.replaceChildren(...choices.map((c,i) => new Option(c.label || 'Camera ' + (i+1),c.id)));
      }
      if (s.cameraId != null) cameras.value = s.cameraId;
      cameras.disabled = s.camera === 'starting';
    }
    scale.hidden = reason.hidden = started || realOf(s.skill.id) !== 'broadjump' || typeof a.setHeight !== 'function';
    if (!scale.hidden && document.activeElement !== height && height.validity.valid) height.value = s.height == null ? '' : String(s.height);
    const pod = s.airpods;
    air.hidden = started || !pod;
    status.hidden = !pod?.place;
    placement.hidden = !pod?.place || started;
    grading.hidden = started || !pod || (!recording && !pod.place);
    if (pod) {
      const release = s.skill.id === 'shot' || s.skill.id === 'throw';
      const which = s.skill.id === 'throw' ? 'throwing' : 'shooting';
      const dribble = s.skill.group === 'Handles';
      const handLabel = dribble ? 'On dribbling wrist' : release ? 'In ' + which + ' hand' : 'In hand';
      if (hand.text !== handLabel) hand.text = handLabel;
      hand.disabled = !(release || dribble);
      if (wear.value !== (pod.place ?? '')) wear.value = pod.place ?? '';
      const connected = pod.status === 'streaming' && !!pod.place;
      status.classList.toggle('sf-connected',connected);
      const description = !pod.place ? '' : connected ? 'Connected' :
        pod.status === 'no-airpods' ? 'No readings yet. Check your AirPods.' : 'Start the AirPods app on this Mac';
      if (status.textContent !== description) status.textContent = description;
      const tip = pod.place === 'hand'
        ? dribble ? 'Secure one AirPod at your dribbling wrist. Keep the other in its case. Only that wrist is measured.'
          : release ? 'Hold one AirPod in your ' + which + ' hand, stem along your palm. Keep the other in its case.'
          : 'Switch to “In my ears” for this movement.'
        : 'Wear both AirPods to measure head tilt' + (s.skill.group === 'Jumps' ? ' and landing impact.' : '.');
      if (placement.textContent !== tip) placement.textContent = tip;
    }
    group.hidden = source.hidden && scale.hidden && air.hidden && status.hidden;
  };
}
