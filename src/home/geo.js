// Small sums with places ([longitude, latitude]).
const rad = Math.PI / 180;
export function metres([ax, ay], [bx, by]) {
  const x = (bx - ax) * rad * Math.cos(((ay + by) / 2) * rad), y = (by - ay) * rad;
  return Math.hypot(x, y) * 6371008;
}
// Singapore, roughly, down the middle of the Johor Strait.
export const SINGAPORE = [[103.59, 1.19], [103.6, 1.35], [103.7, 1.445], [103.768, 1.452], [103.82, 1.482], [103.9, 1.43], [104.05, 1.44], [104.1, 1.3], [103.84, 1.15], [103.59, 1.19]];
const inside = ([x, y], ring) => { let on = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) { const [ax, ay] = ring[i], [bx, by] = ring[j]; if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) on = !on; } return on; };
/** Which of Sellio's countries a place is in, where that is plain: Singapore, or the Malay Peninsula. Else null. */
export function countryAt(at) {
  if (inside(at, SINGAPORE)) return 'Singapore';
  if (at[0] > 99.6 && at[0] < 104.6 && at[1] > 1.24 && at[1] < 6.75 && !(at[0] < 101.2 && at[1] < 2.6)) return 'Malaysia';
  return null;
}
