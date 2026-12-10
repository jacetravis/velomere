export const TUTORIAL_STORAGE_KEY = "solace-tutorials-v1";

export type WelcomeState = "pending" | "completed" | "dismissed";

export type TutorialProgress = {
  welcome: WelcomeState;
  suggestions: boolean;
  /** Tutorial id → version the person finished. */
  completed: Record<string, number>;
  /** Page hints the person has already dismissed. */
  hints: Record<string, true>;
};

export type TutorialStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem?: (key: string) => void;
};

export function emptyProgress(): TutorialProgress {
  return { welcome: "pending", suggestions: true, completed: {}, hints: {} };
}

export function parseProgress(raw: string | null): TutorialProgress {
  if (!raw) return emptyProgress();
  try {
    const value = JSON.parse(raw) as Partial<TutorialProgress>;
    const welcome = value.welcome === "completed" || value.welcome === "dismissed" ? value.welcome : "pending";
    const completed: Record<string, number> = {};
    if (value.completed && typeof value.completed === "object") {
      for (const [id, version] of Object.entries(value.completed)) {
        if (typeof version === "number" && Number.isFinite(version)) completed[id] = version;
      }
    }
    const hints: Record<string, true> = {};
    if (value.hints && typeof value.hints === "object") {
      for (const id of Object.keys(value.hints)) hints[id] = true;
    }
    return {
      welcome,
      suggestions: value.suggestions !== false,
      completed,
      hints,
    };
  } catch {
    return emptyProgress();
  }
}

export function loadProgress(storage: TutorialStorage): TutorialProgress {
  return parseProgress(storage.getItem(TUTORIAL_STORAGE_KEY));
}

export function saveProgress(storage: TutorialStorage, progress: TutorialProgress) {
  storage.setItem(TUTORIAL_STORAGE_KEY, JSON.stringify(progress));
}

export function completeWelcome(progress: TutorialProgress): TutorialProgress {
  return { ...progress, welcome: "completed" };
}

export function dismissWelcome(progress: TutorialProgress): TutorialProgress {
  return { ...progress, welcome: "dismissed" };
}

export function completeTutorial(progress: TutorialProgress, id: string, version: number): TutorialProgress {
  return { ...progress, completed: { ...progress.completed, [id]: version } };
}

export function dismissHint(progress: TutorialProgress, id: string): TutorialProgress {
  return { ...progress, hints: { ...progress.hints, [id]: true } };
}

export function setSuggestions(progress: TutorialProgress, suggestions: boolean): TutorialProgress {
  return { ...progress, suggestions };
}

/** Clears tutorial progress only. The caller must not touch any other key. */
export function resetProgress(): TutorialProgress {
  return emptyProgress();
}

export function isTutorialCurrent(progress: TutorialProgress, id: string, version: number) {
  return (progress.completed[id] ?? 0) >= version;
}

const listeners = new Set<() => void>();
let snapshot: TutorialProgress = emptyProgress();
let request = { id: null as string | null, nonce: 0 };
let booted = false;
let blockAutoWelcome = false;

export function setAutoWelcomeBlocked(on: boolean) {
  if (blockAutoWelcome === on) return;
  blockAutoWelcome = on;
  listeners.forEach((listener) => listener());
}

export function autoWelcomeBlocked() {
  return blockAutoWelcome;
}

export function shouldAutoOpenWelcome(input: { blocked: boolean; readiness: string; welcome: string }) {
  if (input.blocked) return false;
  if (input.readiness !== "complete" && input.readiness !== "postponed") return false;
  return input.welcome === "pending";
}

function browserStorage(): TutorialStorage | null {
  if (typeof window === "undefined") return null;
  return window.localStorage;
}

function boot() {
  if (booted) return;
  booted = true;
  const storage = browserStorage();
  if (storage) snapshot = loadProgress(storage);
}

function commit(next: TutorialProgress) {
  snapshot = next;
  const storage = browserStorage();
  if (storage) saveProgress(storage, next);
  listeners.forEach((listener) => listener());
}

export function subscribeTutorials(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function tutorialProgress(): TutorialProgress {
  boot();
  return snapshot;
}

export function tutorialRequest() {
  return request;
}

export function requestTutorial(id: string) {
  request = { id, nonce: request.nonce + 1 };
  listeners.forEach((listener) => listener());
}

export function reloadTutorialProgress(): void {
  const storage = browserStorage();
  if (storage) snapshot = loadProgress(storage);
  request = { id: null, nonce: request.nonce + 1 };
  listeners.forEach((listener) => listener());
}

export function updateTutorialProgress(change: (progress: TutorialProgress) => TutorialProgress) {
  boot();
  commit(change(snapshot));
}
