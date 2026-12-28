/** Two independent sets of keys. Movement is automatic unless the player steers. */
const left: Record<string, string> = {
  KeyA: 'KeyJ', KeyS: 'KeyK', KeyD: 'KeyL', KeyW: 'Space', KeyE: 'ArrowUp',
  KeyZ: 'ArrowLeft', KeyX: 'ArrowRight',
};
const right: Record<string, string> = {
  KeyI: 'Space', KeyO: 'ArrowUp', KeyN: 'ArrowLeft', KeyM: 'ArrowRight',
};
export function duelKey(code: string): [0 | 1, string] {
  return left[code] ? [0, left[code]] : [1, right[code] ?? code];
}
