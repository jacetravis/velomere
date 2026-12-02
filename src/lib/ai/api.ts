import { createServerFn } from "@tanstack/react-start";
import { loadConsent, saveConsent } from "@/lib/ai/consent-store";
import type { AiChoice, BackupChoice } from "@/lib/ai/consent";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";

export async function requireAiEnabled(userId: string) {
  const sql = await getSql();
  const record = await loadConsent(sql, userId);
  if (!record || record.state !== "enabled") throw new Error("AI is turned off for this account.");
  return record;
}

function choice(value: unknown): AiChoice {
  if (value === "enabled" || value === "disabled") return value;
  throw new Error("Choose whether AI is on or off.");
}

function backup(value: unknown): BackupChoice | undefined {
  if (value == null) return undefined;
  if (value === "pending" || value === "skipped" || value === "device" || value === "drive") return value;
  throw new Error("That backup step is not recognized.");
}

export const getAiConsent = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    return loadConsent(sql, context.userId);
  });

export const setAiConsent = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = (input ?? {}) as { state?: unknown; expectedRevision?: unknown; setupComplete?: unknown; backupChoice?: unknown; expectedAccount?: unknown };
    const expectedRevision = Number(raw.expectedRevision);
    if (!Number.isInteger(expectedRevision) || expectedRevision < 0) throw new Error("That choice is out of date.");
    const expectedAccount = typeof raw.expectedAccount === "string" ? raw.expectedAccount : undefined;
    return {
      state: choice(raw.state),
      expectedRevision,
      setupComplete: raw.setupComplete === true,
      backupChoice: backup(raw.backupChoice),
      expectedAccount,
    };
  })
  .handler(async ({ data, context }) => {
    if (data.expectedAccount && data.expectedAccount !== context.userId) {
      throw new Error("This was cancelled because the account changed.");
    }
    const sql = await getSql();
    const saved = await saveConsent(sql, context.userId, {
      state: data.state,
      expectedRevision: data.expectedRevision,
      setupComplete: data.setupComplete,
      backupChoice: data.backupChoice,
    });
    if (!saved.ok) throw new Error("That choice is out of date. Nothing was changed.");
    return saved.record;
  });
