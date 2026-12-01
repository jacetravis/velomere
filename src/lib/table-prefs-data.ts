import { isCutStyle, type CutStyleId } from "./cut-style.ts";
import { isShuffleAnimation, DEFAULT_SHUFFLE_ANIMATION, type ShuffleAnimationId } from "./shuffle-animation.ts";

export type TableHand = "left" | "right";

export type TablePrefs = {
  spreadId: string;
  deckScale: number;
  hand: TableHand;
  includeReversals: boolean;
  shuffleStyle: ShuffleAnimationId;
  cutStyle: CutStyleId;
};

export function defaultTablePrefs(deckScale = 100): TablePrefs {
  return {
    spreadId: "std-one-card",
    deckScale: clampScale(deckScale),
    hand: "right",
    includeReversals: true,
    shuffleStyle: DEFAULT_SHUFFLE_ANIMATION,
    cutStyle: "turn",
  };
}

function clampScale(value: unknown) {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return 100;
  return Math.min(160, Math.max(60, Math.round(parsed)));
}

export function cleanTablePrefs(value: unknown): TablePrefs | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const spreadId = typeof raw.spreadId === "string" ? raw.spreadId.trim().slice(0, 80) : "";
  const hand = raw.hand === "left" || raw.hand === "right" ? raw.hand : null;
  const shuffleStyle = typeof raw.shuffleStyle === "string" && isShuffleAnimation(raw.shuffleStyle) ? raw.shuffleStyle : null;
  const cut = typeof raw.cutStyle === "string" && isCutStyle(raw.cutStyle) ? raw.cutStyle : null;
  if (!spreadId || !hand || !shuffleStyle || !cut) return null;
  return {
    spreadId,
    deckScale: clampScale(raw.deckScale),
    hand,
    includeReversals: raw.includeReversals === true,
    shuffleStyle,
    cutStyle: cut,
  };
}
