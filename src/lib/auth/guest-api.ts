import { createServerFn } from "@tanstack/react-start";
import { normalizeDeviceKey } from "@/lib/auth/guest";

/**
 * Open or resume the device guest. The caller is signed out, so this does not
 * use the signed-in session gate — the handler still rejects cross-site requests
 * and never falls through to the shared dev user.
 */
export const enterGuest = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const raw = (input ?? {}) as { deviceKey?: unknown };
    const deviceKey = typeof raw.deviceKey === "string" ? normalizeDeviceKey(raw.deviceKey) : null;
    if (!deviceKey) throw new Error("This device could not start a guest session.");
    return { deviceKey };
  })
  .handler(async ({ data }) => {
    const { assertSameSiteRequest } = await import("./isolation.server");
    assertSameSiteRequest();
    const { mintGuestSession } = await import("./guest-session.server");
    return mintGuestSession(data.deviceKey);
  });
