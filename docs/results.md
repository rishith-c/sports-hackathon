# Results

What the app measures, checked against something we know. Every number here comes from a run. Misses are listed too.

## Recorded videos, December 27, 2026

These are **not our own people**. They are openly licensed videos from Wikimedia Commons, tracked with the same MediaPipe model the web app uses (30 frames a second) and counted by `web/src/reps.ts`. The true counts were read from still pictures taken through each video, and by the same person who wrote the counter, so a second person should check them.

| Video | What happens | True | Counted | Lowest angle of each rep |
|---|---|---|---|---|
| [Interval push-ups](https://commons.wikimedia.org/wiki/File:Interval_Push-ups.webm) | Side view, first 26 s, long rests at the top | 3 | 3 | 63°, 64°, 70° |
| [Crush grip push-ups](https://commons.wikimedia.org/wiki/File:Kettlebell_crush_grip_push-up.webm) | Side view, quick, hands on a kettlebell | 5 | 5 | 101°, 99°, 106°, 102°, 99° |
| [Hand-release push-up](https://commons.wikimedia.org/wiki/File:Army_Combat_Fitness_Test-_Hand-Release_Push-Up_(HRP)_(Event_3).webm) | First 30 s: lies on the floor, then pushes up once | 0 | 0 | |
| [Racked squats](https://commons.wikimedia.org/wiki/File:Kettlebell_Racked_Squats_(side_view).webm) | Side view, first 24 s, bends to pick up the weight first | 3 | 3 | 56°, 47°, 45° |
| [Squat demonstration](https://commons.wikimedia.org/wiki/File:Squat_-_exercise_demonstration_video.webm) | Turned part way to the camera | 2 | 2 | 66°, 69° |

- **Does tracking hold up for push-ups side on? Yes.** The body was found in 1,935 of 1,938 frames of the three push-up videos. The three misses are in the crush grip video: its first two frames, and one at 0.8 s while the person gets into position.
- While someone holds still at the top, the elbow angle moves by about 1° (standard deviation, 0.6° to 1.0°). Lying on the floor it moves by 2.6°.
- Bending to the floor for the weight, and getting down into a push-up, were not counted. Push-up videos gave 0 squats, and squat videos gave 0 push-ups.
- The simple jump in `reps.ts` gave 0 jumps in all five videos, where nobody jumps.

**Misses and limits**

- The fifth crush grip push-up is only counted when the video ends (`finish()`), because the video stops before the arms are straight.
- At 15 frames a second one of the five crush grip push-ups was missed: the first one, right after getting into position.
- A straight body does not read 0°. The first rep of a set read 17° and 22°, and later reps 6° to 12°. A rule of "at most 15°" would wrongly mark some good reps, so 25° is safer until we test on our own people.
- Down and up times in the crush grip video changed by up to 50 ms between 30 and 15 frames a second. In the interval video one changed by 180 ms.
- Planted feet seemed to lift by up to 8 cm, so jumps lower than 10 cm are ignored.
- We have not checked any angle against a real protractor or a motion capture system.

## Made-up motion, December 27, 2026

Generated reps with a known answer (`web/src/practice.ts`), with about 4 mm of noise on every joint. The tests check these every time.

| | Allowed error in the tests |
|---|---|
| Count, 10 push-ups and 10 squats | none |
| Lowest angle | 4° |
| Hip line, sagging 2°, 12° and 25° (no noise) | 1.5° |
| Time down and time up, camera | 120 ms |
| Time down and time up, AirPods only | 300 ms |

AirPods alone read each part of a rep about 100 to 250 ms too short, because the head hardly moves at the very start and end. No real AirPods have been used with this yet.

## To do on our own people

Write down the date, who did it, every attempt and the misses. No films in the repo.

### Count: 5 sets of 10 push-ups

| Set | Who | Person counting | Camera only | AirPods only | Both | Notes |
|---|---|---|---|---|---|---|
| 1 | | | | | | |
| 2 | | | | | | |
| 3 | | | | | | |
| 4 | | | | | | |
| 5 | | | | | | |

### Depth: hold the bottom 10 times

| Hold | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|---|---|---|---|
| Elbow angle | | | | | | | | | | |

### Spotting mistakes: 20 reps by drawing a card

Cards: good, shallow, sagging, fast. Guessing gets about 5 of 20.

| Rep | Card | App said | Right? |
|---|---|---|---|
| 1 | | | |
| 2 | | | |
| 3 | | | |
| 4 | | | |
| 5 | | | |
| 6 | | | |
| 7 | | | |
| 8 | | | |
| 9 | | | |
| 10 | | | |
| 11 | | | |
| 12 | | | |
| 13 | | | |
| 14 | | | |
| 15 | | | |
| 16 | | | |
| 17 | | | |
| 18 | | | |
| 19 | | | |
| 20 | | | |

### Jumps: tape measure against the app

Side on, whole body in view, phone still, 240 frames a second if the phone has it. Measure from the toes at take-off to the heels at landing.

| Jump | Who | Kind | Tape (cm) | App (cm) | Frames a second | Notes |
|---|---|---|---|---|---|---|
| 1 | | | | | | |
| 2 | | | | | | |
| 3 | | | | | | |
| 4 | | | | | | |
| 5 | | | | | | |
| 6 | | | | | | |
| 7 | | | | | | |
| 8 | | | | | | |
| 9 | | | | | | |
| 10 | | | | | | |

## Credits

The joint positions in `web/tests/recorded.json` were tracked in the videos above. They contain numbers only, no pictures. Interval push-ups, crush grip push-ups and racked squats: Taco Fleur, CC BY-SA 4.0. Squat demonstration: FitnessScape, CC BY 3.0. Hand-release push-up: Army Combat Fitness Test, public domain.
