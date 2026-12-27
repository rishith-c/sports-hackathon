# Follow Through

Shows a basketball shot as energy moving up the body. A webcam tracks the whole body in 3D, and one AirPod on the shooting hand measures the wrist snap.

## Run it

Needs Node 22 or newer. The first install downloads the pose model, so do it while you have wifi. After that the app works offline.

```bash
cd web
npm install
npm run dev
```

Open http://localhost:5173 in Chrome or Edge and allow the camera. Run it on the same Mac as the AirPod program, because that program only talks to its own computer.

| Address | What it does |
|---|---|
| `/` | Camera and AirPod |
| `/?practice` | Made-up player and AirPod, for working on the visuals |
| `/?video=clip.webm` | A video file from `public/` in place of the camera |
| `/?model=lite` | Faster, less accurate body tracking, for a slow laptop |
| `/?airpod=ws://127.0.0.1:9000` | AirPod program on another port |

## Take a shot

1. Stand side on to the camera, shooting arm nearest to it, head to feet in view. Keep the camera still.
2. Press **Match timing** and swing a straight arm up and down for nine seconds, at an uneven speed with a stiff wrist. This lines up the AirPod with the camera.
3. Shoot. The replay starts by itself.
4. Press **Save as ghost**, then try to beat it.

Keys: space to shoot again, `g` to save the ghost, `m` to match timing, `f` for full screen.

## What the AirPod program must send

A WebSocket server on `ws://127.0.0.1:8765` that sends one JSON message per reading. This is the format [airpods-lab](https://github.com/lahirumaramba/airpods-lab) (MIT) already uses, so its `bridge/` works without changes.

```json
{ "type": "motion", "timestamp": 5012.34, "rotationRate": { "x": 0.1, "y": 2.4, "z": -0.3 } }
```

- `timestamp`: seconds, straight from `CMDeviceMotion.timestamp`
- `rotationRate`: radians per second, straight from `CMDeviceMotion.rotationRate`

Other fields are ignored. Turn off Automatic Ear Detection in the AirPod settings, and leave the other AirPod in its closed case.

To test without an AirPod, run `node scripts/fake-bridge.mjs`.

## How it measures

- Knee, hip and elbow: how fast each joint straightens, from the camera.
- Wrist: how fast the hand turns, from the AirPod gyroscope. The dashed line is the camera's own estimate of the same thing.
- The order comes from when each one peaks, relative to the elbow.

## Limits

- One camera guesses depth. Facing the camera hides knee bend, so stand side on.
- The AirPod measures the whole hand turning, which includes some forearm movement.
- Jump height is an estimate and needs a camera that does not move.

## Check it

```bash
npm test
npm run build
```
