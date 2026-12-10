import type { SpreadDefinition } from "@/lib/spreads/engine";

export const SPREAD_STORAGE_KEY = "solace-spreads";

function revisionOf(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/** Next custom spread. The stored revision wins over a stale draft revision. */
export function nextCustomSpread(state: { custom: SpreadDefinition[]; customOrder: string[] }, spread: SpreadDefinition) {
  const stored = state.custom.find((item) => item.id === spread.id);
  const base = Math.max(revisionOf(spread.revision), stored ? revisionOf(stored.revision) : 0);
  const next = { ...spread, revision: Math.max(1, base) + (stored ? 1 : 0) };
  const custom = stored
    ? state.custom.map((item) => (item.id === spread.id ? { ...next, categoryId: "my-spreads" as const } : item))
    : [...state.custom, { ...next, categoryId: "my-spreads" as const, factoryTemplateId: undefined }];
  const customOrder = state.customOrder.includes(next.id) ? state.customOrder : [...state.customOrder, next.id];
  const saved = custom.find((item) => item.id === spread.id) ?? next;
  return { custom, customOrder, spread: saved };
}

function readbackError() {
  const error = new Error("The spread could not be read back from this device.");
  error.name = "NotReadableError";
  return error;
}

/** Confirms the stored custom spread. This does not write. */
export function confirmSavedSpread(raw: string | null, expected: SpreadDefinition): { ok: true } | { ok: false; error: unknown } {
  try {
    if (typeof raw !== "string" || raw.length === 0) return { ok: false, error: readbackError() };
    const parsed = JSON.parse(raw) as { state?: { custom?: unknown } };
    const custom = parsed?.state?.custom;
    if (!Array.isArray(custom)) return { ok: false, error: readbackError() };
    const found = custom.find((item) => !!item && typeof item === "object" && (item as { id?: unknown }).id === expected.id) as Partial<SpreadDefinition> | undefined;
    if (!found || found.name !== expected.name || found.revision !== expected.revision || found.description !== expected.description || found.openingQuestion !== expected.openingQuestion) {
      return { ok: false, error: readbackError() };
    }
    if (!Array.isArray(found.positions) || found.positions.length !== expected.positions.length) return { ok: false, error: readbackError() };
    for (let index = 0; index < expected.positions.length; index += 1) {
      const actual = found.positions[index];
      const wanted = expected.positions[index];
      const notes = ["0", "90", "180", "270"] as const;
      const sameNotes = notes.every((turn) => (actual?.angleNotes?.[turn] ?? "") === (wanted?.angleNotes?.[turn] ?? ""));
      if (!actual || actual.id !== wanted.id || actual.name !== wanted.name || actual.x !== wanted.x || actual.y !== wanted.y || actual.rotationDeg !== wanted.rotationDeg || actual.question !== wanted.question || actual.meaningApplication !== wanted.meaningApplication || !sameNotes) {
        return { ok: false, error: readbackError() };
      }
    }
    const wantedStack = expected.waitingStack;
    const actualStack = found.waitingStack;
    if (wantedStack || actualStack) {
      if (!wantedStack || !actualStack || wantedStack.x !== actualStack.x || wantedStack.y !== actualStack.y) {
        return { ok: false, error: readbackError() };
      }
    }
    if (expected.groups?.length && JSON.stringify(found.groups ?? null) !== JSON.stringify(expected.groups)) {
      return { ok: false, error: readbackError() };
    }
    if (expected.source && JSON.stringify(found.source ?? null) !== JSON.stringify(expected.source)) {
      return { ok: false, error: readbackError() };
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  }
}

/** Reads this device's spread list. A denied storage getter is a failed read, not a throw. */
export function readDeviceSpreadRaw(key = SPREAD_STORAGE_KEY): { ok: true; raw: string | null } | { ok: false; error: unknown } {
  try {
    const storage = globalThis.localStorage;
    if (!storage || typeof storage.getItem !== "function") throw new Error("Browser storage is not available.");
    return { ok: true, raw: storage.getItem(key) };
  } catch (error) {
    return { ok: false, error };
  }
}
