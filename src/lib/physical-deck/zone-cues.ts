/** Visible shape and name for a physical zone. Counts only. No card identity. */
export type ZoneKind = "draw-pile" | "waiting-stack" | "table";

export type ZoneCue = {
  title: string;
  shape: "stack" | "offset" | "field";
  countLabel: string;
  name: string;
};

export function zoneCue(kind: ZoneKind, count: number): ZoneCue {
  const total = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  const cards = total === 1 ? "1 card" : `${total} cards`;
  if (kind === "draw-pile") {
    return { title: "Draw", shape: "stack", countLabel: String(total), name: `Draw pile, ${cards}. Face down.` };
  }
  if (kind === "waiting-stack") {
    return { title: "Waiting", shape: "offset", countLabel: String(total), name: `Waiting stack, ${cards}. Face down.` };
  }
  const placed = total === 1 ? "1 card placed" : `${total} cards placed`;
  return { title: "Table", shape: "field", countLabel: String(total), name: `Table, ${placed}.` };
}
