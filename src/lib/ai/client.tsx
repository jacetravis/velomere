"use client";

import { useEffect, useSyncExternalStore } from "react";
import { getAiConsent, setAiConsent } from "@/lib/ai/api";
import { SETUP_VERSION, type AiChoice, type BackupChoice, type ConsentRecord } from "@/lib/ai/consent";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { useLibraryPhase, useLibraryReady } from "@/lib/journal/sync";
import { stopSpeaking } from "@/lib/solace/speech";

type Held = {
  userId: string | null;
  status: "waiting" | "unavailable" | "unchosen" | "chosen";
  record: ConsentRecord | null;
  persist: "saved" | "pending";
  error: string;
  deferred: boolean;
};

const EMPTY: Held = { userId: null, status: "waiting", record: null, persist: "saved", error: "", deferred: false };
let held: Held = EMPTY;
let generation = 0;
let choiceSerial = 0;
const listeners = new Set<() => void>();
const stopped = new Set<() => void>();
const BROADCAST = "solace-ai-broadcast";

function emit() {
  for (const listener of listeners) listener();
}

function revokeKey(userId: string) {
  return `solace-ai-revoke:${userId}`;
}

function deferKey(userId: string) {
  return `solace-setup-defer:${userId}`;
}

function locallyRevoked(userId: string | null) {
  if (!userId || typeof sessionStorage === "undefined") return false;
  return sessionStorage.getItem(revokeKey(userId)) === "1";
}

export function subscribeAi(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function aiSnapshot() {
  return held;
}

export function aiGeneration() {
  return generation;
}

export function onAiStopped(listener: () => void) {
  stopped.add(listener);
  return () => {
    stopped.delete(listener);
  };
}

export function aiDispatchAllowed() {
  return held.status === "chosen" && held.record?.state === "enabled" && held.persist === "saved" && !locallyRevoked(held.userId);
}

export function useAiConsent() {
  return useSyncExternalStore(subscribeAi, aiSnapshot, () => EMPTY);
}

export function useAiRoute(): "wait" | "on" | "off" {
  const snap = useAiConsent();
  if (snap.status === "waiting") return "wait";
  if (snap.status === "chosen" && snap.record?.state === "enabled" && snap.persist === "saved" && !locallyRevoked(snap.userId)) return "on";
  return "off";
}

export function useAiEnabled() {
  return useAiRoute() === "on";
}

export type ReaderReadiness =
  | "auth-pending"
  | "library-loading"
  | "consent-loading"
  | "unavailable"
  | "setup-required"
  | "postponed"
  | "complete";

export function useReaderReadiness(): ReaderReadiness {
  const { user, isPending } = useCurrentUserState();
  const phase = useLibraryPhase();
  const snap = useAiConsent();
  if (isPending || !user) return "auth-pending";
  if (phase === "failed" || snap.status === "unavailable") return "unavailable";
  if (phase === "idle" || phase === "loading" || snap.status === "waiting") return phase === "loading" || phase === "idle" ? "library-loading" : "consent-loading";
  if (snap.deferred) return "postponed";
  if (snap.status === "unchosen" || (snap.record && !snap.record.setupComplete)) return "setup-required";
  return "complete";
}

export function useSetupRequired() {
  const snap = useAiConsent();
  if (snap.deferred || snap.status === "waiting" || snap.status === "unavailable") return false;
  if (snap.status === "unchosen") return true;
  return Boolean(snap.record && !snap.record.setupComplete);
}

export function deferSetup() {
  if (!held.userId || typeof sessionStorage === "undefined") return;
  sessionStorage.setItem(deferKey(held.userId), "1");
  held = { ...held, deferred: true };
  emit();
}

function halt() {
  generation += 1;
  stopSpeaking();
  for (const listener of stopped) listener();
}

export async function commitAiChoice(input: { state: AiChoice; expectedRevision: number; setupComplete?: boolean; backupChoice?: BackupChoice }, attempt = 0) {
  const userId = held.userId;
  if (!userId) throw new Error("Sign in before choosing.");
  if (input.state === "disabled") {
    if (typeof sessionStorage !== "undefined") sessionStorage.setItem(revokeKey(userId), "1");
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
    halt();
    emit();
  }
  const serial = ++choiceSerial;
  const epoch = generation;
  const still = () => held.userId === userId && epoch === generation && serial === choiceSerial;
  try {
    const record = await setAiConsent({ data: input });
    if (!still()) return record;
    if (typeof sessionStorage !== "undefined") sessionStorage.removeItem(revokeKey(userId));
    held = { ...held, status: "chosen", record, persist: "saved", error: "", deferred: false };
    emit();
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(BROADCAST, JSON.stringify({ userId, revision: record.revision, state: record.state, at: Date.now() }));
    }
    return record;
  } catch (error) {
    if (!still()) throw error;
    const message = error instanceof Error ? error.message : "The choice was not saved.";
    if (message.includes("out of date") && attempt < 1) {
      const fresh = await getAiConsent().catch(() => null);
      if (!still()) throw error;
      if (fresh && fresh.revision !== input.expectedRevision && input.state === "disabled" && locallyRevoked(userId) && fresh.state !== "disabled") {
        held = { ...held, record: fresh, persist: "pending", error: "The account preference changed. Saving AI off again." };
        emit();
        return commitAiChoice({ ...input, expectedRevision: fresh.revision }, attempt + 1);
      }
      const base = fresh ?? held.record;
      held = {
        ...held,
        status: fresh ? "chosen" : held.status,
        record: input.state === "disabled" && locallyRevoked(userId) && base ? { ...base, state: "disabled" } : base,
        persist: input.state === "disabled" ? "pending" : "saved",
        error: fresh
          ? `The account preference is ${fresh.state === "enabled" ? "on" : "off"}. This device did not overwrite it.`
          : "That choice is out of date. Nothing was changed.",
      };
      emit();
      throw error;
    }
    if (input.state === "enabled") {
      held = { ...held, persist: "saved", error: "The choice was not saved. AI stays off." };
      emit();
    } else {
      held = { ...held, persist: "pending", error: "AI is off on this device. The account copy has not updated yet." };
      emit();
    }
    throw error;
  }
}

