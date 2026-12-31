"use client";

import { useSyncExternalStore } from "react";

let departing = false;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** True after a sign-in button was pressed, until that attempt fails or a session arrives. */
export function signInDeparting(): boolean {
  return departing;
}

export function subscribeSignInDeparting(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function beginSignInFlight(): void {
  if (departing) return;
  departing = true;
  emit();
}

export function endSignInFlight(): void {
  if (!departing) return;
  departing = false;
  emit();
}

export function useSignInDeparting(): boolean {
  return useSyncExternalStore(subscribeSignInDeparting, signInDeparting, () => false);
}
