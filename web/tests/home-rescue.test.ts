import { afterEach, expect, it, vi } from 'vitest';
import { savedPath } from '../src/goal';
import { newProgress } from '../src/learn';
import { dayPlan, startDays, tickWarmUp } from '../src/learn/days';
import { homeScreen, type HomeOptions } from '../src/ui/home';

class Element {
  className = ''; textContent = ''; disabled = false; hidden = false; isConnected = true;
  parentNode?: Element;
  classList = { toggle() {}, remove() {} };
  onclick?: () => void;
  constructor(readonly tag: string) {}
  setAttribute() {}
  append(...children: (Element | string)[]) {
    for (const child of children) {
      if (typeof child === 'string') this.textContent += child;
      else child.parentNode = this;
    }
  }
  replaceChildren(...children: Element[]) { this.append(...children); }
}

afterEach(() => vi.unstubAllGlobals());

function screen() {
  const elements: Element[] = [];
  const createElement = (tag: string) => { const node = new Element(tag); elements.push(node); return node; };
  vi.stubGlobal('document', { createElement, createElementNS: () => createElement('svg') });
  vi.stubGlobal('addEventListener', vi.fn());
  vi.stubGlobal('removeEventListener', vi.fn());
  const disconnect = vi.fn();
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect = disconnect; });
  const raf = vi.fn();
  vi.stubGlobal('requestAnimationFrame', raf);
  const host = new Element('main') as unknown as HTMLElement;
  const now = new Date(2026, 11, 27, 16), path = savedPath('Jump further');
  const progress = startDays(newProgress(), path, now), plan = dayPlan(path, progress, now);
  const show = vi.fn(), onStep = vi.fn();
  const opts: HomeOptions = {
    units: [], progress, plan, now, by: 'Saved path.', busy: false, onLesson() {}, onGoal() {}, onPlan() {}, onStep,
    world: { set: vi.fn(), show } as unknown as HomeOptions['world'],
  };
  const draw = (patch: Partial<HomeOptions> = {}) => homeScreen(host, { ...opts, ...patch });
  draw();
  const node = (name: string) => elements.find((el) => el.className === name)!;
  return { node, draw, plan, show, onStep, raf, disconnect, next: dayPlan(path, tickWarmUp(progress, plan, now), now) };
}

it('keeps the untracked warm-up idle, identifies the saved path and advances with a native button', () => {
  const { node, draw, plan, show, onStep, next } = screen();
  expect(plan.today.step?.kind).toBe('warmup');
  expect(show.mock.calls).toEqual([[null]]);
  expect(node('home-far').textContent).toContain('Tracking starts in the lesson. Saved path.');
  const start = node('home-start');
  expect(start).toMatchObject({ tag: 'button', hidden: false, disabled: false });
  expect(start.textContent).toContain('Continue');
  start.onclick?.();
  expect(onStep).toHaveBeenCalledWith(plan.today.step);
  draw({ plan: next });
  expect(next.today.step?.lesson).toBeTruthy();
  expect(start.textContent).toBe('Start');
  expect(node('home-far').textContent).toBe('Saved path.');
  start.onclick?.();
  expect(onStep).toHaveBeenLastCalledWith(next.today.step);
});

it('does not leave invisible controls enabled while planning or keep moving the runway after exit', () => {
  const { node, draw, raf, disconnect } = screen();
  draw({ busy: true });
  expect(node('home-start').disabled).toBe(true);
  expect(node('home-plan').disabled).toBe(true);
  draw();
  expect(node('home-start').disabled).toBe(false);
  node('so home').parentNode = new Element('exit');
  raf.mock.calls[0][0]();
  expect(disconnect).toHaveBeenCalledOnce();
  expect(raf).toHaveBeenCalledOnce();
});
