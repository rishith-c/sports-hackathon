// Writes a path with a model that runs on this computer in Ollama, for computers without Apple's model. It speaks like main.swift:
// it loads the model, waits for one line {"goal":"...","hint":"...","without":[moves it may not pick]}, and answers in lines of JSON: {"part":{...}} each time a piece
// is finished, then {"done":{...}} or {"error":"why"}. Nothing leaves this computer. It ends when its input closes.
// SOMATIC_MODEL picks another model. Without it, the first one of MODELS that is installed is used.
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { MOVES, SKILLS, TOLD } from './local-words.mjs';

const HOST = `http://${(process.env.OLLAMA_HOST || '127.0.0.1:11434').replace(/^https?:\/\//, '').replace(/^0\.0\.0\.0/, '127.0.0.1')}`;
/** Small enough to share the graphics card with the 3D and the body tracking, best first. */
const MODELS = ['qwen3-vl:4b-instruct', 'qwen3:4b', 'gemma3:4b', 'llama3.2:3b', 'qwen3:8b', 'llama3.1:8b', 'qwen3:14b'];

/** Room for what it is told and its answer, in tokens. The same everywhere, or Ollama loads the model again. */
const ROOM = 4096;

const say = (line) => process.stdout.write(`${JSON.stringify(line)}\n`);
const post = (path, body) => fetch(HOST + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

/** The model can only answer in this shape, and only with skills that belong to the movement it picked. `exercise` picks it when the goal already says so. */
const shape = (moves, exercise) => ({
  type: 'object', required: ['player', 'moves', 'training', 'testReps', 'title'],
  properties: {
    player: { type: 'string', enum: ['regular', 'beginner'] },
    // Before the skills, so a lesson that is shown while the rest is being written keeps its place.
    moves: {
      type: 'array', minItems: 6, maxItems: 6,
      items: { type: 'object', required: ['move', 'reps', 'name'], properties: { move: { type: 'string', enum: moves }, reps: { type: 'integer', minimum: 5, maximum: 60 }, name: { type: 'string', maxLength: 24 } } },
    },
    training: {
      anyOf: Object.entries(SKILLS).filter(([e]) => !exercise || e === exercise).map(([exercise, skills]) => ({
        type: 'object', required: ['exercise', 'skills'],
        properties: { exercise: { type: 'string', enum: [exercise] }, skills: { type: 'array', minItems: 3, maxItems: 5, items: { type: 'string', enum: skills } } },
      })),
    },
    testReps: { type: 'integer', minimum: 2, maximum: 30 },
    title: { type: 'string', maxLength: 32 },
  },
});

/** The parts of a half-written answer that will not change any more. */
export function finished(text, whole) {
  if (whole) {
    const { player, training, moves, testReps, title } = JSON.parse(text); // An answer that was cut off is not an answer.
    return { player, ...training, moves: moves?.map(({ move, reps, name }) => ({ move, reps, title: name })), testReps, title };
  }
  const word = (key) => new RegExp(`"${key}"\\s*:\\s*"([^"]*)"`).exec(text)?.[1], list = /"skills"\s*:\s*\[([^\]]*)/.exec(text)?.[1] ?? '';
  const moves = [...text.matchAll(/"move"\s*:\s*"(\w+)"\s*,\s*"reps"\s*:\s*(\d+)\s*,\s*"name"\s*:\s*"([^"]*)"/g)].map(([, move, reps, title]) => ({ move, reps: Number(reps), title }));
  return { player: word('player'), exercise: word('exercise'), skills: [...list.matchAll(/"(\w+)"/g)].map((m) => m[1]), moves: moves.length ? moves : undefined };
}

async function choose() {
  const { models } = await (await fetch(`${HOST}/api/tags`, { signal: AbortSignal.timeout(2000) })).json();
  const have = models.map((m) => m.name), wanted = process.env.SOMATIC_MODEL ? [process.env.SOMATIC_MODEL] : MODELS;
  return wanted.map((w) => have.find((n) => n === w || n === `${w}:latest`)).find(Boolean) ?? null;
}

async function write(model, { goal, hint: told, without = [] }) {
  // The hint uses the names of the Swift program. When it names a movement, the small model gets no other choice: it did not always listen.
  const hint = told.replace('jumpHigh', 'highjump').replace('jumpFar', 'broadjump'), exercise = Object.keys(SKILLS).find((e) => new RegExp(`\\b(needs|Use) ${e}\\b`).test(hint));
  // Told that the goal needs squats, it filled the whole routine with squats.
  const about = exercise ? `The path already teaches the ${exercise}, so moves are six others, each one different.${/gentle/.test(hint) ? ` ${hint}` : ''}` : hint;
  const answer = await post('/api/chat', {
    model, stream: true, think: false, format: shape(MOVES.filter((m) => !without.includes(m)), exercise), keep_alive: '30m', options: { temperature: 0, num_ctx: ROOM, num_predict: 700 },
    messages: [{ role: 'system', content: TOLD }, { role: 'user', content: `The player's goal: "${goal}"\n${about}` }],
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
  say({ done: finished(text, true) });
}

async function main() {
  const model = await choose().catch(() => null);
  // Loads the model while the player is still typing. An empty chat only loads.
  if (model) void post('/api/chat', { model, messages: [], keep_alive: '30m', options: { num_ctx: ROOM } }).catch(() => {});
  const input = createInterface({ input: process.stdin });
  input.once('line', async (line) => {
    if (!model) say({ error: 'missing' });
    else await write(model, JSON.parse(line)).catch(() => say({ error: 'failed' }));
    process.exit(0);
  });
  input.once('close', () => process.exit(0));
}
if (process.argv[1]?.endsWith('local.mjs')) await main();
