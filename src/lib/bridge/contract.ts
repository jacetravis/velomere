export const SCRIPTORIUM_ORIGIN = "https://ttos-scriptorium.grok.me";

/** Direct send needs a shared short-lived transfer. Until then, a ZIP remains the path. */
export const DIRECT_TRANSFER_ENABLED = false;

export function directTransferBlocker() {
  return "Sending a collection straight across is not available yet. Export a ZIP there and import it here. Nothing is uploaded in the background.";
}

export function scriptoriumHref() {
  return `${SCRIPTORIUM_ORIGIN}/`;
}

export type TransferClaim = {
  id: string;
  ownerId: string;
  purpose: "reliquary-import";
  expiresAt: number;
  digest: string;
  used: boolean;
};

export function claimTransfer(
  token: TransferClaim,
  input: { ownerId: string; now: number; digest: string; origin: string },
) {
  if (input.origin !== SCRIPTORIUM_ORIGIN) return { ok: false as const, reason: "origin" as const };
  if (token.used) return { ok: false as const, reason: "replay" as const };
  if (input.now >= token.expiresAt) return { ok: false as const, reason: "expired" as const };
  if (token.ownerId !== input.ownerId) return { ok: false as const, reason: "owner" as const };
  if (token.purpose !== "reliquary-import") return { ok: false as const, reason: "purpose" as const };
  if (!token.digest || token.digest !== input.digest) return { ok: false as const, reason: "integrity" as const };
  if (!DIRECT_TRANSFER_ENABLED) return { ok: false as const, reason: "disabled" as const };
  return { ok: true as const };
}
