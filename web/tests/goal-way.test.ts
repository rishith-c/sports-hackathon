import { describe, expect, it, vi } from 'vitest';
vi.mock('../src/form/door.css', () => ({}));
const { wayOf } = await import('../src/goal-way');

const at = (goal: string) => { const w = wayOf(goal); return w.to === 'form' ? w.door : w.to === 'unit' ? w.unit.id : w.to; };

describe('where a goal goes', () => {
  it.each([
    'running', 'run faster', 'I want to run a 5k', 'run a marathon', 'sprint', 'lose weight', 'lose weight and get abs', 'get fit',
    'I want to dunk', 'dunk a basketball', 'jump higher for basketball', 'a bigger vertical for basketball', 'jump like a pro', 'box jumps', 'Jump further', 'Jump higher',
    'more push-ups', 'Push-ups', 'squats', 'become a better soccer player', 'tennis serve', 'asdf qwerty', 'become a potato',
  ])('Astra writes a path for %j', (goal) => { expect(at(goal)).toBe('path'); });
  it.each([['boxing', 'boxing'], ['Boxing ', 'boxing']])('%j is ready-made, as on the Sports page', (goal, unit) => { expect(at(goal)).toBe(unit); });
  it.each(['Pickleball', 'throw a punch', 'a faster jab', 'better dinks', 'throw a faster cross without dropping my guard', 'survive three rounds', 'a sharper left hook', 'get better at boxing', 'win more pickleball games', 'learn a spinning back kick', 'better handles in basketball', 'basketball', 'play basketball', 'dribble better', 'dunk by summer'])('Astra writes a path for %j, in his own words', (goal) => { expect(at(goal)).toBe('path'); });
  it.each(['QB form', 'catching', 'soccer penalty', 'pull-up technique', 'golf swing', 'yoga', 'tennis serve form'])('%j keeps its specific studio course', (goal) => {
    expect(at(goal)).toBe('app.html?skill=' + encodeURIComponent('go:' + goal));
  });
  it.each([['check my broad jump', 'broadjump'], ['check my push-ups', 'pushup'], ['grade my dribbling', 'pound']])('%j opens recording directly', (goal, skill) => {
    expect(at(goal)).toBe('app.html?skill=' + skill + '&check');
  });
  it.each(['pull-ups', 'plank', 'jumping jacks', 'lunges'])('%j is one game', (goal) => { expect(at(goal)).toBe('game'); });
  it.each([['fix my jump shot', 'app.html?skill=shot'], ['shoot better in basketball', 'app.html?skill=shot'], ['handles like Kyrie', 'app.html?skill=pound&player=kyrie'], ['my crossover', 'app.html?skill=crossover'], ['throw a football further', 'app.html?skill=throw'], ['show me the players', 'app.html?players']])('%j opens the form coach', (goal, door) => { expect(at(goal)).toBe(door); });
});