export async function retryConsentSave() {
  if (!held.userId || held.persist !== "pending" || held.record?.state !== "disabled") return;
  const fresh = await getAiConsent().catch(() => null);
  if (held.record?.state !== "disabled") return;
  await commitAiChoice({
    state: "disabled",
    expectedRevision: fresh?.revision ?? held.record.revision,
    backupChoice: held.record.backupChoice,
    setupComplete: held.record.setupComplete,
  });
}

export function AiConsentSync() {
  const { user, isPending } = useCurrentUserState();
  const userId = user?.id ?? null;
  const ready = useLibraryReady(userId);
  const phase = useLibraryPhase();

  useEffect(() => {
    halt();
    held = { ...EMPTY, userId };
    emit();
  }, [userId]);

  useEffect(() => {
    if (isPending || !userId) return;
    if (!ready) {
      held = { ...held, userId, status: phase === "failed" ? "unavailable" : "waiting", record: held.userId === userId ? held.record : null };
      emit();
      return;
    }
    let cancel = false;
    const epoch = generation;
    void getAiConsent()
      .then((record) => {
        if (cancel || held.userId !== userId || epoch !== generation) return;
        const deferred = typeof sessionStorage !== "undefined" && sessionStorage.getItem(deferKey(userId)) === "1";
        const revoke = locallyRevoked(userId);
        if (!record) {
          held = { userId, status: "unchosen", record: null, persist: revoke ? "pending" : "saved", error: "", deferred };
          emit();
          if (revoke) void commitAiChoice({ state: "disabled", expectedRevision: 0 }).catch(() => undefined);
          return;
        }
        if (revoke && record.state !== "disabled") {
          held = { userId, status: "chosen", record: { ...record, state: "disabled" }, persist: "pending", error: "", deferred: false };
          emit();
          void commitAiChoice({
            state: "disabled",
            expectedRevision: record.revision,
            backupChoice: record.backupChoice,
            setupComplete: record.setupComplete,
          }).catch(() => undefined);
          return;
        }
        if (typeof sessionStorage !== "undefined") sessionStorage.removeItem(revokeKey(userId));
        held = { userId, status: "chosen", record, persist: "saved", error: "", deferred: false };
        emit();
      })
      .catch(() => {
        if (cancel || held.userId !== userId || epoch !== generation) return;
        held = { userId, status: "unavailable", record: null, persist: "saved", error: "Preferences could not be loaded. This is not a new account.", deferred: false };
        emit();
      });
    return () => {
      cancel = true;
    };
  }, [userId, isPending, ready, phase]);

  useEffect(() => {
    if (!userId) return;
    const refresh = () => {
      if (document.visibilityState === "hidden") return;
      if (locallyRevoked(userId) && held.persist === "pending") {
        void retryConsentSave().catch(() => undefined);
        return;
      }
      void getAiConsent()
        .then((record) => {
          if (held.userId !== userId || held.persist === "pending") return;
          if (!record) return;
          held = { ...held, status: "chosen", record, persist: "saved", error: "" };
          emit();
        })
        .catch(() => undefined);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key !== BROADCAST || !event.newValue) return;
      try {
        const body = JSON.parse(event.newValue) as { userId?: string };
        if (body.userId !== userId) return;
      } catch {
        return;
      }
      refresh();
    };
    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [userId]);

  return null;
}
