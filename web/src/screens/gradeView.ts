import type { CourtView, FormActions, FormState, StatRow } from '../form/types';
import { button, el, icon, stars } from './formUI';
import { coaching, comparisonOptions, referenceValue, teacherKey, type Comparison } from './compare';
import { bestAttempt, measured, quantity, target } from './formStats';
import { playback } from './playback';
import { upload } from './capture';
import './compare.css';

type Result = Extract<FormState, {phase:'result'}>;

function report(s: Result) {
  const table = el('table','stats');
  const head = table.createTHead().insertRow();
  const body = table.createTBody();
  const title = el('th','','Measurement');
  const mine = el('th','','Set median');
  const reference = el('th','','Target');
  head.append(title,mine,reference);
  const basis = el('p','footnote');
  const entries = s.rows.map(({stat}) => {
    const row = body.insertRow();
    const label = el('th','',stat.label);
    label.scope = 'row';
    const value = el('td');
    const marker = el('span','range-note');
    const cell = el('td');
    const range = el('span','range-note');
    const other = el('span');
    cell.append(other,marker);
    label.append(range);
    if (stat.points === 0) label.append(el('span','range-note',stat.from === 'airpods' ? 'AirPods · Extra' : 'Extra'));
    row.append(label,value,cell);
    return { value, marker, other, range };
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
  section.append(tools,table,basis,note);
  if (s.rows.some(r => r.stat.from === 'airpods')) {
    section.append(el('p','footnote','AirPods measurements don’t affect your grade.'));
  }
  let chosen = 0, comparison: Comparison;
  let changed = false;
  function render() {
    const single = selection.value === 'one';
    const attempt = s.attempts[chosen].attempt;
    mine.textContent = single ? noun[0].toUpperCase() + noun.slice(1) + ' ' + (chosen + 1) : 'Median';
    reference.textContent = comparison.column ?? 'Target';
    basis.hidden = !comparison.basis;
    basis.textContent = comparison.basis ?? '';
    entries.forEach(({ value,marker,other,range }, i) => {
      const {stat,you,ok} = s.rows[i];
      const v = single ? attempt.values[stat.id] : you;
      const check = single ? s.attempts[chosen].checks.find(c => c.stat.id === stat.id)?.ok : ok;
      const valid = v != null && Number.isFinite(v);
      value.textContent = measured(v,stat);
      if (comparison.column) {
        const ref = referenceValue(stat,comparison);
        other.textContent = ref === null && typeof comparison.beside === 'string' ? '—' : measured(ref,stat);
        range.textContent = stat.low || stat.high ? 'Target · ' + target(stat) : '';
        // A range result is always about the player, never the reference.
        value.append(marker);
      } else {
        range.textContent = '';
        other.textContent = target(stat);
        other.after(marker);
      }
      range.hidden = !range.textContent;
      const graded = stat.points > 0 && valid && check != null;
      value.classList.toggle('sf-outside', graded && check === false);
      marker.textContent = !graded ? '' : check ? 'In range' : 'Outside';
    });
    note.textContent = single ? 'Values for the selected ' + noun + '.' : 'Middle value across visible attempts. Extra measurements do not affect your grade.';
  }
  selection.onchange = () => { changed = true; render(); };
  const extra = s.rows.filter(r => r.spread !== null);
  if (extra.length) section.append(consistency(extra));
  return {
    section,
    select(i: number, choice: Comparison) {
      chosen = i;
      comparison = choice;
      if (!changed) selection.value = choice.column ? 'one' : 'set';
      render();
    },
  };
}

function consistency(rows: StatRow[]) {
  const details = el('details','comparisons');
  details.append(el('summary','','Consistency'));
  const table = el('table','stats');
  const head = table.createTHead().insertRow();
  head.append(el('th','','Measurement'),el('th','','Spread'));
  const body = table.createTBody();
  for (const {stat,spread} of rows) {
    const row = body.insertRow();
    row.append(el('th','',stat.label),el('td','',spread === null ? '—' : measured(spread,stat)));
  }
  details.append(table,el('p','footnote','Spread is the standard deviation across attempts. A smaller value means more consistent form.'));
  return details;
}

function feedback(panel: HTMLElement, s: Result) {
  const { score, earned, fix, good } = s;
  const badge = el('div','grade');
  const frontOnly = score === null && s.attempts.some(g => g.attempt.frontDepth != null);
  const number = el('h1','',frontOnly ? (s.clean ?? 0) + ' clean' : score === null ? 'Not seen' : String(score));
  if (score !== null) number.append(el('span','out-of',' / 100'));
  badge.append(number);
  if (!s.match && earned.measured) {
    const awards = el('div','awards');
    awards.append(stars(earned.stars),el('strong','','+' + earned.xp + ' XP'));
    badge.append(awards);
  }
  const recap = s.clean === undefined ? quantity(s.attempts.length,s.skill)
    : s.attempts.length + ' done' + (s.unverified === s.attempts.length ? '' : ' · ' + s.clean + ' clean');
  panel.append(el('p','kicker', 'Form grade · ' + recap),badge);
  if (s.clean !== undefined && s.unverified) {
    panel.append(el('p','muted', 'The camera only saw part of your form on ' + quantity(s.unverified, s.skill) + '.'));
  }
  if (frontOnly) {
    const cue = s.corrections?.find(Boolean);
    if (cue) panel.append(el('p','fix-cue',cue));
    panel.append(el('p','guide','From the front we can check depth. Record side-on to measure your elbow angle and body line.'));
    return;
  }
  if (!earned.measured || score === null) {
    panel.append(el('p','guide','The video didn’t show enough to grade your form. ' + s.skill.setup));
    return;
  }
  if (!s.match && (earned.streakGrew || earned.newBest || earned.leveledUp)) {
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
  if (!s.match?.marks[s.match.player]) {
    actions.append(button('Try again',()=>a.again(),s.next ? 'button' : 'primary','retry'));
    panel.append(actions);
  }
  const selectedCue = el('section','coach-review');
  selectedCue.setAttribute('role', 'status');
  panel.querySelector('.sf-grade')!.after(selectedCue);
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
  const best = s.match?.marks[s.match.player]?.index ?? bestAttempt(s.attempts);
  for (const [i,g] of s.attempts.entries()) {
    const mark = g.score !== null ? g.score + '/100' : g.attempt.frontDepth == null ? 'Not seen'
      : s.corrections?.[i] ? 'Try again' : 'Clean';
    attempts.add(new Option(name + ' ' + (i+1) + ' · ' + mark,String(i)));
  }
  attempts.selectedIndex = best;
  const beside = el('select','select');
  beside.setAttribute('aria-label','Compare with');
  const compareLabel = el('label','compare-with');
  compareLabel.append(el('span','','Beside you'),beside);
  tools.append(attempts,compareLabel);
  root.append(tools);

  let index = best;
  let choices = comparisonOptions(s,index);
  function populate(key: string) {
    beside.replaceChildren(...choices.map(option => new Option(option.label,option.key)));
    beside.value = choices.find(o => o.key === key)?.key ?? '';
  }
  function select(show = true) {
    const choice = choices[beside.selectedIndex] ?? choices[0];
    const g = s.attempts[index];
    if (show) {
      court.show({attempt:g.attempt,beside:choice.beside});
      transport.refresh();
    }
    stats.select(index,choice);
    const review = coaching(g,choice,s.corrections?.[index]);
    const who = choice.beside ? ' with ' + (choice.column ?? choice.label) : '';
    selectedCue.replaceChildren(el('h2','',name + ' ' + (index + 1) + who));
    const pair = review.pairCard;
    if (pair) {
      const strip = el('div','pair-values');
      for (const [label, value] of [['You',pair.you],[pair.teacher,pair.example]]) {
        const cell = el('div');
        cell.append(el('span','',label),el('b','',value));
        strip.append(cell);
      }
      selectedCue.append(el('p','pair-label',pair.label),strip);
    }
    if (review.right) {
      const match = el('strong','matched','On target');
      match.prepend(icon('check'));
      selectedCue.append(match);
      if (!pair || review.cue) selectedCue.append(el('p','',review.right));
    }
    if (review.cue) {
      selectedCue.append(el('strong','',review.cue));
      if (!pair && review.difference) selectedCue.append(el('p','',review.difference));
    }
    if (review.how) selectedCue.append(el('p','watch',review.how));
    if (!review.right && !review.cue) selectedCue.append(el('p','','This angle didn’t show enough for a comparison.'));
    const mark = review.mark;
    if (mark && choice.beside) {
      const pause = button('Compare at ' + mark.label.toLowerCase(), () => {
        court.pause();
        court.seek(mark.t);
      },'button');
      selectedCue.append(pause);
    }
  }
  attempts.onchange = () => {
    // If the user chooses the other side of a pair, swap the two athletes.
    const key = beside.value === 'attempt-' + attempts.selectedIndex ? 'attempt-' + index : beside.value;
    index = attempts.selectedIndex;
    choices = comparisonOptions(s,index);
    populate(key);
    select();
  };
  beside.onchange = () => select();
  // Session resolves the copied player on the lesson, except for player-specific drills.
  populate(teacherKey(choices,s.lesson.pro,s.player));
  select(true);
  return transport;
}
