# The server inside the page

`npm run dev` starts it with the page, and so does `npm run preview`. There is nothing else to run.

| Address | In | Out |
|---|---|---|
| `POST /api/note` | A film of one try at any movement we measure, with its times and numbers and what the lesson teaches | Two lines of JSON: first the fix, as soon as it is ready, then Astra's whole note: the fix, why, a drill, one good thing, and when they show |
| `POST /api/look` | The same as JSON, with up to three sheets of small pictures that the page has cut itself. For browsers that cannot record an MP4, and it needs no ffmpeg | The same two lines |
| `POST /api/set` | A whole set of push-ups, squats or punches: up to two sheets with two pictures of each one, and what we measured | The same two lines. The note also says for each one if it was real, if it was clean and why not, or that the pictures do not show it |
| `POST /api/path` | A goal | A path of lessons, line by line while it is written |
| `GET /api/health` | | If Astra is ready, and if not, why |

Astra chooses the lessons when it is signed in: then the goal goes to OpenAI. A planner on this computer starts at the same moment, and its path counts when Astra has none.
On a Mac with Apple Intelligence that is Apple's own model. On any other computer, or with `SOMATIC_MODEL=<name>`, it is one in [Ollama](https://ollama.com)
(`goal/local.mjs`): install Ollama, then `ollama pull qwen3-vl:4b-instruct` (3.3 GB). Without any of them the page shows a saved path and says so.
A path can also hold other movements, such as lunges and planks, from `src/moves/library.ts`. A goal that names a movement starts and ends with it, or starts with
an easier one for a beginner. Every choice of a model is checked against that library and the limits in `goal/`.

From the page, use `ask()` for a jump, `askTry()` with `ofRep()` for everything else, and `astraReady()`, all in `src/coach.ts`, and `src/goal.ts` for paths.

## What Astra needs

- Codex signed in with ChatGPT: `codex login`. There is no API key, and keys on this Mac are not passed on.
- `ffmpeg`: `brew install ffmpeg`.
- Internet. The fix usually comes after 4 to 5 seconds and the whole note after 5 to 8. It is given up after 50.

## What happens to a film

- It is sent only when the player asks for it.
- This Mac cuts up to 36 small pictures out of it, close together, so Astra can follow the body as in a film. The pictures, the goal and our measured numbers go to OpenAI through the ChatGPT account signed in here, under that account's own settings. The film itself stays on the Mac.
- The film, the pictures and the answer are deleted as soon as the answer is sent, when the player cancels, and when the server stops. Only how long it took is written down.

## Why pictures and not the film

Checked on 27 December 2026 with codex-cli 0.167.0:

- Astra can look at video, but only by asking a tool for pictures out of it ([OpenAI's guide](https://developers.openai.com/api/docs/guides/tools-video-understanding)). It has no direct video input ([model page](https://developers.openai.com/api/docs/models/gpt-6.3-astra)).
- With the ChatGPT sign-in, every model in Codex's own list takes text and pictures only. The video tool comes with Codex's "apps". It first uploads the film to OpenAI, then hands Astra about 50 small pictures in five rounds.
- On the same jumps that took 36 to 42 seconds. Our own 36 pictures take 5 to 8, show nearly as much, and the film stays here.

## Who can call it

Only our own page, in a browser on this Mac. The server listens on 127.0.0.1, checks where each call comes from, and sends no CORS headers, so another website open in the same browser cannot use it.

## Good to know

- Films must be MP4 and 20 MB at most. Times count from the film's first picture, so `film.start` has to be right: 100 ms off puts the wrong names on the pictures.
- One film at a time. Three more may wait.
- Astra's words are checked before they are shown: no numbers, not even as words, and nothing about injury or health.
