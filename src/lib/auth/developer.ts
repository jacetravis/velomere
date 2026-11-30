/** Account that may open the built-in developer sections. */
export const DEVELOPER_EMAIL = "info@jacetravis.com";

export function isDeveloperEmail(email: string | null | undefined) {
  return (email ?? "").trim().toLowerCase() === DEVELOPER_EMAIL;
}
