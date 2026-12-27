# The coach

A small server for your Mac. The iPhone app sends it the film of one jump, Astra (OpenAI's gpt-6.3-astra) looks at it, and the phone gets back one good thing, one thing to change, and the moments where they show. An answer usually takes 6 to 12 seconds.

It uses the Codex command line on this Mac and your own ChatGPT sign-in. There is no API key.

## Start it

```
npm start --prefix coach
```

It prints a code and one or more addresses. In the app, open Settings, type an address and the code, and tap Connect. Keep the window open and the Mac awake. The code is new each time you start it, so connect again after a restart.

It needs three things on the Mac: Node 22 or newer, `ffmpeg` (`brew install ffmpeg`), and Codex signed in with ChatGPT (`codex login`). If one is missing, the window says which. If the Mac asks whether to accept incoming connections, choose Allow.

## Connecting the phone

Library and school wifi often stops a phone from reaching a laptop, even when both are on it. The way that does not depend on that wifi is the phone's own hotspot:

1. On the iPhone: Settings, Personal Hotspot, turn on Allow Others to Join.
2. Plug the iPhone into the Mac with a cable, and tap Trust if it asks. Without a cable, join the iPhone's wifi name from the Mac instead.
3. On the Mac, turn wifi off when you use the cable, so that it uses the phone.
4. Start the coach after that, and use the address that starts with `172.20.10.`

The Mac then uses the phone's mobile data to ask Astra, about half a megabyte for each jump.

If both are on a wifi that allows it, such as at home, any of the printed addresses works. An address that starts with `100.` is usually Tailscale, and only works if the phone has it too.

The first time, the iPhone asks if Somatic may use the local network. Choose Allow. If you missed it: Settings, Privacy & Security, Local Network, Somatic.

No answer from the Mac? Open `http://` + the address + `:8791/health` in Safari on the phone. If that does not load, the network is blocking it: use the hotspot.

## What happens to a film

- It leaves the phone only when the player taps to send it.
- The Mac cuts 14 pictures out of it, most of them around the jump. The pictures, the goal and our measured numbers go to OpenAI through your ChatGPT account, under that account's own settings. The film itself stays on the Mac.
- The Mac deletes the film, the pictures and the answer as soon as the answer is sent, when the player cancels, and when the server stops. It writes down only how long each answer took.
- Between the phone and the Mac the film is not encrypted. That is one more reason to use the hotspot and not a public wifi.

We send pictures and not the film because Codex shows Astra only 3 to 5 pictures a second of a film, and a jump is in the air for about half a second. It is also much faster: about 8 seconds instead of 56.

## For the phone side

`POST /clip`, with the MP4 as the body (20 MB at most) and two headers: `x-code`, and `x-jump` with `{ exercise, goal, times: { bottom, takeoff, top, land }, numbers }`. Times are milliseconds from the first picture of the film. The answer is `{ note }`, or `{ why, text }` when there is none. One film at a time, three may wait, and each is answered within 50 seconds.

`GET /health` says if Astra is ready. With `x-code` it also checks the code.

`mobile/src/coach` does all of this for the app. Tests: `npm test --prefix coach`.
