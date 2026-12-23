export const categories = ["readings", "dreams", "rituals", "conversations", "personal"] as const;
export type JournalCategory = (typeof categories)[number];
export type ScopeValue = "included" | "excluded" | "legacy-unknown";
export type JournalScope = Record<JournalCategory, ScopeValue>;

export type JournalRecord = { id: string; [key: string]: unknown };

export type Conflict = { id: string; local: JournalRecord; incoming: JournalRecord };

export type CategoryPlan = {
  mode: "preserve" | "merge" | "replace";
  records: JournalRecord[];
  added: string[];
  changed: string[];
  removed: string[];
  conflicts: Conflict[];
};

export type RestorePlans = Record<JournalCategory, CategoryPlan>;

const has = (record: object, key: string) => Object.prototype.hasOwnProperty.call(record, key);

export function contentRevision(value: unknown) {
  const body = canonical(value);
  let hash = 5381;
  for (let index = 0; index < body.length; index += 1) hash = Math.imul(hash, 33) + body.charCodeAt(index);
  return (hash >>> 0).toString(16);
}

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

function indexed(records: unknown) {
  if (!Array.isArray(records)) throw new Error("Invalid journal records");
  const map = new Map<string, JournalRecord>();
  for (const record of records) {
    if (!record || typeof record !== "object" || typeof (record as JournalRecord).id !== "string" || !(record as JournalRecord).id.trim() || map.has((record as JournalRecord).id)) {
      throw new Error("Missing or duplicate record ID");
    }
    map.set((record as JournalRecord).id, record as JournalRecord);
  }
  return map;
}

const LEGACY_SCOPE = ["readings", "dreams", "rituals", "conversations"] as const;

export function scopeOf(manifest: { version?: number; journalScope?: Partial<Record<JournalCategory, string>> | null } | null | undefined, library: object): JournalScope {
  const scope = manifest?.journalScope;
  if (scope == null) {
    return Object.fromEntries(categories.map((key) => [key, has(library, key) ? "legacy-unknown" : "excluded"])) as JournalScope;
  }
  const version = manifest?.version;
  if (version !== 2 && version !== 3) throw new Error("Unsupported scope version");
  const required = version === 3 ? categories : LEGACY_SCOPE;
  for (const key of required) {
    if (scope[key] !== "included" && scope[key] !== "excluded") throw new Error("Invalid journal scope");
    if ((scope[key] === "included") !== has(library, key)) throw new Error("Scope/payload mismatch");
    if (scope[key] === "included") indexed((library as Record<string, unknown>)[key]);
  }
  let personal: ScopeValue = "excluded";
  if (version === 3) {
    personal = scope.personal as ScopeValue;
  } else if (scope.personal === "included" || scope.personal === "excluded") {
    if ((scope.personal === "included") !== has(library, "personal")) throw new Error("Scope/payload mismatch");
    if (scope.personal === "included") indexed((library as Record<string, unknown>).personal);
    personal = scope.personal;
  } else if (has(library, "personal")) {
    throw new Error("Scope/payload mismatch");
  }
  return {
    readings: scope.readings as ScopeValue,
    dreams: scope.dreams as ScopeValue,
    rituals: scope.rituals as ScopeValue,
    conversations: scope.conversations as ScopeValue,
    personal,
  };
}

export function planRestore({
  current,
  incoming,
  manifest,
  selected = [...categories],
  replace = [],
}: {
  current: Partial<Record<JournalCategory, JournalRecord[]>>;
  incoming: object;
  manifest: { version?: number; journalScope?: Partial<Record<JournalCategory, string>> | null } | null | undefined;
  selected?: readonly string[];
  replace?: readonly string[];
}): RestorePlans {
  const scope = scopeOf(manifest, incoming);
  for (const key of [...selected, ...replace]) if (!categories.includes(key as JournalCategory)) throw new Error("Unknown journal category");
  for (const key of replace) {
    if (!selected.includes(key) || scope[key as JournalCategory] !== "included") throw new Error("Replacement requires explicit included scope");
  }
  const plans = {} as RestorePlans;
  for (const key of categories) {
    const local = current[key] ?? [];
    const localMap = indexed(local);
    if (!selected.includes(key) || scope[key] === "excluded") {
      plans[key] = { mode: "preserve", records: local, added: [], changed: [], removed: [], conflicts: [] };
      continue;
    }
    const remote = ((incoming as Record<string, unknown>)[key] ?? []) as unknown;
    const remoteMap = indexed(remote);
    const result = new Map(localMap);
    const added: string[] = [];
    const changed: string[] = [];
    const removed: string[] = [];
    const conflicts: Conflict[] = [];
    if (replace.includes(key)) {
      for (const [id, record] of remoteMap) {
        if (!localMap.has(id)) added.push(id);
        else if (canonical(record) !== canonical(localMap.get(id))) changed.push(id);
      }
      for (const id of localMap.keys()) if (!remoteMap.has(id)) removed.push(id);
      plans[key] = { mode: "replace", records: [...remoteMap.values()], added, changed, removed, conflicts };
      continue;
    }
    for (const [id, record] of remoteMap) {
      if (!localMap.has(id)) {
        result.set(id, record);
        added.push(id);
        continue;
      }
      const existing = localMap.get(id)!;
      if (canonical(existing) === canonical(record)) continue;
      conflicts.push({ id, local: existing, incoming: record });
    }
    plans[key] = { mode: "merge", records: [...result.values()], added, changed, removed, conflicts };
  }
  return plans;
}

export type PreviewBinding = {
  accountId: string;
  fileDigest: string;
  revision: string | number;
  selectionDigest: string;
};

export function assertPreviewFresh(expected: PreviewBinding, live: PreviewBinding) {
  for (const key of ["accountId", "fileDigest", "revision", "selectionDigest"] as const) {
    if (expected[key] == null || expected[key] !== live[key]) throw new Error("Restore preview expired; review again");
  }
}

export type ConflictChoice = "local" | "incoming" | "both";

export function resolveMerge(plan: CategoryPlan, choices: Record<string, ConflictChoice> = {}) {
  if (plan.mode !== "merge") return plan.records;
  let records = [...plan.records];
  for (const conflict of plan.conflicts) {
    const choice = choices[conflict.id];
    if (!choice) throw new Error("Resolve each conflict before restoring.");
    if (choice === "local") continue;
    if (choice === "incoming") {
      records = records.map((record) => (record.id === conflict.id ? conflict.incoming : record));
      continue;
    }
    const copy = { ...conflict.incoming, id: `${conflict.id}~restored` };
    if (records.some((record) => record.id === copy.id)) throw new Error("Could not keep both versions.");
    records.push(copy);
  }
  return records;
}
