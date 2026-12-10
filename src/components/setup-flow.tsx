"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SettingsRestorePanel, SettingsSavePanel } from "@/components/settings-portability";
import { AI_CAPABILITIES, PROVENANCE_NOTE, REVOCATION_LIMIT, UNAFFECTED_WHEN_AI_OFF } from "@/lib/ai/inventory";
import { aiSnapshot, commitAiChoice, deferSetup, retryConsentSave, useAiConsent, useSetupRequired } from "@/lib/ai/client";
import { isGuestEmail } from "@/lib/auth/guest";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { requestTutorial, setAutoWelcomeBlocked, updateTutorialProgress, dismissWelcome } from "@/lib/tutorials/progress";

function Learn() {
  return (
    <div className="grid max-h-[70vh] gap-4 overflow-y-auto text-sm leading-relaxed">
      <p>These are the features that call a model. Everything else in the Threshold works without them.</p>
      {AI_CAPABILITIES.map((item) => (
        <section key={item.id}>
          <h3 className="font-display text-lg">{item.name}</h3>
          <p className="mt-1">{item.uses}</p>
          <p className="mt-1 text-subtle">{item.data}</p>
        </section>
      ))}
      <section>
        <h3 className="font-display text-lg">Still available either way</h3>
        <ul className="mt-1 grid gap-1">
          {UNAFFECTED_WHEN_AI_OFF.map((item) => <li key={item}>{item}</li>)}
        </ul>
      </section>
      <p>{PROVENANCE_NOTE}</p>
      <p className="text-subtle">{REVOCATION_LIMIT}</p>
    </div>
  );
}

type Step = "welcome" | "returning" | "ai" | "backup" | "done";

