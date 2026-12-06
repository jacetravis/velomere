/**
 * Non-writing preview of a hypothetical Keep both choice.
 * The journal snapshot merge can already keep an unlinked row after an explicit choice.
 * It does not remap deck, card, label, spread, or origin links.
 * The Reading Table backup does not merge. Confirm still replaces.
 * This module assigns no second id and writes nothing.
 */

export type KeepBothLinks = {
  deckId?: number | null;
  cardId?: number | null;
  labelIds?: readonly string[];
  spreadSessionId?: string | null;
  originId?: string | null;
};

export type KeepBothRecord = {
  id: string;
  name?: string;
  body?: string;
  links?: KeepBothLinks;
};

export type KeepBothKind = "identical" | "local-only" | "incoming-only" | "collision";

export type KeepBothRow = {
  id: string;
  kind: KeepBothKind;
  keepBoth: "not-needed" | "refused";
  localDestination: string;
  incomingDestination: string;
  reason: string;
};

export type KeepBothPreview = {
  writes: false;
  tableBackup: "replace-only";
  journalMerge: "explicit-unlinked-choice-does-not-remap-links";
  ownerId: string;
  blocked: null | "another-owner";
  rows: KeepBothRow[];
};

const LINK_LABELS: { key: keyof KeepBothLinks; label: string }[] = [
  { key: "deckId", label: "deck" },
  { key: "cardId", label: "card" },
  { key: "labelIds", label: "label" },
  { key: "spreadSessionId", label: "spread" },
  { key: "originId", label: "origin" },
];

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function linkedLabels(record: KeepBothRecord | undefined): string[] {
  const links = record?.links;
  if (!links) return [];
  const found: string[] = [];
  for (const item of LINK_LABELS) {
    const value = links[item.key];
    if (item.key === "labelIds") {
      if (Array.isArray(value) && value.length > 0) found.push(item.label);
      continue;
    }
    if (typeof value === "number" || (typeof value === "string" && value.trim())) found.push(item.label);
  }
  return found;
}

function indexSide(records: readonly KeepBothRecord[], side: "local" | "incoming") {
  const map = new Map<string, KeepBothRecord>();
  for (const record of records) {
    if (!record || typeof record.id !== "string" || !record.id.trim()) {
      throw new Error(`A ${side} record has no id. Nothing was planned.`);
    }
    if (map.has(record.id)) throw new Error(`Duplicate ${side} id ${record.id}. Nothing was planned.`);
    map.set(record.id, record);
  }
  return map;
}

function row(id: string, kind: KeepBothKind, keepBoth: KeepBothRow["keepBoth"], localDestination: string, incomingDestination: string, reason: string): KeepBothRow {
  return { id, kind, keepBoth, localDestination, incomingDestination, reason };
}

/**
 * Describe same-owner Keep both conflicts without copying, remapping, or writing.
 * Identity is the record id. A shared name is not an identity.
 */
export function previewKeepBoth(input: {
  ownerId: string;
  incomingOwnerId: string;
  local: readonly KeepBothRecord[];
  incoming: readonly KeepBothRecord[];
}): KeepBothPreview {
  if (!input.ownerId || input.ownerId !== input.incomingOwnerId) {
    return {
      writes: false,
      tableBackup: "replace-only",
      journalMerge: "explicit-unlinked-choice-does-not-remap-links",
      ownerId: input.ownerId,
      blocked: "another-owner",
      rows: [],
    };
  }
  const local = indexSide(input.local, "local");
  const incoming = indexSide(input.incoming, "incoming");
  const ids = [...local.keys()];
  for (const id of incoming.keys()) if (!local.has(id)) ids.push(id);
  const rows = ids.map((id) => {
    const here = local.get(id);
    const there = incoming.get(id);
    if (here && !there) {
      return row(id, "local-only", "not-needed", `stays at ${id}`, "no incoming version", "Only this table has this id. Nothing is written.");
    }
    if (!here && there) {
      return row(
        id,
        "incoming-only",
        "not-needed",
        "no local version",
        "not copied",
        "This id is not a collision. The Reading Table backup would replace the library, and this preview does not add the row.",
      );
    }
    if (here && there && canonical(here) === canonical(there)) {
      return row(
        id,
        "identical",
        "not-needed",
        `stays at ${id}`,
        `same record as ${id}; no second copy`,
        "The id and the material match. A shared name was not required. Nothing is written.",
      );
    }
    const links = [...new Set([...linkedLabels(here), ...linkedLabels(there)])];
    if (links.length) {
      return row(
        id,
        "collision",
        "refused",
        `stays at ${id}; this preview does not overwrite it`,
        "not copied; a link cannot be duplicated safely",
        `Same id, different material. Linked: ${links.join(", ")}. Copying a linked record would keep that link or invent a remap, and neither rollback nor link remapping is verified. The Reading Table backup would replace the local row instead. Journal merge does not remap these links either.`,
      );
    }
    return row(
      id,
      "collision",
      "refused",
      `stays at ${id}; this preview does not overwrite it`,
      "no safe second id is assigned",
      "Same id, different material, and neither version has a deck, card, label, spread, or origin link. Journal merge can keep an unlinked row only after an explicit choice, in a journal snapshot, not in the Reading Table backup. This preview does not perform that copy. The table backup would replace the local row.",
    );
  });
  return {
    writes: false,
    tableBackup: "replace-only",
    journalMerge: "explicit-unlinked-choice-does-not-remap-links",
    ownerId: input.ownerId,
    blocked: null,
    rows,
  };
}
