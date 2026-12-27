import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error: ws comes without types.
import { WebSocketServer } from 'ws';
import { AirClock, AirLink, DoubleTap, HeadReader, type AirSample } from '../src/head';
import { HandReader } from '../src/hand';

/** Made-up messages, in exactly the shape that bridge/AirPodsBridge.swift sends. No real AirPod was used. */
const RAD = Math.PI / 180;
const status = (over = {}) => JSON.stringify({ type: 'status', bridgeVersion: '1.2.0', airpodsConnected: false, motionAvailable: true, authStatus: 'authorized', clients: 1, ...over });
/** The head turned left by `yaw` and then tipped by `nod`, in degrees. */
function motion(s: number, { yaw = 0, nod = 0, bud = 'right', push = [0, 0, 0], other = false } = {}) {
  const [cy, sy, cn, sn] = [Math.cos(yaw * RAD / 2), Math.sin(yaw * RAD / 2), Math.cos(nod * RAD / 2), Math.sin(nod * RAD / 2)], k = other ? -1 : 1;
  return JSON.stringify({
    type: 'motion', timestamp: s, connected: true, sensorLocation: bud, hz: 50, attitude: { pitch: nod * RAD, roll: 0, yaw: yaw * RAD },
    quaternion: { x: k * cy * sn, y: k * sy * sn, z: k * sy * cn, w: cy * cn }, rotationRate: { x: 0, y: 0, z: 1 },
    userAcceleration: { x: push[0], y: push[1], z: push[2] }, gravity: { x: 0, y: -Math.sin(nod * RAD), z: -Math.cos(nod * RAD) },
  });
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(ok: () => boolean, ms = 4000) { const end = Date.now() + ms; while (!ok()) { if (Date.now() > end) throw new Error('It did not happen in time'); await wait(15); } }

const ends: (() => void)[] = [];
afterEach(() => { ends.splice(0).forEach((f) => f()); });
async function bridge(port = 0) {
  const wss = new WebSocketServer({ host: '127.0.0.1', port }); await new Promise((r) => wss.once('listening', r));
  const close = () => new Promise<void>((r) => { wss.clients.forEach((c: { terminate(): void }) => c.terminate()); wss.close(() => r()); });
  ends.push(() => void close());
  return { port: (wss.address() as AddressInfo).port, send: (t: string) => wss.clients.forEach((c: { send(t: string): void }) => c.send(t)), close, wss };
}

describe('AirLink, over a real socket', () => {
  it('goes through every state, and comes back when the bridge does', async () => {
    const b = await bridge(), got: AirSample[] = [], air = new AirLink(`ws://127.0.0.1:${b.port}`, (s) => got.push(s)); ends.push(air.stop);
    expect(air.state().status).toBe('no-bridge');
    await until(() => b.wss.clients.size === 1 && air.state().status !== 'no-bridge');
    b.send(status({ authStatus: 'not_determined' })); await until(() => air.state().status === 'not-allowed');
    b.send(status()); await until(() => air.state().status === 'no-airpods');
    b.send(status({ airpodsConnected: true })); await until(() => air.state().status === 'paused');
    // One second at 50 a second.
    for (let i = 0; i < 50; i++) { b.send(motion(100 + i * 0.02)); await wait(20); }
    const live = air.state();
    expect(live.status).toBe('moving'); expect(live.bud).toBe('right'); expect(live.turn).toBeCloseTo(57.3, 1);
    expect(got).toHaveLength(50);
    expect(live.rate).toBeGreaterThan(35); expect(live.rate).toBeLessThan(56);
    // The right one is taken out: the left one goes on, on the same clock.
    b.send(motion(101.1, { bud: 'left' })); await until(() => air.state().bud === 'left');
    // The stream stops, but nobody says so.
    await until(() => air.state().status === 'paused'); expect(air.state().rate).toBe(0);
    b.send(motion(103)); await until(() => air.state().status === 'moving');
    // Both out: the bridge says it, and it counts at once.
    b.send(status()); await until(() => air.state().status === 'no-airpods', 500);
    // The bridge is closed and opened again on the same port, and the AirPods' clock begins at 0.
    await b.close(); await until(() => air.state().status === 'no-bridge');
    const again = await bridge(b.port); await until(() => again.wss.clients.size === 1);
    const n = got.length; again.send(motion(0.5)); await until(() => air.state().status === 'moving');
    expect(got.length).toBe(n + 1); expect(got.at(-1)!.t).toBeGreaterThan(got.at(-2)!.t);
  }, 20000);

  it('leaves a line that went silent, and never looks without an address', async () => {
    const b = await bridge(), air = new AirLink(`ws://127.0.0.1:${b.port}`), web = new AirLink(null); ends.push(air.stop);
    let lines = 0; b.wss.on('connection', () => lines++);
    await until(() => lines === 1);
    await until(() => lines === 2, 9000);
    expect(web.state()).toEqual({ status: 'no-bridge', rate: 0, bud: null, turn: 0 });
  }, 15000);

  it('the hand reader hears the same bridge', async () => {
    const b = await bridge(), hand = new HandReader(`ws://127.0.0.1:${b.port}`);
    await until(() => hand.status === 'no-airpod');
    b.send(motion(7)); b.send('broken'); b.send('null'); await until(() => hand.status === 'streaming');
    expect(hand.samples[0].speed).toBeCloseTo(57.3, 1);
    b.send(status()); await until(() => hand.status === 'no-airpod', 500);
  });
});

describe('the clock of the AirPods', () => {
  const run = (own: (i: number) => number, arrive = (i: number) => i * 20) => { const c = new AirClock(); return Array.from({ length: 400 }, (_, i) => ({ t: c.at(own(i) / 1000, 50_000 + arrive(i)), now: 50_000 + arrive(i) })); };
  it('takes a jump back at once', () => { for (const r of run((i) => 90_000 + i * 20 - (i > 100 ? 3000 : 0)).slice(101)) expect(Math.abs(r.t - r.now)).toBeLessThan(5); });
  it('takes a jump ahead at once', () => { for (const r of run((i) => 90_000 + i * 20 + (i > 100 ? 3000 : 0)).slice(101)) expect(Math.abs(r.t - r.now)).toBeLessThan(5); });
  it('finds a clock that stood still for two seconds within about a second', () => {
    const all = run((i) => 90_000 + i * 20, (i) => i * 20 + (i > 100 ? 2000 : 0));
    for (const r of all.slice(160)) expect(Math.abs(r.t - r.now)).toBeLessThan(5);
  });
  it('keeps the true times through a burst after a second of silence', () => {
    const all = run((i) => 90_000 + i * 20, (i) => (i > 100 && i < 150 ? 3000 : i * 20));
    all.forEach((r, i) => expect(Math.abs(r.t - (50_000 + i * 20))).toBeLessThan(6));
  });
});

describe('what the page needs from a reading', () => {
  it('knows the turn of the head, whichever way Apple writes it down', () => {
    for (const other of [false, true]) {
      const r = new HeadReader(); let s: AirSample | null = null;
      for (let i = 0; i < 100; i++) s = r.read(motion(5 + i * 0.02, { yaw: 40, nod: i / 3, other }), i * 20);
      const [x, y, z, w] = s!.q!;
      // Where the nose points in the room: turned left by 40 degrees, and up by the nod.
      const nose = [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)];
      expect(Math.asin(nose[2]) / RAD).toBeCloseTo(33, 0);
      if (!other) expect(Math.atan2(-nose[0], nose[1]) / RAD).toBeCloseTo(40, 0);
    }
  });
  it('feels two taps, but not one, a slow nod or a jump', () => {
    const count = (pushes: (ms: number) => number) => { const d = new DoubleTap(), r = new HeadReader(); let n = 0; for (let i = 0; i < 200; i++) if (d.feel(r.read(motion(5 + i * 0.02, { push: [0, 0, pushes(i * 20)] }), i * 20)!)) n++; return n; };
    const tap = (at: number) => (ms: number) => (ms >= at && ms < at + 40 ? 0.5 : 0.01);
    expect(count((ms) => Math.max(tap(2000)(ms), tap(2300)(ms)))).toBe(1);
    expect(count(tap(2000))).toBe(0);
    expect(count((ms) => Math.max(tap(2000)(ms), tap(3000)(ms)))).toBe(0);
    expect(count((ms) => 0.3 * Math.sin(ms / 200))).toBe(0);
    expect(count((ms) => (ms > 2000 && ms < 2400 ? 1 : ms > 2400 && ms < 2600 ? 2 : 0.01))).toBe(0);
  });
});
