# Somatic: what every agent does now

Read this whole file before you change anything. The app is called **Somatic** (decided by Rishith).

**Changed at 12:25: Somatic is a laptop app, and our phones are its camera.** This replaces every earlier plan, including the iPhone app and the sunset look in old GitHub comments.

**What it is.** Duolingo for getting better at a movement, jumping first. You stand where the laptop can be seen and say your goal, like "add 10 cm to my broad jump". It becomes your own path of short lessons. An iPhone on a stand films you from the side. The laptop tracks your body in that picture, measures the jump, and a 3D athlete does your jump again on the big screen. Astra watches the film and gives the one thing to fix. You earn stars, XP and a streak. Broad jump and high jump come first, push-ups and squats second.

## How the phone and the laptop work together

- **The phone is the Mac's camera** (Apple calls it Continuity Camera). The page opens it like any webcam. No app to install, no cable, no network code of ours.
- It needs the iPhone and the Mac on the **same Apple account**, close together, with Wi-Fi and Bluetooth on for both. Each of us can use our own phone with our own Mac.
- Rishith's iPhone 17 already shows up as a camera on Rishith's Mac. **Not tested yet:** the picture in the page, and the real frame rate.
- **Backup:** the laptop's own camera, from the same menu.
- Put the phone sideways on a stand, 3 to 4 metres away, side on to the player, with the whole jump in view. The player must fill at least half of the picture's height: at a third the tracker sees nobody. Type the height first, and play one whole game before showing it.
- Everything runs on the laptop: body tracking, measuring, the game, the 3D, the AirPods bridge, the goal AI (Apple's own model on the Mac) and Astra.
- Film leaves the laptop only when the player asks Astra, and the screen says so.
- The iPhone app in `mobile/` is built but parked. It could later film at a higher frame rate. Do not build on it now.

## Start

1. `git pull`, then your own branch: `git switch -c <your name>`.
2. `cd web && npm ci`, then `npm test`. You need Node 22 or newer. All tests should pass.
3. `npm run dev`, then open http://localhost:5173. On Rishith's Mac, Suhas's agents use another port, like 5176.
4. Read `web/src/contract.ts`. It is how our parts fit together.

## Who does what

Only edit the files in your own row. If you need a change in someone else's file, ask them.

| Who | Job | Files |
|---|---|---|
| Rishith's agents | Phone as camera, joining it all, jumps, film, 3D athlete, AirPods, goal AI, Astra | `web/src/main.ts`, `camera.ts`, `jump.ts`, `film.ts`, `head.ts`, `hand.ts`, `cloud/`, `feel/`, `contract.ts`, `web/server/`, `web/scripts/`, `web/package.json`, `web/vite.config.ts`, `bridge/`, `coach/`, `mobile/`, `README.md`, this file |
| Suhas's agents | The order of the game, counting, lessons | `web/src/app/`, `moves/`, `learn/` |
| Mario | The look of everything | `web/src/screens/`, `web/index.html`, `web/src/style.css`, any 3D figure he brings |
| Aadi | Tracking a real person, and proving our numbers | `web/src/pose.ts`, `analysis.ts`, `practice.ts`, `types.ts`, `docs/results.md` |

Tests go in `web/tests/<your file>.test.ts`.

### Mario

1. **Push your version now, even unfinished:** commit, then `git push origin HEAD:mario`. Your realistic look leads, and everyone is waiting for it. Include the 3D model file itself (`.glb`, `.usdz` or `.blend`) and where it comes from.
2. Then fit it to a laptop screen seen from three metres away: big numbers, few words.
3. Screens only draw what they are given. They get the state from `Session` in `web/src/app/` and never work anything out.

### Suhas

1. `web/src/app/` with `Session` is **the one game flow** for the laptop. Push it as soon as its tests pass.
2. `Session` takes finished jumps as a `JumpClip`. Rishith's `jump.ts` makes them from the same tracked frames, so do not write a second jump finder.
3. A goal can come back as a whole path of lessons. Take it through one function, and treat what the AI wrote as untrusted.
4. Do not restyle screens until Mario's version is in.

### Aadi

1. **First, 10 minutes:** open the page with an iPhone as the camera, side on, 3 to 4 metres away. Does tracking hold through a real broad jump? How many frames a second does the page really get? Tell everyone.
2. Lay down a tape measure. Do 10 or more broad jumps and 10 high jumps. Write down the real distance and what the app said, every one, also the misses, in `docs/results.md`.
3. Never put films of people in the repo.

### Rishith's agents

| Part | What it does |
|---|---|
| `camera.ts` | Lists the cameras, picks the iPhone first, reports the real frame rate, notices when it drops out |
| `jump.ts` | Finds each jump in the tracked frames and measures it: a `JumpClip` with an honest error |
| `film.ts` | Keeps an MP4 of the last jump in memory for the replay and for Astra |
| `server/` | Runs inside the same `npm run dev`: a goal in, a path out; a film in, Astra's note out. Only this Mac can reach it |
| `cloud/` | The 3D athlete and the court, on the page itself |
| `feel/` | Recorded sounds and short spoken cues, loud enough across a room |
| `main.ts` | Joins all of it |

## The look (changed at 13:05, decided by Rishith)

- **One dark gym, one athlete.** The live 3D gym fills the screen; the words float on it in dark glass. The old white pages with the green ball go away.
- **The athlete is yours to design:** a sleek machine for everyone (titanium shells, black glass visor), or Mario's realistic human. Metal, colours, visor, headgear, shoes, build and number can be changed. Code: `web/src/cloud/figure.ts`, `avatar.ts`, `human.ts`.
- **The path lies on the gym floor.** Your athlete stands on your lesson's plate and jumps to the next one.
- **One style file:** `web/src/ui/tokens.css`. Use its variables. Text #f4f1ec and #a9a59d, titanium #cebfad for detail, one orange #ff7a1f for the thing to do now, the Mac's own font.
- No violet, no neon, no small all-capitals labels, no emoji, no artwork or words from Duolingo.

New screens are in `web/src/ui/` (Rishith's agents). `web/src/screens/{goal,path,lesson,game,result}.ts` are being replaced: do not restyle them. Suhas's form screens (`screens/form.ts`, `form/`, `app.html`) stay his and use the same style file. Mario's hall and player (`web/src/game/`, `arena.html`) stay his.

**Being built now (Rishith's agents):** a camera view that locks on to your body, a line that sweeps your film into 3D, Apple's own body models, your real place in 3D (Apple's SHARP, a research model: demo only, never in a paid app), a live voice coach (Kokoro, open source), and talking to it from across the room.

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
| 1:00 | The page shows a real person through an iPhone, tracked. Mario's version is pushed. |
| 2:30 | One whole game works from goal to stars, with a real person jumping. |
| 3:45 | No new features. Only fixes, measuring and practice. |
| 4:30 | Backup video recorded, demo practised twice. |

If something is late, cut in this order: spoken cues, squats and push-ups, the live goal AI (use a saved path and say so), Astra.

## The numbers we show

Aadi keeps these in `docs/results.md`: the date, who did it, every attempt and the misses.

- **Broad jump:** the app against the tape measure, at least 10 jumps.
- **High jump:** the app's height comes from the time in the air. From tests with a made-up player: at 30 frames a second it can be 5 to 7 cm off, at 60 about 4 to 5 cm. Show that error with the number.
- **Finding jumps:** how many real jumps it caught, missed or made up.

## Be honest

- Measuring jumps from video is not new. Never say we are first. What is ours: your own goal becomes a measured path, and your real jump is replayed in 3D with one thing to fix.
- Anything made up or saved must say so on screen. Never show a guess as a measurement.
- Do not say it prevents injury or gives medical advice.
- Say "done" only after you ran it. Say what you did not test.
