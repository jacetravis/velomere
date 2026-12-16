/** Revision gate for the account library push. No journal text is stored here. */
export function createSyncGate() {
  let epoch = 0;
  let pushed = -1;
  return {
    noteEdit() {
      epoch += 1;
    },
    capture() {
      return epoch;
    },
    notePushed(at: number) {
      if (epoch === at) pushed = at;
    },
    current() {
      return pushed === epoch;
    },
    reset() {
      epoch += 1;
      pushed = -1;
    },
  };
}

export type SyncGate = ReturnType<typeof createSyncGate>;
