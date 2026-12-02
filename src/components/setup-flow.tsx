"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SettingsPortability } from "@/components/settings-portability";
import { AI_CAPABILITIES, PROVENANCE_NOTE, REVOCATION_LIMIT, UNAFFECTED_WHEN_AI_OFF } from "@/lib/ai/inventory";
import { commitAiChoice, deferSetup, useAiConsent, useSetupRequired } from "@/lib/ai/client";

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

export function SetupFlow() {
  const needed = useSetupRequired();
  const consent = useAiConsent();
  const [path, setPath] = useState<"welcome" | "returning" | "ai" | "backup">("welcome");
  const [learn, setLearn] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!needed) return null;
  const step = consent.record && !consent.record.setupComplete ? "backup" : path;
  const choose = async (state: "enabled" | "disabled") => {
    setBusy(true);
    try {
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
    } catch (error) {
      toast(error instanceof Error ? error.message : "That step was not saved.");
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
            <h1 className="font-display text-4xl">Welcome to the Threshold.</h1>
            <p className="text-sm leading-relaxed text-subtle">Are you new to the Threshold, or returning?</p>
            <Button type="button" variant="secondary" onClick={() => setPath("ai")}>I'm new here.</Button>
            <Button type="button" variant="secondary" onClick={() => setPath("returning")}>I'm returning.</Button>
            <button type="button" className="text-sm text-subtle underline-offset-2 hover:underline" onClick={deferSetup}>Not now. The table stays available, and AI stays off.</button>
          </>
        ) : null}
        {step === "returning" ? (
          <>
            <h1 className="font-display text-4xl">Welcome back.</h1>
            <p className="text-sm leading-relaxed text-subtle">Restore a backup, or start the setup. Starting fresh does not delete journals, decks, or conversations.</p>
            <SettingsPortability compact />
            <Button type="button" variant="secondary" onClick={() => setPath("ai")}>Start fresh</Button>
            <Button type="button" variant="ghost" onClick={() => setPath("welcome")}>Back</Button>
          </>
        ) : null}
        {step === "ai" ? (
          <>
            <h1 className="font-display text-4xl">Make the Threshold yours.</h1>
            <p className="text-sm leading-relaxed text-subtle">AI-assisted features are optional. The cards, the table, the journals, and the guide work without them. Nothing is sent to a model until you choose.</p>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => void choose("disabled")}>Keep AI off</Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => void choose("enabled")}>Use AI features</Button>
            <Button type="button" variant="ghost" onClick={() => setLearn(true)}>Learn about AI features</Button>
            {consent.error ? <p className="text-sm text-subtle">{consent.error}</p> : null}
            <Button type="button" variant="ghost" onClick={() => setPath(path === "ai" ? "welcome" : "welcome")}>Back</Button>
          </>
        ) : null}
        {step === "backup" ? (
          <>
            <h1 className="font-display text-4xl">Keep these choices.</h1>
            <p className="text-sm leading-relaxed text-subtle">Optional. A settings file can move your theme, table, and AI choice to another device. Journals are a separate backup.</p>
            <SettingsPortability compact />
            <Button type="button" variant="secondary" disabled={busy} onClick={() => void later()}>Set this up later</Button>
            {consent.persist === "pending" ? <p className="text-sm text-subtle">{consent.error || "The account copy is still catching up."}</p> : null}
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
      toast(state === "enabled" ? "AI features are on. Journal, microphone, and Drive access are unchanged." : "AI features are off. What you already kept is still here.");
    } catch (error) {
      toast(error instanceof Error ? error.message : "The choice was not saved.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid gap-3 px-1 pb-2">
      <p className="text-sm text-subtle">
        {consent.status === "unchosen" ? "You have not chosen yet. AI stays off until you do." : on ? "AI features are on." : "AI features are off."}
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="button" variant="secondary" disabled={busy || (!on && consent.record?.state === "disabled" && consent.persist === "saved")} onClick={() => void choose("disabled")}>Keep AI off</Button>
        <Button type="button" variant="secondary" disabled={busy || on} onClick={() => void choose("enabled")}>Use AI features</Button>
      </div>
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
