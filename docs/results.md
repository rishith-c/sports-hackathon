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

## The camera on the page, December 27, 2026

The body tracker now runs in its own thread and always takes the newest picture (`web/src/tracker.ts`), joints are placed where the picture shows them (`fromPicture` in `web/src/pose.ts`), and the 3D body is drawn where the player is now instead of a little behind (`web/src/live.ts`).

**How accurate.** 56 films of our own 3D people doing 28 motions, side on and from the front, 5,762 pictures. The true joints are known, because we made the films. They are cleaner than a real room.

| | Before | Now |
|---|---|---|
| Elbow and knee angle, middle case | 12.8° off | 10.7° off |
| Elbow and knee angle, worst 5 in 100 | 46° off | 41° off |
| Joints in 3D, middle case | 12.4 cm off | 11.6 cm off |
| Fast hands and feet on screen, picture 30 ms old | 16.2 cm off | 11.0 cm off |
| Shaking of joints at rest on screen | 2.2 mm | 1.3 mm |

**How smooth.** The real page with a film as the webcam, 1280 x 720, 30 pictures a second, on a desktop PC with an RTX 5080. The last two columns are with the page's processor time cut to a quarter, to be nearer to a laptop.

| | Now | Before, slowed | Now, slowed |
|---|---|---|---|
| Pictures read a second | 30 | 29 | 30 |
| Drawings a second | 144 | 99 | 142 |
| Longest gap between two drawings (1 in 1,000) | 12 ms | 75 ms | 18 ms |
| From filmed to tracked, middle case | 22 ms | 16 ms | 16 ms |

**Real people on film.** Openly licensed videos from Wikimedia Commons, counted by the app's `MoveCounter`. The true counts were read from stills by the person who made this change.

| Video | True | Counted | Body found |
|---|---|---|---|
| [Jumping jacks](https://commons.wikimedia.org/wiki/File:Jumping_Jacks-GcfADxQr0kI.webm), first 20 s, from the front | 20 | 20 | 600 of 600 pictures |
| [Interval push-ups](https://commons.wikimedia.org/wiki/File:Interval_Push-ups.webm), first 26 s, side view | 3 | 3 | 780 of 780 pictures |

**Misses and limits**

- Upside down it still goes wrong: in cartwheels, flips, spin kicks and breakdance the body can be 50 to 100 cm off for up to half a second.
- Depth is the weak side of one camera. A wrist is about 4 cm off in the picture and 12 to 14 cm off towards or away from the camera.
- Google's larger model (`pose_landmarker_heavy`) was not better here: 13.1 cm and 13.7°, and slower.
- Not measured yet: a real person in front of a webcam or an iPhone, and the speed on a Mac.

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

## Four real broad jumps, 27 December, 14:08

One player, filmed by a MacBook Pro camera (1920x1080, about 30 pictures a second) from the floor, with another person in the background. The film is not in the repo.

- **Found:** 4 of 4 jumps, none made up.
- **Take-off and landing**, against the single pictures of the film (each about 17 ms off at most):

| Jump | Take-off, film | Take-off, app | Landing, film | Landing, app | In the air, film | In the air, app |
|---|---|---|---|---|---|---|
| 1 | 1215 ms | 1183 ms | 1690 ms | 1699 ms | 475 ms | 516 ms |
| 2 | 1250 ms | 1219 ms | 1690 ms | 1698 ms | 440 ms | 479 ms |
| 3 | 1045 ms | 997 ms | 1390 ms | 1339 ms | 345 ms | 342 ms |
| 4 | 1005 ms | 926 ms | 1410 ms | 1456 ms | 405 ms | 530 ms |

- **Miss:** jump 4 was 125 ms too long in the air, so its height came out much too high (34 cm instead of about 20). Being fixed.
- **Miss:** the arm swing was wrong or missing in all four.
- **Distance:** not checked, nobody measured it with a tape. In body heights the app says 0.82, 1.23, 0.93 and 1.25, each about 0.1 off.
- **Astra 6.3**, from small pictures of the same film, in 12 s for all four: jump 4 has the best technique (forward take-off, knees high, heels far in front, steady landing), and the one thing to change is a bigger arm swing. That is Astra's opinion, not a measurement.

