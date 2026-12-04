"use client";

import { useEffect, useLayoutEffect, useSyncExternalStore } from "react";
import { getAiConsent, setAiConsent } from "@/lib/ai/api";
import {
  EMPTY_CONSENT,
  aiGeneration,
  aiOpCurrent as opCurrent,
  aiSnapshot,
  applyRemoteConsent,
  assertConsentActor,
  beginConsentSession,
  captureAiOp,
  choiceSerialNow,
  consentStamp,
  dispatchAllowed,
  nextChoiceSerial,
  onBoundaryHalt,
  replaceHeld,
  retryStill,
  stageDisable,
  subscribeAi,
} from "@/lib/ai/boundary";
import type { AiChoice, BackupChoice, ConsentRecord } from "@/lib/ai/consent";
import { isDeveloperEmail } from "@/lib/auth/developer";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { useLibraryPhase, useLibraryReady } from "@/lib/journal/sync";
import { seedDeveloperAiDefaults } from "@/lib/solace/capabilities";
import { stopSpeaking } from "@/lib/solace/speech";

onBoundaryHalt(() => stopSpeaking());

const BROADCAST = "solace-ai-broadcast";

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

export { subscribeAi, aiSnapshot, aiGeneration, captureAiOp, beginConsentSession, consentStamp, assertConsentActor };

export function onAiStopped(listener: () => void) {
  return onBoundaryHalt(listener);
}

export function aiDispatchAllowed() {
  return dispatchAllowed(locallyRevoked(aiSnapshot().userId));
}

export function aiOpCurrent(op: { userId: string | null; generation: number }) {
  return opCurrent(op, locallyRevoked(aiSnapshot().userId));
}

export function useAiConsent() {
  return useSyncExternalStore(subscribeAi, aiSnapshot, () => EMPTY_CONSENT);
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
  const held = aiSnapshot();
  if (!held.userId || typeof sessionStorage === "undefined") return;
  sessionStorage.setItem(deferKey(held.userId), "1");
  replaceHeld({ ...held, deferred: true });
}

export async function commitAiChoice(input: { state: AiChoice; expectedRevision: number; setupComplete?: boolean; backupChoice?: BackupChoice; expectedAccount?: string }, attempt = 0) {
  const userId = assertConsentActor(input.expectedAccount);
  if (input.state === "disabled") {
    if (typeof sessionStorage !== "undefined") sessionStorage.setItem(revokeKey(userId), "1");
    stageDisable(input);
  }
  const serial = nextChoiceSerial();
  const epoch = aiGeneration();
  const still = () => aiSnapshot().userId === userId && aiGeneration() === epoch && choiceSerialNow() === serial;
  try {
    const record = await setAiConsent({ data: { ...input, expectedAccount: userId } });
    if (!still()) return record;
    if (typeof sessionStorage !== "undefined") sessionStorage.removeItem(revokeKey(userId));
    replaceHeld({ ...aiSnapshot(), status: "chosen", record, persist: "saved", error: "", deferred: false });
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(BROADCAST, JSON.stringify({ userId, revision: record.revision, state: record.state, at: Date.now() }));
    }
    return record;
  } catch (error) {
    if (!still()) throw error;
    const message = error instanceof Error ? error.message : "The choice was not saved.";
    const held = aiSnapshot();
    if (message.includes("out of date") && attempt < 1) {
      const fresh = await getAiConsent().catch(() => null);
      if (!still()) throw error;
      if (fresh && fresh.revision !== input.expectedRevision && input.state === "disabled" && locallyRevoked(userId) && fresh.state !== "disabled") {
        replaceHeld({ ...aiSnapshot(), record: fresh, persist: "pending", error: "The account preference changed. Saving AI off again." });
        return commitAiChoice({ ...input, expectedRevision: fresh.revision }, attempt + 1);
      }
      const base = fresh ?? held.record;
      replaceHeld({
        ...aiSnapshot(),
        status: fresh ? "chosen" : held.status,
        record: input.state === "disabled" && locallyRevoked(userId) && base ? { ...base, state: "disabled" } : base,
        persist: input.state === "disabled" ? "pending" : "saved",
        error: fresh
          ? `The account preference is ${fresh.state === "enabled" ? "on" : "off"}. This device did not overwrite it.`
          : "That choice is out of date. Nothing was changed.",
      });
      throw error;
    }
    if (input.state === "enabled") {
      replaceHeld({ ...aiSnapshot(), persist: "saved", error: "The choice was not saved. AI stays off." });
    } else {
      replaceHeld({ ...aiSnapshot(), persist: "pending", error: "AI is off on this device. The account copy has not updated yet." });
    }
    throw error;
  }
}

