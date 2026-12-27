import { art, brand, el, icon, mount } from './ui';
import runner from './runner.svg';

type GoalOptions = { busy: boolean; error?: string | null; onGoal(goal: string): void };

const examples = [
  ['weight', 'Improve my push-ups'],
  ['bolt', 'Get stronger legs'],
  ['timer', 'Slow down my squats'],
] as const;

function createGoal() {
  const view = el('section', 'sm-page sm-goal');
  const content = el('div', 'sm-intro');
  const title = el('h1', '', 'What’s your goal?');
  const subtitle = el('p', 'sm-subtitle');
  subtitle.setAttribute('role', 'status');

  const form = el('form', 'sm-form');
  const field = el('label', 'sm-field');
  const input = el('input');
  input.type = 'text';
  input.required = true;
  input.autocomplete = 'off';
  input.placeholder = 'I want to…';
  input.setAttribute('aria-label', 'Your exercise goal');
  // Typing a goal must not trigger the basketball page's single-key shortcuts.
  input.onkeydown = event => event.stopPropagation();
  input.oninput = () => input.setCustomValidity('');
  field.append(icon('target'), input);

  const submit = el('button', 'sm-primary');
  const label = el('span', '', 'Build my game');
  submit.type = 'submit';
  submit.append(label, icon('arrow'));
  form.append(field, submit);

  const choices = el('div', 'sm-examples');
  for (const [symbol, goal] of examples) {
    const button = el('button', 'sm-example', goal);
    button.prepend(icon(symbol));
    button.type = 'button';
    button.onclick = () => {
      input.value = goal;
      input.setCustomValidity('');
      input.focus();
      input.setSelectionRange(goal.length, goal.length);
    };
    choices.append(button);
  }

  const error = el('p', 'sm-error');
  error.setAttribute('role', 'alert');
  content.append(art(runner, 'sm-runner'), title, subtitle, form, choices, error);
  view.append(brand(), content);

  function update(opts: GoalOptions) {
    view.classList.toggle('sm-busy', opts.busy);
    form.setAttribute('aria-busy', String(opts.busy));
    input.readOnly = opts.busy;
    submit.disabled = opts.busy;
    for (const button of choices.querySelectorAll('button')) button.disabled = opts.busy;
    label.textContent = opts.busy ? 'Building…' : 'Build my game';
    subtitle.textContent = opts.busy ? 'AI is writing your game…' : 'Turn your push-ups or squats into a game.';
    error.textContent = opts.error ?? '';
    form.onsubmit = event => {
      event.preventDefault();
      if (opts.busy) return;
      const goal = input.value.trim();
      if (goal) opts.onGoal(goal);
      else {
        input.setCustomValidity('Type a goal or pick one below.');
        input.reportValidity();
      }
    };
  }
  return { view, update };
}

const goals = new WeakMap<HTMLElement, ReturnType<typeof createGoal>>();

export function goalScreen(host: HTMLElement, opts: GoalOptions): void {
  let screen = goals.get(host);
  if (!screen || screen.view.parentNode !== host) {
    screen = createGoal();
    goals.set(host, screen);
    mount(host, screen.view);
  }
  screen.update(opts);
  host.hidden = false;
}
