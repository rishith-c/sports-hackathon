import { describe, expect, it } from 'vitest';
import { FrameClock, FrameRate, pickCamera } from '../src/camera';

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
