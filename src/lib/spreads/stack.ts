import type { SpreadDefinition, WaitingStack } from "@/lib/spreads/engine";

/** Clear of the side lanes where the Solace bubble rests. A drag in a reading may still leave this band. */
export const WAITING_STACK_DEFAULT: WaitingStack = { x: 0.5, y: 0.78 };
const DEFAULT_STACK_X_MIN = 0.34;
const DEFAULT_STACK_X_MAX = 0.66;
/** A finger or pointer must travel this far, in screen pixels, before a press becomes a drag. */
export const STACK_DRAG_PX = 12;

export function clampStack(x: number, y: number): WaitingStack {
  const unit = (value: number) => Math.min(0.94, Math.max(0.06, value));
  return {
    x: Math.round(unit(x) * 1000) / 1000,
    y: Math.round(unit(y) * 1000) / 1000,
  };
}

export function waitingStackOf(spread: { waitingStack?: WaitingStack | null } | null | undefined): WaitingStack {
  const stack = spread?.waitingStack;
  if (!stack || !Number.isFinite(stack.x) || !Number.isFinite(stack.y)) return { ...WAITING_STACK_DEFAULT };
  const placed = clampStack(stack.x, stack.y);
  return {
    x: Math.min(DEFAULT_STACK_X_MAX, Math.max(DEFAULT_STACK_X_MIN, placed.x)),
    y: placed.y,
  };
}

/** Tap stays a tap until the pointer has moved past the pixel threshold. */
export function gestureKind(dx: number, dy: number, threshold = STACK_DRAG_PX): "tap" | "drag" | "cancel" {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(threshold) || threshold < 0) return "cancel";
  return Math.hypot(dx, dy) > threshold ? "drag" : "tap";
}

export function layoutFrame(positions: { x: number; y: number }[], edge = 0.18) {
  const xs = positions.map((item) => item.x);
  const ys = positions.map((item) => item.y);
  const minX = xs.length ? Math.min(...xs) : 0;
  const maxX = xs.length ? Math.max(...xs) : 1;
  const minY = ys.length ? Math.min(...ys) : 0;
  const maxY = ys.length ? Math.max(...ys) : 1;
  return { minX, minY, spanX: maxX - minX, spanY: maxY - minY, edge };
}

export function mapThroughFrame(value: number, min: number, span: number, edge = 0.18) {
  if (!Number.isFinite(value)) return min;
  if (span < 0.04) return value;
  return edge + ((value - min) / span) * (1 - edge * 2);
}

export function unmapThroughFrame(visual: number, min: number, span: number, edge = 0.18) {
  if (!Number.isFinite(visual)) return min;
  if (span < 0.04) return visual;
  return min + ((visual - edge) / (1 - edge * 2)) * span;
}

/** The stack uses the same expansion as the cards, then stays on the canvas. */
export function visualStack(positions: { x: number; y: number }[], stack: WaitingStack): WaitingStack {
  const frame = layoutFrame(positions);
  return clampStack(
    mapThroughFrame(stack.x, frame.minX, frame.spanX, frame.edge),
    mapThroughFrame(stack.y, frame.minY, frame.spanY, frame.edge),
  );
}

export function rawStackFromVisual(positions: { x: number; y: number }[], visual: WaitingStack): WaitingStack {
  const frame = layoutFrame(positions);
  return clampStack(
    unmapThroughFrame(visual.x, frame.minX, frame.spanX, frame.edge),
    unmapThroughFrame(visual.y, frame.minY, frame.spanY, frame.edge),
  );
}

export function concisePositionLabel(name: string, order: number) {
  const role = positionRole(name);
  return role ? `${order} · ${role}` : String(order);
}

const ROLE_WORDS: [RegExp, string][] = [
  [/querent/i, "Querent"],
  [/obstacle/i, "Obstacle"],
  [/overcome|resolution/i, "Resolution"],
  [/current situation/i, "Situation"],
  [/external/i, "External"],
  [/final outcome|\boutcome\b/i, "Outcome"],
  [/\bpresent\b/i, "Present"],
  [/\bpast\b/i, "Past"],
  [/\bfuture\b/i, "Future"],
];

