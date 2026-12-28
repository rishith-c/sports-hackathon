import { afterEach, describe, expect, it, vi } from 'vitest';
import { Camera, Failures, FrameClock, FrameRate, browser, cameraHelp, cameraName, judge, nextCamera, pickCamera } from '../src/camera';

const phone = { id: 'p', label: 'Rishith’s iPhone 17 Camera' }, desk = { id: 'd', label: 'Rishith’s iPhone 17 Desk View Camera' };
const mac = { id: 'm', label: 'MacBook Pro Camera' }, usb = { id: 'u', label: 'OBS Virtual Camera' };

describe('which camera', () => {
  it('takes the iPhone first, never its desk view', () => {
    expect(pickCamera([usb, mac, desk, phone], null)).toBe(phone);
    expect(pickCamera([desk, usb, mac], null)).toBe(mac);
    expect(pickCamera([desk], null)).toBeNull();
  });
  it('keeps the player\'s own choice while that camera is here, even when its id changed', () => {
    expect(pickCamera([phone, mac], mac)).toBe(mac);
    expect(pickCamera([phone, { ...mac, id: 'new' }], mac)?.id).toBe('new');
    expect(pickCamera([phone, mac], { id: 'gone', label: 'Old webcam' })).toBe(phone);
  });
});

describe('changing the camera by itself', () => {
  const at = (now: number, o: Partial<Parameters<typeof nextCamera>[1]> = {}) => ({ saved: null, current: null, hold: false, failed: new Failures(), now, ...o });
  it('goes to the iPhone when it appears, but not in the middle of a game', () => {
    expect(nextCamera([mac, phone], at(0, { current: mac }))).toBe(phone);
    expect(nextCamera([mac, phone], at(0, { current: mac, hold: true }))).toBe(mac);
  });
  it('takes the next one when the iPhone is locked or taken, although it is still in the list', () => {
    const failed = new Failures();
    failed.add(phone.id, 1000);
    expect(nextCamera([phone, mac], at(1100, { failed }))).toBe(mac);
    expect(nextCamera([phone, mac], at(1100, { failed, hold: true }))).toBe(mac);
    // It stays there while the iPhone waits, then tries it again.
    expect(nextCamera([phone, mac], at(2900, { failed, current: mac }))).toBe(mac);
    expect(nextCamera([phone, mac], at(3100, { failed, current: mac }))).toBe(phone);
  });
  it('waits longer after each failure, at most a minute, and starts again when the camera was away', () => {
    const f = new Failures(), wait = () => { let t = 0; while (f.waits('p', t)) t += 1000; return t; };
    const waits = Array.from({ length: 8 }, () => { f.add('p', 0); return wait(); });
    expect(waits).toEqual([2000, 4000, 8000, 16000, 32000, 60000, 60000, 60000]);
    f.forget('p');
    expect(f.waits('p', 0)).toBe(false);
  });
  it('does not swap between two equally good cameras', () => {
    const a = { id: 'a', label: 'Logitech C920' }, b = { id: 'b', label: 'Razer Kiyo' };
    expect(nextCamera([a, b], at(0, { current: b }))).toBe(b);
  });
  it('goes back to the player\'s own choice, not to the iPhone', () => {
    expect(nextCamera([phone, mac], at(0, { current: phone, saved: mac }))).toBe(mac);
    expect(nextCamera([phone, mac], at(0, { current: mac, saved: mac }))).toBe(mac);
  });
  it('has nothing left when every camera just failed', () => {
    const failed = new Failures();
    failed.add(mac.id, 0);
    expect(nextCamera([mac], at(100, { failed }))).toBeNull();
    expect(nextCamera([], at(0))).toBeNull();
  });
  it('uses the front camera on a phone, and one without a name before permission', () => {
    const back = { id: 'b', label: 'Back Dual Wide Camera' }, front = { id: 'f', label: 'Front Camera' };
    expect(pickCamera([back, front], null)).toBe(front);
    expect(pickCamera([{ id: '', label: '' }], null)).toEqual({ id: '', label: '' });
    expect([phone, mac, front, { id: 'l', label: 'HD Pro Webcam C920 (046d:082d)' }, null].map(cameraName)).toEqual(['your iPhone', 'the Mac\'s own camera', 'the front camera', 'HD Pro Webcam C920', 'the camera']);
  });
});

