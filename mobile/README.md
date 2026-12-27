# Somatic for iPhone

You need a Mac with Xcode 27 and Node 22 or newer. You do not need CocoaPods.

## Set up

```
cd web && npm ci
cd ../mobile && npm ci
npm run setup:ios
```

`setup:ios` makes the `ios/` folder. Run it again when a package, a native module or `app.json` changes. Never edit `ios/` by hand, because it is made again each time.

## Run on a real iPhone

1. Plug the iPhone in, unlock it and tap Trust.
2. On the iPhone, turn on Developer Mode in Settings, Privacy & Security.
3. Open `ios/Somatic.xcodeproj` in Xcode. Under Signing & Capabilities, pick your Apple account's team. If Xcode says the bundle id is taken, change it in `app.json` and run `npm run setup:ios` again.
4. For the demo, make a build that needs no Mac and no wifi:

```
npx expo run:ios --device --configuration Release
```

For daily work, leave out `--configuration Release` and add `--port 8090`. The phone then loads code from this Mac, so both must be on the same wifi.

Making `ios/` again clears the team you picked, so pick it again in step 3.

## Run in the simulator

```
npx expo run:ios --port 8090
```

The simulator has no camera and no AirPods. Use practice mode there.

## How it fits together

- `App.tsx` joins the 3D page, the screens and the sensors.
- `assets/stage/` is the 3D page. The whole folder goes inside the app, so it works offline. Run `npx expo run:ios` again after changing it.
- `src/stage/Stage.tsx` shows that page and passes messages both ways. The page gets a `message` event on `window` whose `data` is one `ToStage` as JSON text. It answers with `window.ReactNativeWebView.postMessage(JSON.stringify(...))`.
- `modules/airpods-motion/` reads AirPods motion and sends the same JSON as the Mac bridge.
- `metro.config.js` lets the phone use the code in `web/src`.
- `patches/` holds small fixes that let five libraries build with Swift Package Manager. `npm ci` applies them.

## Not tested yet

- Real AirPods on a real iPhone.
- Any real iPhone, including signing.
