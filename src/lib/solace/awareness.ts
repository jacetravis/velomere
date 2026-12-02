import type { SolaceSitting } from "@/lib/solace/store";

/** Reserved for a later phase. This phase does not read the table, the page, or unrevealed cards. */
export type AmbientAwareness = {
  table: null;
};

export function ambientAwareness(): AmbientAwareness {
  return { table: null };
}

/** Only a sitting the reader chose to share. Imported text stays data for the existing request path. */
export function explicitShareOnly(shared: SolaceSitting | null) {
  return shared;
}
