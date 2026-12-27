import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { airpods, airValues, AIR_STATS } from '../src/form/airpods';
import { gradeSet } from '../src/form/grade';
import { HANDLES } from '../src/form/handles';
import { FormSession, type Camera } from '../src/form/session';
import { END, SHOOTERS, START, shotFrame } from '../src/game/shot';
import type { Attempt, Stat } from '../src/form/types';
import type { AirSample, HeadStatus } from '../src/head';

function attempt(skill = 'shot'): Attempt {
  return {
    skill, side: 'right', values: {},
    frames: [1000, 2000].map(t => ({ t, joints: [], footHeight: 0 })),
    moments: [{ label: 'Release', t: 1400 }, { label: 'Landing', t: 1650 }],
  };
}
function sample(t: number, extra: Partial<AirSample> = {}): AirSample {
  return { t, pitch: 0, roll: 0, side: 0, up: 0, total: 1, turn: 0, bud: null, ...extra };
}
function series(change: (t: number) => Partial<AirSample> = () => ({})) {
  return Array.from({ length: 121 }, (_, i) => {
    const t = 900 + 10 * i;
    return sample(t, change(t));
  });
}

describe('AirPod measurements on the film clock', () => {
  it.each(['hand', 'ears'] as const)('leaves absent readings null for %s', place => {
    expect(airValues(attempt('broadjump'), [], place)).toEqual({ snap: null, head: null, impact: null });
  });

  it.each(['shot','throw'])('takes peak turn within 150 ms either side of %s release', skill => {
    for (const peak of [1250, 1400, 1550]) {
      const air = series(t => ({ turn: t === peak ? 420 : t < 1250 || t > 1550 ? 980 : 9 }));
      expect(airValues(attempt(skill), air, 'hand')).toEqual({ snap: 420, head: null, impact: null });
    }
  });

  it('accepts exactly 150 ms, never interpolates across a longer gap or uses one sample', () => {
    expect(airValues(attempt(), [1250,1400,1550].map(t => sample(t)), 'hand').snap).toBe(0);
    for (const times of [[1250,1401,1550],[1250,1320,1480,1550],[1400],[1401,1550],[1250,1399]]) {
      expect(airValues(attempt(), times.map(t => sample(t)), 'hand').snap).toBeNull();
    }
  });

  it('requires a named event and usable readings of the correct sensor', () => {
    const a = { ...attempt('highjump'), moments: [] };
    expect(airValues(a,series(),'hand').snap).toBeNull();
    expect(airValues(a,series(),'ears').impact).toBeNull();
    const broken = series(() => ({ turn: NaN, total: Infinity }));
    expect(airValues(attempt(),broken,'hand').snap).toBeNull();
    expect(airValues(attempt('highjump'),broken,'ears')).toEqual({head:0, snap:null, impact:null});
  });

  it('references the first 300 ms of this attempt and ignores tilt outside it', () => {
    const air = series(t => ({ pitch: t < 1000 || t > 2000 ? 90 : t === 1500 ? 35 : 12 }));
    const result = airValues(attempt(),air,'ears');
    expect(result.head).toBeCloseTo(23);
    expect(result.snap).toBeNull();
    expect(result.impact).toBeNull(); // Jump shots also have a Landing marker.
    expect(airValues(attempt(),series(t => ({roll:t > 1300 ? 30 : 0})),'ears').head).toBeCloseTo(30);
  });

  it('averages baseline directions across the pitch wrap', () => {
    const air = series(t => ({ pitch: t >= 1300 ? 160 : t % 20 ? 179 : -179 })).filter(s => s.t !== 1300);
    expect(airValues(attempt(),air,'ears').head).toBeCloseTo(20);
  });

  it.each(['broadjump','highjump'])('reads %s impact only from 40 ms before through 300 ms after landing', skill => {
    const a = attempt(skill);
    for (const peak of [1610,1650,1950]) {
      const air = series(t => ({ total: t === peak ? 3.7 : t < 1610 || t > 1950 ? 8 : 1 }));
      expect(airValues(a,air,'ears').impact).toBe(3.7);
      expect(airValues(a,air,'hand').impact).toBeNull();
    }
  });

  it('checks gaps per measurement, including the start and end of the attempt', () => {
    const a = attempt('highjump');
    const missingStart = series().filter(s => s.t >= 1160);
    expect(airValues(a, missingStart,'ears')).toMatchObject({head:null,impact:1});
    const missingEnd = series().filter(s => s.t <= 1800);
    expect(airValues(a, missingEnd,'ears')).toMatchObject({head:null,impact:1});
    const missingLanding = series().filter(s => s.t < 1620 || s.t > 1790);
    expect(airValues(a, missingLanding,'ears')).toMatchObject({head:null,impact:null});
    expect(airValues(a, missingLanding,'hand').snap).toBe(0);
    expect(airValues({ ...a, frames: [] }, series(),'ears').head).toBeNull();
  });

  it('keeps sensor rows ungraded and hides rows that have no measurements', () => {
    expect(AIR_STATS.map(s => [s.id,s.unit])).toEqual([['snap','°/s'],['head','°'],['impact','g'],['pushTurn','°/s']]);
    expect(AIR_STATS.every(s => s.from === 'airpods' && s.points === 0 && !s.low && !s.high)).toBe(true);
    const camera: Stat = { id:'angle',label:'Angle',unit:'°',points:100,good:[80,110] };
    const a = attempt();
    a.values.angle = 99;
    const all = [camera,...AIR_STATS];
    const before = gradeSet([a],[camera],all);
    expect(before.rows.map(r => r.stat.id)).toEqual(['angle']);
    Object.assign(a.values,airValues(a,series(() => ({turn:2500})),'hand'));
    const after = gradeSet([a],[camera],all);
    expect(after.rows.map(r => r.stat.id)).toEqual(['angle','snap']);
    expect(after.score).toBe(before.score);
    expect(after.points).toEqual(before.points);
    expect(after.fix).toBeNull();
    a.values.angle = null;
    expect(gradeSet([a],[camera],all).score).toBeNull();
  });
});

