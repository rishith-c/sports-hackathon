# The server inside the page

`npm run dev` starts it with the page, and so does `npm run preview`. There is nothing else to run.

| Address | In | Out |
|---|---|---|
| `POST /api/note` | A film of one jump, with its times and numbers | Astra's note: one good thing, one thing to change, and when they show |
| `POST /api/path` | A goal | A path of lessons, line by line while it is written |
| `GET /api/health` | | If Astra is ready, and if not, why |

A goal never leaves this computer. On a Mac with Apple Intelligence, Apple's own model writes the path. On any other computer, or with
`SOMATIC_MODEL=<name>`, a model in [Ollama](https://ollama.com) does (`goal/local.mjs`): install Ollama, then `ollama pull qwen3-vl:4b-instruct` (3.3 GB).
Without either, the page shows a saved path and says so. The Ollama model also adds lessons for other movements out of `src/moves/library.ts`, such as a lunge or a plank. Apple's program does not yet. A goal that names a movement gets a path that ends with it, and starts with it or, for a beginner, with something easier. Words, limits and safety rules stay in `goal/`: a model only picks from lists, and what it writes is checked.

From the page, use `ask()` and `astraReady()` in `src/coach.ts`, and `src/goal.ts` for paths.

## What Astra needs

- Codex signed in with ChatGPT: `codex login`. There is no API key, and keys on this Mac are not passed on.
- `ffmpeg`: `brew install ffmpeg`.
- Internet. An answer usually takes 6 to 12 seconds, and is given up after 50.

## What happens to a film

- It is sent only when the player asks for it.
- This Mac cuts 14 pictures out of it, most of them around the jump. The pictures, the goal and our measured numbers go to OpenAI through the ChatGPT account signed in here, under that account's own settings. The film itself stays on the Mac.
- The film, the pictures and the answer are deleted as soon as the answer is sent, when the player cancels, and when the server stops. Only how long it took is written down.

We send pictures and not the film because Codex shows Astra only 3 to 5 pictures a second of a film, and a jump is in the air for about half a second. It is also much faster: about 8 seconds instead of 56.

## Who can call it

Only our own page, in a browser on this Mac. The server listens on 127.0.0.1, checks where each call comes from, and sends no CORS headers, so another website open in the same browser cannot use it.

## Good to know

- Films must be MP4 and 20 MB at most. Times count from the film's first picture, so `film.start` has to be right: 100 ms off shows Astra the wrong moments.
- One film at a time. Three more may wait.
- Astra's words are checked before they are shown: no numbers, nothing about injury or health.