export async function retryConsentSave(load: () => Promise<ConsentRecord | null> = () => getAiConsent().catch(() => null)) {
  const stamp = consentStamp();
  const held = aiSnapshot();
  if (!stamp.userId || held.persist !== "pending" || held.record?.state !== "disabled") return "idle" as const;
  const fresh = await load();
  if (!retryStill(stamp)) return "cancelled" as const;
  const current = aiSnapshot().record;
  if (!current) return "cancelled" as const;
  await commitAiChoice({
    state: "disabled",
    expectedRevision: fresh?.revision ?? current.revision,
    backupChoice: current.backupChoice,
    setupComplete: current.setupComplete,
    expectedAccount: stamp.userId,
  });
  return "sent" as const;
}

export function AiConsentSync() {
  const { user, isPending } = useCurrentUserState();
  const userId = user?.id ?? null;
  const email = user?.primaryEmail ?? null;
  const ready = useLibraryReady(userId);
  const phase = useLibraryPhase();

  useLayoutEffect(() => {
    if (!userId) return;
    if (seedDeveloperAiDefaults(userId, email)) window.dispatchEvent(new Event("solace-reading-context"));
  }, [userId, email]);

  useEffect(() => {
    beginConsentSession(userId);
  }, [userId]);

  useEffect(() => {
    if (isPending || !userId) return;
    if (!ready) {
      const held = aiSnapshot();
      replaceHeld({ ...held, userId, status: phase === "failed" ? "unavailable" : "waiting", record: held.userId === userId ? held.record : null });
      return;
    }
    let cancel = false;
    const epoch = aiGeneration();
    const serial = choiceSerialNow();
    void getAiConsent()
      .then((record) => {
        const held = aiSnapshot();
        if (cancel || held.userId !== userId || epoch !== aiGeneration() || serial !== choiceSerialNow()) return;
        const deferred = typeof sessionStorage !== "undefined" && sessionStorage.getItem(deferKey(userId)) === "1";
        const revoke = locallyRevoked(userId);
        if (!record) {
          if (isDeveloperEmail(email) && !revoke) {
            replaceHeld({ userId, status: "waiting", record: null, persist: "saved", error: "", deferred: false });
            void commitAiChoice({
              state: "enabled",
              expectedRevision: 0,
              setupComplete: true,
              backupChoice: "skipped",
              expectedAccount: userId,
            }).catch(() => {
              if (aiSnapshot().userId !== userId) return;
              replaceHeld({ userId, status: "unchosen", record: null, persist: "saved", error: "", deferred });
            });
            return;
          }
          replaceHeld({ userId, status: "unchosen", record: null, persist: revoke ? "pending" : "saved", error: "", deferred });
          if (revoke) void commitAiChoice({ state: "disabled", expectedRevision: 0, expectedAccount: userId }).catch(() => undefined);
          return;
        }
        if (revoke && record.state !== "disabled") {
          replaceHeld({ userId, status: "chosen", record: { ...record, state: "disabled" }, persist: "pending", error: "", deferred: false });
          void commitAiChoice({
            state: "disabled",
            expectedRevision: record.revision,
            backupChoice: record.backupChoice,
            setupComplete: record.setupComplete,
            expectedAccount: userId,
          }).catch(() => undefined);
          return;
        }
        if (typeof sessionStorage !== "undefined") sessionStorage.removeItem(revokeKey(userId));
        if (record.state === "disabled" && held.record?.state === "enabled") applyRemoteConsent(record, { userId, generation: epoch, serial });
        else replaceHeld({ userId, status: "chosen", record, persist: "saved", error: "", deferred: false });
      })
      .catch(() => {
        if (cancel || aiSnapshot().userId !== userId || epoch !== aiGeneration() || serial !== choiceSerialNow()) return;
        replaceHeld({ userId, status: "unavailable", record: null, persist: "saved", error: "Preferences could not be loaded. This is not a new account.", deferred: false });
      });
    return () => {
      cancel = true;
    };
  }, [userId, email, isPending, ready, phase]);

  useEffect(() => {
    if (!userId) return;
    const refresh = () => {
      if (document.visibilityState === "hidden") return;
      const stamp = consentStamp();
      if (stamp.userId && locallyRevoked(stamp.userId) && aiSnapshot().persist === "pending") {
        void retryConsentSave().catch(() => undefined);
        return;
      }
      void getAiConsent()
        .then((record) => {
          applyRemoteConsent(record, stamp);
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
