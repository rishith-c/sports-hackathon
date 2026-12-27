import type { FormActions, FormState } from '../form/types';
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
  wear.add(new Option('In ears','ears'));
  wear.add(new Option('In hand','hand'));
  wear.onchange = () => a.wear(wear.value === 'hand' || wear.value === 'ears' ? wear.value : null);
  const air = settingsLine('AirPods',wear);
  const status = el('p','footnote');
  status.setAttribute('role','status');
  group.append(source,scale,reason,air,status);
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
    scale.hidden = reason.hidden = started || s.skill.id !== 'broadjump' || typeof a.setHeight !== 'function';
    if (!scale.hidden && document.activeElement !== height && height.validity.valid) height.value = s.height == null ? '' : String(s.height);
    const pod = s.airpods;
    air.hidden = started || !pod;
    status.hidden = !pod?.place;
    if (pod) {
      wear.value = pod.place ?? '';
      const description = pod.status === 'streaming' ? 'AirPods connected' :
        pod.status === 'no-airpods' ? 'AirPods not detected. Camera only.' : 'No AirPods readings yet.';
      if (status.textContent !== description) status.textContent = description;
    }
    group.hidden = source.hidden && scale.hidden && air.hidden && status.hidden;
  };
}
