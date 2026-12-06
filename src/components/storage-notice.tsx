"use client";

import { useEffect, useState } from "react";
import {
  dismissStorageNotice,
  lastWriteError,
  selectNotices,
  storageNoticeDismissed,
  subscribeWriteErrors,
  type StorageAudience,
  type StorageEstimateInput,
} from "@/lib/storage-notice";

/** One estimate when this section is open. No polling, no download, no delete. */
export function StorageNotice({ audience }: { audience: StorageAudience }) {
  const [dismissed, setDismissed] = useState<string[]>(() => [...storageNoticeDismissed()]);
  const [estimate, setEstimate] = useState<StorageEstimateInput>(undefined);
  const [writeError, setWriteError] = useState<unknown>(lastWriteError()?.error ?? null);

  useEffect(() => {
    const stop = subscribeWriteErrors((event) => setWriteError(event.error));
    let cancel = false;
    const storage = typeof navigator === "undefined" ? undefined : navigator.storage;
    if (!storage || typeof storage.estimate !== "function") {
      return () => {
        cancel = true;
        stop();
      };
    }
    void storage.estimate().then(
      (value) => {
        if (!cancel) setEstimate(value ?? null);
      },
      () => {
        if (!cancel) setEstimate(null);
      },
    );
    return () => {
      cancel = true;
      stop();
    };
  }, []);

  const notices = selectNotices({ estimate, writeError, audience, dismissed });
  if (!notices.length) return null;
  return (
    <div className="grid gap-2" role="status">
      {notices.map((notice) => (
        <div key={notice.id} className="rounded-md border border-border px-3 py-2 text-sm text-subtle">
          <p className="text-fg">{notice.title}</p>
          <p className="mt-1">{notice.body}</p>
          <p className="mt-1">{notice.step}</p>
          <button
            type="button"
            className="mt-2 min-h-11 text-xs text-fg underline"
            onClick={() => {
              dismissStorageNotice(notice.id);
              setDismissed([...storageNoticeDismissed()]);
            }}
          >
            Dismiss
          </button>
        </div>
      ))}
    </div>
  );
}