describe('a bad picture', () => {
  const grey = (v: number) => Array.from({ length: 16 }, (_, i) => (i % 4 === 3 ? 255 : v));
  it('knows black and frozen from a dark room with noise', () => {
    expect(judge(grey(3), null)).toEqual({ black: true, same: false });
    expect(judge(grey(40), grey(40))).toEqual({ black: false, same: true });
    expect(judge(grey(20), grey(21))).toEqual({ black: false, same: false });
  });
});

describe('help in the words of the browser', () => {
  const FF = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:162.0) Gecko/20100101 Firefox/162.0', CH = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36', SF = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Safari/605.1.15';
  it('tells the browsers apart and says something different in each', () => {
    expect([FF, CH, SF].map(browser)).toEqual(['Firefox', 'Chrome', 'Safari']);
    expect(new Set((['Firefox', 'Chrome', 'Safari'] as const).map((b) => cameraHelp('refused', b))).size).toBe(3);
    expect(cameraHelp('insecure', 'Chrome')).toContain('https');
    expect(cameraHelp('system', 'Firefox')).toContain('switch Firefox on');
  });
});

describe('one clock', () => {
  it('uses the time of filming when the browser knows it', () => {
    const c = new FrameClock();
    expect(c.at(1100, { captureTime: 1000, mediaTime: 5 })).toBe(1000);
    expect(c.at(1150, { captureTime: 1016, mediaTime: 5 })).toBe(1016);
    expect(c.delay).toBe(134);
  });
  it('never goes back, and does not mix clocks when one frame has no filming time', () => {
    const c = new FrameClock();
    c.at(1100, { captureTime: 1000, mediaTime: 5 });
    expect(c.at(1110, { captureTime: 1000, mediaTime: 5 })).toBeNull();
    expect(c.at(1117, { mediaTime: 5.017 })).toBe(1017);
  });
  it('keeps steady times from a film although frames arrive unevenly, also when it loops', () => {
    const c = new FrameClock(), late = [4, 0, 19, 7, 2, 11], t = late.map((l, i) => c.at(5000 + i * 40 + l, { mediaTime: i * 0.04 })!);
    for (let i = 2; i < t.length; i++) expect(t[i] - t[i - 1]).toBeCloseTo(40, 0);
    expect(c.at(9000, { mediaTime: 0 })).toBe(9000);
  });
});

describe('frame rate', () => {
  it('tells apart the frames that came and the frames that were read', () => {
    const r = new FrameRate();
    r.add(0, 1);
    expect(r.get()).toBeNull();
    for (let i = 1; i <= 45; i++) r.add((i * 1000) / 30, 1 + i * 2);
    expect(r.get()).toEqual({ arriving: 60, read: 30 });
  });
});

