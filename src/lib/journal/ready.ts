let readyUserId: string | null = null;
const listeners = new Set<() => void>();

export function setLibraryReady(userId: string | null) {
  if (readyUserId === userId) return;
  readyUserId = userId;
  for (const listener of listeners) listener();
}

export function libraryReadyFor(accountId: string | null) {
  return Boolean(accountId) && readyUserId === accountId;
}

export function subscribeLibraryReady(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function libraryReadyAccount() {
  return readyUserId;
}
