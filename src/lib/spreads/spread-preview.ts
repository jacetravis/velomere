import type { SpreadDefinition } from "./engine";
import { facingLabel } from "./facing-label";

export type SpreadPreview = {
  id: string;
  name: string;
  cards: 0;
  positions: { id: string; order: number; name: string; facing: ReturnType<typeof facingLabel> }[];
};

/** Definition only. No cards, no table, no active-spread change. */
export function spreadPreview(spread: Pick<SpreadDefinition, "id" | "name" | "positions">): SpreadPreview {
  return {
    id: spread.id,
    name: spread.name,
    cards: 0,
    positions: [...spread.positions]
      .sort((a, b) => a.order - b.order)
      .map((position) => ({
        id: position.id,
        order: position.order,
        name: position.name,
        facing: facingLabel(position.rotationDeg),
      })),
  };
}
