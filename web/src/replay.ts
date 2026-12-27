import { type JumpClip, type Rule } from './contract';
import { Marks, type Fix } from './cloud/marks';
import { score } from './cloud/marks-time';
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
  private from = 0;
  private labels = new Map<string, HTMLElement>();
  private box = document.createElement('div');

  constructor(clip: JumpClip, { bad, best, full, moment }: Told) {
    const says = { takeoff: 'takeoff', top: 'top', landing: 'land', number: 'number', done: 'end' } as const;
    this.view = new Marks(clip, { moment: (m) => { if (m in says) moment(says[m as keyof typeof says]); } });
    this.view.best = best;
    const is = bad && clip.rep[bad.metric];
    if (full) { if (bad && is != null && canShow(bad.metric)) this.view.fix = { metric: bad.metric, is, want: bad.value }; }
    else {
      const { frames, takeoff, top, land } = clip;
      this.from = score({ first: frames[0].t, last: frames[frames.length - 1].t, takeoff, top, land, high: clip.exercise === 'highjump', fix: null }).beat.slow ?? 0;
    }
    this.box.className = 'marks so';
  }

  /** Call it once the court shows the view. */
  start(host: HTMLElement) {
    this.view.clock = this.from;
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
