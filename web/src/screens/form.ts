import { chooseEvent, scorecard } from './competition';
import { playlistButton } from '../playlist';
import { EXERCISES } from '../contract';
import type { CourtView, FormActions, FormState, Inset, SkillInfo } from '../form/types';
import { streakOn, todayOn } from '../learn';
import { button, el, icon, stars } from './formUI';
import { playback } from './playback';
import { back, lessonPanel, readingPanel, recordPanel } from './capture';
import { matchingSkills } from './formStats';
import { resultPanel } from './gradeView';
import { aboutPath, pathId, realOf } from '../form/build';
import { playersFor, type Player } from '../form/players';
import './form.css';
import { library } from './library';
import { training, progressButton } from './training';

type Home = Extract<FormState, { phase: 'home' }>;

function masthead(s: FormState) {
  const header = el('header', 'header');
  const brand = el('a','brand','Somatic');
  brand.prepend(icon('logo'));
  if (s.phase === 'home') {
    brand.href = new URL(location.pathname.endsWith('/screens/preview.html') ? '../../' : './',document.baseURI).href;
    brand.setAttribute('aria-label','Somatic home');
    header.append(brand, playlistButton(), ...progressButton(s));
    return header;
  }
  const streak = el('span', 'counter', String(streakOn(s.progress, new Date()).days));
  streak.title = streak.textContent + ' day streak';
  streak.setAttribute('aria-label',streak.title);
  streak.prepend(icon('fire'));
  const xp = el('span','counter', s.progress.xp + ' XP');
  xp.prepend(icon('bolt'));
  header.append(brand, playlistButton(), streak, xp);
  return header;
}

function picker(s: Home, actions: FormActions) {
  const dialog = el('dialog', 'picker');
  dialog.setAttribute('aria-label', 'Choose a movement');
  const close = button('', () => dialog.close(), 'circle', 'close');
  close.setAttribute('aria-label','Close movements');
  const top = el('div','line');
  top.append(el('h2','','Choose a movement'),close);
  const field = el('label','search');
  const input = el('input');
  input.type = 'search';
  input.maxLength = 120;
  input.placeholder = 'Search ' + s.skills.length + ' movements';
  input.setAttribute('aria-label','Search movements');
  field.append(icon('search'),input);
  const list = el('div','options');
  let grading = false;
  function pick(skill: SkillInfo) {
    dialog.close();
    if (s.skill.id !== skill.id) actions.pick(skill.id);
    if (grading) actions.check();
  }
  function filter() {
    const matches = matchingSkills(s.skills, input.value);
    list.replaceChildren();
    for (const group of new Set(matches.map(k => k.group))) {
      list.append(el('h3', '', group));
      for (const skill of matches.filter(k => k.group === group)) {
        const opt = button(skill.name, () => pick(skill),'option');
        if (skill.id === s.skill.id) { opt.append(icon('check')); opt.setAttribute('aria-current','true'); }
        else if (skill.done) opt.append(el('span','muted',skill.done + ' / ' + skill.total));
        list.append(opt);
      }
    }
    const words = input.value.trim();
    if (words && !grading) {
      const own = button('Build lessons for “' + words + '”', () => { dialog.close(); actions.pick(pathId(words)); }, 'option');
      own.append(icon('arrow')); list.append(own);
    } else if (!matches.length) list.append(el('p','muted','No match. Try another movement.'));
    list.scrollTop = 0;
  }
  input.oninput = filter;
  input.onkeydown = e => { if (e.key === 'Enter') list.querySelector('button')?.click(); };
  dialog.append(top, field, list);
  dialog.onclick = e => {
    const r = dialog.getBoundingClientRect();
    if (e.target === dialog && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) dialog.close();
  };
  function browse(query = '') {
    input.value = query; filter(); dialog.showModal(); input.focus(); input.select();
  }
  const query = new URLSearchParams(location.search);
  if (query.has('check') && !query.has('skill') && !query.has('players')) {
    query.delete('check');
    history.replaceState(history.state, '', location.pathname + (query.size ? '?' + query : '') + location.hash);
    queueMicrotask(() => {
      if (!dialog.isConnected) return;
      grading = true;
      const title = top.querySelector('h2')!;
      title.textContent = 'Choose a movement to grade';
      dialog.addEventListener('close', () => { grading = false; title.textContent = 'Choose a movement'; }, { once: true });
      browse();
    });
  }
  const change = button(s.skill.name, () => browse(),'choose');
  change.setAttribute('aria-haspopup','dialog');
  change.title = 'Change movement';
  change.append(icon('angle'));
  const heading = el('h2'); heading.append(change);
  return {heading,dialog,browse};
}

