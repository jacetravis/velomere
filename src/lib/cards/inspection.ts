export type InspectionFace = "front" | "back";
export type Sample = { t: number; x: number; y: number };

const YAW_LIMIT = 28;
const PITCH_LIMIT = 16;

/** Distance tilts. It never chooses a side. */
export function tiltFromDrag(dx: number, dy: number, width: number) {
  const span = Math.max(width, 1);
  const yaw = Math.max(-YAW_LIMIT, Math.min(YAW_LIMIT, (dx / span) * 64));
  const pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, (-dy / span) * 48));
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
