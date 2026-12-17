const KEY = "solace-neutral-light";

let on = false;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

/** A tab-local view. It is not a room, a deck, or a saved setting. */
export function neutralLight() {
  return on;
}

export function subscribeNeutralLight(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function applyNeutralLight(next: boolean) {
  if (typeof document === "undefined") return;
  if (next) document.documentElement.dataset.neutralLight = "on";
  else delete document.documentElement.dataset.neutralLight;
}

export function setNeutralLight(next: boolean) {
  on = next;
  if (typeof window !== "undefined") {
    try {
      if (next) window.sessionStorage.setItem(KEY, "on");
      else window.sessionStorage.removeItem(KEY);
    } catch {
      /* Private mode can refuse storage. The view still changes for this page. */
    }
  }
  applyNeutralLight(next);
  emit();
}

export function restoreNeutralLight() {
  let next = false;
  if (typeof window !== "undefined") {
    try {
      next = window.sessionStorage.getItem(KEY) === "on";
    } catch {
      next = false;
    }
  }
  setNeutralLight(next);
}
