import { AFTER, BEFORE, STEP, type Link, type Shot } from './analysis';

const INK = '#13205c', SOFT = '#5a68a8', HOT = '#d8174f', FILL = '#c3cffb', GHOST = '#0f9a83';
const FROM = -750, TO = 480;
const FONT = '"Saira Variable", sans-serif';

/** Rounded to the nearest 10, since neither sensor is more exact than that. */
export const degrees = (v: number) => `${(Math.round(v / 10) * 10).toLocaleString('en-US')}\u00b0/s`;

/** Draws the shot as four joints stacked like the body: knees at the bottom, wrist at the top. */
export function drawChart(canvas: HTMLCanvasElement, shot: Shot | null, ghost: Shot | null, playhead: number | null) {
  const w = canvas.clientWidth, h = canvas.clientHeight, dpr = devicePixelRatio;
  if (!w || !h) return;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const g = canvas.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);

  const bottom = h - 30, top = 10, left = 0, right = w;
  const x = (ms: number) => left + ((ms - FROM) / (TO - FROM)) * (right - left);
  // The wrist row gets the most room because it moves the fastest.
  const rows = [0.4, 0.2, 0.2, 0.2].map((share) => share * (bottom - top));
  const hand = shot && (shot.handAirPod ?? shot.handCamera);
  const links: [string, Link | null | undefined, Link | null | undefined][] = [
    ['Wrist', hand, ghost && (ghost.handAirPod ?? ghost.handCamera)],
    ['Elbow', shot?.elbow, ghost?.elbow], ['Hips', shot?.hip, ghost?.hip], ['Knees', shot?.knee, ghost?.knee],
  ];
  const biggest = Math.max(700, hand?.peak ?? 0, shot?.handCamera.peak ?? 0, ghost?.handAirPod?.peak ?? 0);
  const others = Math.max(500, ...[shot?.elbow, shot?.hip, shot?.knee, ghost?.elbow, ghost?.hip, ghost?.knee].map((l) => l?.peak ?? 0));
  // One scale for every row, so heights can be compared.
  const scale = Math.min((rows[0] - 34) / biggest, (rows[1] - 6) / others);

  const trace = (l: Link, base: number) => {
    g.beginPath();
    for (let i = 0, on = false; i < l.speed.length; i++) {
      const ms = -BEFORE + i * STEP;
      if (ms < FROM || ms > TO) continue;
      const y = base - l.speed[i] * scale;
      if (on) g.lineTo(x(ms), y); else { g.moveTo(x(ms), y); on = true; }
    }
  };

  g.strokeStyle = '#d5dcf7'; g.lineWidth = 1; g.fillStyle = SOFT; g.font = `500 14px ${FONT}`; g.textBaseline = 'alphabetic';
  for (let ms = -600; ms <= 400; ms += 200) {
    if (x(ms) > right - 30) continue;
    g.beginPath(); g.moveTo(x(ms), top); g.lineTo(x(ms), bottom); g.stroke();
    g.textAlign = 'center'; g.fillText(ms === 0 ? 'elbow snaps' : `${ms > 0 ? '+' : ''}${ms} ms`, x(ms), h - 8);
  }

  let base = top;
  const dots: [number, number][] = [];
  links.forEach(([name, l, gl], row) => {
    base += rows[row];
    g.strokeStyle = '#a9b6ea'; g.lineWidth = 1; g.setLineDash([]);
    g.beginPath(); g.moveTo(left, base); g.lineTo(right, base); g.stroke();
    const isHand = row === 0, felt = isHand && !!shot?.handAirPod;
    if (l) {
      trace(l, base); g.lineTo(x(TO), base); g.lineTo(x(FROM), base); g.closePath();
      g.fillStyle = felt ? '#ffc2d2' : FILL; g.fill();
      trace(l, base); g.strokeStyle = felt ? HOT : INK; g.lineWidth = 2.5;
      if (isHand && !felt) g.setLineDash([6, 5]);
      g.stroke(); g.setLineDash([]);
      if (felt && shot) { trace(shot.handCamera, base); g.strokeStyle = INK; g.lineWidth = 2; g.setLineDash([6, 5]); g.stroke(); g.setLineDash([]); }
      if (gl) { trace(gl, base); g.strokeStyle = GHOST; g.lineWidth = 2; g.stroke(); }
      dots.push([x(l.peakAt), base - l.peak * scale]);
    }
    // Pale outline keeps the label readable when a line runs behind it.
    const label = (text: string, y: number) => { g.strokeStyle = '#f1f4ff'; g.lineWidth = 5; g.lineJoin = 'round'; g.strokeText(text, left + 2, y); g.fillText(text, left + 2, y); };
    g.textAlign = 'left'; g.fillStyle = felt ? HOT : INK; g.font = `650 19px ${FONT}`;
    label(name, base - 26);
    g.font = `600 15px ${FONT}`; g.fillStyle = SOFT;
    if (l) label(degrees(l.peak), base - 8);
  });

  if (dots.length) {
    g.strokeStyle = INK; g.lineWidth = 1.5; g.setLineDash([2, 4]);
    g.beginPath(); dots.forEach(([a, b], i) => (i ? g.lineTo(a, b) : g.moveTo(a, b))); g.stroke(); g.setLineDash([]);
    dots.forEach(([a, b], i) => { g.beginPath(); g.arc(a, b, 5, 0, 7); g.fillStyle = i === 0 && shot?.handAirPod ? HOT : INK; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); });
  }
  if (playhead !== null && playhead > FROM && playhead < Math.min(TO, AFTER)) {
    g.strokeStyle = INK; g.lineWidth = 2; g.beginPath(); g.moveTo(x(playhead), top); g.lineTo(x(playhead), bottom); g.stroke();
  }
}
