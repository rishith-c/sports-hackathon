import { brand, button, el, icon, mount, art } from './ui';
import runner from './runner.svg';
import './path.css';

export type GoalOptions = { busy: boolean; error?: string | null; onGoal(goal: string): void };
const examples = ['Jump further', 'Jump higher', 'Planks', 'Pull-ups', 'Push-ups', 'Curl-ups', 'Squats'];

/** Shared by home and standalone goal entry. Updating a draft never remounts its field. */
export function goalBox() {
  const box = el('div', 'sm-goal-box');
  const title = el('h1', '', 'What do you want to train?');
  const form = el('form', 'sm-form');
  const input = el('input');
  input.type = 'text';
  input.required = true;
  input.autocomplete = 'off';
  input.placeholder = 'Improve my broad jump';
  input.setAttribute('aria-label', 'Your training goal');
  input.onkeydown = event => event.stopPropagation();
  input.oninput = () => input.setCustomValidity('');
  const submit = el('button', 'sm-primary');
  submit.type = 'submit';
  submit.setAttribute('aria-label', 'Create session');
  const label = el('span', '', 'Build my game');
  submit.append(label, icon('arrow'));
  const field = el('label', 'sm-field');
  field.append(icon('target'), input);
  form.append(field, submit);

  const choices = el('div', 'sm-examples');
  for (const goal of examples) {
    choices.append(button(goal, 'sm-example', () => {
      input.value = goal;
      input.setCustomValidity('');
      input.focus();
      input.select();
    }));
  }
  const status = el('p', 'sm-status');
  status.setAttribute('role', 'status');
  box.append(title, form, choices, status);
  function update(opts: GoalOptions) {
    box.classList.toggle('sm-busy', opts.busy);
    form.setAttribute('aria-busy', String(opts.busy));
    input.readOnly = opts.busy;
    submit.disabled = opts.busy;
    label.textContent = opts.busy ? 'Building…' : 'Build my game';
    for (const choice of choices.querySelectorAll('button')) choice.disabled = opts.busy;
    status.classList.toggle('sm-error', !!opts.error && !opts.busy);
    status.textContent = opts.busy ? 'Preparing your session…' : opts.error ?? '';
    form.onsubmit = event => {
      event.preventDefault();
      if (opts.busy) return;
      const goal = input.value.trim();
      if (goal) opts.onGoal(goal);
      else {
        input.setCustomValidity('Enter a goal or choose an example.');
        input.reportValidity();
      }
    };
  }
  return { box, update };
}

const goals = new WeakMap<HTMLElement, ReturnType<typeof goalBox>>();

export function goalScreen(host: HTMLElement, opts: GoalOptions): void {
  let entry = goals.get(host);
  if (!entry || !host.contains(entry.box)) {
    entry = goalBox();
    goals.set(host, entry);
    const view = el('section', 'sm-page sm-goal');
    const wrap = el('div', 'sm-intro');
    wrap.append(art(runner, 'sm-runner'), entry.box);
    view.append(brand(), wrap);
    mount(host, view);
  }
  entry.update(opts);
  host.hidden = false;
}
