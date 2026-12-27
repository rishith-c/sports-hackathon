# Somatic

Tell it your goal, like "improve my pushups". AI turns it into a short game, your AirPods and laptop camera measure each rep, and a 3D body made of particles shows your form as you move. Somatic is a working name.

Made at the Sports App Hackathon, December 27, 2026. Work in progress.

- `web/`: the app. See [web/README.md](web/README.md) to run it.
- `bridge/`: the Mac app that reads AirPods motion. See [bridge/README.md](bridge/README.md).
- [AGENTS.md](AGENTS.md): who is building what.

## Open source we use

- [airpods-lab](https://github.com/lahirumaramba/airpods-lab) (MIT): the AirPods bridge, copied without changes.
- [three.js](https://threejs.org) (MIT): 3D.
- [MediaPipe](https://github.com/google-ai-edge/mediapipe) (Apache 2.0): body tracking from the camera.
- [Human Base Meshes](https://www.blender.org/download/demo-files/) by Blender Studio (CC0): the bodies of Klay Thompson, Ray Allen, your player and the crowd start from these. The scripts in `web/src/game/blender/` turn them into our players.
- [Saira](https://fontsource.org/fonts/saira) (OFL 1.1): the font on some pages.
- The eight athletes, their motions and the sounds have their own lists: [people](web/public/people/LICENSE.md) and [sounds](web/src/feel/CREDITS.md). The recorded voice clips are for non-commercial use only.
