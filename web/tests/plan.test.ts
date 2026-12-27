import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import type { Connect } from 'vite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askClaude, planPlugin } from '../server/plan';
import { PUSHUP_GAME, SQUAT_GAME } from '../src/fixtures';
import { withTimeout } from '../src/game/coach';

const { parse, Client } = vi.hoisted(() => ({
  parse: vi.fn(),
  Client: vi.fn(class {
    messages = { parse };
  }),
}));
vi.mock('@anthropic-ai/sdk', () => ({ default: Client }));

const key = 'test-server-secret';
const goal = 'Improve my jumping';
const answer = { stop_reason: 'end_turn', parsed_output: { ...SQUAT_GAME, goal, sets: 50 } };
const client = { messages: { parse } };

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  parse.mockReset().mockResolvedValue(answer);
  Client.mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('askClaude', () => {
  const signal = new AbortController().signal;

  it('requests a structured game and clamps it', async () => {
    expect(await askClaude(goal, client, signal)).toEqual({ ...SQUAT_GAME, goal, sets: 4 });
    const [params, options] = parse.mock.calls[0];
    expect(params).toEqual({
      model: 'claude-opus-5-6', max_tokens: 8000, system: expect.any(String),
      messages: [{ role: 'user', content: goal }],
      output_config: { effort: 'low', format: expect.objectContaining({ type: 'json_schema' }) },
    });
    expect(options.signal).toBe(signal);
  });

  it.each(['refusal', 'max_tokens', 'schema_enforcement_failed'])('rejects %s even with a game', async (reason) => {
    parse.mockResolvedValue({ ...answer, stop_reason: reason });
    expect(await askClaude(goal, client, signal)).toBeNull();
  });

  it.each([null, { title: 'Broken' }])('rejects an unusable answer %j', async (parsed_output) => {
    parse.mockResolvedValue({ ...answer, parsed_output });
    expect(await askClaude(goal, client, signal)).toBeNull();
  });

  it('passes parse errors to the fallback handler', async () => {
    parse.mockRejectedValue(new SyntaxError('cut off'));
    await expect(askClaude(goal, client, signal)).rejects.toThrow('cut off');
  });

  it('stops waiting even when the client ignores the abort', async () => {
    parse.mockReturnValue(new Promise(() => {}));
    await expect(withTimeout(5, (s) => askClaude(goal, client, s))).rejects.toThrow('Timed out');
    expect(parse.mock.calls[0][1].signal.aborted).toBe(true);
  });
});

function mount(plugin = planPlugin(key), hook: 'configureServer' | 'configurePreviewServer' = 'configureServer') {
  const use = vi.fn<(handler: Connect.NextHandleFunction) => void>();
  const configure = plugin[hook];
  if (typeof configure !== 'function') throw new Error('Expected a Vite hook');
  Reflect.apply(configure, {}, [{ middlewares: { use } }]);
  return use.mock.calls[0][0];
}

interface RequestOptions {
  method?: string;
  type?: string;
  body?: string;
  length?: number;
}

async function request(handle: Connect.NextHandleFunction, options: RequestOptions = {}) {
  const req = new IncomingMessage(new Socket());
  req.method = options.method ?? 'POST';
  req.url = '/api/plan';
  if (options.type !== '') req.headers['content-type'] = options.type ?? 'application/json';
  if (options.length !== undefined) req.headers['content-length'] = String(options.length);
  const body = Buffer.from(options.body ?? JSON.stringify({ goal: `  ${goal}  ` }));
  req.push(body.subarray(0, 15));
  req.push(body.subarray(15));
  req.push(null);
  const res = new ServerResponse(req);
  const end = vi.spyOn(res, 'end').mockReturnValue(res);
  await handle(req, res, () => { throw new Error('Route missed'); });
  expect(res.getHeader('Content-Type')).toBe('application/json');
  const raw = String(end.mock.calls[0][0]);
  expect(raw).not.toContain(key);
  return { status: res.statusCode, data: JSON.parse(raw) };
}

describe('POST /api/plan', () => {
  it.each(['configureServer', 'configurePreviewServer'] as const)('serves trimmed goals in %s', async (hook) => {
    const handle = mount(planPlugin(key), hook);
    expect(Client).not.toHaveBeenCalled();
    expect(await request(handle, { type: 'Application/JSON; charset=utf-8' })).toEqual({
      status: 200, data: { spec: { ...SQUAT_GAME, goal, sets: 4 }, saved: false },
    });
    expect(Client).toHaveBeenCalledWith({ apiKey: key });
    expect(parse.mock.calls[0][0].messages[0].content).toBe(goal);
  });

  it.each<[RequestOptions, number]>([
    [{ method: 'GET' }, 405],
    [{ type: '' }, 415],
    [{ type: 'text/plain' }, 415],
    [{ type: 'application/jsonp' }, 415],
    [{ length: 4097 }, 413],
    [{ body: 'é'.repeat(2049) }, 413],
    [{ body: '{' }, 400],
    [{ body: 'null' }, 400],
    [{ body: '{}' }, 400],
    [{ body: '{"goal":123}' }, 400],
    [{ body: '{"goal":"   "}' }, 400],
    [{ body: JSON.stringify({ goal: 'x'.repeat(201) }) }, 400],
  ])('rejects invalid request %# before using credentials', async (opts, status) => {
    expect((await request(mount(), opts)).status).toBe(status);
    expect(Client).not.toHaveBeenCalled();
  });

  it('accepts the exact byte and character limits', async () => {
    const body = JSON.stringify({ goal: 'x'.repeat(200) }).padEnd(4096);
    expect((await request(mount(), { body })).status).toBe(200);
  });

  it('tries local sign-in and survives a constructor error', async () => {
    Client.mockImplementationOnce(class {
      messages = { parse };
      constructor() { throw new Error(key); }
    });
    expect(await request(mount(planPlugin()))).toEqual({ status: 200, data: { spec: SQUAT_GAME, saved: true } });
    expect(Client).toHaveBeenCalledWith();
  });

  it('keeps errors, credentials and goals out of logs and error details', async () => {
    parse.mockRejectedValue(new Error(`${key}\n${goal}`));
    expect(await request(mount())).toEqual({ status: 200, data: { spec: SQUAT_GAME, saved: true } });
    expect(console.warn).toHaveBeenCalledTimes(1);
    const log = vi.mocked(console.warn).mock.calls[0].join(' ');
    expect(log).not.toContain(key);
    expect(log).not.toContain(goal);
    expect(log).not.toContain('\n');
  });

  it('falls back on an invalid game or a secret echoed in an answer', async () => {
    const handle = mount();
    parse.mockResolvedValueOnce({ ...answer, parsed_output: {} })
      .mockResolvedValueOnce({ ...answer, parsed_output: { ...PUSHUP_GAME, title: key } });
    const opts = { body: '{"goal":"swim"}' };
    const saved = { status: 200, data: { spec: PUSHUP_GAME, saved: true } };
    expect(await request(handle, opts)).toEqual(saved);
    expect(await request(handle, opts)).toEqual(saved);
  });

  it('returns a saved game after 15 seconds total', async () => {
    vi.useFakeTimers();
    parse.mockReturnValue(new Promise(() => {}));
    const pending = request(mount());
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await pending).toEqual({ status: 200, data: { spec: SQUAT_GAME, saved: true } });
    expect(parse.mock.calls[0][1].signal.aborted).toBe(true);
  });
});
