import './ui/tokens.css';
import { AWAY } from './goal';
import { type Message, type Now, talk, type TalkAnswer } from './talk';
import { button, el, mount } from './ui/game';

type Act = NonNullable<TalkAnswer['act']>;
interface TalkOptions {
  /** What was played last, for the coach. */
  now(): Now;
  /** What the button under an answer says, or null when the page cannot do that. */
  offer(act: Act): string | null;
  onAct(act: Act): void;
  onBack(): void;
}

const CSS = `
.talk-list { flex: 1; min-height: 0; width: 100%; overflow: auto; display: flex; flex-direction: column; gap: 14px; margin: 24px 0; }
.talk-list > :first-child { margin-top: auto; }
.talk-list > div { max-width: 88%; font-size: 21px; line-height: 1.35; overflow-wrap: anywhere; }
.talk-list > [data-who=player] { align-self: end; padding: 12px 18px; border-radius: 20px; background: var(--lift-more); }
.talk-list small { display: block; margin-top: 4px; color: var(--soft); font-size: 17px; }
.talk-list .so-go { height: 52px; margin-top: 12px; font-size: 18px; }
.sp-talk .sp-back { margin-bottom: 28px; }
.talk-form { display: flex; gap: 14px; width: 100%; }
.so .talk-form input:focus-visible { outline-offset: -2.5px; }
.so .talk-form input { flex: 1; min-width: 0; height: 64px; padding: 0 24px; border-radius: 32px; background: var(--lift); font-size: 20px; }
.talk-note { margin-top: 14px; color: var(--soft); font-size: 17px; text-wrap: balance; }
`;
export const FROM = { astra: 'Astra', 'on-device': AWAY ? 'A model on our own computer' : 'The model on this Mac', saved: 'Saved answer, no AI' };

/** The conversation, until the page is loaded again. It is kept nowhere else. */
const said: (Message & { answer?: TalkAnswer })[] = [];
let styled = false;

/** Talk with the coach. An answer can offer a game or a path: it starts only when the player presses the button. */
export function talkScreen(host: HTMLElement, opts: TalkOptions): void {
  if (!styled) { styled = true; document.head.append(el('style', '', CSS)); }
  let asking: AbortController | null = null;
  const leave = (then: () => void) => { asking?.abort(); then(); };

  const list = el('div', 'talk-list'), input = el('input'), send = button('Send', 'so-go', () => {});
  list.setAttribute('aria-live', 'polite');
  Object.assign(input, { type: 'text', required: true, autocomplete: 'off', maxLength: 400, placeholder: 'What do you want to do?' });
  input.setAttribute('aria-label', 'Your message');
  input.onkeydown = (e) => e.stopPropagation();
  send.type = 'submit';
  const form = el('form', 'talk-form', input, send);

  const line = (m: (typeof said)[number]) => {
    const row = el('div', '', m.text), act = m.answer?.act, offer = act && opts.offer(act);
    row.dataset.who = m.who;
    if (m.answer) row.append(el('small', '', FROM[m.answer.source]));
    if (act && offer && m === said.at(-1)) row.append(button(offer, 'so-go', () => leave(() => opts.onAct(act))));
    return row;
  };
  const draw = () => {
    list.replaceChildren(...(said.length ? said.map(line) : [el('div', '', 'Tell me what you want to get better at, or name any exercise.')]));
    list.scrollTop = list.scrollHeight;
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || asking) return;
    const mine = (asking = new AbortController());
    input.value = '';
    send.disabled = true;
    said.push({ who: 'player', text });
    draw();
    const thinking = el('div', '', 'Thinking');
    list.append(thinking);
    list.scrollTop = list.scrollHeight;
    const answer = await talk(said.map(({ who, text: t }) => ({ who, text: t })), opts.now(), (words) => { thinking.textContent = words; }, mine.signal);
    if (mine.signal.aborted) return;
    said.push({ who: 'coach', text: answer.say, answer });
    asking = null;
    send.disabled = false;
    draw();
    input.focus();
  };

  mount(host, el('section', 'so sp-side sp-talk', el('div', 'so-glass sp-panel',
    button('Back', 'so-quiet sp-back', () => leave(opts.onBack)), el('h1', '', 'Your coach'), list, form,
    el('p', 'talk-note', `What you write, and the numbers of your last game, go to Astra at OpenAI. ${AWAY ? 'On the way they pass through our own computer.' : 'Without it, this Mac answers.'}`))));
  draw();
  input.focus();
}
