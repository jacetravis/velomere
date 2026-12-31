"use client";

import { lazy, Suspense, useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { CircleHelp } from "lucide-react";
import { GROK_PROVIDERS, signIn } from "@/lib/auth/client";
import { enterAsGuest } from "@/lib/auth/guest-client";
import { guestNotice, guestResumeWanted } from "@/lib/auth/guest";
import { beginSignInFlight, endSignInFlight } from "@/lib/auth/sign-in-flight";
import { tutorialById } from "@/lib/tutorials/catalog";

const TutorialPlayer = lazy(() => import("@/components/tutorials/tutorial-player").then((mod) => ({ default: mod.TutorialPlayer })));

export function SignInScreen() {
  const navigate = useNavigate();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guide, setGuide] = useState(false);
  const [resuming, setResuming] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return guestResumeWanted(window.localStorage);
    } catch {
      return false;
    }
  });
  const arrival = tutorialById("arrival");
  const arrivalLabel = arrival ? `Open the ${arrival.title.replace(/^The\s+/, "")} guide` : "Open the arrival guide";

  useEffect(() => {
    if (!resuming) return;
    beginSignInFlight();
    let cancel = false;
    void enterAsGuest().catch((err: unknown) => {
      if (cancel) return;
      endSignInFlight();
      setResuming(false);
      setError(err instanceof Error ? err.message : "The guest session did not open.");
    });
    return () => {
      cancel = true;
    };
  }, [resuming]);

  const start = (providerId: string) => {
    if (pending) return;
    setError(null);
    beginSignInFlight();
    setPending(providerId);
    void signIn(providerId, { callbackURL: "/" }).catch((err: unknown) => {
      endSignInFlight();
      setPending(null);
      setError(err instanceof Error ? err.message : "Sign-in did not finish.");
    });
  };

  const asGuest = () => {
    if (pending) return;
    setError(null);
    beginSignInFlight();
    setPending("guest");
    void enterAsGuest()
      .then(() => navigate({ to: "/" }))
      .catch((err: unknown) => {
        endSignInFlight();
        setPending(null);
        setError(err instanceof Error ? err.message : "The guest session did not open. Nothing was copied to an account.");
      });
  };

  const opening = pending !== null || resuming;

  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center bg-bg px-6 text-fg" aria-busy={opening}>
      {opening ? <SignInProgress /> : null}
      <button
        type="button"
        aria-label={arrivalLabel}
        title={arrivalLabel}
        className="absolute right-4 top-4 grid size-8 place-items-center rounded-full text-muted hover:text-fg"
        onClick={() => setGuide(true)}
      >
        <CircleHelp className="size-5" />
      </button>
      <img src="/emblem.jpg" alt="" className="size-14 rounded-full" />
      <h1 className="mt-6 max-w-[16rem] text-center font-display text-4xl leading-tight tracking-tight">
        The Threshold of Solace
      </h1>
      {resuming ? (
        <p className="mt-3 max-w-sm text-center text-sm leading-relaxed text-muted">Opening. This can take a moment.</p>
      ) : (
        <>
          <p className="mt-3 max-w-sm text-center text-sm leading-relaxed text-muted">
            Sign in to keep your decks, settings, and journals with your account. Other people
            cannot open or change them.
          </p>
          <div className="mt-8 flex w-full max-w-sm flex-col gap-2">
            {GROK_PROVIDERS.map((provider) => (
              <button
                key={provider.providerId}
                type="button"
                disabled={pending !== null}
                onClick={() => start(provider.providerId)}
                className="h-12 rounded-md bg-fg text-sm text-bg disabled:opacity-60"
              >
                {pending === provider.providerId ? "Opening…" : `Continue with ${provider.label}`}
              </button>
            ))}
            <button
              type="button"
              disabled={pending !== null}
              onClick={asGuest}
              className="h-12 rounded-md bg-fg text-sm text-bg disabled:opacity-60"
            >
              {pending === "guest" ? "Opening…" : "As Guest"}
            </button>
            {pending ? (
              <p className="mt-2 text-center text-xs leading-relaxed text-subtle">This can take a moment. You don't need to press again.</p>
            ) : null}
          </div>
          <p className="mt-4 max-w-sm text-center text-xs leading-relaxed text-subtle">
            Gmail uses your Google account. Grok uses the X account you sign in to Grok with.
          </p>
          <p className="mt-2 max-w-sm text-center text-xs leading-relaxed text-subtle">{guestNotice()}</p>
          {error ? <p className="mt-4 max-w-sm text-center text-sm text-fg">{error}</p> : null}
        </>
      )}
      {guide ? (
        <Suspense fallback={null}>
          <TutorialPlayer id="arrival" onClose={() => setGuide(false)} />
        </Suspense>
      ) : null}
    </div>
  );
}

function SignInProgress() {
  return (
    <div className="absolute inset-x-0 top-0 h-1.5 overflow-hidden bg-fg/15" role="progressbar" aria-label="Opening" aria-valuetext="Opening. This can take a moment.">
      <div className="sign-in-progress h-full bg-accent" />
    </div>
  );
}
