import { SETUP_VERSION, type AiChoice, type BackupChoice, type ConsentRecord } from "@/lib/ai/consent";

export type Held = {
  userId: string | null;
  status: "waiting" | "unavailable" | "unchosen" | "chosen";
  record: ConsentRecord | null;
  persist: "saved" | "pending";
  error: string;
  deferred: boolean;
};

export const EMPTY_CONSENT: Held = { userId: null, status: "waiting", record: null, persist: "saved", error: "", deferred: false };

let held: Held = EMPTY_CONSENT;
let generation = 0;
let choiceSerial = 0;
const listeners = new Set<() => void>();
const halted = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function subscribeAi(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function aiSnapshot() {
  return held;
}

export function aiGeneration() {
  return generation;
}

export function choiceSerialNow() {
  return choiceSerial;
}

export function onBoundaryHalt(listener: () => void) {
  halted.add(listener);
  return () => {
    halted.delete(listener);
  };
}

export function haltBoundary() {
  generation += 1;
  for (const listener of halted) listener();
}

export function consentStamp() {
  return { userId: held.userId, generation, serial: choiceSerial };
}

export function beginConsentSession(userId: string | null) {
  haltBoundary();
  held = { ...EMPTY_CONSENT, userId };
  emit();
}

export function captureAiOp() {
  return { userId: held.userId, generation };
}

export function dispatchAllowed(revoked = false) {
  return held.status === "chosen" && held.record?.state === "enabled" && held.persist === "saved" && !revoked;
}

export function aiOpCurrent(op: { userId: string | null; generation: number }, revoked = false) {
  return dispatchAllowed(revoked) && held.userId === op.userId && generation === op.generation;
}

export function assertConsentActor(expectedAccount: string | null | undefined) {
  if (!held.userId || (expectedAccount && expectedAccount !== held.userId)) {
    throw new Error("This was cancelled because the account changed.");
  }
  return held.userId;
}

export function applyRemoteConsent(record: ConsentRecord | null, stamp: { userId: string | null; generation: number; serial: number }) {
  if (!record) return "ignored" as const;
  if (held.userId !== stamp.userId || generation !== stamp.generation || choiceSerial !== stamp.serial) return "dropped" as const;
  if (held.persist === "pending" && held.record?.state === "disabled") return "kept-disable" as const;
  if (held.record && record.revision < held.record.revision) return "stale-revision" as const;
  const turningOff = record.state === "disabled" && held.record?.state !== "disabled";
  if (turningOff) haltBoundary();
  held = { ...held, userId: stamp.userId, status: "chosen", record, persist: "saved", error: "", deferred: false };
  emit();
  return turningOff ? ("halted" as const) : ("applied" as const);
}

export function stageDisable(input: { state: AiChoice; expectedRevision: number; setupComplete?: boolean; backupChoice?: BackupChoice }) {
  const userId = held.userId;
  if (!userId || input.state !== "disabled") return;
  const backupChoice = input.backupChoice ?? held.record?.backupChoice ?? "pending";
  held = {
    ...held,
    status: "chosen",
    persist: "pending",
    error: "",
    record: {
      userId,
      state: "disabled",
      revision: held.record?.revision ?? input.expectedRevision,
      setupVersion: SETUP_VERSION,
      setupComplete: input.setupComplete === true && backupChoice !== "pending",
      backupChoice,
      updatedAt: new Date().toISOString(),
    },
  };
  haltBoundary();
  emit();
}

export function nextChoiceSerial() {
  choiceSerial += 1;
  return choiceSerial;
}

export function replaceHeld(next: Held) {
  held = next;
  emit();
}

export function retryStill(stamp: { userId: string | null; generation: number; serial: number }) {
  return held.userId === stamp.userId && generation === stamp.generation && choiceSerial === stamp.serial && held.record?.state === "disabled";
}
