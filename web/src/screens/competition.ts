import { EVENTS, finished, type Match } from '../form/competition';
import type { FormActions } from '../form/types';
import { button, el, icon } from './formUI';
import './competition.css';

/** Same event menu in Sports and in a movement's form studio. */
export function chooseEvent(start: (event: string) => void, current?: string) {
  const modal = el('dialog', 'events');
  modal.classList.add('so');
  modal.setAttribute('aria-label', 'Compete with a friend');
  const top = el('div','event-head');
  const close = button('Close', () => modal.close(), 'button');
  top.append(el('h2','','Compete'), close);
  const list = el('div','event-list');
  for (const e of [...EVENTS].sort((a,b) => Number(b.id === current) - Number(a.id === current))) {
    const item = button('', () => { modal.close(); start(e.id); }, 'event');
    const words = el('span');
    words.append(el('strong','',e.title),el('span','',e.goal));
    item.append(words,el('span','event-unit', e.unit),icon('arrow'));
    list.append(item);
  }
  modal.append(top, el('p','','Two players, one camera. Take turns. First to win two rounds wins the match.'), list);
  modal.onclose = () => modal.remove();
  document.body.append(modal);
  modal.showModal();
}

export function scorecard(m: Match, result: boolean, actions: FormActions) {
  const card = el('section','match');
  const mark = m.marks[m.player], done = finished(m);
  const text = !result ? 'Player ' + (m.player + 1) + ' to go'
    : !mark ? 'Try this turn again'
    : m.outcome === 'tie' ? 'Too close to call'
    : m.outcome === null ? 'Player ' + (m.player + 1) + ' sets the mark'
    : 'Player ' + (m.outcome + 1) + (done ? ' wins the match' : ' wins the round');
  const heading = el('h2','',text);
  heading.setAttribute('role','status');
  card.append(el('p','match-round',m.event.title + ' · Round ' + m.round + ' · First to 2'),heading);
  const board = el('div','match-board');
  for (const i of [0,1] as const) {
    const line = el('div','match-line'), reading = m.marks[i];
    line.dataset.active = String(result && m.outcome !== null ? i === m.outcome : i === m.player);
    const name = el('span','', 'Player ' + (i+1));
    const stars = el('span','wins');
    stars.setAttribute('aria-label', m.points[i] + ' rounds won');
    for (let win = 0; win < 2; win++) {
      const dot = el('i');
      dot.dataset.won = String(m.points[i] > win);
      stars.append(dot);
    }
    const unit = m.event.unit;
    const value = reading ? (unit === 'm/s' ? reading.value.toFixed(1) : String(reading.value))
      + (reading.error != null ? ' ± ' + reading.error : '') + ' ' + unit : '—';
    line.append(name,stars,el('strong','',value));
    board.append(line);
  }
  card.append(board);
  const note = m.event.unit === 'pts' ? m.event.goal : m.event.goal + ' · Camera estimate';
  card.append(el('p','match-note',note));
  if (result && mark) {
    const go = done ? 'Rematch' : m.outcome === null ? 'Player ' + (m.player === 0 ? 2 : 1) + '’s turn' : 'Next round';
    if (m.outcome === 'tie') card.append(el('p','match-note','No point awarded. Take another round.'));
    card.append(button(go,() => done ? actions.compete?.(m.event.id) : actions.passTurn?.(),'primary',done ? 'retry' : 'arrow'));
    if (done) card.append(button('Choose another event', () => chooseEvent(id => actions.compete?.(id))));
  }
  return card;
}
