# Where the two jump shots come from

`shot.ts` rebuilds Klay Thompson's and Ray Allen's jump shots from video breakdowns and published measurements. The athlete is a generic body at each player's height, not a likeness. No video or picture of a player is in this repository.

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

- [PMC9590067](https://pmc.ncbi.nlm.nih.gov/articles/PMC9590067/), ten professional men shooting threes: knee 112.5 ± 7.4° at the start of the push, arm 56.9 ± 8.5° above level at release. `tests/shot.test.ts` checks both shots against these ranges.
- Also read: [PMC12883162](https://pmc.ncbi.nlm.nih.gov/articles/PMC12883162/), [PMC7908352](https://pmc.ncbi.nlm.nih.gov/articles/PMC7908352/), [PMC10974731](https://pmc.ncbi.nlm.nih.gov/articles/PMC10974731/).

## Estimates

These are not measurements of either player: the exact degrees of turn and lean, joint angles between the key moments, stance widths, forward drift, leg kick, Klay's jump height and launch angle. Ray's 48° launch angle and the two backward turns a second are second-hand. Ray's 38 cm jump is worked out from the time between take-off and release. The page says that some angles are estimates.

## Models

The body starts from Blender's CC0 human base meshes. The ball and hoop are built from the NBA's sizes in `blender/props.py`.
