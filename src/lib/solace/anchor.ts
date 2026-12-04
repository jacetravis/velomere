export type AnchorEdge = "left" | "right";

export type AnchorPreference = {
  edge: AnchorEdge;
  /** 0 is the top of the usable band, 1 is the bottom. Not a pixel position. */
  along: number;
  /** The user dragged it, so it may sit on the bottom edge instead of the raised default. */
  free?: boolean;
};

export const DEFAULT_ANCHOR: AnchorPreference = { edge: "right", along: 1 };

export type AnchorInsets = { top: number; right: number; bottom: number; left: number };

export function clampAlong(value: number) {
  if (!Number.isFinite(value)) return DEFAULT_ANCHOR.along;
  return Math.min(1, Math.max(0, value));
}

export function parseAnchor(raw: unknown): AnchorPreference {
  if (!raw || typeof raw !== "object") return DEFAULT_ANCHOR;
  const value = raw as { edge?: unknown; along?: unknown; free?: unknown };
  const edge = value.edge === "left" || value.edge === "right" ? value.edge : DEFAULT_ANCHOR.edge;
  const along = clampAlong(typeof value.along === "number" ? value.along : DEFAULT_ANCHOR.along);
  return value.free === true ? { edge, along, free: true } : { edge, along };
}

export function dragExceeded(dx: number, dy: number, threshold = 10) {
  return dx * dx + dy * dy > threshold * threshold;
}

export function nudgeAnchor(preference: AnchorPreference, key: string): AnchorPreference | null {
  if (key === "Home" || key === "Escape") return key === "Home" ? DEFAULT_ANCHOR : null;
  if (key === "ArrowLeft") return { ...preference, edge: "left" };
  if (key === "ArrowRight") return { ...preference, edge: "right" };
  if (key === "ArrowUp") return { ...preference, along: clampAlong(preference.along - 0.08) };
  if (key === "ArrowDown") return { ...preference, along: clampAlong(preference.along + 0.08) };
  return null;
}

export function placeAnchor(input: {
  preference: AnchorPreference;
  viewport: { width: number; height: number };
  insets: AnchorInsets;
  anchor: { width: number; height: number };
}): { x: number; y: number } {
  const width = Math.max(1, input.viewport.width);
  const height = Math.max(1, input.viewport.height);
  const bandTop = Math.min(height - input.anchor.height, Math.max(0, input.insets.top));
  const bandBottom = Math.max(bandTop, height - input.insets.bottom - input.anchor.height);
  const y = bandTop + clampAlong(input.preference.along) * (bandBottom - bandTop);
  const x = input.preference.edge === "left"
    ? Math.max(0, input.insets.left)
    : Math.max(0, width - input.insets.right - input.anchor.width);
  return {
    x: Math.min(x, Math.max(0, width - input.anchor.width)),
    y: Math.min(bandBottom, Math.max(bandTop, y)),
  };
}

export function preferenceFromPoint(input: {
  x: number;
  y: number;
  viewport: { width: number; height: number };
  insets: AnchorInsets;
  anchor: { width: number; height: number };
}): AnchorPreference {
  const edge: AnchorEdge = input.x + input.anchor.width / 2 < input.viewport.width / 2 ? "left" : "right";
  const bandTop = Math.max(0, input.insets.top);
  const bandBottom = Math.max(bandTop + 1, input.viewport.height - input.insets.bottom - input.anchor.height);
  const along = clampAlong((input.y - bandTop) / Math.max(1, bandBottom - bandTop));
  return { edge, along };
}

export type PanelPlacement = "overlay" | "inward";

const OVERLAY = 6;

export function placePanel(input: {
  anchor: { x: number; y: number; width: number; height: number; edge: AnchorEdge };
  viewport: { width: number; height: number };
  insets: { top: number; bottom: number; left?: number; right?: number };
  panel: { width: number; height: number };
  narrow: boolean;
}): { left: number; top: number; width: number; placement: PanelPlacement; bubble: { x: number; y: number } } {
  const leftInset = input.insets.left ?? 14;
  const rightInset = input.insets.right ?? 19;
  const available = Math.max(0, input.viewport.width - leftInset - rightInset);
  const room = available < 160 ? available : Math.max(160, available);
  let width = Math.min(input.panel.width, room);
  const edge = input.anchor.edge;
  let left = edge === "right"
    ? input.anchor.x + input.anchor.width + OVERLAY - width
    : input.anchor.x - OVERLAY;
  let top = input.anchor.y + input.anchor.height + OVERLAY - input.panel.height;
  if (input.panel.width >= room - 1) {
    width = room;
    left = leftInset;
  }
  left = Math.max(leftInset, Math.min(left, input.viewport.width - width - rightInset));
  const minTop = input.insets.top;
  const limitBottom = input.viewport.height - input.insets.bottom;
  const maxTop = limitBottom - input.panel.height;
  if (top < minTop) top = minTop;
  if (top > maxTop) top = Math.max(minTop, maxTop);
  const bubble = {
    x: edge === "right" ? left + width - input.anchor.width - OVERLAY : left + OVERLAY,
    y: top + input.panel.height - input.anchor.height - OVERLAY,
  };
  const inside = input.anchor.y >= top - 1 && input.anchor.y + input.anchor.height <= top + input.panel.height + 1;
  return { left, top, width, placement: inside ? "overlay" : "inward", bubble };
}

/** The open window keeps its resting height, sits on the viewport floor, and spans the screen. */
export function fullWidthRest(input: {
  viewport: { width: number; height: number };
  topInset: number;
  height: number;
  edge: AnchorEdge;
  anchor: { width: number; height: number };
}) {
  const width = Math.max(0, input.viewport.width);
  const limit = Math.max(0, input.viewport.height - Math.max(0, input.topInset));
  const height = Math.min(Math.max(0, input.height), limit);
  const top = input.viewport.height - height;
  const left = 0;
  return {
    left,
    top,
    width,
    height,
    placement: "overlay" as const,
    bubble: {
      x: input.edge === "right" ? left + width - input.anchor.width : left,
      y: top + height - input.anchor.height,
    },
  };
}

/** Keep the bubble where it is. The window grows inward from it and shrinks before the bubble is moved. */
export function placeFromAnchor(input: {
  anchor: { x: number; y: number; width: number; height: number; edge: AnchorEdge };
  viewport: { width: number; height: number };
  insets: { top: number; bottom: number; left?: number; right?: number };
  panel: { width: number; height: number };
}): { left: number; top: number; width: number; height: number; placement: PanelPlacement; bubble: { x: number; y: number } } {
  const leftInset = input.insets.left ?? 0;
  const rightInset = input.insets.right ?? 0;
  const edge = input.anchor.edge;
  const bubble = { x: input.anchor.x, y: input.anchor.y };
  let width = Math.max(0, input.panel.width);
  let height = Math.max(0, input.panel.height);
  let left = edge === "right" ? bubble.x + input.anchor.width - width : bubble.x;
  let bottom = bubble.y + input.anchor.height;
  let top = bottom - height;
  if (left < leftInset) {
    width -= leftInset - left;
    left = leftInset;
  }
  const maxRight = input.viewport.width - rightInset;
  if (left + width > maxRight) width = Math.max(0, maxRight - left);
  if (top < input.insets.top) {
    height -= input.insets.top - top;
    top = input.insets.top;
  }
  if (bottom > input.viewport.height - input.insets.bottom) {
    const nextBottom = input.viewport.height - input.insets.bottom;
    height = Math.max(0, nextBottom - top);
  }
  return { left, top, width: Math.max(0, width), height: Math.max(0, height), placement: "overlay", bubble };
}
