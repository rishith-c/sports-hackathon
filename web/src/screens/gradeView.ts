import type { CourtView, FormActions, FormState, StatRow } from '../form/types';
import { button, el, icon, stars } from './formUI';
import { bestAttempt, measured, quantity, target } from './formStats';
import { playback } from './playback';
import { upload } from './capture';

type Result = Extract<FormState, {phase:'result'}>;

function report(s: Result) {
  const table = el('table','stats');
  const head = table.createTHead().insertRow();
  const body = table.createTBody();
  const title = el('th','','Measurement');
  const mine = el('th','','Set median');
  head.append(title,mine,el('th','','Target'));
  const entries = s.rows.map(({stat}) => {
    const row = body.insertRow();
    const label = el('th','',stat.label);
    label.scope = 'row';
    const value = el('td');
    const marker = el('span','range-note');
    const cell = el('td');
    cell.append(document.createTextNode(target(stat)),marker);
    if (stat.points === 0) label.append(el('span','range-note','Extra'));
    row.append(label,value,cell);
    return { value, marker };
  });
  const section = el('section','numbers');
  const tools = el('div','line');
  const selection = el('select','measure-select');
  selection.setAttribute('aria-label','Measurements to show');
  const noun = s.skill.noun[0];
  selection.add(new Option('Whole set','set'));
  selection.add(new Option('This ' + noun,'one'));
  tools.append(el('h2','','Measurements'),selection);
  const note = el('p','footnote');
  section.append(tools,table,note);
  let chosen = 0;
  function render() {
    const single = selection.value === 'one';
    const attempt = s.attempts[chosen].attempt;
    mine.textContent = single ? noun[0].toUpperCase() + noun.slice(1) + ' ' + (chosen + 1) : 'Median';
    entries.forEach(({ value,marker }, i) => {
      const {stat,you,ok} = s.rows[i];
      const v = single ? attempt.values[stat.id] : you;
      const check = single ? s.attempts[chosen].checks.find(c => c.stat.id === stat.id)?.ok : ok;
      const valid = v != null && Number.isFinite(v);
      value.textContent = measured(v,stat);
      const graded = stat.points > 0 && valid && check != null;
      value.classList.toggle('sf-outside', graded && check === false);
      marker.textContent = !graded ? '' : check ? 'In range' : 'Outside';
    });
    note.textContent = single ? 'Values for the selected ' + noun + '.' : 'Middle value across visible attempts. Extra measurements do not affect your grade.';
  }
  selection.onchange = render;
  const extra = s.rows.filter(r => r.spread !== null || r.stat.pros);
  if (extra.length) section.append(comparisons(extra));
  return {
    section,
    select(i: number) {
      chosen = i;
      render();
    },
  };
}

function comparisons(rows: StatRow[]) {
  const details = el('details','comparisons');
  const hasPros = rows.some(row => row.stat.pros);
  details.append(el('summary','',hasPros ? 'Consistency and pro references' : 'Consistency'));
  const table = el('table','stats');
  const head = table.createTHead().insertRow();
  head.append(el('th','','Measurement'),el('th','','Spread'));
  if (hasPros) head.append(el('th','','Klay'),el('th','','Ray'));
  const body = table.createTBody();
  for (const {stat,spread} of rows) {
    const row = body.insertRow();
    row.append(el('th','',stat.label),el('td','',spread === null ? '—' : measured(spread,stat)));
    if (hasPros) for (const who of ['klay','ray'] as const) {
      row.append(el('td','',stat.pros ? measured(stat.pros[who],stat) : '—'));
    }
  }
  details.append(table,el('p','footnote','Spread is the standard deviation across attempts. A smaller value means more consistent form.' +
    (hasPros ? ' Pro values come from reconstructed shots.' : '')));
  return details;
}