describe('one AirPod during hand pushes', () => {
  const push = (skill = 'pound'): Attempt => ({
    ...attempt(skill),
    frames: [1300, 1400, 1510].map(t => ({ t, joints: [], footHeight: 0 })),
    moments: [{ label: 'Top', t: 1300 }, { label: 'Push', t: 1400 }, { label: 'Return', t: 1510 }],
  });
  it.each(HANDLES.map(s => s.id))('reads %s gyro speed only during the current push', skill => {
    // The left earbud can be held by the right hand. The earbud id is not a hand label.
    const readings = series(t => ({ bud:'left', turn:t < 1300 || t > 1510 ? 1000 : t === 1360 ? 240 : 8 }));
    expect(airValues(push(skill), readings, 'hand')).toEqual({ pushTurn:240, snap:null, head:null, impact:null });
    expect(airValues(push(skill), readings, 'ears').pushTurn).toBeNull();
    expect(airValues(push(skill), [], 'hand').pushTurn).toBeNull();
    expect(airValues(attempt(skill), readings, 'hand').pushTurn).toBeNull();
  });

  it('requires a visible push and readings on both sides of it', () => {
    const a = push();
    for (const times of [[1300,1350,1400], [1400,1470,1510], [1390,1400,1410], [1300,1330,1490,1510]]) {
      expect(airValues(a, times.map(t => sample(t, { turn: 480 })), 'hand').pushTurn).toBeNull();
    }
    expect(airValues(a,series(() => ({turn:NaN})),'hand').pushTurn).toBeNull();
    expect(airValues({ ...a, frames: [] },series(),'hand').pushTurn).toBeNull();
    expect(airValues({ ...a, moments: [{label:'Push', t:1600}] },series(),'hand').pushTurn).toBeNull();
    expect(airValues(a,series(),'hand').pushTurn).toBe(0);
  });

  it('discards a switch of earbuds within a measurement but preserves other complete windows', () => {
    const changed = series(t => t === 1400 ? {bud:'right',turn:990,pitch:60} : {bud:'left',turn:7});
    expect(airValues(push(),changed,'hand').pushTurn).toBeNull();
    expect(airValues(attempt('throw'),changed,'hand').snap).toBeNull();
    expect(airValues(attempt('highjump'),changed,'ears')).toMatchObject({head:null,impact:1});
    const landing = series(t => ({bud:t < 1700 ? 'left' : 'right',total:t === 1700 ? 12 : 1}));
    expect(airValues(attempt('broadjump'),landing,'ears').impact).toBeNull();
    expect(airValues(push(),landing,'hand').pushTurn).toBe(0);
    const dropout = series(t => ({bud:t === 1400 ? null : 'left'}));
    expect(airValues(attempt(),dropout,'hand').snap).toBeNull();
  });

  it('never extrapolates a landing peak from packets received only after contact', () => {
    const readings = series(t => ({total:t === 1680 ? 3 : 1})).filter(s => s.t > 1650);
    expect(airValues(attempt('highjump'),readings,'ears').impact).toBeNull();
  });

  it('adds a descriptive push row without changing any part of the grade', () => {
    const a = push(), { stats } = HANDLES[0];
    a.values = { handTop:0, kneeBend:110, lean:10, faceDown:12, rhythm:105, variation:0.04 };
    const before = gradeSet([a],stats,[...stats,...AIR_STATS]);
    Object.assign(a.values, airValues(a,series(() => ({turn:215})),'hand'));
    const result = gradeSet([a],stats,[...stats,...AIR_STATS]);
    expect(result.rows.filter(r => r.stat.from === 'airpods')).toMatchObject([{stat:{id:'pushTurn',points:0},you:215}]);
    expect(result.points).toEqual(before.points);
    expect(result.score).toBe(before.score);
    expect(result.fix).toBeNull();
  });
});

