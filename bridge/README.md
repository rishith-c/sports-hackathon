# AirPods bridge

A small Mac menu bar app that reads AirPods motion and sends it to web pages on the same Mac, at `ws://127.0.0.1:8765`. Browsers cannot read AirPods motion themselves.

```bash
bridge/build.sh
open bridge/AirPodsLabBridge.app
```

The first time, macOS asks to allow motion access. Click Allow, then put the AirPods in. The menu bar shows a dot when readings arrive. Several browser tabs can listen to one bridge, so run only one per Mac.

Needs macOS 14 or newer, Xcode tools, and AirPods Pro, AirPods Max, AirPods 3 or newer.

Copied without changes from [airpods-lab](https://github.com/lahirumaramba/airpods-lab) at commit `5a17adb` (MIT, see `LICENSE`). Not written by us.
