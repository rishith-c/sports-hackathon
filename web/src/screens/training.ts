import { levelOf, streakOn, todayOn } from '../learn';
import type { FormActions, FormState } from '../form/types';
import { pathId } from '../form/build';
import { formDoor } from '../form/door';
import { button, el, icon } from './formUI';
import { matchingSkills } from './formStats';

type Home = Extract<FormState,{phase:'home'}>;

/** The form room uses the same saved progress as the main lesson path. */
export function progressButton(s: Home) {
  const now = new Date(), p = s.progress;
  const level = levelOf(p.xp), daily = todayOn(p,now), days = streakOn(p,now).days;
  const details = el('dialog','progress-dialog');
  details.setAttribute('aria-label','Your progress');
  const close = button('',() => details.close(),'circle','close');
  close.setAttribute('aria-label','Close progress');
  const title = el('div','line');
  title.append(el('h2','','Level ' + level.level),close);
  const bar = el('progress','level');
  bar.max = level.needed; bar.value = level.into;
  bar.setAttribute('aria-label','Level progress');
  details.append(title,bar,el('p','muted',level.into + ' of ' + level.needed + ' XP'));
  const achievements = [
    ['Today',daily.xp + ' of ' + daily.goal + ' XP'],
    ['Form lessons',s.skills.reduce((n,k) => n + k.done,0) + ' of ' + s.skills.reduce((n,k) => n + k.total,0)],
    ['Stars',String(Object.values(p.lessons).reduce((n,k) => n + k.stars,0))],
    ['Longest streak',p.bestStreak + (p.bestStreak === 1 ? ' day' : ' days')],
  ];
  for (const [label,value] of achievements) {
    const row = el('div','line');
    row.append(el('span','muted',label),el('strong','',value));
    details.append(row);
  }
  const open = button('',() => details.showModal(),'my-progress');
  open.setAttribute('aria-label','Your progress');
  open.setAttribute('aria-haspopup','dialog');
  const ring = el('span','goal-ring');
  ring.style.setProperty('--part',Math.min(1,daily.xp/daily.goal) + 'turn');
  open.append(icon('fire'),String(days),icon('bolt'),p.xp + ' XP',ring);
  open.title = days + ' day streak · ' + daily.xp + ' of ' + daily.goal + ' XP today';
  return [open,details];
}

/** A course by name, or lessons built for any goal. */
export function training(s: Home, a: FormActions, browse: (query?: string) => void) {
  const box = el('section','training');
  const form = el('form','find-path');
  const input = el('input');
  input.type = 'search';
  input.placeholder = 'QB throw, golf, pull-ups';
  input.setAttribute('aria-label','Your training goal');
  input.maxLength = 160;
  const go = el('button','find','Find path');
  go.type = 'submit';
  go.append(icon('arrow'));
  form.append(input,go);
  const suggestions = el('div','shortcuts');
  const status = el('p','goal-status');
  status.setAttribute('role','status');
  function choose(id: string) {
    if (s.skill.id !== id) a.pick(id);
    else {
      input.value = '';
      status.textContent = s.skill.name + ' is your current path.';
      box.parentElement?.querySelector<HTMLButtonElement>('.sf-step[aria-current]')?.focus();
    }
  }
  for (const [key,label] of [
    ['shot','Jump shot'],['pound','Dribbling'],['broadjump','Broad jump'],
    ['highjump','Vertical jump'],['pushup','Push-ups'],['squat','Squats'],
  ]) {
    if (!s.skills.some(k => k.id === key)) continue;
    const item = button(label,() => choose(key),'shortcut');
    item.setAttribute('aria-pressed',String(key === s.skill.id || (key === 'pound' && s.skill.group === 'Handles')));
    suggestions.append(item);
  }
  const all = button('More',() => browse(),'shortcut','angle');
  all.setAttribute('aria-label','More movements');
  all.setAttribute('aria-haspopup','dialog');
  suggestions.append(all);
  input.oninput = () => { status.replaceChildren(); };
  form.onsubmit = event => {
    event.preventDefault();
    const query = input.value.trim();
    if (!query) return browse();
    // The same way as from home: a course that is always there, or lessons built for these words.
    const door = new URLSearchParams(formDoor(query)?.split('?')[1] ?? ''), skill = door.get('skill'), player = door.get('player');
    if (skill) { choose(skill); if (player) a.copy(player); return; }
    const matches = matchingSkills(s.skills,query);
    if (matches.length === 1) return choose(matches[0].id);
    if (matches.length > 1) return browse(query);
    choose(pathId(query));
  };
  box.append(el('h1','','What do you want to get better at?'),form,suggestions,status);
  return box;
}
