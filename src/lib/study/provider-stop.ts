export type ProviderStop = "credits" | "rate-limit" | "restricted";

/** A provider response that will not succeed if the same account tries again immediately. */
export function providerStop(status: number, body = ""): ProviderStop | null {
  if ((status >= 200 && status < 300) || status === 502 || status === 503) return null;
  const text = body.toLowerCase();
  if (
    status === 402 ||
    text.includes("spending-limit") ||
    text.includes("out of credits") ||
    text.includes("payment required") ||
    text.includes("insufficient credits")
  ) {
    return "credits";
  }
  if (status === 429 || text.includes("rate limit") || text.includes("too many requests")) return "rate-limit";
  if (
    status === 401 ||
    status === 403 ||
    text.includes("account-level") ||
    text.includes("permission denied") ||
    text.includes("not allowed to")
  ) {
    return "restricted";
  }
  return null;
}

export function providerStopMessage(stop: ProviderStop): string {
  if (stop === "credits") return "Study is paused. The provider account cannot fund more analysis. Finished cards are kept. You can continue the rest later.";
  if (stop === "rate-limit") return "Study is paused. The provider is rate limited. Finished cards are kept. You can continue the rest later.";
  return "Study is paused. The provider account cannot continue. Finished cards are kept. You can continue the rest later.";
}