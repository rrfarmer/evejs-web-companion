/** The two zero-tangent Hermite spans of the UI's overshoot animation. */
export function overshot(t: number) {
  const smooth = (x: number) => x * x * (3 - 2 * x);
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t < .4 ? 1.1 * smooth(t / .4) : 1.1 - .1 * smooth((t - .4) / .6);
}