function home(panel: HTMLElement, s: Home, a: FormActions) {
  const {heading,dialog,browse} = picker(s,a);
  const summary = el('div','summary');
  const meta = el('div','line');
  meta.append(heading,el('span','muted',s.skill.done + ' of ' + s.skill.total + ' lessons'));
  summary.append(meta);
  const about = aboutPath(s.skill.id);
  if (about) summary.append(el('p','cue',about));
  if (s.skill.best !== null) summary.append(el('p','best-form','Best form score ' + s.skill.best + ' / 100'));
  const check = button('Grade my form',() => a.check(),'primary','scan');
  const today = todayOn(s.progress,new Date());
  const daily = el('div','daily');
  const meter = el('progress');
  meter.max = today.goal;
  meter.value = today.xp;
  meter.setAttribute('aria-label','Daily XP goal');
  daily.append(meter,el('span','',today.reached ? 'Daily goal reached' : 'Today · ' + today.xp + ' of ' + today.goal + ' XP'));
  summary.append(check);
  if (a.compete) summary.append(button('Compete with a friend', () => chooseEvent(id => a.compete?.(id),s.skill.id),'button','target'));
  const progress = el('div','progress');
  const path = el('ol','path');
  for (const [i, {lesson, status, stars: earned}] of s.path.entries()) {
    const current = lesson.id === s.current;
    const bar = el('i');
    if (status === 'done') bar.className = 'sf-complete';
    progress.append(bar);
    const row = el('li');
    const b = button('', () => { if (status !== 'locked') a.choose(lesson.id); }, 'step');
    b.disabled = status === 'locked';
    const node = el('span','node');
    if (status === 'locked') node.append(icon('lock'));
    else if (status === 'done') node.append(icon('check'));
    else node.textContent = String(i+1);
    const text = el('span','description');
    text.append(el('strong','',lesson.title));
    b.append(node,text);
    if (current) {
      b.setAttribute('aria-current','step');
      text.append(el('small','','Start lesson · ' + lesson.teaches));
      b.append(icon('arrow'));
    } else if (earned) b.append(stars(earned));
    else b.append(el('span','reward',lesson.xp + ' XP'));
    row.append(b); path.append(row);
  }
  const lessons = el('section','lessons');
  lessons.setAttribute('aria-label','Lesson path');
  lessons.append(summary,progress,path,daily);
  panel.append(training(s,a,browse),lessons,dialog);
}

interface Screen {
  key: string;
  root: HTMLElement;
  panel: HTMLElement;
  message: HTMLElement;
  update?(s: FormState): void;
  dispose(): void;
}
const screens = new WeakMap<HTMLElement,Screen>();

function bounds({root,panel}: Screen): Inset {
  const rect = panel.getBoundingClientRect();
  const compact = root.clientWidth <= 760;
  const bar = root.querySelector<HTMLElement>('.sf-playback:not([hidden])');
  const live = root.querySelector<HTMLElement>('.sf-live:not([hidden])');
  const film = root.querySelector<HTMLElement>('.sf-film');
  const tools = root.querySelector<HTMLElement>('.sf-tools,.sf-review-tools,.sf-demo-label');
  const top = tools ? Math.ceil(tools.getBoundingClientRect().bottom) : 16;
  const footer = bar ?? live;
  const bottom = footer ? root.clientHeight - footer.getBoundingClientRect().top : (compact ? rect.height : 0) + 16;
  const right = film && !film.hidden ? root.clientWidth - film.getBoundingClientRect().left : 0;
  // The follow camera aims at the torso. Leave the shooting hand and ball clear at release.
  const reach = root.dataset.skill === 'shot' && bar ? Math.max(0, root.clientHeight - top - bottom) * .19 : 0;
  return { left: compact ? 0 : rect.right, right, top: top + reach, bottom };
}

