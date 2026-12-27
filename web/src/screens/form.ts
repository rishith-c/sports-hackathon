import type { CourtView, FormActions, FormState, Inset } from '../form/types';
import './form.css';

/** Draws one phase of the app over the gym and says how many pixels it covers. */
export function drawForm(host: HTMLElement, state: FormState, _actions: FormActions, _court: CourtView): Inset {
  host.textContent = state.phase;
  return { top: 0, bottom: 0, left: 0, right: 0 };
}
