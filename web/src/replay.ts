import { type JumpClip, type Rule } from './contract';
import { Marks, type Fix } from './cloud/marks';
import type { FromStage } from '../../mobile/src/link';
import './replay.css';

type Moment = Extract<FromStage, { k: 'moment' }>['at'];
const FIXES = ['lowAngle', 'armSwing', 'extendAngle', 'landAngle'] as const;
const canShow = (m: Rule['metric']): m is Fix['metric'] => (FIXES as readonly string[]).includes(m);

export interface Told {
  /** The rule this jump broke, to show what to change. */
  bad?: Rule;
  /** The best jump before this one, in centimetres. */
  best?: number;
  /** The whole show. Without it: only slow and up to the number, under 5 seconds. */
  full: boolean;
  moment(at: Moment | 'number'): void;
}

/** One measured jump as one shot: real speed, slow with its marks, the number, and the one thing to change. */
export class Replay {
  readonly view: Marks;
  readonly full: boolean;
  private labels = new Map<string, HTMLElement>();
  private box = document.createElement('div');

  constructor(readonly clip: JumpClip, { bad, best, full, moment }: Told) {
    this.full = full;
    const says = { takeoff: 'takeoff', top: 'top', landing: 'land', number: 'number', done: 'end' } as const;
    this.view = new Marks(clip, { moment: (m) => { if (m in says) moment(says[m as keyof typeof says]); } });
    this.view.best = best;
    const is = bad && clip.rep[bad.metric];
    if (full && bad && is != null && canShow(bad.metric)) this.view.fix = { metric: bad.metric, is, want: bad.value };
    this.box.className = 'marks so';
  }

  /** Call it once the court shows the view. Short: from the slow part on. */
  start(host: HTMLElement, short = !this.full) {
    this.view.clock = short ? this.view.slow : 0;
    host.append(this.box);
    const step = () => { if (!this.box.isConnected) return; this.write(); requestAnimationFrame(step); };
    step();
  }
  stop() { this.box.remove(); }

  private write() {
    for (const [name, w] of Object.entries(this.view.words())) {
      let d = this.labels.get(name);
      if (!d) { d = document.createElement('span'); d.className = name; this.labels.set(name, d); this.box.append(d); }
      const text = w.text ?? { unit: 'cm', best: 'Your best', angle: `${w.value}°`, example: 'Example' }[name] ?? '';
      if (d.textContent !== text) d.textContent = text;
      d.style.opacity = String(w.on);
      if (name === 'unit') d.style.fontSize = `${w.s * 0.1}px`;
      const up = name === 'unit' ? '-84%' : name === 'best' && w.align === 'middle' ? '25%' : '-50%';
      d.style.transform = `translate(${w.x}px, ${w.y}px) translate(${{ start: '0', middle: '-50%', end: '-100%' }[w.align]}, ${up})`;
    }
  }
}
