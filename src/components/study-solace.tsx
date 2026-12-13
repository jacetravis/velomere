"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { notifyStudyReady } from "@/components/study-activity";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAiEnabled } from "@/lib/ai/client";
import { isGuestEmail } from "@/lib/auth/guest";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { studyCardFromRecord, templatePlaceholderFields, type StudySourceCard } from "@/lib/study/adapt";
import { runStudy, studySummary, type StudyMode, type StudyProgress } from "@/lib/study/run";
import { nextActiveMs } from "@/lib/study/activity";
import { beginStudy, loadStudy, markStudy, saveCardStudy } from "@/lib/study/server";
import { cleanStudyRecord, completedCardIds, recordFromStudy, recoverableDraft, type Checkpoint } from "@/lib/study/provenance";
import { applyUnfinished, missingFields, undoChanges, type Card as StudyCard, type Change, type Evidence, type Field } from "@/lib/study/study-core";
import { importStudyOffer } from "@/lib/study/import-study";
import { touchField, touchedFields } from "@/lib/study/touch";

type ScopeName = "card" | "unfinished" | "selected" | "deck";

type Face = StudySourceCard & { id: number };

function sourceTitle(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "Source";
  }
}

function checkpointFor(status: string): Checkpoint | null {
  if (status === "applied") return "examined";
  if (status === "partial") return "partial";
  if (status === "unresolved") return "unresolved";
  if (status === "failed") return "failed";
  return null;
}

function activitySummary(progress: {
  examined: number;
  total: number;
  filled: number;
  unresolved: number;
  failed: number;
  provider?: string;
}, activeMs: number) {
  return JSON.stringify({
    examined: progress.examined,
    total: progress.total,
    filled: progress.filled,
    unresolved: progress.unresolved,
    failed: progress.failed,
    activeMs,
    provider: progress.provider ?? "none",
    simulated: false,
  }).slice(0, 4000);
}

function rememberStudy(
  deckId: number,
  cardId: number,
  artworkKey: string,
  changes: readonly Change[],
  sources: readonly Evidence[],
  manual: readonly Field[],
  placeholderFields: readonly Field[],
  checkpoint: Checkpoint,
) {
  return saveCardStudy({
    data: {
      deckId,
      cardId,
      record: recordFromStudy({ artworkKey, changes, sources, manual, placeholderFields, checkpoint }),
    },
  }).then(() => true).catch(() => false);
}

function countLabel(count: number) {
  return `${count} unfinished ${count === 1 ? "card" : "cards"}`;
}

export function studyOfferFor(cards: readonly StudySourceCard[], aiOn: boolean, editable: boolean) {
  const adapted = cards.map((card, index) => studyCardFromRecord({ ...card, id: card.id ?? `row-${index}` }));
  return importStudyOffer(adapted, aiOn, editable);
}

export function StudyInvite({
  count,
  busy,
  guest,
  onChoose,
}: {
  count: number;
  busy: boolean;
  guest: boolean;
  onChoose: (choice: "manual" | "vision" | "vision-and-web") => void;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border p-3">
      <div>
        <p className="text-sm font-medium">Would you like Solace to study this deck?</p>
        <p className="mt-1 text-sm text-subtle">
          This collection contains {countLabel(count)}. Solace can examine the artwork, identify printed titles and symbols, and look for guidebooks or other useful references. Anything she cannot identify can be left for you to finish later.
        </p>
      </div>
      <p className="text-xs text-subtle">
        The pictures and the deck’s names go to the configured AI provider. A research choice may also search the web using those titles. This choice is only for this study. It does not turn on sharing or training.
        {guest ? " Guest study is limited to 40 looks a day." : " Each card is a separate request."}
      </p>
      <div className="flex flex-col gap-2">
        <Button type="button" variant="secondary" disabled={busy} onClick={() => onChoose("vision-and-web")}>
          Import & study with Solace
        </Button>
        <Button type="button" variant="secondary" disabled={busy} onClick={() => onChoose("vision")}>
          Study artwork only
        </Button>
        <Button type="button" disabled={busy} onClick={() => onChoose("manual")}>
          Import without analysis
        </Button>
      </div>
    </div>
  );
}

