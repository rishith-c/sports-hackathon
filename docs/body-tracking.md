# Which body tracker does the replay use?

27 December 2026. We had two ways to get the player's body in 3D from one camera, so we measured both.

- **MediaPipe Pose** (full model), running in the page, then our own step that puts the body on the floor.
- **Apple's 3D body model**, built into macOS (`VNDetectHumanBodyPose3DRequest`).

**Decision: MediaPipe is the only source of the body.** It was closer to the truth in all 8 films. Joining the two was also worse than MediaPipe alone.

## How we measured

With a real person nobody knows exactly where each joint is. So we drew one: the realistic player in our 3D gym, where every joint is known. We made 8 films at 30 pictures a second, 1280 x 720:

- 5 made-up jumps: broad jump from the side and turned 20 degrees, high jump from the side, half turned and from the front.
- 3 movements that our own tracker had taken from real films, played by the drawn player.

Both models saw the same pictures (Apple's film was compressed as MP4). Both bodies were scaled to the player's size and measured from the middle of the hips. Each got the tilt that suited it best, so a slanted camera does not count against either.

## Mean error in cm, over the 8 films

| | MediaPipe, in the picture | Apple, in the picture | MediaPipe, depth | Apple, depth |
|---|---|---|---|---|
| Hips | **2.2** | 3.9 | **1.5** | 3.5 |
| Shoulders | **5.5** | 8.4 | **5.4** | 10.4 |
| Knees | **6.2** | 10.1 | **4.3** | 9.2 |
| Arms | **6.6** | 11.9 | **7.9** | 13.3 |
| Ankles | **5.3** | 10.7 | **5.9** | 13.2 |

All these joints together, in 3D: MediaPipe **8.5 cm**, Apple 15.6 cm. "In the picture" is sideways and up or down. "Depth" is toward the camera.

- **Feet:** Apple's model has no heels or toes. MediaPipe was 7.5 cm off in the picture and 7.6 cm in depth, without the best tilt.
- **Knee bend:** a tie, both 12 degrees off on average. Apple was closer in 5 films and MediaPipe in 3.
- **Flat joints in the picture:** nearly equal, 2.2 to 2.8 % of body height for MediaPipe and 2.4 to 4.0 % for Apple's 2D model.

## Limits

- A drawn player is not a real one: sharp pictures, even light, one body shape.
- The 3 real movements came from MediaPipe, which may favour it. The 5 made-up jumps do not have that problem and give the same answer.
- A joint in the drawn body does not sit in exactly the same place as in either model, so part of every error is a difference in definition.
- These are errors in the 3D pose for the replay. They are not the error of the jump distance or height. Those are in `results.md`.
