import { describe, expect, it, vi } from 'vitest';
vi.mock('../src/form/door.css', () => ({}));
import { MOVES } from '../src/moves';
const { formDoor, clipDoor } = await import('../src/form/door');

describe('the way from the home page to the form coach', () => {
  it.each([
    ['Shooting', 'shot'], ['fix my jump shot', 'shot'], ['I want better free throws', 'shot'], ['three pointers', 'shot'], ['basketball', 'shot'],
    ['Dribbling', 'pound'], ['better handles', 'pound'], ['learn the crossover', 'crossover'], ['dribble between the legs', 'betweenlegs'], ['behind the back dribble', 'behindback'], ['in and out', 'inandout'],
    ['Throwing', 'throw'], ['throw further', 'throw'], ['baseball pitching', 'throw'],
  ])('%s opens %s', (goal, skill) => { expect(formDoor(goal)).toBe(`app.html?skill=${skill}`); });
  it.each([
    ['grade my squat form', 'squat'], ['check my vertical jump', 'highjump'],
    ['grade my broad jump', 'broadjump'], ['check my vertical for basketball', 'highjump'], ['check my push-ups', 'pushup'],
    ['grade my dribbling', 'pound'], ['rate my crossover', 'crossover'], ['grade my free throw', 'shot'],
  ])('keeps the movement when asked to %s', (goal, skill) => {
    expect(formDoor(goal)).toBe('app.html?skill=' + skill + '&check');
  });
  it('knows players by name, the library and a check of any form', () => {
    expect(formDoor('shoot like Steph Curry')).toBe('app.html?skill=shot&player=steph'); expect(formDoor('Kyrie Irving')).toBe('app.html?skill=crossover&player=kyrie');
    expect(formDoor('show me the players')).toBe('app.html?players'); expect(formDoor('check my form')).toBe('app.html?check');
  });
  it.each(['Dunk a basketball', 'Improve my vertical jump for basketball', 'I play basketball and want to broad jump farther', 'Jump further', 'Add 10 cm to my broad jump', 'Jump higher', 'Push-ups', 'Boxing', 'Squats', 'higher vertical', 'get stronger legs', 'planks',
    'dunk a basketball', 'jump higher for basketball', 'jump like a pro', 'throw a punch', 'box jumps'])('leaves %s to the home page', (goal) => { expect(formDoor(goal)).toBeNull(); });
});

describe('same-movement clip fallback', () => {
  it.each(['pushup', 'squat', 'broadjump', 'highjump'] as const)('keeps %s when the camera is blocked', id => {
    expect(clipDoor(id)).toBe('app.html?skill=' + id + '&check');
  });
  it('uses the real drill over the exercise family and never guesses an unsupported drill', () => {
    expect(clipDoor('squat', MOVES.pullup)).toBe('app.html?skill=pullup&check');
    expect(clipDoor('pushup', { ...MOVES.pushup, name: 'My unknown move' })).toBeNull();
    expect(clipDoor('punch')).toBeNull();
  });
});

describe('direct training links', () => {
  it.each([
    ['vertical', 'vertical jump'], ['highjump', 'vertical jump'], ['long-jump', 'broad jump'],
    ['broadjump', 'broad jump'], ['pushup', '10 push-ups'], ['squats', 'Squats'],
  ])('%s picks the requested movement', async (name, goal) => {
    expect((await import('../src/form/door')).trainingTarget(name)).toEqual({ goal });
  });
  it.each([['handles', 'pound'], ['shooting', 'shot'], ['jump shot', 'shot'], ['crossover', 'crossover']])(
    '%s goes to record or upload without auto-requesting a camera', async (name, id) => {
      expect((await import('../src/form/door')).trainingTarget(name)).toEqual({ door: 'app.html?skill=' + id + '&check' });
    },
  );
});
