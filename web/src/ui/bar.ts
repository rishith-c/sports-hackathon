import { playlistButton } from '../playlist';
import { type Progress, streakOn } from '../learn';
import './tokens.css';
import './bar.css';

/** The top bar of every page except the game. It has its own place in the page, so it stands still while the page under it changes. */
export type Tab = 'learn' | 'sports' | 'progress' | 'athlete';
export type Page = Tab | 'pods';
export interface BarState {
  /** The open page. Null hides the bar, for a game. */
  page: Page | null;
  /** From the AirPods reader. Null when it is not used at all. */
  air: { status: keyof typeof AIR } | null;
  /** Where they are worn, in words that follow "AirPods": "in your ears", "on your wrist". */
  worn?: string | null;
  progress: Progress; now: Date;
}

const TABS: [Tab, string][] = [['learn', 'Learn'], ['sports', 'Sports'], ['progress', 'Progress'], ['athlete', 'Athlete']];
const AIR = { 'no-bridge': 'AirPods off', 'not-allowed': 'AirPods need a yes', 'no-airpods': 'AirPods not in', paused: 'AirPods paused', moving: 'AirPods live' };

/** The words in the bar. */
export function barView({ page, air, worn, progress, now }: BarState) {
  const status = air?.status ?? 'no-bridge', { days } = streakOn(progress, now);
  return {
    tab: TABS.find(([id]) => id === page)?.[0] ?? null,
    air: status === 'moving' && worn ? `AirPods ${worn}` : AIR[status], live: status === 'moving',
    days: `${days} ${days === 1 ? 'day' : 'days'}`, xp: `${progress.xp} XP`,
    stats: `Streak ${days} ${days === 1 ? 'day' : 'days'}, ${progress.xp} XP. Open Progress`,
  };
}

const BUD = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.4 2.4a5.8 5.8 0 0 1 5.8 5.8v11.2a2.2 2.2 0 0 1-4.4 0v-5.6A5.8 5.8 0 1 1 9.4 2.4Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...inside: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); e.className = cls; e.append(...inside); return e;
}
const press = (cls: string, click: () => void, ...inside: (Node | string)[]) => { const b = el('button', cls, ...inside); b.type = 'button'; b.onclick = click; return b; };
const write = (e: Node, text: string) => { if (e.textContent !== text) e.textContent = text; };
const current = (e: Element, on: boolean) => { if (on) e.setAttribute('aria-current', 'page'); else e.removeAttribute('aria-current'); };
const label = (e: Element, text: string) => { if (e.getAttribute('aria-label') !== text) e.setAttribute('aria-label', text); };

/** Put it in document.body: a page clears its own host, and the bar has to stay. */
export function topBar(host: HTMLElement, on: { go(to: Page): void }) {
  const name = press('bar-name', () => on.go('learn'), 'Somatic'); name.setAttribute('aria-label', 'Somatic, home');
  const tabs = new Map(TABS.map(([id, word]) => [id, press(`bar-tab bar-${id}`, () => on.go(id), word)]));
  const nav = el('nav', 'bar-tabs', ...tabs.values()); nav.setAttribute('aria-label', 'Pages');
  const air = press('bar-air', () => on.go('pods')); air.innerHTML = BUD;
  const days = el('span'), xp = el('span'), stats = press('bar-stats', () => on.go('progress'), days, xp);
  const view = el('header', 'so bar', name, nav, el('div', 'bar-right', playlistButton(), air, stats));
  view.hidden = true;
  host.append(view);

  return {
    draw(s: BarState) {
      view.hidden = !s.page;
      if (!s.page) return;
      const v = barView(s);
      tabs.forEach((b, id) => current(b, id === v.tab)); current(air, s.page === 'pods');
      air.classList.toggle('live', v.live); label(air, v.air); air.title = v.air;
      write(days, v.days); write(xp, v.xp); label(stats, v.stats);
    },
    leave() { view.remove(); },
  };
}
