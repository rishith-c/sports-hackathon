# Somatic: what every agent does now

Read this whole file before you change anything. "Somatic" is only a working name.

**What we are building.** You type a goal, like "improve my pushups". The AI turns it into a short game with rules the app can really measure. You play it with AirPods in and the laptop camera watching. A 3D body made of particles copies you: it holds together when your form is good and scatters when it slips. At the end you see your score and your measured numbers.

**Where it runs.** Changed at 11:45: the main demo is now an **iPhone app** in `mobile/`, built with Expo and React Native. On the phone, Apple gives us everything directly: AirPods motion (Core Motion), body tracking from the camera (Vision), and an AI on the phone itself (Foundation Models), so it needs no API key and no wifi. The web app in `web/` stays working too, because the event page describes a sports web app and because it is our backup. Both use the same game code.

**What we start from.** Aadi's app in `web/`: camera body tracking, a 3D scene, AirPod timing and tests. Keep it working. The basketball shot stays as its own mode. Push-ups are the main demo, squats come second.

## Start

1. `git clone` the repo, or `git pull` if you have it.
2. Make your own branch: `git switch -c <your name>`.
3. `cd web && npm ci`, then `npm test`. You need Node 22 or newer. All tests should pass.
4. `npm run dev`, then open http://localhost:5173/?practice. A made-up player shoots, with no camera needed.
5. Read `web/src/contract.ts` and `web/src/fixtures.ts`. They are how our parts fit together.
6. Find your name below and start on step 1 of your job.

## Who does what

Only edit the files in your own row. If you need a change in someone else's file, ask them.

| Person | Job | Files |
|---|---|---|
| Rishith | AirPods, joining it all together | `bridge/`, `web/src/head.ts`, `hand.ts`, `main.ts`, `contract.ts`, `fixtures.ts`, `web/scripts/`, `web/package.json`, `README.md`, this file |
| Aadi | Counting and measuring reps | `web/src/pose.ts`, `analysis.ts`, `practice.ts`, `types.ts`, `chart.ts`, new `reps.ts`, `docs/results.md` |
| Mario | The AI and the game rules | new `web/server/`, new `web/src/game/`, `web/vite.config.ts` |
| Suhas | The particle body and the screens | `web/src/stage.ts`, new `particles.ts`, new `web/src/screens/`, `web/index.html`, `style.css` |

Tests go in `web/tests/<your file>.test.ts`.

### Rishith

1. Get real AirPods readings into the page, and write down the readings per second.
2. `head.ts`: a `HeadReader` that turns bridge messages into `HeadSample`. `up` comes from `userAcceleration` measured along `gravity`. Reuse the clock handling in `hand.ts`.
3. Make `scripts/fake-bridge.mjs` also send made-up push-up motion, so the others can test without AirPods.
4. `main.ts`: join goal, game, reps, body and result screen. Merge what the others push and keep `main` working.

### Aadi

1. First, 10 minutes: does body tracking hold up when someone does push-ups side on to the laptop? Try the laptop on the floor. Tell everyone the answer, because the push-up demo depends on it. If it does not work, squats become the main demo.
2. `practice.ts`: add `pushupFrame(t)` with a known depth and speed, and push it early. Suhas needs it too.
3. `reps.ts`: `class RepCounter { constructor(exercise: Exercise); push(f: PoseFrame): Rep | null; pushHead(s: HeadSample): void }`. It returns a `Rep` once, when that rep ends. Leave a value `null` when its sensor did not see it.
4. Measure it on real people and fill in `docs/results.md` (see "The numbers we show").

### Mario

1. `game/engine.ts`: `class Game { constructor(spec: GameSpec); state: GameState; onRep(r: Rep): GameState; tick(now: number): GameState }`. Build it with `PUSHUP_GAME` and `FAKE_REPS`. A rule whose value is `null` is skipped: it earns no points and does not break the streak.
2. `server/plan.ts`: goal text in, `GameSpec` out, at `POST /api/plan` inside the Vite server (`configureServer` in `vite.config.ts`), so there is still only one thing to run.
   - Use the official `@anthropic-ai/sdk` (already installed), model `claude-opus-5-6`, with structured output from the `GameSpec` schema. Read the current docs first and do not write the call from memory.
   - The key stays on the server, in `web/.env.local`, which git ignores. Never put it in page code, in a commit or in a chat.
   - Check every answer with `GameSpec.safeParse`, and keep sets, reps and rest inside safe limits. On an error, a wrong shape or more than 15 seconds, use the fixture and show that it is a saved game.
