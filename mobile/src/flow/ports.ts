import AsyncStorage from '@react-native-async-storage/async-storage';
import { listenToAirPods } from '../../modules/airpods-motion';
import { analyzeClip, onClip, watchBody } from '../../modules/body-pose';
import { cueIdFor, planPath, savedPath } from '../ai';
import { feel } from '../feel';
import type { ToStage } from '../link';
import type { FeelEvent, FlowPorts } from './types';

function react(e: FeelEvent) {
  switch (e.k) {
    case 'rep':
      if (e.good) feel.repGood(); else feel.repMissed(null);
      if (e.left === 1) feel.lastOne(); else if (e.good) feel.count(e.rep);
      break;
    case 'cue': feel.cue(cueIdFor(e.text)); break;
    case 'measured': feel.measured(e.cm, e.best); break;
    case 'setDone': feel.setDone(e.rest); break;
    case 'restOver': feel.restOver(); break;
    case 'gameDone': feel.gameDone(); break;
    case 'lost': feel.cantSeeYou(); break;
    case 'moment': feel.moment(e.at); break;
    case 'stop': feel.stop(); break;
  }
}

/** The real phone: camera, AirPods, Apple's AI, sounds and storage. The only file in flow/ that imports native code. */
export function livePorts(stage: (m: ToStage) => void): FlowPorts {
  void feel.prepare();
  return {
    body: (o, on, fail) => watchBody(on, fail, { exercise: o.exercise, heightCm: o.bodyHeightCm ?? undefined }),
    airpods: (on, fail) => {
      try { return listenToAirPods(on); } catch { fail('AirPods motion does not work here.'); return () => {}; }
    },
    onFilm: (on) => onClip((c) => on({ uri: c.uri })),
    readFilm: analyzeClip,
    planPath,
    savedPath: (goal) => savedPath(goal),
    stage,
    feel: react,
    countdown: (on) => { void feel.countdown(on); return () => feel.stop(); },
    store: { get: (k) => AsyncStorage.getItem(k), set: (k, v) => AsyncStorage.setItem(k, v) },
  };
}