// Run the actual WebSocket listener and HeadReader on a controllable page clock.
class Socket {
  static all: Socket[] = [];
  onmessage?: (event: {data: string}) => void;
  onclose?: () => void;
  constructor(readonly url: string) { Socket.all.push(this); }
  send(packet: object) { this.onmessage?.({data: JSON.stringify(packet)}); }
  close() { this.onclose?.(); }
}
const motion = (seconds: number, rate = 1) => ({
  type:'motion', timestamp:seconds, gravity:{x:0,y:0,z:-1},
  userAcceleration:{x:0,y:0,z:0}, rotationRate:{x:0,y:0,z:rate},
});

/** Time goes by while the bridge says every second that it is there. A silent line is given up after five seconds. */
const alive = (ms: number) => { for (let t = 0; t < ms; t += 1000) { Socket.all.at(-1)!.send({type:'status',airpodsConnected:true}); vi.advanceTimersByTime(1000); } };

describe('Mac bridge', () => {
  beforeEach(() => {
    Socket.all = [];
    vi.useFakeTimers({toFake:['performance','setTimeout','setInterval','clearTimeout','clearInterval']});
    vi.stubGlobal('WebSocket',Socket);
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('is silent until requested, distinguishes a heartbeat from motion and times both out', () => {
    const pod = airpods(), states: HeadStatus[] = [];
    const unsubscribe = pod.onStatus(status => states.push(status));
    expect(Socket.all).toHaveLength(0);
    pod.connect(); pod.connect();
    expect(Socket.all).toHaveLength(1);
    const socket = Socket.all[0];
    expect(socket.url).toBe('ws://127.0.0.1:8765');
    socket.send({type:'status',airpodsConnected:true});
    vi.advanceTimersByTime(200);
    expect(states).toEqual(['off','no-airpods']);
    socket.send(motion(8500));
    vi.advanceTimersByTime(1000);
    expect(states).toEqual(['off','no-airpods','streaming','no-airpods']);
    socket.send({type:'status',airpodsConnected:false});
    vi.advanceTimersByTime(2000);
    socket.onmessage?.({data:'broken'});
    socket.send({type:'recenter'});
    vi.advanceTimersByTime(600);
    expect(states.at(-1)).toBe('off');
    unsubscribe();
    socket.send(motion(8504));
    pod.close();
    expect(states.at(-1)).toBe('off');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps over 70 seconds in page time and returns independent, inclusive slices', () => {
    const pod = airpods(); pod.connect();
    for (let i = 0; i <= 80; i++) {
      if (i) vi.advanceTimersByTime(1000);
      Socket.all[0].send(motion(9000+i));
    }
    const range = pod.between(0,80_000);
    expect(range[0].t).toBeGreaterThan(0);
    expect(range[0].t).toBeLessThanOrEqual(10_000);
    expect(range.at(-1)!.t).toBe(80_000);
    const part = pod.between(10_000,12_000);
    expect(part.map(s => s.t)).toEqual([10_000,11_000,12_000]);
    part[0].t = -1;
    expect(pod.between(10_000,10_000)[0].t).toBe(10_000);
    pod.close();
  });

  it('aligns a distant AirPod clock to the page, then to a later film start exactly once', () => {
    const pod = airpods(); pod.connect();
    alive(40_000);
    const start = performance.now();
    for (let ms = 0; ms <= 2000; ms += 20) {
      if (ms) vi.advanceTimersByTime(20);
      Socket.all[0].send(motion(70_000 + ms / 1000, ms === 1400 ? Math.PI : 0));
    }
    const page = pod.between(start,start + 2000);
    expect(airValues(attempt(),page,'hand').snap).toBeNull();
    const film = page.map(s => ({...s,t:s.t-start}));
    expect(airValues(attempt(),film,'hand').snap).toBeCloseTo(180);
    pod.close();
  });

  it('pairs a recorded shot with its gyro peak and keeps that peak out of a later upload', async () => {
    const air = airpods();
    const frames = Array.from({length: (END - START) * 30}, (_, i) => {
      const pose = shotFrame('klay', START + i / 30).pose;
      // Turn the reconstructed shot side-on to the camera.
      const joints = pose.joints.slice();
      for (let j = 0; j < joints.length; j += 3) {
        joints[j] = pose.joints[j + 2];
        joints[j + 2] = -pose.joints[j];
      }
      return { ...pose, t: i * 1000 / 30, joints };
    });
    let start = -1;
    const camera: Camera = {
      video: {} as HTMLVideoElement, onFrame() {}, close() {},
      record() { start = performance.now(); },
      stop: async () => ({ frames, start, film: null }),
    };
    const session = new FormSession({
      skill: 'shot', air, save: () => true,
      tools: { open: async () => camera, read: async () => ({frames, film:null}) },
    });
    const grade = vi.spyOn(session, 'grade');
    session.check();
    session.wear('hand');
    await session.openCamera();
    alive(12_000);
    session.record();
    Socket.all[0].send(motion(5000, 20)); // Faster motion before the countdown ends.
    vi.advanceTimersByTime(3000);
    expect(start).toBe(15_000);
    const peak = Math.round((SHOOTERS.klay.at.release - START) * 50) * 20;
    for (let ms = 0; ms < 4000; ms += 20) {
      Socket.all[0].send(motion(5003 + ms / 1000, ms === peak ? Math.PI * 2 : 0));
      vi.advanceTimersByTime(20);
    }
    expect(session.state.airpods).toMatchObject({status:'streaming',place:'hand'});
    await session.stop();
    const result = session.state;
    if (result.phase !== 'result') throw Error(result.phase);
    expect(result.attempts).toHaveLength(1);
    const extra = grade.mock.calls[0][2]!;
    expect(extra.place).toBe('hand');
    expect(extra.air?.[0].t).toBeCloseTo(0);
    expect(airValues(result.attempts[0].attempt,extra.air!,'hand').snap).toBeCloseTo(360);
    session.again();
    await session.clip(new File([], 'sample.mp4'));
    expect(grade.mock.calls[1][2]?.air).toBeUndefined();
    const upload = session.state;
    if (upload.phase !== 'result') throw Error(upload.phase);
    expect(upload.rows.some(row => row.stat.from === 'airpods')).toBe(false);
    expect(upload.score).toBe(result.score);
    session.wear(null);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not mistake packets without rotationRate for a still hand', () => {
    const pod = airpods(); pod.connect();
    for (let i = 0; i <= 20; i++) {
      Socket.all[0].send({...motion(i/10),rotationRate:undefined});
      vi.advanceTimersByTime(100);
    }
    const readings = pod.between(0,2000);
    expect(airValues(attempt(),readings,'hand').snap).toBeNull();
    expect(airValues(attempt(),readings,'ears').head).toBe(0);
    pod.close();
  });

  it('reconnects after a drop, ignores stale callbacks and can be worn again', () => {
    const pod = airpods(), states: HeadStatus[] = [];
    pod.onStatus(s => states.push(s)); pod.connect();
    Socket.all[0].send(motion(500));
    Socket.all[0].close();
    vi.advanceTimersByTime(1500);
    expect(Socket.all).toHaveLength(2);
    Socket.all[1].send(motion(1));
    expect(pod.between(0,2000).map(s => s.t)).toEqual([0,1500]);
    pod.close(); pod.close();
    Socket.all[1].send(motion(2));
    vi.advanceTimersByTime(3000);
    expect(Socket.all).toHaveLength(2);
    expect(states.at(-1)).toBe('off');
    expect(pod.between(0,Infinity)).toEqual([]);
    pod.connect();
    Socket.all[2].send(motion(100));
    expect(states.at(-1)).toBe('streaming');
    pod.close();
  });

  it('keeps the app available when sockets are blocked', () => {
    vi.stubGlobal('WebSocket', class { constructor() { throw Error('disabled'); } });
    const pod = airpods(), tell = vi.fn();
    pod.onStatus(tell);
    expect(() => pod.connect()).not.toThrow();
    expect(tell).toHaveBeenCalledExactlyOnceWith('off');
    pod.close();
  });
});
