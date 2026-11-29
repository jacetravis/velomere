export type CutStyleId =
  | "soft"
  | "quick"
  | "high"
  | "slide"
  | "wide"
  | "hop"
  | "turn"
  | "draw"
  | "held"
  | "arc"
  | "drop";

export type CutPose = {
  t: number;
  x: number;
  y: number;
  r: number;
  under?: boolean;
};

export const CUT_STYLES: { id: CutStyleId; label: string; duration: number; poses?: CutPose[] }[] = [
  { id: "soft", label: "Current", duration: 734 },
  {
    id: "quick",
    label: "Quick tuck",
    duration: 507,
    poses: [
      { t: 0, x: -25, y: -11, r: 0 },
      { t: 0.16, x: -58, y: -10, r: 0 },
      { t: 0.34, x: -118, y: -4, r: 0 },
      { t: 0.46, x: -118, y: 1, r: 0, under: true },
      { t: 0.62, x: -64, y: 0, r: 0, under: true },
      { t: 0.78, x: -28, y: 0, r: 0, under: true },
      { t: 0.9, x: -8, y: 0, r: 0, under: true },
      { t: 1, x: 0, y: 0, r: 0, under: true },
    ],
  },
  {
    id: "high",
    label: "High lift",
    duration: 734,
    poses: [
      { t: 0, x: -25, y: -11, r: 0 },
      { t: 0.16, x: -32, y: -28, r: 0 },
      { t: 0.34, x: -70, y: -26, r: 0 },
      { t: 0.5, x: -118, y: -10, r: 0 },
      { t: 0.62, x: -118, y: 1, r: 0, under: true },
      { t: 0.74, x: -62, y: 0, r: 0, under: true },
      { t: 0.86, x: -26, y: 0, r: 0, under: true },
      { t: 0.94, x: -6, y: 0, r: 0, under: true },
      { t: 1, x: 0, y: 0, r: 0, under: true },
    ],
  },
  {
    id: "slide",
    label: "Table slide",
    duration: 654,
    poses: [
      { t: 0, x: -25, y: -11, r: 0 },
      { t: 0.2, x: -40, y: -4, r: 0 },
      { t: 0.4, x: -78, y: 0, r: 0 },
      { t: 0.54, x: -118, y: 1, r: 0 },
      { t: 0.64, x: -118, y: 2, r: 0, under: true },
      { t: 0.76, x: -64, y: 1, r: 0, under: true },
      { t: 0.88, x: -24, y: 0, r: 0, under: true },
      { t: 0.95, x: -6, y: 0, r: 0, under: true },
      { t: 1, x: 0, y: 0, r: 0, under: true },
    ],
  },
  {
    id: "wide",
    label: "Wide swing",
    duration: 734,
    poses: [
      { t: 0, x: -25, y: -11, r: 0 },
      { t: 0.18, x: -62, y: -14, r: -3 },
      { t: 0.36, x: -100, y: -8, r: -4 },
      { t: 0.52, x: -120, y: -2, r: -1 },
      { t: 0.64, x: -120, y: 2, r: 0, under: true },
      { t: 0.76, x: -72, y: 1, r: 0, under: true },
      { t: 0.88, x: -28, y: 0, r: 0, under: true },
      { t: 0.95, x: -6, y: 0, r: 0, under: true },
      { t: 1, x: 0, y: 0, r: 0, under: true },
    ],
  },
  {
    id: "hop",
    label: "Small hop",
    duration: 600,
    poses: [
      { t: 0, x: -25, y: -11, r: 0 },
      { t: 0.14, x: -40, y: -24, r: 0 },
      { t: 0.28, x: -64, y: -8, r: 0 },
      { t: 0.42, x: -88, y: -20, r: 0 },
      { t: 0.56, x: -108, y: -4, r: 0 },
      { t: 0.66, x: -108, y: 1, r: 0, under: true },
      { t: 0.78, x: -64, y: 0, r: 0, under: true },
      { t: 0.88, x: -26, y: 0, r: 0, under: true },
      { t: 0.95, x: -6, y: 0, r: 0, under: true },
      { t: 1, x: 0, y: 0, r: 0, under: true },
    ],
  },
  {
    id: "turn",
    label: "Turned lift",
    duration: 694,
    poses: [
      { t: 0, x: -25, y: -11, r: 0 },
      { t: 0.18, x: -48, y: -16, r: -6 },
      { t: 0.36, x: -82, y: -12, r: -8 },
      { t: 0.52, x: -118, y: -4, r: -2 },
      { t: 0.64, x: -118, y: 1, r: 0, under: true },
      { t: 0.76, x: -64, y: 0, r: 0, under: true },
      { t: 0.88, x: -24, y: 0, r: 0, under: true },
      { t: 0.95, x: -6, y: 0, r: 0, under: true },
      { t: 1, x: 0, y: 0, r: 0, under: true },
    ],
  },
  {
    id: "draw",
    label: "Draw back",
    duration: 734,
    poses: [
      { t: 0, x: -25, y: -11, r: 0 },
      { t: 0.14, x: -46, y: -16, r: -2 },
      { t: 0.32, x: -78, y: -14, r: -1 },
      { t: 0.5, x: -108, y: -4, r: 0 },
      { t: 0.62, x: -108, y: 1, r: 0, under: true },
      { t: 0.74, x: -66, y: 0, r: 0, under: true },
      { t: 0.86, x: -28, y: 0, r: 0, under: true },
      { t: 0.94, x: -6, y: 0, r: 0, under: true },
      { t: 1, x: 0, y: 0, r: 0, under: true },
    ],
  },
  {
    id: "held",
    label: "Held place",
    duration: 734,
    poses: [
      { t: 0, x: -25, y: -11, r: 0 },
      { t: 0.22, x: -70, y: -12, r: 0 },
      { t: 0.4, x: -118, y: -8, r: 0 },
      { t: 0.58, x: -118, y: -6, r: 0 },
      { t: 0.68, x: -118, y: 1, r: 0, under: true },
      { t: 0.78, x: -68, y: 0, r: 0, under: true },
      { t: 0.88, x: -30, y: 0, r: 0, under: true },
      { t: 0.95, x: -8, y: 0, r: 0, under: true },
      { t: 1, x: 0, y: 0, r: 0, under: true },
    ],
  },
  {
    id: "arc",
    label: "Long arc",
    duration: 734,
    poses: [
      { t: 0, x: -25, y: -11, r: 0 },
      { t: 0.16, x: -42, y: -26, r: 0 },
      { t: 0.34, x: -74, y: -30, r: 0 },
      { t: 0.5, x: -118, y: -12, r: 0 },
      { t: 0.62, x: -118, y: 1, r: 0, under: true },
      { t: 0.74, x: -64, y: 0, r: 0, under: true },
      { t: 0.86, x: -26, y: 0, r: 0, under: true },
      { t: 0.94, x: -6, y: 0, r: 0, under: true },
      { t: 1, x: 0, y: 0, r: 0, under: true },
    ],
  },
  {
    id: "drop",
    label: "Set and tuck",
    duration: 694,
    poses: [
      { t: 0, x: -25, y: -11, r: 0 },
      { t: 0.2, x: -64, y: -14, r: 0 },
      { t: 0.38, x: -118, y: -2, r: 0 },
      { t: 0.5, x: -118, y: 4, r: 0 },
      { t: 0.6, x: -118, y: 4, r: 0, under: true },
      { t: 0.72, x: -64, y: 2, r: 0, under: true },
      { t: 0.84, x: -26, y: 0, r: 0, under: true },
      { t: 0.93, x: -6, y: 0, r: 0, under: true },
      { t: 1, x: 0, y: 0, r: 0, under: true },
    ],
  },
];