export function SetupFlow() {
  const needed = useSetupRequired();
  const consent = useAiConsent();
  const { user } = useCurrentUserState();
  const guest = isGuestEmail(user?.primaryEmail);
  const [path, setPath] = useState<Step>("welcome");
  const [from, setFrom] = useState<Step>("welcome");
  const [learn, setLearn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [celebrating, setCelebrating] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const step: Step = guest ? "ai" : celebrating ? "done" : consent.record && !consent.record.setupComplete && path !== "ai" && path !== "welcome" && path !== "returning" ? "backup" : path;

  useEffect(() => {
    heading.current?.focus();
  }, [step]);

  useEffect(() => {
    if (step === "done") setAutoWelcomeBlocked(true);
  }, [step]);

  useEffect(() => () => setAutoWelcomeBlocked(false), []);

  if (guest) {
    if (!needed) return null;
  } else if (!needed && !celebrating) return null;

  const choose = async (state: "enabled" | "disabled") => {
    setBusy(true);
    try {
      if (guest) {
        await commitAiChoice({
          state,
          expectedRevision: consent.record?.revision ?? 0,
          backupChoice: "skipped",
          setupComplete: true,
        });
        return;
      }
      await commitAiChoice({ state, expectedRevision: consent.record?.revision ?? 0, backupChoice: "pending", setupComplete: false });
      setPath("backup");
    } catch (error) {
      toast(error instanceof Error ? error.message : "The choice was not saved. AI stays off.");
    } finally {
      setBusy(false);
    }
  };

  const later = async () => {
    if (!consent.record) return;
    setBusy(true);
    try {
      await commitAiChoice({
        state: consent.record.state,
        expectedRevision: consent.record.revision,
        backupChoice: "skipped",
        setupComplete: true,
      });
      setCelebrating(true);
    } catch (error) {
      toast(error instanceof Error ? error.message : "That step was not saved. The file, if you made one, was not marked complete.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 overflow-y-auto bg-bg/95 px-4 py-8">
      <div className="mx-auto grid w-full max-w-md gap-4">
        <img src="/emblem.jpg" alt="" className="size-12 rounded-full" />
        {step === "welcome" ? (
          <>
            <h1 ref={heading} tabIndex={-1} className="font-display text-4xl outline-none">Welcome to the Threshold.</h1>
            <p className="text-sm leading-relaxed text-subtle">Are you new to the Threshold, or returning?</p>
            <Button type="button" variant="secondary" onClick={() => { setFrom("welcome"); setPath("ai"); }}>I'm new here.</Button>
            <Button type="button" variant="secondary" onClick={() => setPath("returning")}>I'm returning.</Button>
            <button type="button" className="text-sm text-subtle underline-offset-2 hover:underline" onClick={deferSetup}>Not now. The table stays available, and AI stays off.</button>
          </>
        ) : null}
        {step === "returning" ? (
          <>
            <h1 ref={heading} tabIndex={-1} className="font-display text-4xl outline-none">Welcome back.</h1>
            <p className="text-sm leading-relaxed text-subtle">Restore a backup, or start fresh. Starting fresh does not delete journals, decks, or conversations.</p>
            <SettingsRestorePanel onRestored={() => {
              const snap = aiSnapshot();
              if (snap.record?.setupComplete) setCelebrating(true);
              else setPath("ai");
            }} />
            <Button type="button" variant="secondary" onClick={() => { setFrom("returning"); setPath("ai"); }}>Start fresh</Button>
            <Button type="button" variant="ghost" onClick={() => setPath("welcome")}>Back</Button>
          </>
        ) : null}
        {step === "ai" ? (
          <>
            <h1 ref={heading} tabIndex={-1} className="font-display text-4xl outline-none">Make the Threshold yours.</h1>
            <p className="text-sm leading-relaxed text-subtle">AI-assisted features are optional. The cards, the table, the journals, and the guide work without them. Nothing is sent to a model until you choose.</p>
            {guest ? <p className="text-sm leading-relaxed text-subtle">This guest reading stays on this device. It is not saved to an account. Clearing this browser’s data removes it.</p> : null}
            <Button type="button" variant="secondary" disabled={busy} onClick={() => void choose("disabled")}>Keep AI off</Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => void choose("enabled")}>Use AI features</Button>
            <Button type="button" variant="ghost" onClick={() => setLearn(true)}>Learn about AI features</Button>
            {consent.error ? <p className="text-sm text-subtle">{consent.error}</p> : null}
            {guest ? null : <Button type="button" variant="ghost" onClick={() => setPath(from === "returning" ? "returning" : "welcome")}>Back</Button>}
          </>
        ) : null}
        {step === "backup" ? (
          <>
            <h1 ref={heading} tabIndex={-1} className="font-display text-4xl outline-none">Keep these choices.</h1>
            <p className="text-sm leading-relaxed text-subtle">Optional. A settings file can move your theme, table, and AI choice to another device. Journals stay in their own backup.</p>
            <SettingsSavePanel purpose="setup" onFinished={() => setCelebrating(true)} />
            <Button type="button" variant="secondary" disabled={busy} onClick={() => void later()}>Set this up later</Button>
            {consent.persist === "pending" ? <p className="text-sm text-subtle">{consent.error || "The account copy is still catching up."}</p> : null}
            <Button type="button" variant="ghost" onClick={() => setPath("ai")}>Back</Button>
          </>
        ) : null}
        {step === "done" ? (
          <>
            <h1 ref={heading} tabIndex={-1} className="font-display text-4xl outline-none">The room is yours.</h1>
            <p className="text-sm leading-relaxed text-subtle">You can look around with the welcome guide, or go straight to the table.</p>
            <Button type="button" variant="secondary" onClick={() => { setAutoWelcomeBlocked(false); requestTutorial("welcome"); setCelebrating(false); }}>Show the welcome guide</Button>
            <Button type="button" variant="ghost" onClick={() => { updateTutorialProgress((current) => dismissWelcome(current)); setAutoWelcomeBlocked(false); setCelebrating(false); }}>Enter the Threshold</Button>
          </>
        ) : null}
      </div>
      <Dialog open={learn} onOpenChange={setLearn}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>AI features</DialogTitle>
          </DialogHeader>
          <Learn />
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function AiSettings() {
  const consent = useAiConsent();
  const [learn, setLearn] = useState(false);
  const [busy, setBusy] = useState(false);
  const on = consent.record?.state === "enabled" && consent.persist === "saved";
  const choose = async (state: "enabled" | "disabled") => {
    setBusy(true);
    try {
      await commitAiChoice({
        state,
        expectedRevision: consent.record?.revision ?? 0,
        backupChoice: consent.record?.backupChoice,
        setupComplete: consent.record?.setupComplete === true || state === "disabled",
      });
      toast(state === "enabled" ? "AI features are on for this account. Journal, microphone, and Drive access are unchanged." : "AI is off on this device. What you already kept is still here.");
    } catch (error) {
      toast(error instanceof Error ? error.message : "The choice was not saved.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid gap-3 px-1 pb-2">
      <p className="text-sm text-subtle">
        {consent.status === "unchosen"
          ? "You have not chosen yet. AI stays off until you do."
          : on
            ? "AI features are on for this account."
            : consent.persist === "pending"
              ? "AI is off on this device. The account copy has not confirmed it yet."
              : "AI features are off for this account."}
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="button" variant="secondary" disabled={busy || (!on && consent.record?.state === "disabled" && consent.persist === "saved")} onClick={() => void choose("disabled")}>Keep AI off</Button>
        <Button type="button" variant="secondary" disabled={busy || on} onClick={() => void choose("enabled")}>Use AI features</Button>
      </div>
      {consent.persist === "pending" ? (
        <Button type="button" variant="ghost" className="justify-start px-0" disabled={busy} onClick={() => void retryConsentSave().catch((error) => toast(error instanceof Error ? error.message : "The account copy was not updated."))}>
          Try saving AI off to the account again
        </Button>
      ) : null}
      <Button type="button" variant="ghost" className="justify-start px-0" onClick={() => setLearn(true)}>Learn about AI features</Button>
      {consent.error ? <p className="text-sm text-subtle">{consent.error}</p> : null}
      <Dialog open={learn} onOpenChange={setLearn}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>AI features</DialogTitle>
          </DialogHeader>
          <Learn />
        </DialogContent>
      </Dialog>
    </div>
  );
}
