// The disc's journey, as plain maths: which part of the page belongs to which scene, and the curves it
// follows. No DOM and no three.js, so every rule here is unit-tested.
export const clamp01 = (value) => Math.min(1, Math.max(0, value));
export const mix = (a, b, t) => a + (b - a) * t;
export const part = (value, start, end) => clamp01((value - start) / Math.max(1e-6, end - start));
export const smooth = (t) => t * t * (3 - 2 * t);
export const easeOut = (t) => 1 - (1 - t) ** 3;
export const easeInOut = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
// Overshoots a little and settles: used where something heavy lands.
export const settle = (t) => 1 - Math.cos(t * Math.PI * 2.5) * Math.exp(-t * 6) * (1 - t);

// Frame-rate independent smoothing.
export const damp = (current, target, rate, dt) => mix(current, target, 1 - Math.exp(-rate * dt));

// Catmull-Rom through a list of points; each point is an array of numbers (x, y, z, radius…).
export function along(points, t) {
  const last = points.length - 1,
    scaled = clamp01(t) * last,
    index = Math.min(last - 1, Math.floor(scaled)),
    u = scaled - index;
  const p0 = points[Math.max(0, index - 1)],
    p1 = points[index],
    p2 = points[index + 1],
    p3 = points[Math.min(last, index + 2)];
  return p1.map(
    (value, k) =>
      0.5 *
      (2 * value +
        (p2[k] - p0[k]) * u +
        (2 * p0[k] - 5 * value + 4 * p2[k] - p3[k]) * u * u +
        (3 * value - p0[k] - 3 * p2[k] + p3[k]) * u ** 3),
  );
}

// Turns measured positions (page pixels) into scroll ranges. Ranges never overlap, never run backwards
// and always end by the bottom of the page, whatever the screen height.
export function storyRanges({ view, max, heroBottom, stageTop, pinTop, pinLength, bannerTop, stepsTop }) {
  const pinStart = Math.max(1, stageTop - pinTop),
    pinEnd = pinStart + pinLength;
  const flyStart = Math.min(Math.max(0, heroBottom - view * 1.12), pinStart - 1);
  const climbEnd = pinEnd + view * 0.45;
  // On tall screens the page ends early, so the last scenes always keep a share of the scroll.
  const ending = Math.max(6, Math.min(view * 0.3, (max - climbEnd) * 0.5));
  const rollStart = Math.max(Math.min(stepsTop - view * 0.74, max - ending), Math.min(climbEnd + 2, max - 3));
  const diveStart = Math.min(Math.max(bannerTop - view * 0.7, climbEnd + 1), rollStart - 1);
  const rollEnd = Math.min(Math.max(stepsTop - view * 0.26, rollStart + 1), mix(rollStart, max, 0.7));
  return {
    fly: [flyStart, pinStart + pinLength * 0.04],
    pin: [pinStart, pinEnd],
    climb: [pinEnd - pinLength * 0.05, climbEnd],
    dive: [diveStart, rollStart],
    roll: [rollStart, rollEnd],
    dock: [rollEnd, Math.max(rollEnd + 1, max - 2)],
  };
}

// Scenes inside the pinned vault, for case `index` (0–2). `lead` is the case whose disc travels on.
// `spot` moves a case into the spotlight; `hold` does the same for its disc, which on the lead case
// stays there, ready to leave, after the case has gone back.
export function vaultPose(progress, index, lead, narrow = false) {
  if (narrow) {
    // Phones have room for one open case, so each has its turn and the lead goes last.
    const turn = index === lead ? 2 : index > lead ? index - 1 : index,
      from = 0.03 + turn * 0.3;
    const step = (start, end) => easeInOut(part(progress, from + start, from + end));
    const last = index === lead;
    const rise = step(0.1, 0.2) * (last ? 1 : 1 - step(0.2, 0.27));
    const open = step(0.05, 0.14) * (1 - step(0.23, 0.3));
    return { open, rise, glow: open, spot: step(0, 0.09) * (1 - step(0.25, 0.33)), hold: last ? step(0, 0.09) : 0 };
  }
  const late = ((index - lead + 3) % 3) * 0.05;
  const open = easeInOut(part(progress, 0.08 + late, 0.34 + late));
  const rise = easeInOut(part(progress, 0.2 + late, 0.46 + late));
  if (index === lead)
    return { open: open * (1 - easeInOut(part(progress, 0.8, 0.95))), rise, glow: open * (1 - part(progress, 0.76, 0.94)), spot: 0, hold: 0 };
  return {
    open: open * (1 - easeInOut(part(progress, 0.8, 0.95))),
    rise: rise * (1 - easeInOut(part(progress, 0.64, 0.82))),
    glow: open * (1 - part(progress, 0.7, 0.86)),
    spot: 0,
    hold: 0,
  };
}

// Adaptive sharpness. `state` starts as { level: 0 }. Slow frames lower the resolution one level at a
// time; if a lower level does not help, the drawing size was not the problem, so the last level comes
// back and stays. Two very slow spells in a row at the end of that road return level -1: use plain CSS.
// It never hunts for the best size, because changing size back and forth is itself visible as flicker.
export function nextQuality(state, averageMs, levels) {
  const { level, before = 0, settled = false, slow = 0 } = state;
  if (averageMs < 30) return { level, settled };
  if (settled || level === levels - 1) {
    if (averageMs <= 55) return { level, settled: true };
    return slow ? { level: -1 } : { level, settled: true, slow: 1 };
  }
  if (before && averageMs > before * 0.88) return { level: level - 1, settled: true };
  return { level: level + 1, before: averageMs };
}