function build(host: HTMLElement, s: FormState, a: FormActions, court: CourtView, key: string): Screen {
  const root = el('div','root');
  root.classList.add('so');
  root.dataset.phase = s.phase;
  root.dataset.skill = s.skill.id;
  const panel = el('section','panel');
  const message = el('p','message');
  message.setAttribute('role','status');
  panel.append(masthead(s));
  if (s.phase !== 'home') panel.append(back(s.match ? 'Leave match' : s.skill.name,a));
  if (s.match && (s.phase === 'lesson' || s.phase === 'result')) panel.append(scorecard(s.match, s.phase === 'result', a));
  if (s.match && (s.phase === 'reading' || s.phase === 'record')) panel.append(el('p','match-round',s.match.event.title + ' · Player ' + (s.match.player + 1) + ' · Round ' + s.match.round));
  panel.append(message);
  root.append(panel);
  let update: Screen['update'];
  if (s.phase === 'lesson') update = lessonPanel(panel,s,a);
  if (s.phase === 'record') update = recordPanel(root,panel,s,a,message);
  if (s.phase === 'reading') update = readingPanel(panel,s,a);
  const transport = s.phase === 'result' ? resultPanel(root,panel,s,a,court)
    : s.phase === 'home' || s.phase === 'lesson' ? playback(court) : null;
  if (transport) root.append(transport.el);
  if (transport && (s.phase === 'home' || s.phase === 'lesson')) {
    const tools = el('div','tools');
    const model = el('span','model');
    const label = el('span','demo','3D demo');
    const menu = el('select','select');
    menu.setAttribute('aria-label','Demonstration player');
    const options = playersFor(realOf(s.skill.id));
    const initial = s.phase === 'lesson' ? s.lesson.pro : s.player;
    menu.add(new Option('Default',''));
    for (const p of options) menu.add(new Option(p.name,p.id));
    menu.value = options.find(p => p.id === initial)?.id ?? '';
    tools.append(label,menu,model);
    root.append(tools);
    const demo = (profile: Player | null, skill: string) => {
      const pro = profile?.id ?? menu.value;
      root.dataset.skill = skill;
      let available = true;
      try {
        court.show(pro ? {pro,skill} : {demo:skill});
      } catch {
        // The library and 3D models can load independently. Never mislabel the previous player.
        court.pause();
        available = false;
      }
      const active = available && (!!pro || court.moments.length > 0 || EXERCISES.some(id => id === skill));
      transport.el.hidden = !active;
      label.textContent = active ? '3D demo' : 'Demo unavailable';
      model.textContent = active && profile ? profile.name : '';
      model.hidden = !model.textContent;
      menu.hidden = !!profile || !options.length;
      tools.classList.toggle('sf-plain',model.hidden && menu.hidden);
      transport.refresh();
      if (root.isConnected) court.inset(bounds(screen));
    };
    menu.onchange = () => demo(null,s.skill.id);
    demo(null,s.skill.id);
    if (s.phase === 'home') {
      const path = el('div','learn');
      home(path,s,a);
      library(panel,path,s,a,demo,court);
    }
  }
  host.replaceChildren(root);
  const screen: Screen = {key, root, panel, message, update, dispose: () => { observer.disconnect(); transport?.destroy(); }};
  const observer = new ResizeObserver(() => court.inset(bounds(screen)));
  observer.observe(root); observer.observe(panel);
  if (transport) observer.observe(transport.el);
  const live = root.querySelector('.sf-live');
  if (live) observer.observe(live);
  const video = root.querySelector('.sf-film');
  if (video) observer.observe(video);
  return screen;
}

/** Draw one phase over the gym without disturbing a live camera or a focused control. */
export function drawForm(host: HTMLElement, state: FormState, actions: FormActions, court: CourtView): Inset {
  const key = [state.phase, state.skill.id, state.match?.player, state.match?.round, 'lesson' in state ? state.lesson.id : '',
    state.phase === 'home' || state.phase === 'lesson' ? state.player : ''].join('/');
  let screen = screens.get(host);
  if (!screen || key !== screen.key || !host.contains(screen.root)) {
    screen?.dispose();
    screen = build(host,state,actions,court,key);
    screens.set(host, screen);
  }
  screen.message.hidden = !state.message;
  if (screen.message.textContent !== (state.message ?? '')) screen.message.textContent = state.message;
  screen.update?.(state);
  return bounds(screen);
}
