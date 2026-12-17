/** A pull that has not moved this far is a tap, unless it was a flick. */
export const DRAWER_TAP_SLOP = 8;
/** Downward speed, in px per ms, that throws the drawer fully open or closed. */
export const DRAWER_FLICK = 0.55;

export type DrawerSettle = "toggle" | "open" | "close";

/** Keep a drag inside the closed and fully open stops. */
export function clampDrawerPull(pull: number, span: number): number {
  const limit = Number.isFinite(span) && span > 0 ? span : 0;
  if (!Number.isFinite(pull)) return 0;
  return Math.min(limit, Math.max(0, pull));
}

/**
 * A tap opens or closes the rest of the way.
 * A fast flick finishes in the direction of the flick.
 * A slow drag settles open past 42% and closed before that.
 */
export function settleDrawer(input: {
  pull: number;
  span: number;
  wander: number;
  velocity: number;
}): DrawerSettle {
  const span = Number.isFinite(input.span) && input.span > 0 ? input.span : 0;
  const wander = Number.isFinite(input.wander) ? Math.abs(input.wander) : DRAWER_TAP_SLOP;
  const velocity = Number.isFinite(input.velocity) ? input.velocity : 0;
  const pull = clampDrawerPull(input.pull, span);
  if (wander < DRAWER_TAP_SLOP && Math.abs(velocity) < DRAWER_FLICK) return "toggle";
  if (velocity >= DRAWER_FLICK) return "open";
  if (velocity <= -DRAWER_FLICK) return "close";
  if (span > 0 && pull >= span * 0.42) return "open";
  return "close";
}

/** Speed across the last 80ms of a pull. Down is positive. */
export function drawerVelocity(samples: { y: number; t: number }[]): number {
  if (samples.length < 2) return 0;
  const last = samples[samples.length - 1];
  if (!last || !Number.isFinite(last.y) || !Number.isFinite(last.t)) return 0;
  let first = samples[0];
  for (let i = samples.length - 1; i >= 0; i -= 1) {
    const sample = samples[i];
    if (!sample || !Number.isFinite(sample.t) || !Number.isFinite(sample.y)) continue;
    if (last.t - sample.t <= 80) first = sample;
    else break;
  }
  if (!first || !Number.isFinite(first.t) || !Number.isFinite(first.y)) return 0;
  const dt = last.t - first.t;
  if (dt < 8) return 0;
  return (last.y - first.y) / dt;
}
