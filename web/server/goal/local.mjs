// Writes a path with a model that runs on this computer in Ollama, for computers without Apple's model. It speaks like main.swift:
// it loads the model, waits for one line {"goal":"...","hint":"..."}, and answers in lines of JSON: {"part":{...}} each time a piece
// is finished, then {"done":{...}} or {"error":"why"}. Nothing leaves this computer. It ends when its input closes.
// SOMATIC_MODEL picks another model. Without it, the first one of MODELS that is installed is used.
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { SKILLS, TOLD } from './local-words.mjs';

const HOST = `http://${(process.env.OLLAMA_HOST || '127.0.0.1:11434').replace(/^https?:\/\//, '').replace(/^0\.0\.0\.0/, '127.0.0.1')}`;
/** Small enough to share the graphics card with the 3D and the body tracking, best first. */
const MODELS = ['qwen3-vl:4b-instruct', 'qwen3:4b', 'gemma3:4b', 'llama3.2:3b', 'qwen3:8b', 'llama3.1:8b', 'qwen3:14b'];

const say = (line) => process.stdout.write(`${JSON.stringify(line)}\n`);
const post = (path, body) => fetch(HOST + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

/** The model can only answer in this shape, and only with skills that belong to the movement it picked. */
const SHAPE = {
  type: 'object', required: ['player', 'training', 'testReps', 'title'],
  properties: {
    player: { type: 'string', enum: ['regular', 'beginner'] },
    training: {
      anyOf: Object.entries(SKILLS).map(([exercise, skills]) => ({
        type: 'object', required: ['exercise', 'skills'],
        properties: { exercise: { type: 'string', enum: [exercise] }, skills: { type: 'array', minItems: 3, maxItems: 5, items: { type: 'string', enum: skills } } },
      })),
    },
    testReps: { type: 'integer', minimum: 2, maximum: 12 },
    title: { type: 'string', maxLength: 32 },
  },
};

/** The parts of a half-written answer that will not change any more. */
export function finished(text, whole) {
  const word = (key) => new RegExp(`"${key}"\\s*:\\s*"([^"]*)"`).exec(text)?.[1], list = /"skills"\s*:\s*\[([^\]]*)/.exec(text)?.[1] ?? '';
  const reps = /"testReps"\s*:\s*(\d+)\s*[,}]/.exec(text)?.[1];
  return { player: word('player'), exercise: word('exercise'), skills: [...list.matchAll(/"(\w+)"/g)].map((m) => m[1]), testReps: reps && Number(reps), title: whole ? word('title') : undefined };
}

async function choose() {
  const { models } = await (await fetch(`${HOST}/api/tags`, { signal: AbortSignal.timeout(2000) })).json();
  const have = models.map((m) => m.name), wanted = process.env.SOMATIC_MODEL ? [process.env.SOMATIC_MODEL] : MODELS;
  return wanted.map((w) => have.find((n) => n === w || n === `${w}:latest`)).find(Boolean) ?? null;
}

async function write(model, { goal, hint }) {
  const answer = await post('/api/chat', {
    model, stream: true, think: false, format: SHAPE, keep_alive: '30m', options: { temperature: 0, num_ctx: 2048, num_predict: 300 },
    messages: [{ role: 'system', content: TOLD }, { role: 'user', content: `The player's goal: "${goal}"\n${hint}` }],
  });
  if (!answer.ok) throw new Error(`Ollama answered ${answer.status}`);
  let text = '', shown = '';
  for await (const line of createInterface({ input: Readable.fromWeb(answer.body) })) {
    if (!line) continue;
    const piece = JSON.parse(line);
    if (piece.error) throw new Error(piece.error);
    text += piece.message?.content ?? '';
    const now = JSON.stringify(finished(text, false));
    if (now !== shown && now.includes('exercise')) { shown = now; say({ part: JSON.parse(now) }); }
  }
  JSON.parse(text); // An answer that was cut off is not an answer.
  say({ done: finished(text, true) });
}

async function main() {
  const model = await choose().catch(() => null);
  // Loads the model while the player is still typing. An empty chat only loads.
  if (model) void post('/api/chat', { model, messages: [], keep_alive: '30m', options: { num_ctx: 2048 } }).catch(() => {});
  const input = createInterface({ input: process.stdin });
  input.once('line', async (line) => {
    if (!model) say({ error: 'missing' });
    else await write(model, JSON.parse(line)).catch(() => say({ error: 'failed' }));
    process.exit(0);
  });
  input.once('close', () => process.exit(0));
}
if (process.argv[1]?.endsWith('local.mjs')) await main();