function feedback(panel: HTMLElement, s: Result) {
  const { score, earned, fix, good } = s;
  const badge = el('div','grade');
  const number = el('h1','',score === null ? 'Not seen' : String(score));
  if (score !== null) number.append(el('span','out-of',' / 100'));
  badge.append(number);
  if (earned.measured) {
    const awards = el('div','awards');
    awards.append(stars(earned.stars),el('strong','','+' + earned.xp + ' XP'));
    badge.append(awards);
  }
  panel.append(el('p','kicker', 'Form grade · ' + quantity(s.attempts.length,s.skill)),badge);
  if (!earned.measured || score === null) {
    panel.append(el('p','guide','The video didn’t show enough to grade your form. ' + s.skill.setup));
    return;
  }
  if (earned.streakGrew || earned.newBest || earned.leveledUp) {
    const milestones = [earned.newBest && 'New best', earned.streakGrew && earned.streak + '-day streak',
      earned.leveledUp && 'Level ' + earned.level].filter(Boolean);
    panel.append(el('p','milestone',milestones.join(' · ')));
  }
  if (fix) {
    const focus = el('section','fix');
    focus.append(el('span','kicker','Next time'),el('h2','',fix.title),el('p','fix-cue',fix.cue),el('p','muted',fix.fact));
    if (fix.how.length) {
      const more = el('details');
      const steps = el('ol','how');
      for (const instruction of fix.how) steps.append(el('li','',instruction));
      more.append(el('summary','','How to practise'),steps);
      focus.append(more);
    }
    panel.append(focus);
  }
  if (good) {
    const highlight = el('p','highlight',good);
    highlight.prepend(icon('check'));
    panel.append(highlight);
  }
}

/** app.ts starts with the highest-scoring attempt, preserving source order on a tie. */
export function resultPanel(root: HTMLElement, panel: HTMLElement, s: Result, a: FormActions, court: CourtView) {
  if (!s.attempts.length) {
    panel.append(el('h1','','Try another take'));
    if (!s.message) panel.append(el('p','guide','No complete movement was visible. ' + s.skill.setup));
    const actions = el('div','actions');
    actions.append(button('Try again',()=>a.again(),'primary','retry'),upload(a));
    panel.append(actions);
    return null;
  }
  feedback(panel,s);
  const actions = el('div','actions');
  if (s.next) {
    const next = button('Next lesson',()=>a.next(),'primary');
    next.append(icon('arrow'));
    const text = (s.earned.unlocked === s.next.id ? 'Unlocked · ' : 'Up next · ') + s.next.title;
    actions.append(el('p','muted',text), next);
  }
  actions.append(button('Try again',()=>a.again(),s.next ? 'button' : 'primary','retry'));
  panel.append(actions);
  const stats = report(s);
  panel.append(stats.section);

  let film: HTMLVideoElement | undefined;
  if (s.film) {
    film = el('video','film');
    film.muted = true;
    film.playsInline = true;
    film.preload = 'auto';
    film.src = s.film;
    film.setAttribute('aria-label','Your recorded video');
    root.append(film);
    film.onerror = () => {
      film!.hidden = true;
      panel.insertBefore(el('p','message','Video replay unavailable. You can still review the tracked movement.'),stats.section);
    };
  }
  const transport = playback(court,film);
  const tools = el('div','review-tools');
  const attempts = el('select','select');
  attempts.setAttribute('aria-label','Replay attempt');
  const [noun] = s.skill.noun;
  const name = noun[0].toUpperCase() + noun.slice(1);
  const best = bestAttempt(s.attempts);
  for (const [i,g] of s.attempts.entries()) {
    const mark = g.score === null ? 'Not seen' : g.score + '/100';
    attempts.add(new Option(name + ' ' + (i+1) + ' · ' + mark,String(i)));
  }
  attempts.selectedIndex = best;
  const beside = el('select','select');
  beside.setAttribute('aria-label','Compare with a pro');
  beside.add(new Option('Just me',''));
  beside.add(new Option('With Klay Thompson','klay'));
  beside.add(new Option('With Ray Allen','ray'));
  beside.value = s.lesson.pro ?? '';
  tools.append(attempts,beside);
  root.append(tools);
  function select(show: boolean) {
    const index = attempts.selectedIndex;
    const attempt = s.attempts[index].attempt;
    const compare = s.skill.id === 'shot' && attempt.moments.some(m => m.label === 'Release');
    beside.hidden = !compare;
    stats.select(index);
    if (show) {
      const pro = beside.value === 'klay' || beside.value === 'ray' ? beside.value : null;
      court.show({attempt,beside:compare ? pro : null});
      transport.refresh();
    }
  }
  attempts.onchange = beside.onchange = () => select(true);
  select(false);
  return transport;
}
