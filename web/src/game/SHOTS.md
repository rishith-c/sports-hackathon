# Where the two jump shots come from

`shot.ts` rebuilds Klay Thompson's and Ray Allen's jump shots from video breakdowns and published measurements. The two athletes are stand-ins, not likenesses: a generic body and face with each player's number, kit colours, hair and beard, at his listed height (Ray 1.96 m; Klay 1.98 m from older listings, NBA.com now says 1.96 m). Neither player had any part in this. No video or picture of a player is in this repository.

## Read from video

Times start when the ball starts to dip. They were read frame by frame, so expect an error of a few hundredths of a second.

| | Klay Thompson | Ray Allen |
|---|---|---|
| Ball at its set point | 0.19 s | 0.47 s |
| Leaves the floor | 0.295 s | 0.44 s |
| Lets go | 0.435 s | 0.70 s |
| Ball clear of the hand (coach's stopwatch) | 0.49 s | 0.74 s |

- Klay: [DZ Shooting breakdown](https://www.youtube.com/watch?v=8qkArgEq490). Wide base turned left, short dip from the waist, ball set in front of the forehead, elbow a little right of the basket and back in line by release, legs kick forward.
- Ray: [DZ Shooting breakdown](https://www.youtube.com/watch?v=zg70EYtsooo) and [Scot Shot breakdown](https://www.youtube.com/watch?v=ZZ1cR0tcWuc). Dip to just above the knees, ball set above the head, lets go at the top of the jump, guide hand snaps forward and left.

## From published studies

- [PMC9590067](https://pmc.ncbi.nlm.nih.gov/articles/PMC9590067/), ten professional men shooting from the international line (6.75 m; the NBA's is 7.24 m): knee 112.5 ± 7.4° at the start of the push, arm 56.9 ± 8.5° above level and hand at 1.377 ± 0.093 of body height at release. `tests/shot.test.ts` checks both shots against these three ranges. Its other numbers do not all fit ours (Klay, Ray): elbow 63.6 ± 21.6° (118°, 151°) and hip 135.5 ± 8.4° (118°, 110°) at the start of the push, heel 31.2 ± 7.3 cm up at release (45 cm, 59 cm).
- Read for background: [PMC12883162](https://pmc.ncbi.nlm.nih.gov/articles/PMC12883162/) (30 Chinese college players, joint forces and ball speed), [PMC7908352](https://pmc.ncbi.nlm.nih.gov/articles/PMC7908352/) (48 players under 16 and under 18), [PMC10974731](https://pmc.ncbi.nlm.nih.gov/articles/PMC10974731/) (38 Greek league players, release time and entry angle).

## Estimates

These are not measurements of either player: the exact degrees of turn and lean, joint angles between the key moments, stance widths, forward drift, leg kick, Klay's jump height and launch angle. Ray's 48° launch angle and the two backward turns a second are second-hand. Ray's 38 cm jump is an estimate too: 0.26 s from take-off to the top gives 33 cm, and 0.03 s either way gives 26 to 41 cm. The page shows the gap under the shoe, which is larger than the rise of the hips, and stops it when the ball leaves the hand: 43 cm for Ray, and 31 cm for Klay, who is still going up (34 cm at the top, hips 30 cm higher). How the ball rolls up the fingers in the last 0.05 s is made up as well. The page marks the elbow and the jump as estimates.

## Use the player in the app

`player.ts` has both:

```ts
const athlete = await Player.load();        // follows any 33-joint pose, live or recorded
scene.add(athlete.group); athlete.pose(frame, heat);

const klay = await Shooter.load('klay');    // the finished jump shot
scene.add(klay.group); const { ball } = klay.pose(seconds, heat);
```

`athlete.ts` is the same player under the name the app page already uses. `hall.ts` builds the arena, the ball and the basket (`hall.*`, `basket.glb`, `maple.webp`). `look.ts` holds each player's colours and number. `arena.*` is the dark gym behind the app's other pages: `web/src/arena/gym.ts` and `web/src/cloud/gym.ts` load it, with the basket from `props.glb`.

## How the models are made

Everything is built in Blender 5.3 by the scripts in `blender/`, from code written for this project.

| Script | Makes |
|---|---|
| `athlete.py` | The first athlete, and the base file the next three scripts start from |
| `body.py` | The body, hands, face and hair, from Blender's CC0 human base meshes |
| `kit.py`, `bake-kit.sh` | Jersey and shorts sewn from flat patterns, then simulated as cloth on each shot |
| `shoes.py` | Shoes and socks |
| `props.py` | Ball, rim, net and basket stand, at the NBA's sizes |
| `arena.py` | The court and the stands, with 14,433 seated people posed from the same base meshes |
| `gym/` | The dark gym behind the app: the room and its light (`gym.py`), rack and bench, weights and boxes, wall bars, jump tester and ball cart (`gear_*.py`). `pack.py` cleans the baked light and writes the pictures |

The kits are plain colours with a number. There are no team names or logos. The sounds are made in the browser, so there are no recordings.
