export type InspectionFace = "front" | "back";
export type Sample = { t: number; x: number; y: number };

const YAW_LIMIT = 48;
const PITCH_LIMIT = 34;

/** Distance tilts the card in the hand. It never chooses a side. */
export function tiltFromDrag(dx: number, dy: number, width: number) {
  const span = Math.max(width, 1);
  const yaw = Math.max(-YAW_LIMIT, Math.min(YAW_LIMIT, (dx / span) * 78));
  const pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, (-dy / span) * 56));
  return { yaw, pitch };
}

/** A quick horizontal flick turns the card over. A slow drag, however far, does not. */
export function flickIntent(samples: readonly Sample[], now: number): "left" | "right" | null {
  const recent = samples.filter((sample) => now - sample.t <= 180);
  if (recent.length < 2) return null;
  const first = recent[0];
  const last = recent[recent.length - 1];
  const dt = Math.max(1, last.t - first.t);
  const dx = last.x - first.x;
  const dy = last.y - first.y;
  if (Math.abs(dx) < 36) return null;
  if (Math.abs(dx) < Math.abs(dy) * 1.35) return null;
  if (Math.abs(dx) / dt < 0.72) return null;
  return dx > 0 ? "right" : "left";
}

export function otherFace(face: InspectionFace): InspectionFace {
  return face === "front" ? "back" : "front";
}

/** Which edge is nearer the person holding the card. +x is the right edge, +y is the bottom. */
export function nearerSide(yaw: number, pitch: number) {
  const x = Number.isFinite(yaw) ? Math.max(-1, Math.min(1, -yaw / 48)) : 0;
  const y = Number.isFinite(pitch) ? Math.max(-1, Math.min(1, pitch / 34)) : 0;
  return { x: x || 0, y: y || 0 };
}

/** Extra yaw that lands a held card on its back, the short way around. */
export function laySpinForBack(holdSpin: number): number {
  if (!Number.isFinite(holdSpin)) return 180;
  const norm = ((holdSpin % 360) + 360) % 360;
  let delta = 180 - norm;
  if (delta > 180) delta -= 360;
  if (delta <= -180) delta += 360;
  return delta;
}

/** The half-turn the card is resting on. Even is the face, odd is the deck back. */
export function facingFromSpin(spin: number): InspectionFace {
  if (!Number.isFinite(spin)) return "front";
  const half = Math.round(spin / 180);
  return ((half % 2) + 2) % 2 === 0 ? "front" : "back";
}

/** The name waits until the lift has turned the face toward the reader. */
export const CAPTION_AFTER_LIFT_MS = 520;

export function captionRevealDelay(reducedMotion: boolean) {
  return reducedMotion ? 0 : CAPTION_AFTER_LIFT_MS;
}

/** A cancelled gesture never flips the card. Only a completed flick does. */
export function releaseTurn(
  kind: "up" | "cancel",
  owned: boolean,
  samples: readonly Sample[],
  now: number,
) {
  if (kind === "cancel" || !owned) return null;
  return flickIntent(samples, now);
}