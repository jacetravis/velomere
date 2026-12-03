export type FocusMode = "table" | "chat";

/** Hit testing is a mode, not a side effect of opacity. */
export function hitPolicy(mode: FocusMode, modal = false) {
  if (modal) return { transcript: false, background: false, composer: false, anchor: false, handle: false };
  return {
    transcript: mode === "chat",
    background: false,
    composer: true,
    anchor: true,
    handle: true,
  };
}
