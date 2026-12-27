# Somatic movement checks · 27 December 2026

This checks **repetition counts** from `MoveCounter` at `6aca51e`. No form grades, jump distances, shot releases or live-camera performance were validated here. Setup movements and edits still fool the counter.

## Method

We compared full cycles visible in the first 40 seconds or the entire clip if shorter. We counted by hand using pictures about 0.53 seconds apart. Quick, cropped or cut movements can be ambiguous. A zero means a visible segment with no complete rep. “Unclear” means the video cannot establish the count.

We sampled at 15 Hz with the full MediaPipe model on CPU, one person, and passed world landmarks through `FloorTracker`. The local replay harness repeats the first and last poses for about one second each. This can complete partial edge cycles. The counter ran without the session’s readiness and framing checks. The six comparison clips were labelled before the recorded run at 12:40 local time. The counter stayed fixed. Each film has one primary move. Secondary checks are notes only.

## Tuning

The team used these films to adjust the counter. For the ten clips with a definite hand count, **25 by hand, 25 detected**. The three crowd clips are excluded. This measures fit to familiar examples.

| Film on Commons | Licence | By hand | Counter | What happened |
|---|---|---:|---:|---|
| [1 · Navy push-ups](https://commons.wikimedia.org/wiki/File:Navy-seal-buds-training-push-ups.ogv) | Public domain | Unclear | 0 | Front view of a crowd. No single participant to follow. |
| [2 · Interval push-ups](https://commons.wikimedia.org/wiki/File:Interval_Push-ups.webm) | CC BY-SA 4.0 | 4 | 4 | Clear side view. |
| [3 · Hand-release push-up](https://commons.wikimedia.org/wiki/File:Army_Combat_Fitness_Test-_Hand-Release_Push-Up_%28HRP%29_%28Event_3%29.webm) | Public domain | 0 | 0 | Instruction segment. No complete cycle. |
| [4 · Millard push-ups](https://commons.wikimedia.org/wiki/File:22_pushups_for_22_veterans_-_Millard_-_Don_Bacon_for_Congress.webm) | CC BY 3.0 | ≈5 | 4 | Possible miss in a crowd. |
| [5 · Group push-ups](https://commons.wikimedia.org/wiki/File:22_pushups_for_22_veterans_-_Don_Bacon_for_Congress.webm) | CC BY 3.0 | Unclear | 6 | Tracker reported implausible body-line offsets in the crowd. |
| [9 · Squats](https://commons.wikimedia.org/wiki/File:Squat_-_exercise_demonstration_video.webm) | CC BY 3.0 | 2 | 2 | Two visible cycles. |
| [10 · Barbell squats](https://commons.wikimedia.org/wiki/File:Barbell_back_squat_exercise_demonstration.webm) | CC BY-SA 4.0 | 4 | 4 | Also used to check the separate phase experiment below. |
| [11 · Sit-ups](https://commons.wikimedia.org/wiki/File:Demonstration_of_A_Sit-up.webm) | CC BY-SA 3.0 | 2 | 2 | Using the curl-up counter instead gave three, including a close-up. |
| [14 · Pull-ups](https://commons.wikimedia.org/wiki/File:Pull-ups_-_exercise_demonstration_video.webm) | CC BY 3.0 | 2 | 2 | Starts and ends mid-movement. Sensitive to edge padding. |
| [21 · Jumping jacks](https://commons.wikimedia.org/wiki/File:The_6-Minute_Sweat_Workout._Jumping_Jacks-NeN8c-94EOo.webm) | CC BY 3.0 | 8 | 8 | Short, fast set. |
| [23 · Hanging leg raise](https://commons.wikimedia.org/wiki/File:Leg_raises_-_exercise_demonstration_video.webm) | CC BY 3.0 | 1 | 1 | Hanging variant per the tuning log. The floor variant gave zero. |
| [24 · Shoulder press](https://commons.wikimedia.org/wiki/File:Shoulder_press_-_exercise_demonstration_video.webm) | CC BY 3.0 | 1 | 1 | One complete press. |
| [26 · Deadlift](https://commons.wikimedia.org/wiki/File:Deadlift_-_exercise_demonstration_video.webm) | CC BY 3.0 | 1 | 1 | Counted as a hip hinge. |

## Seen before labelling

An earlier test run exposed these predictions before we counted by hand. These films did not tune the counter. Across three clips with a definite reference, **5 by hand, 7 detected**. Two setup movements produced extra counts. The cropped clip is excluded.

| Film on Commons | Licence | By hand | Counter | What happened |
|---|---|---:|---:|---|
| [6 · Squats](https://commons.wikimedia.org/wiki/File:Squats_Wikipedia.webm) | CC BY-SA 3.0 | Unclear | 2 | Detections at 11.5 and 19.0 s during close-ups. A possible squat at 27–35 s lacks visible joints. |
| [7 · Racked kettlebell squats](https://commons.wikimedia.org/wiki/File:Kettlebell_Racked_Squats_%28side_view%29.webm) | CC BY-SA 4.0 | 5 | 6 | The weight pickup at 2.8 s counted as a squat. The five subsequent turns lined up. |
| [12 · Home sit-ups](https://commons.wikimedia.org/wiki/File:Muscle_Strengthening_at_Home_-_Sit-ups.webm) | Public domain | 0 | 1 | Lying down at 14.6 s counted. Three small crunch motions followed. The separate curl-up counter gave two, including setup. |
| [13 · Navy pull-ups](https://commons.wikimedia.org/wiki/File:Navy-seal-buds-training-pull-ups.ogv) | Public domain | 0 | 0 | Talking and approaching the equipment. |

## Blind at labelling

We recorded the estimates before seeing predictions. **About 4 apparent cycles by hand, 4 detected across two films.** The sum hides opposite errors. Both references are uncertain, so neither supports an exact accuracy estimate.

| Film on Commons | Licence | By hand | Counter | What happened |
|---|---|---:|---:|---|
| [15 · Marine pull-ups](https://commons.wikimedia.org/wiki/File:Get_Fit-_Proper_Pull-Up_Technique%2C_Marine_Corps_Air_Station%2C_Iwakuni%2C_Japan_2026_%28B-ROLL%29_%281017606%29.webm) | Public domain | ≈2 | 3 | A hand close-up triggered a count at 10.3 s. Events at 31.5 and 35.8 s fit two apparent pulls. Cropping and a cut at 19–25 s obscure the rest. |
| [16 · Forward lunges](https://commons.wikimedia.org/wiki/File:Strength_Training_Circuit-_Forward_Lunge.webm) | Public domain | ≈2 | 1 | Two edited demonstrations. No detection for the first at 15.5–26.1 s. The second registered at 35.4 s. |

## Open films

No score is reported for [17 · lunge](https://commons.wikimedia.org/wiki/File:Forward_lunge_training.webm), [18 · plank](https://commons.wikimedia.org/wiki/File:Naval_Station_Rota_Navy_250_Plank_Challenge_%28986473%29.webm), [20 · jumping jacks](https://commons.wikimedia.org/wiki/File:Jumping_Jacks-GcfADxQr0kI.webm), [22 · jumping jacks](https://commons.wikimedia.org/wiki/File:Performing_jumping_jacks_near_the_ocean-2yKNwBzs3eU.webm), [25 · shoulder press](https://commons.wikimedia.org/wiki/File:Muscle_Strengthening_at_Home_-_Overhead_Press.webm) or [27 · hinge](https://commons.wikimedia.org/wiki/File:Kettlebell_Racked_Deadlifts.webm). Tracking stopped when the browser returned to the app. Some traces already existed but none of these six went through the counter. Film 17 appears to repeat film 16. Keep both in the same group and count the footage only once in any future evaluation. [8 · goblet squat](https://commons.wikimedia.org/wiki/File:Kettlebell_Goblet_Squat.webm) and [19 · jumping jack](https://commons.wikimedia.org/wiki/File:Jumping_jack_movimiento.ogg) had no usable trace.

## Separate phase cross-check

[check_phases.py](check_phases.py) fits a small classifier for each named exercise from 41 hand-labelled poses. It uses the existing tracker. It has no connection to scoring, XP or the production counter.

For each side, divide the distance between the outer joints by the sum of the two segment lengths. Average both sides. For a labelled start or turn, use the nearest pose within 50 ms. The prediction is whichever training median is closer.

| Movement | Film and creator | Joints | Labels | Start median | Turn median |
|---|---|---|---:|---:|---:|
| Push-up | [2 · Taco Fleur](https://commons.wikimedia.org/wiki/File:Interval_Push-ups.webm) | Shoulder, elbow, wrist | 17 | 0.9724 | 0.6325 |
| Squat | [9 · FitnessScape](https://commons.wikimedia.org/wiki/File:Squat_-_exercise_demonstration_video.webm) | Hip, knee, ankle | 9 | 0.9989 | 0.7480 |
| Sit-up | [11 · Wxhsyhzz](https://commons.wikimedia.org/wiki/File:Demonstration_of_A_Sit-up.webm) | Shoulder, hip, knee | 8 | 0.8918 | 0.4866 |
| Pull-up | [14 · FitnessScape](https://commons.wikimedia.org/wiki/File:Pull-ups_-_exercise_demonstration_video.webm) | Shoulder, elbow, wrist | 7 | 0.9771 | 0.7826 |

Only squats had a second film. On [10 · Your Move](https://commons.wikimedia.org/wiki/File:Barbell_back_squat_exercise_demonstration.webm), the model matched 7 of 7 selected starts and 5 of 5 selected turns. For cycles, it waits for start → turn → start, ignores the middle half of the median interval and resets after a gap longer than 600 ms. It found the four visible turns near 1.53, 5.13, 8.73 and 12.40 s. Subsampling the same trace to 7.5 and 5 Hz still gave four. These are repeated checks on one clip. Film 10 was withheld from fitting this classifier but was already familiar to the counter team.

From `web/`, run `python3 src/moves/check_phases.py /path/to/local/traces`. The directory needs 2, 9, 10, 11 and 14 as numbered JSON files with `n`, `frames[].t` in milliseconds starting at 1000 and `frames[].joints` as 33 flattened xyz triples. The script contains the label times. Keep all media and traces local. Source pages above give credits and licences ([BY 3.0](https://creativecommons.org/licenses/by/3.0/), [BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/), [BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)).

## Tutorial review

The table compares `library.ts` to movement descriptions. Position, camera view, angle targets in degrees and slack are Somatic’s implementation choices. The guides support the movement descriptions only. A joint angle cannot verify every coaching cue.

| Move and guide | Setup and camera | Joint, rest → turn or hold | Cue check and limits |
|---|---|---|---|
| [Push-up · ACE](https://www.acefitness.org/resources/everyone/exercise-library/41/push-up/) | Face down, side | Elbow 165 → 90 | Lower and press back as a unit. The separate hip-line check helps. |
| [Squat · Mayo Clinic](https://www.mayoclinic.org/healthy-lifestyle/fitness/multimedia/squat/vid-20084663) | Standing, side | Knee 170 → 95 | Bend knees and hips, then stand. A weight pickup can look identical. |
| [Curl-up · ACE](https://www.acefitness.org/resources/everyone/exercise-library/52/crunch/) | Face up, side | Hip 130 → 105 | Shoulders lift a little while the lower back stays down. Hip motion alone is ambiguous. |
| [Sit-up · US Army §4-38](https://www.armyresilience.army.mil/ard/images/pdf/Policy/ARN35869-ATP_7-22.01-002-WEB-5.pdf#page=81) | Face up, side | Hip 130 → 60 | Rise to upright and lower the shoulder blades. A camera cut or lying down can mimic this. |
| [Plank · ACE](https://www.acefitness.org/resources/everyone/exercise-library/32/front-plank/) | Face down, side | Hip 175 hold | Keep hips in line over forearm support. The line check cannot confirm elbow placement. |
| [Side plank · ACE](https://www.acefitness.org/resources/everyone/exercise-library/101/side-plank-with-straight-leg/) | On side, front | Hip 175 hold | Support the shoulder over the elbow and raise the hips. Sideways sag needs a separate test. |
| [Pull-up · ACE](https://www.acefitness.org/resources/everyone/exercise-library/191/pull-ups/) | Hanging, front | Elbow 165 → 90 | Pull up without swinging, then extend the arms. Elbow bend cannot confirm chin clearance. |
| [Dead hang · Cleveland Clinic](https://health.clevelandclinic.org/how-to-improve-grip-strength) | Hanging, front | Elbow 170 hold | Arms long and feet clear. The tracker cannot confirm weight on the bar. |
| [Lunge · Mayo Clinic](https://www.mayoclinic.org/healthy-lifestyle/fitness/multimedia/lunge/vid-20084662) | Standing, side | Knee 170 → 95 | Step, bend both knees and push back. Keep the full movement in one view. |
| [Glute bridge · Mayo Clinic](https://www.mayoclinic.org/healthy-lifestyle/labor-and-delivery/multimedia/bridge-exercise/img-20006409) | Face up, side | Hip 125 → 172 | Lift until shoulders, hips and knees align. More extension is not always better. |
| [Leg raise · Oxford Health NHS](https://www.oxfordhealth.nhs.uk/wp-content/uploads/sites/22/2023/10/Core-Strenght-L3.pdf#page=2) | Face up, side | Hip 170 → 95 | Lift both straight legs and lower under control. Bent knees can mimic the hip angle. |
| [Wall sit · Liverpool NHS](https://www.uhliverpool.nhs.uk/patients-and-visitors/patient-leaflets/patellofemoral-pain) | Sitting, side | Knee 95 hold | Slide down with back supported. Knee angle alone cannot establish wall contact. |
| [Dip · NASM](https://www.nasm.org/resource-center/exercise-library/bench-dips) | Upright, side | Elbow 165 → 95 | Bench version bends elbows behind the body. The upright check cannot identify the support. |
| [Biceps curl · Mayo Clinic](https://www.mayoclinic.org/healthy-lifestyle/fitness/multimedia/biceps-curl/vid-20084675) | Standing, side | Elbow 160 → 50 | Keep upper arms still while curling. The elbow check misses body swing. |
| [Shoulder press · ACE](https://www.acefitness.org/resources/everyone/exercise-library/71/standing-shoulder-press/) | Standing, front | Elbow 70 → 165 | Start near the shoulders, press overhead and lower. Extension alone misses the hand path. |
| [Lateral raise · ACE](https://www.acefitness.org/resources/everyone/exercise-library/26/lateral-raise/) | Standing, front | Shoulder 15 → 85 | Raise out to shoulder level with elbows soft. A forward raise can reach the same angle. |
| [Jumping jack · ACE](https://www.acefitness.org/resources/pros/expert-articles/5880/a-basic-high-intensity-interval-training-routine-for-beginning-exercisers/) | Standing, front | Shoulder 20 → 155 | Open the feet with the arms up, then close. The counter measures arms only. |
| [Hip hinge · ACE](https://www.acefitness.org/resources/everyone/exercise-library/33/hip-hinge/) | Standing, side | Hip 172 → 100 | Move hips back with a small knee bend. A deep squat can also close the hip. |
| [Mountain climber · ACE](https://www.acefitness.org/resources/everyone/exercise-library/258/mountain-climbers/) | Face down, side | Hip 170 → 95 | Alternate knees towards the chest from hand support. Two steps make a cycle. |
| [Running in place · UHCW NHS](https://www.uhcw.nhs.uk/download/clientfiles/files/Patient%20Information%20Leaflets/Medicine/Cardiology/Cardiac%20Rehabilitation%20Circuit%20Training%20Programme.pdf#page=9) | Standing, side | Hip 170 → 115 | Alternate light steps. Hip lift is useful for cadence but varies with running style. |
| [Overhand throw · Little League](https://www.littleleague.org/downloads/tee-ball-program-week-2/) | Standing, side | Shoulder 25 → 145 | Step with the opposite foot and follow through. Raising an arm does not establish a release. |
| [Hanging leg raise · PureGym](https://www.puregym.com/exercises/abs/hanging-leg-raises/) | Hanging, side | Hip 165 → 90 | Lift towards horizontal and lower without swinging. Use the hanging variant for film 23. |
| [Basketball shot · Jr. NBA](https://jr.nba.com/shooting/) | Standing, side | Elbow 85 → 165 | Extend upward and follow through. Elbow extension during the dip can double-count the reconstructed Ray shot. |
