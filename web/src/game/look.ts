import type { ShooterId } from './shot';

/** Everything that makes one athlete look different from the next. Colours are CSS colours. */
export interface Look {
  jersey: string; shorts: string; trim: string; number: string;
  shoe: string; accent: string; sole: string; lace: string; sock: string;
  skin: string; hair: string; hairStyle: 'short' | 'shaved'; beard: boolean;
}

/** Plain kits in each player's colours and number. No team names or logos, and the faces are nobody's. */
export const LOOKS: Record<ShooterId, Look> = {
  klay: { jersey: '#1b3f8f', shorts: '#1b3f8f', trim: '#f4b92e', number: '11', shoe: '#eceae4', accent: '#1b3f8f', sole: '#f1efe9', lace: '#ffffff', sock: '#f2f1ec', skin: '#b9835c', hair: '#17100b', hairStyle: 'short', beard: true },
  ray: { jersey: '#0b6b3a', shorts: '#0b6b3a', trim: '#f3f1ea', number: '20', shoe: '#f0eee9', accent: '#0b6b3a', sole: '#f1efe9', lace: '#ffffff', sock: '#f2f1ec', skin: '#74452c', hair: '#0e0a08', hairStyle: 'shaved', beard: false },
};
