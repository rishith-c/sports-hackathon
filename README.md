# Somatic

Say what you want to get better at, like "add 10 cm to my broad jump". An AI turns it into your own path of short lessons. Any camera films you, the page measures every jump, push-up, squat, pickleball touch and punch, and a 3D athlete does your movement again with one thing to fix. AirPods can add what a camera cannot see.

Made at the Sports App Hackathon, December 27, 2026.

**Try it:** https://somatic-topaz.vercel.app. Add `?practice` to play with a made-up player and no camera. The public page has no server behind it, so its paths are saved ones. On a Mac with Codex signed in, Astra writes the paths, answers questions and looks at your jump.

```bash
cd web && npm ci && npm run build && npx vite preview --port 5190
```

- `web/`: the app. See [web/README.md](web/README.md).
- `bridge/`: the Mac app that reads AirPods motion. See [bridge/README.md](bridge/README.md).
- [docs/results.md](docs/results.md): how well the measuring works, with the misses.
- [AGENTS.md](AGENTS.md): who is building what.

## What leaves your Mac

Body tracking and measuring run in the page. Your film stays there until you ask Astra about a jump; then a few still pictures of that jump go to OpenAI, and the screen says so first. The goals and questions you type or say go to OpenAI as text.

## What we use from others

- [three.js](https://threejs.org) (MIT): 3D.
- [MediaPipe](https://github.com/google-ai-edge/mediapipe) (Apache 2.0): body tracking from the camera.
- [airpods-lab](https://github.com/lahirumaramba/airpods-lab) (MIT): the AirPods bridge, copied without changes.
- [Kokoro 82M](https://huggingface.co/hexgrad/Kokoro-82M) and [kokoro-js](https://github.com/hexgrad/kokoro) (Apache 2.0): the coach's voice.
- [Human Base Meshes](https://www.blender.org/download/demo-files/) by Blender Studio (CC0): our human bodies, the players in the library and the crowd start from these. The scripts in `web/src/game/blender/` turn them into our players.
- [MakeHuman](http://www.makehumancommunity.org) and MPFB (assets CC0): the eight people. More in [web/public/people/LICENSE.md](web/public/people/LICENSE.md).
- [CMU Graphics Lab Motion Capture Database](http://mocap.cs.cmu.edu): the coach's 28 movements. The database was created with funding from NSF EIA-0196217.
- [Saira](https://fonts.google.com/specimen/Saira) (SIL Open Font License): numbers on shirts and screens.
- Recorded sounds, all CC0: every one is named in [web/src/feel/CREDITS.md](web/src/feel/CREDITS.md).
- `web/src/cloud/splat.ts` can show scenes made with [SHARP](https://github.com/apple/ml-sharp) by Apple. That model is for research only, is not in this repo, and no page opens it.
[https://claude.ai/artifact/DRw9LYp9CCSrZ2VVRyWNzi#178cff2f-1eca](url)
