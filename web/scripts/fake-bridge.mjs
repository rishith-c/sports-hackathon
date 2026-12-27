// Stands in for the Mac program: sends made-up motion in the same format, so the page can be tested without an AirPod.
import { WebSocketServer } from 'ws';

const wss = new WebSocketServer({ host: '127.0.0.1', port: Number(process.argv[2] ?? 8765) });
const started = performance.now();
let sent = 0;
setInterval(() => {
  const s = (performance.now() - started) / 1000;
  const packet = JSON.stringify({
    type: 'motion', timestamp: 5000 + s, connected: true, sensorLocation: 'right', hz: 50,
    rotationRate: { x: 6 * Math.sin(s * 5), y: 1.5 * Math.cos(s * 3), z: 0.4 },
    userAcceleration: { x: 0, y: 0, z: 0 }, gravity: { x: 0, y: -1, z: 0 },
  });
  for (const c of wss.clients) c.send(packet);
  sent++;
}, 20);
console.log('Fake AirPod bridge on ws://127.0.0.1:' + (process.argv[2] ?? 8765));
