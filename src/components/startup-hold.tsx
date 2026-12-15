"use client";

import { useEffect, useId, useRef, useState } from "react";
import { STARTUP_WAIT_MS } from "@/lib/startup-recovery";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { Button } from "@/components/ui/button";

const waitStarted = new Map<string, number>();

/** The wait keeps its start across remounts, so a re-render cannot hold the emblem up. */
export function useBoundedWait(active: boolean, resetKey: number, key = "startup") {
  const [due, setDue] = useState(false);
  useEffect(() => {
    const stamp = `${key}:${resetKey}`;
    if (!active) {
      waitStarted.delete(stamp);
      setDue(false);
      return;
    }
    const started = waitStarted.get(stamp) ?? Date.now();
    waitStarted.set(stamp, started);
    const remain = Math.max(0, STARTUP_WAIT_MS - (Date.now() - started));
    setDue(remain === 0);
    const id = window.setTimeout(() => setDue(true), remain);
    return () => window.clearTimeout(id);
  }, [active, resetKey, key]);
  return active && due;
}

export function StartupEmblem() {
  return (
    <div className="grid min-h-dvh place-items-center bg-bg" data-startup-emblem="">
      <div role="status" aria-live="polite" aria-busy="true">
        <img src="/emblem.jpg" alt="" className="size-12 rounded-full opacity-80" />
        <span className="sr-only">Opening the table.</span>
      </div>
    </div>
  );
}

export function StartupRecover({
  title,
  detail,
  onRetry,
}: {
  title: string;
  detail: string;
  onRetry: () => void;
}) {
  const titleId = useId();
  const detailId = useId();
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    button.current?.focus();
  }, []);
  return (
    <div className="grid min-h-dvh place-items-center bg-bg px-6 text-center text-fg" role="status" aria-live="polite">
      <div className="grid max-w-sm gap-3">
        <img src="/emblem.jpg" alt="" className="mx-auto size-12 rounded-full" />
        <h1 id={titleId} className="font-display text-2xl">{title}</h1>
        <p id={detailId} className="text-sm text-subtle">{detail}</p>
        <Button ref={button} type="button" onClick={onRetry} aria-describedby={detailId}>Retry</Button>
      </div>
    </div>
  );
}

/** Spinner, then Retry, when the signed-in session has not finished opening. */
export function OpeningHold() {
  const { startupKind, startupPhase, retryStartup } = useCurrentUserState();
  const [sessionTry, setSessionTry] = useState(0);
  const sessionStalled = useBoundedWait(startupKind === "session", sessionTry, "session");
  const claimed = useRef("");
  if (!sessionStalled) return <StartupEmblem />;
  return (
    <StartupRecover
      title="This table is still opening."
      detail="Nothing was reset, and no other browser’s table was opened."
      onRetry={() => {
        const key = `${startupKind}:${startupPhase}:${sessionTry}`;
        if (claimed.current === key) return;
        claimed.current = key;
        setSessionTry((current) => current + 1);
        if (!retryStartup()) claimed.current = "";
      }}
    />
  );
}