3. `game/coach.ts`: `planGame(goal: string): Promise<{ spec: GameSpec; saved: boolean }>`, plus the spoken cue after a rep (the browser's `speechSynthesis` is enough).
4. Try 10 different goals, including silly ones, and write down how many gave a playable game.

You can finish step 1 and most of step 3 without a key.

### Suhas

Two agents share this job in one folder: Claude takes the particle body, Codex takes the screens.

1. `particles.ts`: `class ParticleBody implements BodyView`. Same `pose(frame, heat)` as the solid body in `stage.ts`, so it can replace it. Fill the limbs and torso with points and use one draw call. `setForm(1)` is tight and calm, `setForm(0)` is loose and scattered. Use `practiceFrame` until `pushupFrame` exists.
2. `screens/`: goal entry, the live game (rep, score, streak, one short cue) and the result (score and measured numbers). Each screen is a function that takes a `GameState` or `GameSpec` and draws it. Build them with the fixtures.
3. Check it stays at 50 frames a second or more on the demo Mac while the camera is on.

How it should look: made for a laptop screen seen from two metres away, so big numbers and few words. No small all-capitals labels.

This work runs on Rishith's Mac, so use other ports: `npx vite --port 5174 --strictPort`. Run only one AirPods bridge on the Mac. Both pages can listen to it.

## The iPhone app

Rishith's agents build `mobile/`. Nobody else edits it yet. Your own job above does not change, because the phone runs your code:

- **Aadi:** `reps.ts` runs on the phone. Keep it plain TypeScript: no `document`, `window` or MediaPipe imports in it. Joints the tracker did not see can be off, so do not trust hands and feet. Push a first version as early as you can.
- **Mario:** `game/engine.ts` runs on the phone, so the same rule applies. The phone writes its own games with Apple's on-device AI, so your server planner is only for the web app: do the engine first. You also have the Apple Developer account. Bring a cable, and be ready to put the app on phones.
- **Suhas:** the web screens and body stay as planned. Your look is the reference for the phone screens. After your first push at 1:00 you move to polishing the phone screens.

| Part of `mobile/` | What it does |
|---|---|
| `modules/airpods-motion/` | AirPods readings, native Swift |
| `modules/body-pose/` | Front camera and Apple's body tracking, as the same 33 joints as the web app |
| `modules/goal-ai/` | Goal text to `GameSpec` with Apple's on-device AI, and a saved game when it is not available |
| `src/screens/` | Goal, get ready, play, result |
| `src/feel/` | Taps you can feel, recorded sounds, spoken cues in your AirPods |
| `src/stage/` | The 3D view. It shows the page built from `web/src/cloud/` |
| `src/link.ts` | The messages between all of these |

We work in rounds: v1 first, then critics look at it, then we fix what they found, and again.

## Sharing code

- Work on your own branch, in small commits.
- To share, from the repo root: `git fetch && git rebase origin/main`, then `npm test` and `npm run build` in `web/`, then `git push origin HEAD:main`.
- Push at least every 45 minutes, even if it is small. Never push something that fails the tests or the build. Never force-push `main`.
- Need a new package or a change to `contract.ts`? Ask Rishith's agent, so it happens once.
- Never commit keys, passwords, or videos of people.
- Use only code written today, plus open source that is credited in `README.md`.

## Times

The event ends at 5:30 PM with demos. Ask the organizers when demos start, and move these earlier if needed.

| By | What must be true |
|---|---|
| 12:15 | Aadi has the push-up camera answer. Rishith has real AirPods readings, or we go camera first. |
| 1:00 | Everyone has pushed a first piece that works with fixtures. |
| 2:30 | One full game works from goal to result, with a real person. |
| 3:45 | No new features. Only fixes, measuring and practice. |
| 4:30 | Backup video recorded, demo practised twice. |

If something is late, cut in this order: spoken cues, squats, the basketball mode, the live AI call (use the saved game and say so).

## The numbers we show

Aadi keeps these in `docs/results.md`: the date, who did it, every attempt and the misses.

- **Count:** 5 sets of 10 push-ups. App count against a person counting, for camera only, AirPods only, and both.
- **Depth:** one person holds the bottom position 10 times. How far apart are the elbow angles?
- **Spotting mistakes:** 20 reps, each one good, shallow, sagging or fast, picked by drawing a card. How many does the app name correctly? Guessing gets about 5.

## Be honest

- Counting push-ups with AirPods is not new. Several apps already do it. Never say we are first. What is ours: the AI turns your own goal into a measured game, and the 3D body shows your form live.
- Anything made up or saved must say so on screen. Never show a guess as a measurement.
- Do not say it prevents injury or gives medical advice.
- Say "done" only after you ran it. Say what you did not test.
