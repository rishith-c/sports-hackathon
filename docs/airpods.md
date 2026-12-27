# What AirPods can measure

Written 2026-12-27. "Ours" is our own code on made-up signals at 25 readings a second: it shows that the code works, not how good it is on a person. Nothing here has been checked on a real person yet.

## What Apple gives

- `CMHeadphoneMotionManager` sends the direction of the head, the turning rate and the acceleration without gravity. iOS 14 and macOS 14 or later [1, 2].
- **About 25 readings a second.** Apple does not say this. Two papers that used AirPods Pro do [3, 4]. Our practice bridge sends 50, so it looks better than real life.
- **Which ones:** the ones with head tracking. Apple names AirPods Pro [2], and AirPods Pro 2 and AirPods 4 in a sample [5]. Lists by others add AirPods 3, AirPods Max and Beats Fit Pro [6]. AirPods 1 and 2 are on none of these lists.
- **One AirPod is enough.** Only one of the two sends at a time, and each reading says which. Take that one out and the other takes over. Take both out and the app is told they are gone. This needs Automatic Ear Detection to be on [2]. An app cannot choose the side.
- **Not found:** the strongest hit an AirPod can feel. So we never give a landing in body weights.

## What it can measure

| What | Where it is worn | How | Expected error | Source |
|---|---|---|---|---|
| Jump height | Ears or waist | Time without weight, height = g t² / 8 | Ear, in a study: 4 cm on average, reading rate not known to us. Good watch on the wrist against a force plate: 1.5 cm on average, 95% within about 4 cm. Ours: 96 to 99 of 100 made-up jumps inside the 4 to 5 cm we promise | [7] through [8]; [9]; `air/jump.ts` |
| Jump height, camera and AirPods | Ears or waist | Both, the more certain one counts more. Too far apart: "They disagree", no average | Never better than 1.5 cm | `air/jump.ts` |
| Landing: soft, medium, hard | Ears or waist | How fast the fall was stopped | Rough. Made up: no soft landing was called hard, but more than half of the stiff ones were not either. Believe "hard", do not praise "soft" | `air/jump.ts` |
| Running steps a minute | Ears | How often the bounce repeats | Ear, at 50 readings a second, 30 runners: 3.5 steps a minute (2.2%). Ours: 95% within 4, on a made-up runner; walking gives no number | [4]; `air/steps.ts` |
| Balance on one leg | Ears | How far the head sways from its own middle, in degrees | No study with an ear sensor found. Sensors on the lower back follow a force plate well (0.84 to 0.88), but repeat less well. Compare a player only with himself. Ours: within half a degree of the made-up sway | [10]; `air/balance.ts` |
| Nod for yes, shake for no | Ears | Three quick swings one way and back, body quiet | No error rate found. Apple's own AirPods do this for Siri. Ours: at least 76 of 80 made-up answers heard, none wrong, and nothing heard in ten other movements | [11]; `air/nod.ts` |
| Push-ups and squats, counted | Ears | Up and down of the head | No ear number found. On the chest: 95% for five exercises, counting and naming together | [12]; `reps.ts` |
| Punches and paddle shots | Wrist, under a band | How fast the forearm turns | Smartwatch, 10 people: 98.8% of punches found, 91.1% named right for a new person. A watch sends more readings than an AirPod | [13], summary only; `hits.ts` |

## What it cannot do

- **Time a jump from a pocket, ankle or wrist.** A swinging arm or leg is pulled outwards, so it is never without weight.
- **Tell height from bent legs.** Landing with the knees pulled up makes the flight longer. Every flight-time method has this, the camera too, so two sensors that agree can both be too high.
- **Feel the other foot.** In the balance game only the camera sees a foot that comes down softly.
- **Measure force, or the speed of a ball.**

## Sources

1. Apple, [CMHeadphoneMotionManager](https://developer.apple.com/documentation/coremotion/cmheadphonemotionmanager)
2. Apple, [What's new in Core Motion, WWDC 2023](https://developer.apple.com/videos/play/wwdc2023/10179)
3. [EarDA](https://arxiv.org/abs/2406.16943), AirPods Pro 2: "the highest value allowed by API, which is 25 Hz"
4. [Ear-worn sensors in running, 2026](https://mobile-systems.cl.cam.ac.uk/papers/jab26.pdf), made with OpenEarable. Names 25 Hz for AirPods Pro
5. Apple, [Getting motion-activity data from headphones](https://developer.apple.com/documentation/coremotion/getting-motion-activity-data-from-headphones), seen in search results only
6. [AirPodsPro Motion Sampler](https://github.com/tukuyo/AirPodsPro-Motion-Sampler), seen in search results only
7. Moschina, Röddiger, Beigl, Vertical Jump Test Using an Earable Accelerometer, 2023. We could not open the paper itself
8. [A Survey of Earable Technology](https://arxiv.org/abs/2506.05720), gives the 0.04 m of [7]
9. [Polar Vantage V2 against a force plate](https://pmc.ncbi.nlm.nih.gov/articles/PMC9650676/), 15 people: 1.54 cm average, limits -3.48 to +4.11 cm
10. [Lower-back sensor and postural sway](https://pmc.ncbi.nlm.nih.gov/articles/PMC6446366/), 32 people, standing on two legs, seen in search results only
11. Apple, [Head gestures with AirPods](https://support.apple.com/guide/airpods/devb2c431317/web), seen in search results only
12. [ExerSense](https://arxiv.org/abs/2004.10026). Its earbud was worn but not evaluated
13. BoxerSense, seen in a search summary only
