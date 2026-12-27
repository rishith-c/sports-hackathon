import { beforeEach, describe, expect, it, vi } from 'vitest';
import { newProgress } from '../src/learn';

vi.mock('../src/form/door.css', () => ({}));

/** Loads the files as a visitor of that address gets them. */
const at = (hostname: string) => { vi.resetModules(); vi.stubGlobal('location', { hostname }); };
const health = (answer: unknown) => vi.stubGlobal('fetch', async () => { if (!answer) throw new Error('offline'); return Response.json(answer); });
const sports = async () => (await import('../src/ui/sports')).sportsView({ progress: newProgress(), lessons: [] }, { ball: true, study: true, any: true }).map((r) => r.id);

describe('on the public page', () => {
  beforeEach(() => at('somatic-topaz.vercel.app'));

  it('can ask Astra to watch as soon as the page hears that she is there', async () => {
    const { astraReady } = await import('../src/coach');
    health({ online: true });
    expect(await astraReady()).toEqual({ ready: true, text: null });
    for (const answer of [{ online: false }, null, { error: 'x' }]) { health(answer); expect(await astraReady()).toEqual({ ready: false, text: 'Astra is not there right now.' }); }
  });

  it('says that pictures pass through our computer, and nothing about this Mac', async () => {
    const { PICTURES } = await import('../src/goal'), { FROM } = await import('../src/talkbox');
    expect(PICTURES).toBe('Pictures go to OpenAI, through our own computer.');
    expect(Object.values(FROM).join()).not.toMatch(/Mac/);
  });

  it('opens the deployed studio for camera checks and the library', async () => {
    const { formDoor } = await import('../src/form/door');
    for (const goal of ['basketball', 'free throws', 'baseball pitching', 'check my form', 'learn from the pros']) expect(formDoor(goal), goal).toMatch(/^app\.html\?/);
    expect(await sports()).toEqual(['study', 'any', 'jump', 'pushups', 'squats', 'boxing', 'shot', 'pound', 'throw', 'coach', 'form']);
  });
});

describe('on this Mac', () => {
  beforeEach(() => at('127.0.0.1'));

  it('says what is missing for Astra, and keeps its own words', async () => {
    const { astraReady } = await import('../src/coach');
    health({ ready: true, astra: 'ready' });
    expect(await astraReady()).toEqual({ ready: true, text: null });
    health({ ready: false, astra: 'signed-out' });
    expect((await astraReady()).text).toMatch(/codex login on this Mac/);
    expect((await import('../src/goal')).PICTURES).toBe('Pictures go to OpenAI.');
  });

  it('has the form coach', async () => {
    expect((await import('../src/form/door')).formDoor('basketball')).toBe('app.html?skill=shot');
    expect(await sports()).toEqual(expect.arrayContaining(['shot', 'pound', 'throw', 'form']));
  });
});
