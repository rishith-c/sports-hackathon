import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { useKeepAwake } from 'expo-keep-awake';
import type { ToStage } from '../link';
import { Flow } from './machine';
import { livePorts } from './ports';
import type { FlowActions, FlowState } from './types';

/** The whole app in one hook. Give it the 3D page, draw the state, call the actions. */
export function useFlow({ stage }: { stage: (m: ToStage) => void }): { state: FlowState; actions: FlowActions } {
  const send = useRef(stage);
  send.current = stage;
  const [flow] = useState(() => new Flow(livePorts((m) => send.current(m))));
  const state = useSyncExternalStore(flow.subscribe, () => flow.state);
  // The player is three metres away and touches nothing for a while.
  useKeepAwake();

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const beat = () => { flow.tick(); timer = setTimeout(beat, flow.pace); };
    beat();
    // 'inactive' also happens for a permission question, and must not stop the camera that asks it.
    const sub = AppState.addEventListener('change', (s) => flow.actions.setActive(s !== 'background'));
    return () => { clearTimeout(timer); sub.remove(); };
  }, [flow]);

  return { state, actions: flow.actions };
}
