export type RelationClass = "documented" | "interpretive" | "personal";

export type Relation = {
  id: string;
  class: RelationClass;
  from: string;
  to: string;
  accountId?: string;
  tradition?: string;
  sourceStatus: "verified" | "unverified" | "unavailable" | "contested";
  evidence: string;
};

/** No documented edge is published until a real source is checked. The fictional kit fixture is not a source. */
export const DOCUMENTED_CATALOG: Relation[] = [];

export function relationsFor(input: {
  cardKey: string;
  accountId: string | null;
  includePersonal: boolean;
  catalog: Relation[];
}) {
  const visible = input.catalog.filter((relation) => {
    if (relation.from !== input.cardKey && relation.to !== input.cardKey) return false;
    if (relation.class === "documented") return relation.sourceStatus === "verified";
    if (relation.class === "personal") return input.includePersonal && Boolean(input.accountId) && relation.accountId === input.accountId;
    if (relation.sourceStatus === "unavailable") return false;
    return relation.class === "interpretive";
  });
  const rank = { documented: 0, interpretive: 1, personal: 2 };
  return visible
    .sort((a, b) => rank[a.class] - rank[b.class] || a.id.localeCompare(b.id))
    .slice(0, 12);
}