function asStudy(card: Face, placeholders: readonly Field[] | undefined, deckId: number): StudyCard {
  const base = studyCardFromRecord(card, { placeholderFields: placeholders });
  const stamped = base.placeholderFields?.length ? base.placeholderFields : templatePlaceholderFields(base);
  return {
    ...base,
    placeholderFields: stamped,
    protectedFields: touchedFields(deckId, base.id) as Field[],
  };
}

export function StudyDeckControl({
  deckId,
  deckName,
  locked,
  cards,
  editingId = null,
  onPatch,
}: {
  deckId: number;
  deckName: string;
  locked: boolean;
  cards: Face[];
  editingId?: number | null;
  onPatch: (id: number, values: StudyCard["values"]) => void;
}) {
  const aiOn = useAiEnabled();
  const { user } = useCurrentUserState();
  const guest = isGuestEmail(user?.primaryEmail);
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<ScopeName>("unfinished");
  const [mode, setMode] = useState<StudyMode>("vision");
  const [selected, setSelected] = useState<string[]>([]);
  const [propose, setPropose] = useState(false);
  const [useReferences, setUseReferences] = useState(false);
  const [progress, setProgress] = useState<StudyProgress | null>(null);
  const [line, setLine] = useState("");
  const [review, setReview] = useState<{ cardId: string; changes: Change[] }[]>([]);
  const appliedRef = useRef<{ cardId: string; changes: Change[] }[]>([]);
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState<StudyMode | null>(null);
  const placeholders = useRef(new Map<string, Field[]>());
  const cardsRef = useRef(cards);
  cardsRef.current = cards;
  const editingRef = useRef(editingId);
  editingRef.current = editingId;
  const abortRef = useRef<AbortController | null>(null);
  const jobRef = useRef<{ jobId: string; mode: StudyMode } | null>(null);
  const autoRef = useRef(false);
  const notesRef = useRef<{ cardId: number; record: string }[]>([]);
  const savesRef = useRef<Promise<void>>(Promise.resolve());
  const saveFailedRef = useRef(false);
  const referencesRef = useRef(false);
  const activeClock = useRef<number | null>(null);
  const activityWrite = useRef(0);
  referencesRef.current = useReferences;
  const noteMessage = "A study note could not be saved. That card can be studied again.";

  const faces = () => cardsRef.current.filter((card) => card.id > 0 && card.id !== editingRef.current);

  const queueStudy = (
    cardId: number,
    artworkKey: string,
    changes: readonly Change[],
    sources: readonly Evidence[],
    manual: readonly Field[],
    placeholderFields: readonly Field[],
    checkpoint: Checkpoint,
  ) => {
    const pending = savesRef.current.then(async () => {
      const ok = await rememberStudy(deckId, cardId, artworkKey, changes, sources, manual, placeholderFields, checkpoint);
      if (!ok) saveFailedRef.current = true;
    });
    savesRef.current = pending;
    return pending;
  };

  const recoverNotes = (notes: readonly { cardId: number; record: string }[]) => {
    const prepared: { id: number; artworkKey: string; values: StudyCard["values"] }[] = [];
    for (const card of cardsRef.current) {
      if (card.id <= 0) continue;
      const study = asStudy(card, placeholders.current.get(String(card.id)), deckId);
      const note = notes.find((item) => item.cardId === card.id);
      let values = study.values;
      if (note) {
        try {
          const record = cleanStudyRecord(JSON.parse(note.record));
          if (record && record.artworkKey === study.artworkKey) {
            const patch = recoverableDraft(record, study.values);
            if (Object.keys(patch).length) {
              values = { ...study.values, ...patch };
              onPatch(card.id, values);
            }
          }
        } catch {
          /* An unreadable note is ignored. */
        }
      }
      prepared.push({ id: card.id, artworkKey: study.artworkKey, values });
    }
    return prepared;
  };

  useEffect(() => {
    let cancel = false;
    void loadStudy({ data: { deckId } }).then((loaded) => {
      if (cancel || !loaded) return;
      for (const note of loaded.notes ?? []) {
        try {
          const parsed = JSON.parse(note.record) as { placeholderFields?: Field[] };
          if (Array.isArray(parsed.placeholderFields)) placeholders.current.set(String(note.cardId), parsed.placeholderFields);
        } catch {
          /* An unreadable note is ignored. */
        }
      }
      notesRef.current = loaded.notes ?? [];
      recoverNotes(notesRef.current);
      if (!aiOn) return;
      const job = loaded.job;
      if (!job || job.mode !== "vision" && job.mode !== "vision-and-web") {
        return;
      }
      if (job.status === "declined" || job.status === "done") return;
      if (job.status === "paused" || job.status === "interrupted" || job.status === "running") setPaused(job.mode);
      if (job.status !== "queued") return;
      const raw = sessionStorage.getItem("solace-study-autostart");
      if (!raw || autoRef.current) return;
      try {
        const plan = JSON.parse(raw) as { deckId?: number; accountId?: string };
        if (plan.deckId !== deckId || (plan.accountId && plan.accountId !== user?.id)) return;
      } catch {
        return;
      }
      sessionStorage.removeItem("solace-study-autostart");
      autoRef.current = true;
      jobRef.current = { jobId: job.jobId, mode: job.mode };
      void start(job.mode, "unfinished", job.jobId);
    }).catch(() => undefined);
    return () => {
      cancel = true;
    };
    // The import hands this deck a one-time start. Later openings do not repeat it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deckId, user?.id, aiOn]);

  const chosenCards = (name: ScopeName, one?: number) => {
    const list = faces().map((card) => asStudy(card, placeholders.current.get(String(card.id)), deckId));
    if (name === "card" && one) return list.filter((card) => card.id === String(one));
    if (name === "selected") return list.filter((card) => selected.includes(card.id));
    if (name === "deck") return list.filter((card) => card.hasArtwork);
    return list.filter((card) => card.hasArtwork && missingFields(card).some((field) => field === "name" || field === "upright" || (card.placeholderFields?.includes(field) && card.values[field].trim() !== "")));
  };

  const start = async (nextMode: StudyMode, nextScope: ScopeName, existingJob?: string, one?: number) => {
    if (locked) return;
    if (!aiOn) {
      toast("AI is off for this account. You can still edit every card. Study does not turn it on.");
      return;
    }
    const targets = chosenCards(nextScope, one);
    if (!targets.length) {
      toast("There isn’t an unfinished pictured card in that choice.");
      return;
    }
    await savesRef.current;
    saveFailedRef.current = false;
    let notes = notesRef.current;
    try {
      const loaded = await loadStudy({ data: { deckId } });
      if (loaded?.notes) {
        notesRef.current = loaded.notes;
        notes = loaded.notes;
        for (const note of loaded.notes) {
          try {
            const parsed = JSON.parse(note.record) as { placeholderFields?: Field[] };
            if (Array.isArray(parsed.placeholderFields)) placeholders.current.set(String(note.cardId), parsed.placeholderFields);
          } catch {
            /* An unreadable note is ignored. */
          }
        }
      }
    } catch {
      /* The last saved notes still say which cards not to repeat. */
    }
    const prepared = recoverNotes(notes);
    const completed = nextScope === "unfinished"
      ? new Set(completedCardIds(notes, prepared))
      : new Set<string>();
    if (targets.every((card) => completed.has(card.id))) {
      toast("Those cards were already studied. Open a card if you want another look.");
      return;
    }
    setOpen(false);
    setRunning(true);
    setReview([]);
    appliedRef.current = [];
    setLine("");
    activeClock.current = Date.now();
    activityWrite.current = 0;
    const controller = new AbortController();
    abortRef.current = controller;
    let jobId = existingJob ?? "";
    try {
      if (!jobId) {
        const begun = await beginStudy({
          data: { deckId, mode: nextMode, expectedAccount: user?.id ?? "" },
        });
        jobId = begun.jobId;
      }
      jobRef.current = { jobId, mode: nextMode };
      await markStudy({
        data: {
          deckId,
          jobId,
          status: "running",
          summary: activitySummary({ examined: 0, total: targets.length, filled: 0, unresolved: 0, failed: 0 }, 0),
        },
      });
      const proposals: { cardId: string; changes: Change[] }[] = [];
      const result = await runStudy({
        cards: targets,
        scope: { accountId: user?.id ?? "", deckId: String(deckId), jobId, consentRevision: 0 },
        mode: nextMode,
        signal: controller.signal,
        deckId,
        expectedAccount: user?.id ?? "",
        completed,
        useReferences: referencesRef.current,
        current: (id) => {
          const card = faces().find((item) => String(item.id) === id);
          return card ? asStudy(card, placeholders.current.get(id), deckId) : null;
        },
        apply: (_scope, expected, next, changes) => {
          if (propose) {
            proposals.push({ cardId: expected.id, changes });
            return false;
          }
          const live = faces().find((item) => String(item.id) === expected.id);
          if (!live) return false;
          const now = asStudy(live, placeholders.current.get(expected.id), deckId);
          if (now.artworkKey !== expected.artworkKey) return false;
          onPatch(live.id, next.values);
          appliedRef.current = [...appliedRef.current, { cardId: expected.id, changes }];
          return true;
        },
        onProgress: (progress) => {
          setProgress(progress);
          const now = Date.now();
          if (now - activityWrite.current < 3000) return;
          activityWrite.current = now;
          const activeMs = nextActiveMs(0, true, activeClock.current, now);
          void markStudy({
            data: { deckId, jobId, status: "running", summary: activitySummary(progress, activeMs) },
          }).catch(() => undefined);
        },
        onOutcome: (outcome, sources) => {
          const live = faces().find((item) => String(item.id) === outcome.cardId);
          const checkpoint = checkpointFor(outcome.status);
          if (live && checkpoint) {
            const study = asStudy(live, placeholders.current.get(outcome.cardId), deckId);
            queueStudy(
              live.id,
              study.artworkKey,
              outcome.changes,
              sources,
              touchedFields(deckId, outcome.cardId),
              study.placeholderFields ?? [],
              checkpoint,
            );
          }
          if (!outcome.review.length) return;
          const values = live ? asStudy(live, placeholders.current.get(outcome.cardId), deckId).values : null;
          setReview((current) => [...current, {
            cardId: outcome.cardId,
            changes: outcome.review.map((item) => ({
              field: item.field,
              before: values?.[item.field] ?? "",
              after: item.value,
              origin: item.origin,
              sourceUrl: item.sourceUrl,
            })),
          }]);
        },
      });
      if (proposals.length) setReview((current) => [...proposals, ...current]);
      await savesRef.current;
      const summary = studySummary({ interrupted: result.interrupted, tally: result.tally, limitation: result.limitation });
      const saved = saveFailedRef.current ? ` ${noteMessage}` : "";
      setLine(`${summary}${saved}`);
      setPaused(result.interrupted ? nextMode : null);
      const activeMs = nextActiveMs(0, true, activeClock.current, Date.now());
      activeClock.current = null;
      const status = result.interrupted ? "interrupted" : "done";
      await markStudy({
        data: {
          deckId,
          jobId,
          status,
          summary: activitySummary({
            examined: result.tally.examined,
            total: targets.length,
            filled: result.tally.filled,
            unresolved: result.tally.unresolved,
            failed: result.tally.failed,
            provider: result.provider,
          }, activeMs),
        },
      }).catch(() => undefined);
      const quiet = !result.interrupted && result.tally.failed === 0 && result.tally.unresolved === 0;
      notifyStudyReady(jobId, quiet ? "done" : status === "done" ? "review" : status);
      if (!result.interrupted && !propose) toast(`${summary}${saved}`);
    } catch {
      await savesRef.current;
      const saved = saveFailedRef.current ? ` ${noteMessage}` : "";
      setLine(`Study stopped. The deck is still here.${saved}`);
      toast(`Study stopped. The deck is still here.${saved}`);
      if (jobRef.current?.jobId) notifyStudyReady(jobRef.current.jobId, "interrupted");
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  };

  const accept = (item: { cardId: string; changes: Change[] }, change: Change) => {
    const live = faces().find((card) => String(card.id) === item.cardId);
    if (!live) return;
    const study = asStudy(live, placeholders.current.get(item.cardId), deckId);
    if (touchedFields(deckId, item.cardId).includes(change.field)) return;
    if (study.values[change.field] !== change.before) return;
    onPatch(live.id, { ...study.values, [change.field]: change.after });
    const source = change.sourceUrl
      ? [{ url: change.sourceUrl, title: sourceTitle(change.sourceUrl), scope: "general" as const }]
      : [];
    void rememberStudy(deckId, live.id, study.artworkKey, [change], source, [], study.placeholderFields ?? [], "partial").then((ok) => {
      if (!ok) toast(noteMessage);
    });
    setReview((current) => current.map((row) => row === item ? { ...row, changes: row.changes.filter((entry) => entry !== change) } : row).filter((row) => row.changes.length));
  };

  const undoLast = () => {
    const batch = appliedRef.current;
    if (!batch.length) {
      toast("Nothing from this study is left to undo.");
      return;
    }
    let restored = 0;
    for (const item of batch) {
      const live = faces().find((card) => String(card.id) === item.cardId);
      if (!live) continue;
      const study = asStudy(live, placeholders.current.get(item.cardId), deckId);
      const next = undoStudyFill(study, item.changes);
      if (next.values === study.values) continue;
      const changed = (Object.keys(next.values) as Field[]).some((field) => next.values[field] !== study.values[field]);
      if (!changed) continue;
      onPatch(live.id, next.values);
      const dropped = (Object.keys(next.values) as Field[]).filter((field) => next.values[field] !== study.values[field]);
      void rememberStudy(deckId, live.id, study.artworkKey, [], [], dropped, study.placeholderFields ?? [], "examined").then((ok) => {
        if (!ok) toast(noteMessage);
      });
      restored += 1;
    }
    appliedRef.current = [];
    toast(restored ? "Undid study fills that you had not edited." : "Those fields were edited, so they were left as you wrote them.");
  };

  if (locked) return null;
  return (
    <div className="flex flex-col gap-2">
      <Button type="button" variant="secondary" aria-label="Study with Solace" onClick={() => setOpen(true)}>
        Study with Solace
      </Button>
      {paused && !running ? (
        <p className="text-xs text-subtle">
          Study paused.{" "}
          <button type="button" className="underline" onClick={() => void start(paused, "unfinished")}>Continue unfinished cards</button>
        </p>
      ) : null}
      {running || line || review.length ? (
        <div className="rounded-xl border border-border p-3" aria-live="polite">
          <p className="text-sm">{line || progress?.stage || "Studying"}</p>
          {progress ? (
            <p className="mt-1 text-xs text-subtle">
              {progress.stage}. {progress.examined} of {progress.total} examined. {progress.filled} filled. {progress.unresolved} unresolved. {progress.failed} failed.
              {progress.provider !== "none" ? ` Provider: ${progress.provider}.` : ""} This is not a simulated result.
            </p>
          ) : null}
          {progress?.limitation ? <p className="mt-1 text-xs text-subtle">{progress.limitation}</p> : null}
          <p className="mt-1 text-xs text-subtle">Filled notes are in this draft. Save the deck to keep them.</p>
          {running ? (
            <Button type="button" variant="ghost" className="mt-2" onClick={() => abortRef.current?.abort()}>
              Cancel study
            </Button>
          ) : null}
          {review.slice(0, 6).map((item) => (
            <ul key={item.cardId} className="mt-2 flex flex-col gap-1 text-xs">
              {item.changes.slice(0, 4).map((change) => (
                <li key={`${item.cardId}-${change.field}`} className="flex items-center justify-between gap-2">
                  <span>{change.field}: {change.after.slice(0, 80)} ({change.origin})</span>
                  <button type="button" className="underline" onClick={() => accept(item, change)}>Use this</button>
                </li>
              ))}
            </ul>
          ))}
          {!running ? (
            <button type="button" className="mt-2 text-xs underline" onClick={undoLast}>Undo study fills</button>
          ) : null}
        </div>
      ) : null}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Study with Solace</DialogTitle>
            <DialogDescription>
              {deckName ? `${deckName}. ` : ""}Solace fills blank and unfinished placeholder fields. Your own words stay unless you ask for suggestions.
            </DialogDescription>
          </DialogHeader>
          {!aiOn ? (
            <p className="text-sm">AI is off for this account. You can still edit every card. Study does not turn it on.</p>
          ) : (
            <div className="flex flex-col gap-3 text-sm">
              <fieldset className="flex flex-col gap-1">
                <legend className="text-xs text-subtle">Which cards</legend>
                {([
                  ["unfinished", "Unfinished cards"],
                  ["selected", "Selected cards"],
                  ["deck", "Entire deck"],
                ] as const).map(([id, label]) => (
                  <label key={id} className="flex items-center gap-2">
                    <input type="radio" name="study-scope" checked={scope === id} onChange={() => setScope(id)} />
                    {label}
                  </label>
                ))}
              </fieldset>
              {scope === "selected" ? (
                <ul className="max-h-40 overflow-y-auto flex flex-col gap-1">
                  {faces().map((card) => (
                    <li key={card.id}>
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={selected.includes(String(card.id))}
                          onChange={() => setSelected((current) => current.includes(String(card.id)) ? current.filter((id) => id !== String(card.id)) : [...current, String(card.id)])}
                        />
                        {card.name || "Untitled"}
                      </label>
                    </li>
                  ))}
                </ul>
              ) : null}
              <fieldset className="flex flex-col gap-1">
                <legend className="text-xs text-subtle">How to study</legend>
                <label className="flex items-center gap-2">
                  <input type="radio" name="study-mode" checked={mode === "vision"} onChange={() => setMode("vision")} />
                  Artwork only
                </label>
                <label className="flex items-center gap-2">
                  <input type="radio" name="study-mode" checked={mode === "vision-and-web"} onChange={() => setMode("vision-and-web")} />
                  Artwork and online research
                </label>
              </fieldset>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={propose} onChange={(event) => setPropose(event.target.checked)} />
                Suggest replacements for text I already wrote
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={useReferences} onChange={(event) => setUseReferences(event.target.checked)} />
                Use my references
              </label>
              <p className="text-xs text-subtle">
                References are excerpts you added for this collection. Checking this does not search the web. Artwork only stays artwork only unless you also choose online research.
              </p>
              <p className="text-xs text-subtle">
                Pictures and card text go to the configured AI provider. Research may search using the deck and card titles. {guest ? "Guest study is limited to 40 looks a day." : "Each card is one request. You can cancel."}
              </p>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="button" disabled={!aiOn || running} onClick={() => void start(mode, scope)}>
              Study
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function StudyCardButton({
  deckId,
  card,
  onApply,
}: {
  deckId: number;
  card: Face | null;
  onApply: (values: Partial<StudyCard["values"]>) => void;
}) {
  const aiOn = useAiEnabled();
  const { user } = useCurrentUserState();
  const [busy, setBusy] = useState(false);
  const [useReferences, setUseReferences] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const appliedRef = useRef<Change[]>([]);
  const live = useRef(card);
  live.current = card;
  if (!card || card.id <= 0) return null;
  const study = async (web: boolean) => {
    if (!aiOn) {
      toast("AI is off for this account. You can still edit this card. Study does not turn it on.");
      return;
    }
    const faceNow = live.current;
    if (!faceNow || faceNow.id <= 0) return;
    setBusy(true);
    setCanUndo(false);
    appliedRef.current = [];
    const startedAt = Date.now();
    const controller = new AbortController();
    let noteSaved = Promise.resolve(true);
    try {
      const begun = await beginStudy({ data: { deckId, mode: web ? "vision-and-web" : "vision", expectedAccount: user?.id ?? "" } });
      const face = asStudy(faceNow, undefined, deckId);
      const result = await runStudy({
        cards: [face],
        scope: { accountId: user?.id ?? "", deckId: String(deckId), jobId: begun.jobId, consentRevision: 0 },
        mode: web ? "vision-and-web" : "vision",
        signal: controller.signal,
        deckId,
        expectedAccount: user?.id ?? "",
        useReferences,
        current: () => {
          const latest = live.current;
          return latest && latest.id > 0 ? asStudy(latest, undefined, deckId) : null;
        },
        apply: (_scope, expected, next, changes) => {
          const patch: Partial<StudyCard["values"]> = {};
          for (const field of Object.keys(next.values) as Field[]) {
            if (next.values[field] !== expected.values[field]) patch[field] = next.values[field];
          }
          onApply(patch);
          appliedRef.current = changes;
          setCanUndo(changes.length > 0);
          return true;
        },
        onProgress: () => undefined,
        onOutcome: (outcome, sources) => {
          const latest = live.current;
          if (!latest || latest.id <= 0) return;
          const checkpoint = checkpointFor(outcome.status);
          if (!checkpoint) return;
          const study = asStudy(latest, undefined, deckId);
          noteSaved = rememberStudy(
            deckId,
            latest.id,
            study.artworkKey,
            outcome.changes,
            sources,
            touchedFields(deckId, String(latest.id)),
            study.placeholderFields ?? [],
            checkpoint,
          );
        },
      });
      const ok = await noteSaved;
      const summary = studySummary({ interrupted: result.interrupted, tally: result.tally, limitation: result.limitation });
      const activeMs = nextActiveMs(0, true, startedAt, Date.now());
      const status = result.interrupted ? "interrupted" : "done";
      await markStudy({
        data: {
          deckId,
          jobId: begun.jobId,
          status,
          summary: activitySummary({
            examined: result.tally.examined,
            total: 1,
            filled: result.tally.filled,
            unresolved: result.tally.unresolved,
            failed: result.tally.failed,
            provider: result.provider,
          }, activeMs),
        },
      }).catch(() => undefined);
      notifyStudyReady(begun.jobId, !result.interrupted && result.tally.failed === 0 ? "done" : "review");
      toast(ok ? summary : `${summary} A study note could not be saved. That card can be studied again.`);
    } catch {
      toast("Study stopped. This card was not lost.");
    } finally {
      setBusy(false);
    }
  };
  const undo = () => {
    const face = live.current;
    const batch = appliedRef.current;
    if (!face || face.id <= 0 || !batch.length) {
      toast("Nothing from this study is left to undo.");
      return;
    }
    const studyCard = asStudy(face, undefined, deckId);
    const next = undoStudyFill(studyCard, batch);
    const patch: Partial<StudyCard["values"]> = {};
    for (const field of Object.keys(next.values) as Field[]) {
      if (next.values[field] !== studyCard.values[field]) patch[field] = next.values[field];
    }
    appliedRef.current = [];
    setCanUndo(false);
    if (!Object.keys(patch).length) {
      toast("Those fields were edited, so they were left as you wrote them.");
      return;
    }
    onApply(patch);
    void rememberStudy(
      deckId,
      face.id,
      studyCard.artworkKey,
      [],
      [],
      Object.keys(patch) as Field[],
      studyCard.placeholderFields ?? [],
      "examined",
    ).then((ok) => {
      if (!ok) toast("A study note could not be saved. That card can be studied again.");
    });
    toast("Undid study fills that you had not edited.");
  };
  return (
    <div className="flex flex-col gap-2">
      <Button type="button" variant="secondary" disabled={busy} aria-label="Study with Solace" onClick={() => void study(false)}>
        {busy ? "Studying…" : "Study with Solace"}
      </Button>
      <label className="flex items-center gap-2 text-xs text-subtle">
        <input type="checkbox" checked={useReferences} disabled={busy} onChange={(event) => setUseReferences(event.target.checked)} />
        Use my references. This does not search the web.
      </label>
      <button type="button" className="text-left text-xs text-subtle underline" disabled={busy} onClick={() => void study(true)}>
        Study artwork and look online
      </button>
      {!busy && canUndo ? (
        <button type="button" className="text-left text-xs underline" onClick={undo}>Undo study fills</button>
      ) : null}
    </div>
  );
}

export function undoStudyFill(current: StudyCard, changes: readonly Change[]) {
  return undoChanges(current, changes);
}

export function fillUnfinished(snapshot: StudyCard, current: StudyCard, result: Parameters<typeof applyUnfinished>[2]) {
  return applyUnfinished(snapshot, current, result);
}
