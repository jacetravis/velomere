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
const listeners = new Set<() => void>();
const stopped = new Set<() => void>();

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

export async function commitAiChoice(input: { state: AiChoice; expectedRevision: number; setupComplete?: boolean; backupChoice?: BackupChoice }) {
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
  try {
    const record = await setAiConsent({ data: input });
    if (held.userId !== userId) return record;
    if (typeof sessionStorage !== "undefined") sessionStorage.removeItem(revokeKey(userId));
    held = { ...held, status: "chosen", record, persist: "saved", error: "", deferred: false };
    emit();
    return record;
  } catch (error) {
    if (held.userId === userId && input.state === "enabled") {
      held = { ...held, persist: "saved", error: error instanceof Error ? error.message : "The choice was not saved. AI stays off." };
      emit();
    } else if (held.userId === userId) {
      held = { ...held, persist: "pending", error: "AI is off on this device. The account copy has not updated yet." };
      emit();
    }
    throw error;
  }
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
    void getAiConsent()
      .then((record) => {
        if (cancel || held.userId !== userId) return;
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
        if (cancel || held.userId !== userId) return;
        held = { userId, status: "unavailable", record: null, persist: "saved", error: "Preferences could not be loaded. This is not a new account.", deferred: false };
        emit();
      });
    return () => {
      cancel = true;
    };
  }, [userId, isPending, ready, phase]);

  return null;
}
