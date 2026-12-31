/**
 * Every public address this published app answers on. Sign-in works from each.
 *
 * The platform registers one OAuth callback with the Grok broker and names it
 * in `BETTER_AUTH_URL`. That address signs in directly; the others borrow it
 * through `origin-handoff.server.ts`. Exact origins only, never wildcards.
 */
export const APP_ORIGINS: readonly string[] = [
  "https://velomere.is",
  "https://www.velomere.is",
  "https://velomere.grok.me",
];

/** The platform's registered origin, when it is one of ours. */
export function homeOrigin(baseURL: string | null | undefined): string | null {
  if (!baseURL) return null;
  try {
    const { origin } = new URL(baseURL);
    return APP_ORIGINS.includes(origin) ? origin : null;
  } catch {
    return null;
  }
}

/** Extra origins Better Auth trusts beside the platform's registered one. */
export function siblingOrigins(baseURL: string | null | undefined): string[] {
  const home = homeOrigin(baseURL);
  return home ? APP_ORIGINS.filter((origin) => origin !== home) : [];
}