describe('one camera per recording', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  function setup(devices = [mac]) {
    vi.useFakeTimers();
    const request = vi.fn(), list = vi.fn(async () => devices.map(c => ({ deviceId: c.id, label: c.label, kind: 'videoinput' })));
    const bus = Object.assign(new EventTarget(), { getUserMedia: request, enumerateDevices: list });
    const permission = Object.assign(new EventTarget(), { state: 'granted' });
    vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }));
    vi.stubGlobal('navigator', { mediaDevices: bus, permissions: { query: async () => permission }, userAgent: 'Safari' });
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('requestAnimationFrame', vi.fn());
    const video = { play: async () => {}, srcObject: null, requestVideoFrameCallback: vi.fn(() => 15), cancelVideoFrameCallback: vi.fn() };
    const cam = new Camera(video as unknown as HTMLVideoElement, vi.fn(), vi.fn());
    function stream(c: typeof mac) {
      const track = Object.assign(new EventTarget(), { label: c.label, getSettings: () => ({ deviceId: c.id }), stop: vi.fn(), readyState: 'live' });
      return { stream: { getVideoTracks: () => [track], getTracks: () => [track], active: true } as unknown as MediaStream, track };
    }
    return { cam, stream, bus, request, list, video };
  }
  it('asks on the gesture before enumeration and keeps the approved stream', async () => {
    const { cam, stream, request, list } = setup(), first = stream(mac);
    request.mockResolvedValue(first.stream);
    const opened = cam.start(undefined, true);
    expect(request).toHaveBeenCalledTimes(1);
    expect(list).not.toHaveBeenCalled();
    await opened;
    expect(request).toHaveBeenCalledTimes(1);
    expect(cam.stream).toBe(first.stream);
    cam.stop();
  });

  it('leaves permission denial to a deliberate retry, with no second prompt', async () => {
    const { cam, stream, request } = setup(), next = stream(mac);
    request.mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError')).mockResolvedValue(next.stream);
    await cam.start(undefined, true);
    expect(cam.state.phase).toBe('blocked');
    expect(request).toHaveBeenCalledTimes(1);
    await cam.start(undefined, true);
    expect(request).toHaveBeenCalledTimes(2);
    expect(cam.stream).toBe(next.stream);
    cam.stop();
  });

  it('keeps the permission stream and drops listeners and pending callbacks on stop', async () => {
    const { cam, stream, bus, request, list, video } = setup(), first = stream(mac);
    await cam.start(first.stream);
    expect(request).not.toHaveBeenCalled();
    expect(cam.stream).toBe(first.stream);
    expect(video.srcObject).toBe(first.stream);
    cam.stop(); cam.stop();
    expect(first.track.stop).toHaveBeenCalledTimes(1);
    expect(video.cancelVideoFrameCallback).toHaveBeenCalledWith(15);
    bus.dispatchEvent(new Event('devicechange'));
    expect(list).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('opens only the preferred phone and releases the original stream', async () => {
    const { cam, stream, request } = setup([mac, phone]), first = stream(mac), next = stream(phone);
    request.mockResolvedValue(next.stream);
    await cam.start(first.stream);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(expect.objectContaining({ video: expect.objectContaining({ deviceId: { exact: phone.id } }) }));
    expect(cam.stream).toBe(next.stream);
    expect(first.track.stop).toHaveBeenCalledTimes(1);
    cam.stop();
    expect(next.track.stop).toHaveBeenCalledTimes(1);
  });
  it('keeps the permission stream available when the selected phone fails', async () => {
    const { cam, stream, request } = setup([mac, phone]), first = stream(mac);
    request.mockRejectedValue(new DOMException('Unavailable', 'NotReadableError'));
    await cam.start(first.stream);
    expect(cam.stream).toBe(first.stream);
    expect(cam.state.current).toEqual(mac);
    expect(first.track.stop).not.toHaveBeenCalled();
    cam.stop();
  });
  it('rejects a device list arriving after stop without restarting the video', async () => {
    const { cam, stream, video } = setup(), first = stream(mac);
    const opened = cam.start(first.stream);
    cam.stop();
    await opened;
    expect(first.track.stop).toHaveBeenCalledTimes(1);
    expect(video.requestVideoFrameCallback).not.toHaveBeenCalled();
    expect(cam.state.phase).toBe('off');
    expect(cam.state.cameras).toEqual([]);
  });
});

