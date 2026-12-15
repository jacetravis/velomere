import type { EdgeFinish } from "./edge.ts";

/** A lamp over the reader's right shoulder: the upper third of the right side of the screen.
 *  It stays in the room. It does not move with the card. */
export const LAMP = { x: 0.78, y: -0.56, z: 0.28 };

/**
 * How the deck's own finish catches that lamp.
 * Matte has no traveling glint. Metallic keeps a narrow theme-colored streak that moves with the card.
 */
export function finishLight(finish: EdgeFinish) {
  if (finish === "Metallic") return { shade: 0.85, gleam: 1, span: 46 };
  if (finish === "Shine") return { shade: 0.2, gleam: 0.36, span: 32 };
  return { shade: 0.14, gleam: 0, span: 0 };
}

/** The lamp, in the card's own axes, so a highlight can travel along an edge. */
export function localLamp(yawDeg: number, pitchDeg: number, layDeg: number) {
  const yaw = (yawDeg * Math.PI) / 180;
  const pitch = (pitchDeg * Math.PI) / 180;
  const lay = (layDeg * Math.PI) / 180;
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const cl = Math.cos(lay);
  const sl = Math.sin(lay);
  const xa = LAMP.x * cl - LAMP.z * sl;
  const ya = LAMP.y;
  const za = LAMP.x * sl + LAMP.z * cl;
  const yb = ya * cp + za * sp;
  const zb = za * cp - ya * sp;
  const x = xa * cy - zb * sy;
  const z = xa * sy + zb * cy;
  return { x, y: yb, z };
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
  const x3 = x1 * cl + z2 * sl;
  const z3 = z2 * cl - x1 * sl;
  const dot = x3 * LAMP.x + y2 * LAMP.y + z3 * LAMP.z;
  if (!Number.isFinite(dot)) return 0;
  return Math.min(1, Math.max(-1, dot));
}
