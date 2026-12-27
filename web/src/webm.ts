// The pictures inside a film that a browser recorded (WebM), one after the other, without playing it. Other films are played instead.

export interface Webm { codec: string; pictures: { ms: number; key: boolean; data: Uint8Array }[] }

const ID = { cluster: 0x1f43b675, segment: 0x18538067, info: 0x1549a966, tracks: 0x1654ae6b, track: 0xae, group: 0xa0, scale: 0x2ad7b1, time: 0xe7, number: 0xd7, type: 0x83, codec: 0x86, simple: 0xa3, block: 0xa1 };
/** These hold others. Going on right after their head is all it takes, also when they do not know their own length, as in a live recording. */
const HOLDS = new Set([ID.cluster, ID.segment, ID.info, ID.tracks, ID.track, ID.group]);
const CODECS: Record<string, string> = { V_VP8: 'vp8', V_VP9: 'vp09.00.51.08' };

/** Null when this is no WebM, or one with a picture format we do not read this way. */
export function openWebm(b: Uint8Array): Webm | null {
  if (b.length < 64 || b[0] !== 0x1a || b[1] !== 0x45 || b[2] !== 0xdf || b[3] !== 0xa3) return null;
  let at = 0, scale = 1e6, time = 0, number = 0, film = -1, codec = '';
  const pictures: Webm['pictures'] = [];
  const whole = (from: number, n: number) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[from + i]; return v; };
  /** A number that says itself how many bytes it has. */
  const size = (from: number, keep: boolean) => { let n = 1, m = 0x80; while (n <= 8 && !(b[from] & m)) { m >>= 1; n++; } let v = keep ? b[from] : b[from] & (m - 1); for (let i = 1; i < n; i++) v = v * 256 + b[from + i]; return { n, v }; };
  while (at < b.length - 2) {
    const id = size(at, true), len = size(at + id.n, false), from = at + id.n + len.n;
    if (id.n > 4 || len.n > 8) return pictures.length ? { codec, pictures } : null;
    if (HOLDS.has(id.v)) { at = from; continue; }
    if (from + len.v > b.length) break;
    if (id.v === ID.scale) scale = whole(from, len.v);
    else if (id.v === ID.time) time = whole(from, len.v);
    else if (id.v === ID.number) number = whole(from, len.v);
    else if (id.v === ID.type && b[from] === 1 && film < 0) film = number;
    else if (id.v === ID.codec && film === number && !codec) { codec = CODECS[new TextDecoder().decode(b.subarray(from, from + len.v)).replace(/\0+$/, '')] ?? ''; if (!codec) return null; }
    else if ((id.v === ID.simple || id.v === ID.block) && codec) {
      const track = size(from, false), p = from + track.n, flags = b[p + 2];
      // Several pictures in one block do not happen in a recording.
      if (track.v === film && !(flags & 6)) pictures.push({ ms: ((time + ((whole(p, 2) << 16) >> 16)) * scale) / 1e6, key: !pictures.length || (id.v === ID.simple && !!(flags & 0x80)), data: b.subarray(p + 3, from + len.v) });
    }
    at = from + len.v;
  }
  return codec && pictures.length ? { codec, pictures } : null;
}
