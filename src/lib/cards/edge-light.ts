import type { EdgeFinish } from "./edge.ts";

/** A lamp above the table, a little toward the reader. It does not move with the card. */
export const LAMP = { x: 0, y: -0.75, z: 0.66 };

/**
 * How the deck's own finish catches that lamp.
 * Matte stays close to the paper. Metallic takes a clearer, still small, theme-colored catch.
 */
export function finishLight(finish: EdgeFinish) {
  if (finish === "Metallic") return { shade: 0.26, gleam: 0.28 };
  if (finish === "Shine") return { shade: 0.18, gleam: 0.14 };
  return { shade: 0.14, gleam: 0.06 };
}

/**
 * Direct light on one outward normal after the card's yaw, pitch, and lay.
 * Positive faces the lamp. Negative faces away. Angles are degrees, matching the CSS pose.
 */
export function edgeLightDot(
  normal: { x: number; y: number; z: number },
  yawDeg: number,
  pitchDeg: number,
  layDeg: number,
) {
  const yaw = (yawDeg * Math.PI) / 180;
  const pitch = (pitchDeg * Math.PI) / 180;
  const lay = (layDeg * Math.PI) / 180;
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const cl = Math.cos(lay);
  const sl = Math.sin(lay);
  const x1 = normal.x * cy + normal.z * sy;
  const y1 = normal.y;
  const z1 = normal.z * cy - normal.x * sy;
  const y2 = y1 * cp - z1 * sp;
  const z2 = y1 * sp + z1 * cp;
  const z3 = z2 * cl - x1 * sl;
  const dot = y2 * LAMP.y + z3 * LAMP.z;
  if (!Number.isFinite(dot)) return 0;
  return Math.min(1, Math.max(-1, dot));
}