function stripPositionName(name: string) {
  return name
    .replace(/^\d+\s*[·.]\s*/, "")
    .replace(/\s*\([^)]*\)\s*$/, "")
    .replace(/,?\s*with\s+\d+.*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function roleFromPhrase(phrase: string) {
  for (const [pattern, role] of ROLE_WORDS) if (pattern.test(phrase)) return role;
  return "";
}

/** A short table caption. Group meanings stay in the position record; this is only the chip. */
export function positionRole(name: string, groupMeaning?: string | null) {
  if (groupMeaning) {
    const fromGroup = roleFromPhrase(groupMeaning);
    if (fromGroup) return fromGroup;
  }
  const cleaned = stripPositionName(name);
  if (!cleaned || /^\d+$/.test(cleaned)) return "";
  if (cleaned.length <= 22) return cleaned;
  return roleFromPhrase(cleaned) || cleaned.split(/\s+/).slice(0, 2).join(" ");
}

function labelFont(cardWidth: number) {
  return Math.min(12, Math.max(10, cardWidth * 0.1));
}

function labelMeasure(text: string, font: number) {
  let width = 0;
  for (const ch of text) {
    if (ch === " ") width += font * 0.34;
    else if ("·.ilI1".includes(ch)) width += font * 0.32;
    else if (ch >= "A" && ch <= "Z") width += font * 0.7;
    else width += font * 0.56;
  }
  return width;
}

/** The chip that fits the card. A name that would overflow becomes the position number. */
export function displayPositionLabel(
  order: number,
  role: string,
  cardWidth: number,
  facing?: "Upright" | "Reversed" | "Sideways" | "Unknown" | null,
) {
  const turn = facing === "Reversed" ? "rev" : "";
  const font = labelFont(Math.max(24, cardWidth || 0));
  const budget = Math.max(font * 1.5, cardWidth * 0.96);
  const full = role ? `${order} · ${role}` : String(order);
  const text = role && labelMeasure(full, font) <= budget ? full : String(order);
  return { text, turn, font };
}

const STACK_SESSION_PREFIX = "solace-reading-stack:";

export function readingStackKey(sessionId: string) {
  return `${STACK_SESSION_PREFIX}${sessionId}`;
}

export function readReadingStack(sessionId: string): WaitingStack | null {
  if (typeof window === "undefined" || !sessionId) return null;
  try {
    const raw = JSON.parse(window.sessionStorage.getItem(readingStackKey(sessionId)) || "");
    if (raw?.kind !== "reading" || !Number.isFinite(raw.x) || !Number.isFinite(raw.y)) return null;
    return clampStack(raw.x, raw.y);
  } catch {
    return null;
  }
}

export function writeReadingStack(sessionId: string, stack: WaitingStack) {
  if (typeof window === "undefined" || !sessionId) return;
  try {
    window.sessionStorage.setItem(readingStackKey(sessionId), JSON.stringify({ kind: "reading", ...clampStack(stack.x, stack.y) }));
  } catch {
    /* The template default remains if this reading cannot remember a temporary place. */
  }
}

export function clearReadingStack(sessionId: string) {
  if (typeof window === "undefined" || !sessionId) return;
  try {
    window.sessionStorage.removeItem(readingStackKey(sessionId));
  } catch {
    /* Reset still returns the visible stack to the template default. */
  }
}

export function stackFootprint(positions: { x: number; y: number; rotationDeg: number }[], stack: WaitingStack) {
  const visual = visualStack(positions, stack);
  return [...positions, { x: visual.x, y: visual.y, rotationDeg: 0 as const }];
}

export function sameStack(left: WaitingStack | null | undefined, right: WaitingStack | null | undefined) {
  const a = left && Number.isFinite(left.x) ? clampStack(left.x, left.y) : null;
  const b = right && Number.isFinite(right.x) ? clampStack(right.x, right.y) : null;
  if (!a && !b) return true;
  return !!a && !!b && a.x === b.x && a.y === b.y;
}

export function factoryStack(spread: Pick<SpreadDefinition, "id" | "waitingStack">, factory: Pick<SpreadDefinition, "waitingStack"> | null | undefined) {
  return waitingStackOf(factory ?? spread);
}
