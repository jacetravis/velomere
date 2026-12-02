export type AnchorEdge = "left" | "right";

export type AnchorPreference = {
  edge: AnchorEdge;
  /** 0 is the top of the usable band, 1 is the bottom. Not a pixel position. */
  along: number;
};

export const DEFAULT_ANCHOR: AnchorPreference = { edge: "right", along: 1 };

export type AnchorInsets = { top: number; right: number; bottom: number; left: number };

export function clampAlong(value: number) {
  if (!Number.isFinite(value)) return DEFAULT_ANCHOR.along;
  return Math.min(1, Math.max(0, value));
}

export function parseAnchor(raw: unknown): AnchorPreference {
  if (!raw || typeof raw !== "object") return DEFAULT_ANCHOR;
  const value = raw as { edge?: unknown; along?: unknown };
  const edge = value.edge === "left" || value.edge === "right" ? value.edge : DEFAULT_ANCHOR.edge;
  return { edge, along: clampAlong(typeof value.along === "number" ? value.along : DEFAULT_ANCHOR.along) };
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

export type PanelPlacement = "above" | "below" | "inward" | "sheet";

export function placePanel(input: {
  anchor: { x: number; y: number; width: number; height: number; edge: AnchorEdge };
  viewport: { width: number; height: number };
  insets: { top: number; bottom: number };
  panel: { width: number; height: number };
  narrow: boolean;
}): { left: number; top: number; width: number; placement: PanelPlacement } {
  const bottomLimit = input.viewport.height - input.insets.bottom;
  if (input.narrow || input.viewport.width < 560) {
    const width = input.viewport.width;
    let top = Math.max(input.insets.top, bottomLimit - input.panel.height);
    const above = input.anchor.y - 12 - input.panel.height;
    const overlapsAnchor = top < input.anchor.y + input.anchor.height && top + input.panel.height > input.anchor.y;
    if (overlapsAnchor && above >= input.insets.top) top = above;
    return { left: 0, top, width, placement: "sheet" };
  }
  const width = Math.min(input.panel.width, Math.max(280, input.viewport.width - 24));
  const left = input.anchor.edge === "right"
    ? Math.max(8, Math.min(input.anchor.x + input.anchor.width - width, input.viewport.width - width - 8))
    : Math.max(8, Math.min(input.anchor.x, input.viewport.width - width - 8));
  const below = input.anchor.y + input.anchor.height + 12;
  const above = input.anchor.y - 12 - input.panel.height;
  const fitsBelow = below + input.panel.height <= bottomLimit;
  const fitsAbove = above >= input.insets.top;
  if (input.anchor.y > input.viewport.height * 0.42 && fitsAbove) return { left, top: above, width, placement: "above" };
  if (fitsBelow) return { left, top: below, width, placement: "below" };
  if (fitsAbove) return { left, top: above, width, placement: "above" };
  return { left, top: Math.max(input.insets.top, bottomLimit - input.panel.height), width, placement: "inward" };
}
