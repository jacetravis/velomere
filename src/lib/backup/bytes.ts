export type Readback = "verified" | "unverified" | "mismatch";

export function bytesEqual(left: Uint8Array, right: Uint8Array) {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

export function classifyReadback(back: Uint8Array | null | undefined, prepared: Uint8Array): Readback {
  if (!back) return "unverified";
  return bytesEqual(back, prepared) ? "verified" : "mismatch";
}

export function operationCancelled(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  return /cancelled because the account changed/i.test(message);
}

export function describeWrite(input: { name: string; outcome: Readback; at: string; verb: "Saved" | "Uploaded" }) {
  if (input.outcome === "verified") {
    return { lastVerifiedAt: input.at, keepDigest: true, status: `${input.verb} ${input.name}` };
  }
  if (input.outcome === "mismatch") {
    return {
      lastVerifiedAt: null,
      keepDigest: false,
      status: `${input.name} was written, but the copy that was read back does not match. It was not treated as a verified backup.`,
    };
  }
  return {
    lastVerifiedAt: null,
    keepDigest: true,
    status: `${input.verb} ${input.name}. The transfer finished, but it was not independently verified.`,
  };
}
