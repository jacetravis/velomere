import { createHash } from "node:crypto";
import { getRequest } from "@tanstack/react-start/server";
import { ensureDbReady, getSql } from "@/lib/db";
import {
  GUEST_PROVIDER_ID,
  allowNewGuest,
  assertGuestUser,
  guestIdentityFromDeviceKey,
} from "@/lib/auth/guest";
import { auth, authConfigured } from "@/lib/auth/server";

function digestHex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function requestIp(): string {
  try {
    const request = getRequest();
    const forwarded = request?.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    if (forwarded) return forwarded.slice(0, 80);
    return "local";
  } catch {
    return "local";
  }
}

export async function mintGuestSession(deviceKey: string): Promise<{
  token: string;
  userId: string;
  email: string;
  created: boolean;
}> {
  if (!authConfigured) {
    throw new Error("Guest access is not available until sign-in is turned on.");
  }
  const identity = guestIdentityFromDeviceKey(deviceKey, digestHex);
  if (!identity) throw new Error("This device could not start a guest session.");
  await ensureDbReady();
  const sql = await getSql();
  const ctx = await auth.$context;
  const adapter = ctx.internalAdapter;
  const found = await adapter.findUserByEmail(identity.email);
  let user = found?.user ?? null;
  let created = false;
  if (!user) {
    const ipHash = digestHex(requestIp());
    const recent = await sql.query<{ n: number | string }>(
      "select count(*)::int as n from guest_mint where ip_hash = $1 and created_at > now() - interval '1 hour'",
      [ipHash],
    );
    const count = Number(recent[0]?.n ?? 0);
    if (!allowNewGuest(count)) {
      throw new Error("Guest entry is busy on this network. Try again later, or sign in.");
    }
    try {
      user = await adapter.createUser({
        name: "Guest",
        email: identity.email,
        emailVerified: false,
      });
    } catch {
      const again = await adapter.findUserByEmail(identity.email);
      user = again?.user ?? null;
    }
    if (!user) throw new Error("Guest session did not open.");
    assertGuestUser({ id: user.id, email: user.email });
    const linked = await adapter.findAccountByProviderId(identity.deviceHash, GUEST_PROVIDER_ID);
    if (!linked) {
      await adapter.createAccount({
        userId: user.id,
        providerId: GUEST_PROVIDER_ID,
        accountId: identity.deviceHash,
      });
    }
    await sql.query(
      "insert into guest_profile (user_id, device_hash) values ($1, $2) on conflict (user_id) do nothing",
      [user.id, identity.deviceHash],
    );
    await sql.query("insert into guest_mint (ip_hash) values ($1)", [ipHash]);
    created = true;
  } else {
    assertGuestUser({ id: user.id, email: user.email });
    await sql.query(
      "insert into guest_profile (user_id, device_hash) values ($1, $2) on conflict (user_id) do nothing",
      [user.id, identity.deviceHash],
    );
  }
  const session = await adapter.createSession(user.id);
  if (!session?.token) throw new Error("Guest session did not open.");
  return { token: session.token, userId: user.id, email: user.email, created };
}
