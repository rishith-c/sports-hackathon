import { PLAYERS, playerOf, type Player } from '../form/players';
import type { CourtView, FormActions, FormState, SkillInfo } from '../form/types';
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

function watchFor(moment: string, tips: string[], skill: string) {
  const targets: Record<string, [RegExp, string]> = {
    Dip: [/dip|bend|load/i, skill === 'shot' ? 'Watch how the knees bend as the ball comes down.' : 'Watch the hips lower as the arms swing back.'],
    Push: [/push|pound|low/i, 'Watch the wrist press down while the knees stay bent.'],
    Return: [/return|back up/i, 'Watch how the hand comes back up, ready for the next push.'],
    Top: [/high|hips/i, skill.includes('jump') ? 'Notice where the arms are at the top of the jump.' : 'Compare the height of the wrist with the hips.'],
    'Arm back': [/elbow|arm back/i, 'Look at the elbow before the throwing arm comes forward.'],
    Step: [/step|stride/i, 'Watch the opposite foot step toward the target.'],
    Set: [/elbow|set point|forehead/i, 'Look at the elbow and how the ball lines up above the hand.'],
    Release: [/release|let go|way up/i, skill === 'shot' ? 'Watch when the hand lets go relative to the jump.' : 'Follow the hand forward as the arm straightens.'],
    Landing: [/land|balance/i, 'Look at where the feet land and how the knees bend.'],
    'Take-off': [/push|swing/i, 'Watch how the arms rise as the legs straighten.'],
  };
  const target = targets[moment];
  return target ? tips.find(t => target[0].test(t)) ?? target[1] : 'Notice the hand position and knee bend here. Match this position before moving on.';
}

function matches(p: Player, skills: SkillInfo[], query: string) {
  const clean = (v: string) => v.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,'');
  const index = [p.name, p.short, p.number, p.known, ...p.teaches, ...p.skills, ...skills.map(k => k.name)].map(clean);
  return query.trim().split(/\s+/).every(word => index.some(text => text.includes(clean(word))));
}

/** Keep the path and list mounted. Returning from a profile restores search and scroll. */
export function library(panel: HTMLElement, path: HTMLElement, s: Home, a: FormActions, demo: Demo, court: CourtView) {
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
    const lesson = el('section','watch-steps');
    const watch = el('p','watch-tip');
    watch.setAttribute('role','status');
    let selected = first;
    function select(k: SkillInfo) {
      selected = k;
      for (const b of movements.children) b.setAttribute('aria-pressed',String(b.getAttribute('data-id') === k.id));
      demo(p,k.id);
      const stages = court.moments.filter(m => m.label !== 'Rim');
      lesson.replaceChildren();
      if (!stages.length) return;
      const row = el('div','player-skills');
      const steps = k.id === p.skills[0] ? p.learn : [];
      watch.textContent = 'Pick a moment to pause the demo.';
      for (const mark of stages.slice(0, 5)) {
        const stop = button(mark.label, () => {
          court.pause();
          court.seek(mark.t);
          for (const b of row.children) b.setAttribute('aria-pressed',String(b === stop));
          watch.textContent = watchFor(mark.label, steps, k.id);
        },'skill-chip');
        stop.setAttribute('aria-pressed','false');
        row.append(stop);
      }
      row.append(button('Replay', () => {
        for (const b of row.children) b.setAttribute('aria-pressed','false');
        court.seek(0);
        court.play();
        watch.textContent = 'Watch the whole movement, then try it yourself.';
      },'skill-chip'));
      lesson.append(el('h2','','Watch ' + p.short + ' step by step'),row,watch);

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
    profile.replaceChildren(back,heading,el('p','player-known',p.known),movements,lesson,copy,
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
