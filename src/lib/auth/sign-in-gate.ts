export type SignInGateState = "pending" | "signed_in" | "signed_out";

export type SignInGateInput = {
  isPending: boolean;
  hasUser: boolean;
};

/** What the shell shows. A pressed sign-in button stays on the sign-in screen. */
export type SignInSurface = "hold" | "app" | "sign-in";

export function resolveSignInGateState(
  input: SignInGateInput,
): SignInGateState {
  if (input.isPending) return "pending";
  return input.hasUser ? "signed_in" : "signed_out";
}

export function signInSurface(input: SignInGateInput & { departing: boolean }): SignInSurface {
  const state = resolveSignInGateState(input);
  if (state === "signed_in") return "app";
  if (input.departing) return "sign-in";
  if (state === "pending") return "hold";
  return "sign-in";
}
