"use client";

import { useEffect, useState } from "react";
import { loadStudy } from "@/lib/study/server";
import { formatElapsed, readActivity } from "@/lib/study/activity";

export function StudyActivity({ deckId }: { deckId: number | null }) {
  const [line, setLine] = useState("");
  const [permission, setPermission] = useState("");
  useEffect(() => {
    if (deckId == null) return;
    let cancel = false;
    const read = () => {
      void loadStudy({ data: { deckId } }).then((loaded) => {
        if (cancel || !loaded?.job) return;
        const activity = readActivity(loaded.job.summary ?? "{}", loaded.job.status);
        const waiting = activity.status === "queued" || activity.status === "running" || activity.status === "interrupted" || activity.status === "paused";
        if (!waiting && activity.status !== "done") return;
        setLine(
          `${activity.status}. ${activity.examined} examined, ${activity.filled} filled, ${activity.unresolved} unresolved, ${activity.failed} failed. Active ${formatElapsed(activity.activeMs)}.`,
        );
      }).catch(() => undefined);
    };
    read();
    const timer = window.setInterval(read, 4000);
    return () => {
      cancel = true;
      window.clearInterval(timer);
    };
  }, [deckId]);
  if (!line) return null;
  return (
    <section className="order-4 mt-2 w-full shrink-0 rounded-xl border border-border px-3 py-2" aria-live="polite">
      <p className="text-sm">{line}</p>
      <p className="mt-1 text-xs text-subtle">
        Study continues while this page is open. Leaving pauses it until you return. A closed phone cannot keep working from here.
      </p>
      <button
        type="button"
        className="mt-1 text-xs underline"
        onClick={() => {
          if (typeof Notification === "undefined") {
            setPermission("This browser cannot show notifications. The status above is the record.");
            return;
          }
          void Notification.requestPermission().then((result) => {
            setPermission(result === "granted" ? "Notifications are on for finished studies." : "Study does not need notification permission.");
          });
        }}
      >
        Notify me when a study finishes
      </button>
      {permission ? <p className="mt-1 text-xs text-subtle">{permission}</p> : null}
    </section>
  );
}

export function notifyStudyReady(jobId: string, status: string) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  const key = `solace-study-note:${jobId}:${status}`;
  try {
    if (window.sessionStorage.getItem(key)) return;
    window.sessionStorage.setItem(key, "1");
    const title = status === "done"
      ? "Your collection study is ready to review."
      : "Your collection study needs attention.";
    new Notification(title);
  } catch {
    /* A missed notification does not change the study. */
  }
}