/** Firefox without "Remember this decision": every camera that the player has not allowed yet opens a question, and it stays open until somebody answers. */
describe('Firefox asks for each camera', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  let state = 'prompt';
  function firefox(...here: { id: string; label: string }[]) {
    state = 'prompt';
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] });
    const cams = [...here], allowed = new Set<string>(), asked: string[] = [], questions: { id: string; allow(): void }[] = [];
    let n = 0, frame: ((now: number, meta: object) => void) | null = null;
    const streamOf = (c: { id: string; label: string }) => {
      const on = new Map<string, () => void>(), track = { label: c.label, id: c.id, readyState: 'live', muted: false, stop() { this.readyState = 'ended'; }, getSettings: () => ({ deviceId: c.id }), addEventListener: (k: string, f: () => void) => on.set(k, f), drop() { this.readyState = 'ended'; on.get('ended')?.(); } };
      return { getTracks: () => [track], getVideoTracks: () => [track] };
    };
    const mediaDevices = {
      addEventListener() {},
      enumerateDevices: async () => cams.map((c) => ({ kind: 'videoinput', deviceId: c.id, label: allowed.size ? c.label : '' })),
      getUserMedia: ({ video }: { video: { deviceId?: { exact?: string } } }) => new Promise((ok, no) => {
        const id = video.deviceId?.exact, c = id ? cams.find((x) => x.id === id) : cams[0];
        if (!c) return no(Object.assign(new Error(), { name: 'OverconstrainedError' }));
        asked.push(c.id);
        const allow = () => { allowed.add(c.id); ok(streamOf(c)); };
        if (allowed.has(c.id)) allow(); else questions.push({ id: c.id, allow });
      }),
    };
    vi.stubGlobal('navigator', { userAgent: 'Gecko/20100101 Firefox/162.0', mediaDevices, permissions: { query: async () => ({ state, addEventListener() {} }) } });
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('requestAnimationFrame', (run: (now: number) => void) => setTimeout(() => run(performance.now()), 16));
    vi.stubGlobal('document', { hidden: false, addEventListener() {}, createElement: () => ({ getContext: () => ({ drawImage() {}, getImageData: () => ({ data: [90 + (n++ % 9), 90, 90, 255] }) }) }) });
    const video = { srcObject: null as ReturnType<typeof streamOf> | null, play: async () => {}, requestVideoFrameCallback(run: typeof frame) { frame = run; } };
    setInterval(() => { const run = frame; if (run && video.srcObject?.getTracks()[0].readyState === 'live') { frame = null; run(performance.now(), { width: 1280, height: 720, mediaTime: performance.now() / 1000, presentedFrames: ++n }); } }, 33);
    const notes: string[] = [], camera = new Camera(video as unknown as HTMLVideoElement, () => {}, (s) => { if (s.note && s.note !== notes.at(-1)) notes.push(s.note); });
    return { camera, cams, asked, questions, notes, run: (ms: number) => vi.advanceTimersByTimeAsync(ms), drop() { const id = camera.state.current!.id; cams.splice(cams.findIndex((c) => c.id === id), 1); video.srcObject!.getTracks()[0].drop(); } };
  }

  it('says to press Allow while the question is open, and nothing more once there is a picture', async () => {
    const f = firefox(mac);
    void f.camera.start();
    await f.run(500);
    expect(f.camera.state.why).toBeNull();
    await f.run(60_000);
    expect(f.camera.state).toMatchObject({ phase: 'starting', why: 'asking', text: expect.stringMatching(/^Press Allow/) });
    f.questions[0].allow();
    await f.run(200);
    expect(f.camera.state).toMatchObject({ phase: 'live', why: null });
  });
  it('does not speak of a question when the camera is allowed and only slow', async () => {
    const f = firefox(mac);
    state = 'granted';
    void f.camera.start();
    await f.run(5000);
    expect(f.camera.state).toMatchObject({ phase: 'starting', why: null });
  });
  it('waits for an iPhone that drops out for a moment, without a question about the laptop', async () => {
    const f = firefox(phone, mac);
    void f.camera.start();
    await f.run(100);
    f.questions[0].allow();
    await f.run(3000);
    expect(f.camera.state.current?.id).toBe('p');
    f.drop();
    await f.run(4000);
    expect(f.camera.state).toMatchObject({ phase: 'lost', why: 'frozen' });
    f.cams.push(phone);
    await f.run(3000);
    expect(f.camera.state).toMatchObject({ phase: 'live', current: { id: 'p' } });
    expect(f.asked).not.toContain('m');
  });
  it('asks for the laptop when the iPhone stays away, and goes back to the iPhone when it comes before the answer', async () => {
    const f = firefox(phone, mac);
    void f.camera.start();
    await f.run(100);
    f.questions[0].allow();
    await f.run(3000);
    f.drop();
    await f.run(12_000);
    expect([f.asked.at(-1), f.camera.state.why]).toEqual(['m', 'asking']);
    f.cams.push(phone);
    await f.run(3000);
    expect(f.camera.state).toMatchObject({ phase: 'live', why: null, current: { id: 'p' } });
    // Whoever answers the old question now changes nothing.
    f.questions.at(-1)!.allow();
    await f.run(1000);
    expect(f.camera.state.current?.id).toBe('p');
  });
  it('says once that the iPhone is here when it may not open it by itself', async () => {
    const f = firefox(mac);
    void f.camera.start();
    await f.run(100);
    f.questions[0].allow();
    await f.run(2000);
    f.cams.push(phone);
    await f.run(20_000);
    expect(f.notes).toEqual(['Your iPhone is here. Open Camera to use it.']);
    expect(f.camera.state).toMatchObject({ phase: 'live', current: { id: 'm' } });
  });
});

it('gives embedded WebKit users recovery steps that do not require Safari menus', () => {
  const embedded = browser('Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 (KHTML, like Gecko)');
  expect(cameraHelp('refused', embedded)).toContain('Privacy & Security');
  expect(cameraHelp('refused', embedded)).not.toContain('Safari');
});
