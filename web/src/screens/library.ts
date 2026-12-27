import { PLAYERS, playerOf, type Player } from '../form/players';
import type { FormActions, FormState, SkillInfo } from '../form/types';
import { button, el, icon } from './formUI';
import './library.css';

type Home = Extract<FormState, { phase: 'home' }>;
type Demo = (player: Player | null, skill: string) => void;

/** The number and plain uniform colours are supplied by the local player library. */
function jersey(p: Player) {
  const badge = el('span','jersey',p.number);
  badge.style.setProperty('--jersey',p.look.jersey);
  badge.style.setProperty('--trim',p.look.trim);
  badge.setAttribute('aria-hidden','true');
  return badge;
}

function playerSkills(p: Player, skills: SkillInfo[]) {
  return p.skills.flatMap(id => skills.filter(k => k.id === id));
}

function matches(p: Player, skills: SkillInfo[], query: string) {
  const clean = (v: string) => v.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,'');
  const index = [p.name, p.short, p.number, p.known, ...p.teaches, ...p.skills, ...skills.map(k => k.name)].map(clean);
  return query.trim().split(/\s+/).every(word => index.some(text => text.includes(clean(word))));
}

/** Keep the path and list mounted. Returning from a profile restores search and scroll. */
export function library(panel: HTMLElement, path: HTMLElement, s: Home, a: FormActions, demo: Demo) {
  const tabs = el('nav','tabs');
  tabs.setAttribute('aria-label','Explore Somatic');
  const learn = button('Learn',() => navigate(false),'tab','target');
  const players = button('Players',() => navigate(true),'tab','players');
  tabs.append(learn,players);
  const directory = el('section','library');
  const search = el('label','search');
  const input = el('input');
  input.type = 'search';
  input.placeholder = 'Search players or skills';
  input.maxLength = 120;
  input.setAttribute('aria-label','Search players');
  search.append(icon('search'),input);
  const list = el('div','roster');
  const profile = el('section','profile');
  directory.append(search,list);
  panel.append(tabs,path,directory,profile);
  directory.hidden = profile.hidden = true;
  learn.setAttribute('aria-pressed','true');
  players.setAttribute('aria-pressed','false');
  let pathScroll = 0, listScroll = 0;

  function navigate(browse: boolean) {
    if (!profile.hidden) demo(null,s.skill.id);
    if (!path.hidden) pathScroll = panel.scrollTop;
    if (!directory.hidden) listScroll = panel.scrollTop;
    profile.hidden = true;
    directory.hidden = !browse;
    path.hidden = browse;
    learn.setAttribute('aria-pressed', String(!browse));
    players.setAttribute('aria-pressed', String(browse));
    panel.scrollTop = browse ? listScroll : pathScroll;
    if (browse) input.focus({ preventScroll: true });
  }

  function detail(p: Player, skills: SkillInfo[], first: SkillInfo, origin: HTMLElement) {
    listScroll = panel.scrollTop;
    directory.hidden = true;
    profile.hidden = false;
    const back = button('All players',() => {
      navigate(true);
      origin.focus({ preventScroll: true });
    },'back','back');
    const heading = el('div','player-heading');
    heading.append(jersey(p),el('h1','',p.name));
    const movements = el('div','player-skills');
    let selected = first;
    function select(k: SkillInfo) {
      selected = k;
      for (const b of movements.children) b.setAttribute('aria-pressed',String(b.getAttribute('data-id') === k.id));
      demo(p,k.id);
    }
    for (const k of skills) {
      const choice = button(k.name,() => select(k),'skill-chip');
      choice.dataset.id = k.id;
      movements.append(choice);
    }
    const copy = button('Copy this player',() => {
      // FormSession.copy remembers a player across skills. Pick also opens the right path.
      const skill = selected.id;
      navigate(false);
      a.copy(p.id);
      a.pick(skill);
    },'primary','target');
    const tips = el('ol','player-tips');
    for (const tip of p.learn) tips.append(el('li','',tip));
    const facts = el('div','facts');
    for (const fact of p.facts) {
      const line = el('div','line');
      const source = el('a','source',fact.value);
      if (/^https?:\/\//i.test(fact.source)) {
        source.href = fact.source;
        source.target = '_blank';
        source.rel = 'noopener noreferrer';
        source.setAttribute('aria-label',fact.label + ' ' + fact.value + ' · Source');
        source.append(icon('external'));
      }
      line.append(el('span','muted',fact.label),source);
      facts.append(line);
    }
    profile.replaceChildren(back,heading,el('p','player-known',p.known),movements,copy,
      el('h2','','What to try'),tips,facts,el('p','basis',p.basis));
    panel.scrollTop = 0;
    select(first);
    back.focus({ preventScroll:true });
  }

  function filter() {
    const groups = new Map<string, HTMLElement[]>();
    for (const p of PLAYERS) {
      const skills = playerSkills(p,s.skills);
      if (!matches(p,skills,input.value)) continue;
      for (const group of p.teaches) {
        const options = skills.filter(k => k.group === group);
        if (!options.length) continue;
        const first = options.find(k => k.id === s.skill.id) ?? options[0];
        const card = button('',() => detail(p,skills,first,card),'player-card');
        const words = el('span','player-description');
        words.append(el('strong','',p.name),el('span','',p.known));
        card.append(jersey(p),words,icon(p.id === s.player ? 'check' : 'arrow'));
        if (!groups.has(group)) groups.set(group,[]);
        groups.get(group)!.push(card);
      }
    }
    list.replaceChildren();
    for (const [group,cards] of groups) list.append(el('h2','',group),...cards);
    if (!groups.size) list.append(el('p','muted','No match. Try a name, number or skill.'));
  }
  input.oninput = filter;
  input.onkeydown = e => { if (e.key === 'Enter') list.querySelector('button')?.click(); };
  profile.onkeydown = e => { if (e.key === 'Escape') profile.querySelector('button')?.click(); };
  filter();

  // A link from Somatic's main path may land directly on the roster.
  const query = new URLSearchParams(location.search);
  if (query.has('players')) {
    navigate(true);
    query.delete('players');
    const rest = query.toString();
    history.replaceState(history.state,'',location.pathname + (rest ? '?' + rest : '') + location.hash);
  }
  const model = playerOf(s.player ?? '');
  if (model?.skills.includes(s.skill.id)) {
    const copying = el('div','copying');
    const clear = button('',() => a.copy(null),'circle','close');
    clear.setAttribute('aria-label','Stop copying ' + model.name);
    copying.append(jersey(model),el('span','','Learning from ' + model.short),clear);
    path.querySelector('.sf-summary')?.before(copying);
  }
}
