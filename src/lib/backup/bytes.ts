export function bytesEqual(left: Uint8Array, right: Uint8Array) {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

export function describeWrite(input: { name: string; verified: boolean; at: string; verb: "Saved" | "Uploaded" }) {
  if (input.verified) {
    return {
      lastVerifiedAt: input.at,
      status: `${input.verb} ${input.name}`,
    };
  }
  return {
    lastVerifiedAt: null,
    status: `${input.verb} ${input.name}. The transfer finished, but it was not independently verified.`,
  };
}
