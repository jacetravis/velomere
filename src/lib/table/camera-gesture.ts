/** Who owns a pointer that began on empty table space. */
export type CameraGesture = "scroll" | "pan" | "pinch";

/**
 * One finger on empty cloth belongs to the page.
 * A mouse or pen drag may move the camera. Two pointers pinch and pan it.
 * Card, deck, and slider gestures never reach this function.
 */
export function emptyTableGesture(pointerType: string, pointerCount: number): CameraGesture {
  if (!Number.isFinite(pointerCount) || pointerCount < 2) {
    return pointerType === "touch" || pointerCount < 1 ? "scroll" : "pan";
  }
  return "pinch";
}

/** Keep the camera near the cloth. Scrolling the page never calls this. */
export function clampCamera(
  x: number,
  y: number,
  scale: number,
  bounds: { w: number; h: number },
): { x: number; y: number; scale: number } {
  const width = Number.isFinite(bounds.w) ? bounds.w : 0;
  const height = Number.isFinite(bounds.h) ? bounds.h : 0;
  const limitX = Math.max(48, width * 0.35);
  const limitY = Math.max(48, height * 0.35);
  const axis = (value: number, limit: number) => {
    if (!Number.isFinite(value)) return 0;
    return Math.min(limit, Math.max(-limit, value));
  };
  const nextScale = Number.isFinite(scale) ? Math.min(2.4, Math.max(0.7, scale)) : 1;
  return { x: axis(x, limitX), y: axis(y, limitY), scale: nextScale };
}