const KEY = "solace-cut-style-v2";
export const DEFAULT_CUT_STYLE: CutStyleId = "turn";
const listeners = new Set<() => void>();

export function isCutStyle(value: string | null | undefined): value is CutStyleId {
  return CUT_STYLES.some((item) => item.id === value);
}

export function cutStyle(): CutStyleId {
  if (typeof window === "undefined") return DEFAULT_CUT_STYLE;
  const stored = window.localStorage.getItem(KEY);
  return isCutStyle(stored) ? stored : DEFAULT_CUT_STYLE;
}

export function setCutStyle(id: CutStyleId) {
  window.localStorage.setItem(KEY, id);
  listeners.forEach((listener) => listener());
}

export function subscribeCutStyle(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function cutStyleSpec(id: CutStyleId) {
  return CUT_STYLES.find((item) => item.id === id) ?? CUT_STYLES[0]!;
}

/** Same thin edge as the deck at rest: a little to the side, less straight down. */
export function packetEdgeStep(deck: number) {
  if (deck <= 1) return 0;
  return 7 / (deck - 1);
}

/** Vertical pixels between sheets of the deck sitting still, at this thickness. */
export function restSheetStep(thickness = 75) {
  const scale = Number.isFinite(thickness) && thickness > 0 ? thickness / 75 : 1;
  return ((0.62 * scale) / 0.25) * 0.18;
}

export const EDGE_SLIP = 0.25 / 0.18;

/** Where the lifted packet sits while a finger is choosing. The cut animation starts here. */
export const CUT_HOLD = { x: -25, y: -11 };
export function cutAim(id: CutStyleId, depth: number, open: number) {
  const d = Math.min(1, Math.max(0, depth));
  const o = Math.min(1, Math.max(0, open));
  const mid = d - 0.5;
  switch (id) {
    case "quick":
      return { lift: 4 + o * 2, aside: 2 + o, follow: mid * 16, tilt: mid * 3, ms: 36 };
    case "high":
      return { lift: 16 + o * 4 + (1 - d) * 4, aside: 3 + o, follow: mid * 3, tilt: 1.4, ms: 110 };
    case "slide":
      return { lift: 2 + o, aside: 5 + d * 10 + o, follow: 0.4, tilt: 0.3, ms: 70 };
    case "wide":
      return { lift: 6 + o * 2, aside: 10 + Math.abs(mid) * 14 + o, follow: mid * 4, tilt: 4 + Math.abs(mid) * 16, ms: 90 };
    case "hop":
      return { lift: 8 + o * 2 + Math.sin(d * Math.PI * 2) * 8, aside: 3 + o, follow: mid * 5, tilt: Math.sin(d * Math.PI * 2) * 4, ms: 48 };
    case "turn":
      return { lift: 7 + o, aside: 4 + o, follow: mid * 2, tilt: 1 + d * 14, ms: 80 };
    case "draw":
      return { lift: 9 + o, aside: -12 + d * 18, follow: mid * 3, tilt: -3 + d * 6, ms: 90 };
    case "held":
      return { lift: 12 + d * 4, aside: 9 + o, follow: mid * 0.8, tilt: 2.4, ms: 160 };
    case "arc":
      return { lift: 6 + Math.sin(d * Math.PI) * 14 + o, aside: 2 + Math.sin(d * Math.PI) * 10, follow: mid * -3, tilt: mid * 10, ms: 100 };
    case "drop":
      return { lift: 15 - d * 13 + o, aside: 3 + d * 7, follow: d * 2, tilt: d * 3, ms: 80 };
    default:
      return { lift: 8 + o * 3, aside: 4 + o * 2, follow: mid * 5, tilt: 1.1 + o * 0.8, ms: 80 };
  }
}
