import { leapTo, quicker, type Demo } from './demos';

/** How a player from the library does a movement that is not a shot. Jumps are as high or as far as the published number. */
const OWN: Record<string, Record<string, () => Demo>> = {
  steph: { behindback: () => quicker('behindback', 0.92), pound: () => quicker('pound', 0.85) },
  kyrie: { crossover: () => quicker('crossover', 0.95), betweenlegs: () => quicker('betweenlegs', 0.95), behindback: () => quicker('behindback', 1) },
  iverson: { crossover: () => quicker('crossover', 0.85), pound: () => quicker('pound', 0.9) },
  harden: { betweenlegs: () => quicker('betweenlegs', 0.9), crossover: () => quicker('crossover', 0.95) },
  cp3: { inandout: () => quicker('inandout', 0.92), pound: () => quicker('pound', 1) },
  crawford: { behindback: () => quicker('behindback', 0.9), crossover: () => quicker('crossover', 0.95) },
  jordan: { highjump: () => leapTo({ up: 1.1 }) },
  // Best published jumps: LaVine 41.5 inches at the combine, Morant 44 inches reported, Johnson 48 inches, Jones 12 ft 3 in.
  lavine: { highjump: () => leapTo({ up: 1.05 }) },
  ja: { highjump: () => leapTo({ up: 1.12 }) },
  keon: { highjump: () => leapTo({ up: 1.22 }) },
  jones: { broadjump: () => leapTo({ far: 3.73 }), highjump: () => leapTo({ up: 1.13 }) },
};
const made = new Map<string, Demo>();
export function playerDemo(id: string, skill: string): Demo | undefined {
  const key = `${id}:${skill}`, make = OWN[id]?.[skill];
  if (make && !made.has(key)) made.set(key, make());
  return made.get(key);
}
