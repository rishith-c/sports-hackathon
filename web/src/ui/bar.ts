import { playlistButton } from '../playlist';
import { type Progress, streakOn } from '../learn';
import './tokens.css';
import './bar.css';

/** The top bar of every page except the game. It has its own place in the page, so its marker can glide while the page under it changes. */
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
  const status = air?.status ?? 'no-bridge', { days, doneToday } = streakOn(progress, now);
  return {
    tab: TABS.find(([id]) => id === page)?.[0] ?? null,
    air: status === 'moving' && worn ? `AirPods ${worn}` : AIR[status], live: status === 'moving',
    days: String(days), dayWord: days === 1 ? 'day' : 'days', kept: days > 0 && doneToday, xp: String(progress.xp),
    stats: `Streak ${days} ${days === 1 ? 'day' : 'days'}, ${progress.xp} XP. Open Progress`,
  };
}

const ICONS = {
  flame: '<path d="M12.4 1.6c.9 4.6-3.7 6-3.7 10.3 0 1 .3 1.7.8 2.3-.1-2 1.3-3 2.5-4.5 3 2 5.6 4.5 5.6 8 0 3.2-2.5 5.2-5.7 5.2-3.9 0-6.9-2.7-6.9-6.8C5 10.2 11.3 7.6 12.4 1.6Z" fill="currentColor"/>',
  bolt: '<path d="M13.6 1.5 4.7 13.3h6l-1.3 9.2 9.9-12.6h-6.5l.8-8.4Z" fill="currentColor"/>',
  bud: '<path d="M9.4 2.4a5.8 5.8 0 0 1 5.8 5.8v11.2a2.2 2.2 0 0 1-4.4 0v-5.6A5.8 5.8 0 1 1 9.4 2.4Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
};
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...inside: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); e.className = cls; e.append(...inside); return e;
}
function icon(name: keyof typeof ICONS) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = ICONS[name]; // only the fixed drawings above
  return s;
}
const press = (cls: string, click: () => void, ...inside: (Node | string)[]) => { const b = el('button', cls, ...inside); b.type = 'button'; b.onclick = click; return b; };
const write = (e: Node, text: string) => { if (e.textContent !== text) e.textContent = text; };
const current = (e: Element, on: boolean) => { if (on) e.setAttribute('aria-current', 'page'); else e.removeAttribute('aria-current'); };

/** Put it in document.body: a page clears its own host, and the bar has to stay. */
export function topBar(host: HTMLElement, on: { go(to: Page): void }) {
  const name = press('bar-name', () => on.go('learn'), 'Somatic'); name.setAttribute('aria-label', 'Somatic, home');
  const tabs = new Map(TABS.map(([id, word]) => [id, press(`bar-tab bar-${id}`, () => on.go(id), word)]));
  const mark = el('i', 'bar-mark'), nav = el('nav', 'bar-tabs', ...tabs.values(), mark); nav.setAttribute('aria-label', 'Pages');
  const airWord = el('span'), air = press('bar-air', () => on.go('pods'), icon('bud'), airWord);
  const days = el('b'), dayWord = el('span'), xp = el('b'), streak = el('span', 'bar-stat', icon('flame'), days, dayWord);
  const stats = press('bar-stats', () => on.go('progress'), streak, el('span', 'bar-stat', icon('bolt'), xp, ' XP'));
  const view = el('header', 'so bar', name, nav, el('div', 'bar-right', playlistButton(), air, stats));
  view.hidden = true;
  host.append(view);

  let tab: Tab | null = null, placed = false;
  /** The line under the open page. It glides from tab to tab, and is simply there the first time and after a new window size. */
  function place(glide: boolean) {
    const t = tab && tabs.get(tab);
    mark.style.opacity = t ? '1' : '0';
    if (!t || !t.offsetWidth) { placed = false; return; }
    mark.classList.toggle('glide', glide && placed);
    mark.style.transform = `translateX(${t.offsetLeft}px) scaleX(${t.offsetWidth / 100})`;
    placed = true;
  }
  const sized = new ResizeObserver(() => place(false)); sized.observe(nav);

  return {
    draw(s: BarState) {
      view.hidden = !s.page;
      if (!s.page) return;
      const v = barView(s);
      if (v.tab !== tab || !placed) { tab = v.tab; tabs.forEach((b, id) => current(b, id === tab)); place(true); }
      current(air, s.page === 'pods'); air.classList.toggle('live', v.live); write(airWord, v.air);
      write(days, v.days); write(dayWord, ` ${v.dayWord}`); write(xp, v.xp); streak.classList.toggle('kept', v.kept);
      if (stats.getAttribute('aria-label') !== v.stats) stats.setAttribute('aria-label', v.stats);
    },
    leave() { sized.disconnect(); view.remove(); },
  };
}
