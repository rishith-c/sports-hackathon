import type { Reading, Readings } from '../app/readings';
import { METRICS } from '../contract';
import { formatMetric, metricName } from '../screens/stats';
import './readings.css';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, ...items: (Node | string)[]) {
  const e = document.createElement(tag);
  e.append(...items);
  return e;
}

/** Keep hidden joints out of the list and report uncertainty alongside the relevant dimension. */
export function readingFacts(r: Reading) {
  const { rep, exercise, jump } = r;
  const facts: [string, string][] = [];
  for (const k of METRICS) {
    const n = rep[k];
    if (n == null) continue;
    const off = k === 'distanceCm' ? jump?.distanceErrorCm : k === 'heightCm' ? jump?.heightError : null;
    const label = k === 'lowAngle' && r.move && exercise !== 'pushup' && exercise !== 'squat' ? 'Joint angle'
      : metricName(k, exercise === 'pushup' ? 'pushup' : 'squat');
    facts.push([label, formatMetric(k, n) + (off != null && off > 0 ? ` ± ${Math.ceil(off)} cm` : '')]);
  }
  const front = rep.front;
  if (front?.depth != null) facts.push(['Depth toward level arms', `${Math.round(front.depth * 100)}%`]);
  if (front?.flare != null) facts.push(['Elbow flare', `${Math.round(front.flare)}°`]);
  return facts;
}

function entry(r: Reading) {
  const { rep, astra } = r;
  const stamp = new Date(r.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const what = r.move ?? ({ broadjump: 'Broad jump', highjump: 'Vertical jump', punch: 'Punch' }[r.exercise] ?? r.title);
  const facts = readingFacts(r);
  const main = facts.find(([label]) => label === (r.exercise === 'broadjump' ? 'Distance' : 'Jump height'));
  const details = el('details', el('summary', el('strong', `${what} · ${rep.n}`), el('span', main?.[1] ?? ''), el('time', stamp)));
  const source = { airpods: 'AirPods', both: 'Camera and AirPods', camera: 'Camera' }[rep.seenBy];
  details.append(el('p', [r.title !== what ? r.title : '', source].filter(Boolean).join(' · ')));
  const list = el('dl');
  for (const [label, value] of facts) list.append(el('dt', label), el('dd', value));
  if (facts.length) details.append(list);
  if (rep.flaw) details.append(el('p', rep.flaw));
  if (r.firstAstra) details.append(el('p', 'First correction · ', r.firstAstra.fix || r.firstAstra.say));
  if (astra) {
    const v = astra.verdict;
    const tag = v?.real === false ? 'Not counted' : v?.clean === true ? 'Clean' : v?.clean === false ? 'Try again' : '';
    const section = el('section', el('strong', tag ? `Astra · ${tag}` : 'Astra'));
    for (const line of new Set([v?.reason, astra.good, astra.fix || astra.say, astra.why, astra.drill])) {
      if (line) section.append(el('p', line));
    }
    details.append(section);
  } else details.append(el('p', 'No Astra note for this try.'));
  return details;
}

export function historyButton(readings: Readings): HTMLElement {
  const button = el('button', 'Reading history');
  button.type = 'button';
  button.className = 'so-quiet prog-study';
  button.setAttribute('aria-haspopup', 'dialog');
  button.onclick = () => {
    const close = el('button', 'Close');
    close.className = 'so-quiet';
    const dialog = el('dialog', el('header', el('h2', 'Reading history'), close));
    dialog.className = 'so reading-history';
    dialog.setAttribute('aria-label', 'Reading history');
    close.onclick = () => dialog.close();
    dialog.onclose = () => dialog.remove();
    dialog.onkeydown = e => e.stopPropagation();
    const rows = [...readings.rows].reverse();
    if (readings.failed) dialog.append(el('p', 'This browser couldn’t save your readings. New attempts may disappear when you leave.'));
    if (!rows.length) dialog.append(el('p', 'Complete a recorded attempt to see your measurements here. Practice stays out of your history.'));
    else {
      dialog.append(el('p', 'Recent attempts on this device. ± shows how far a measurement could be off.'));
      const earlier = el('button', 'Show earlier attempts');
      earlier.className = 'so-quiet';
      function batch() {
        earlier.remove();
        for (const r of rows.splice(0, 12)) dialog.append(entry(r));
        if (rows.length) dialog.append(earlier);
      }
      earlier.onclick = batch;
      batch();
      dialog.querySelector('details')!.open = true;
    }
    document.body.append(dialog);
    dialog.showModal();
  };
  return button;
}
