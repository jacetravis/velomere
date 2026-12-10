"use client";

import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { CircleHelp } from "lucide-react";
import { useRouterState } from "@tanstack/react-router";
import { advancedTutorials, pageTutorials, tutorialById } from "@/lib/tutorials/catalog";
import { tutorialForReader } from "@/lib/tutorials/filter";
import { tutorialForLocation } from "@/lib/tutorials/match";
import { useAiEnabled } from "@/lib/ai/client";
import { isGuestEmail } from "@/lib/auth/guest";
import { useCurrentUser } from "@/lib/auth/use-current-user";
import {
  dismissHint,
  isTutorialCurrent,
  requestTutorial,
  resetProgress,
  setSuggestions,
  subscribeTutorials,
  tutorialProgress,
  tutorialRequest,
  updateTutorialProgress,
} from "@/lib/tutorials/progress";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { askReset, confirmReset, dismissReset, finishReset, idleResetGate, resetScope } from "@/lib/clear-reading";
import { useDraftValue } from "@/lib/settings-draft";

const TutorialPlayer = lazy(() => import("@/components/tutorials/tutorial-player").then((mod) => ({ default: mod.TutorialPlayer })));

function useTutorials() {
  return useSyncExternalStore(subscribeTutorials, tutorialProgress, tutorialProgress);
}

function useRequest() {
  return useSyncExternalStore(subscribeTutorials, tutorialRequest, tutorialRequest);
}

export function TutorialChrome() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const search = useRouterState({ select: (state) => state.location.searchStr });
  const progress = useTutorials();
  const request = useRequest();
  const pageId = tutorialForLocation(pathname, search);
  const ai = useAiEnabled();
  const guest = isGuestEmail(useCurrentUser()?.primaryEmail);
  const page = tutorialForReader(pageId ? tutorialById(pageId) : null, ai);
  const [openId, setOpenId] = useState<string | null>(null);
  const [welcome, setWelcome] = useState(false);

  useEffect(() => {
    if (!request.id) return;
    setOpenId(request.id);
    setWelcome(request.id === "welcome");
  }, [request]);

  const hint = Boolean(
    page &&
      !guest &&
      progress.suggestions &&
      progress.welcome !== "pending" &&
      !progress.hints[page.id] &&
      !isTutorialCurrent(progress, page.id, page.version) &&
      openId == null,
  );

  return (
    <>
      {page ? (
        <div className="relative">
          <button
            type="button"
            aria-label={`Open the ${page.title.replace(/^The\s+/, "")} guide`}
            title={`Open the ${page.title.replace(/^The\s+/, "")} guide`}
            className="grid size-8 shrink-0 place-items-center rounded-full text-muted transition-colors hover:text-fg"
            onClick={() => {
              setWelcome(false);
              setOpenId(page.id);
              updateTutorialProgress((current) => dismissHint(current, page.id));
            }}
          >
            <CircleHelp className="size-5" />
            {hint ? <span className="absolute right-1 top-1 size-1.5 rounded-full bg-fg" /> : null}
          </button>
        </div>
      ) : null}
      {openId && typeof document !== "undefined"
        ? createPortal(
            <Suspense fallback={null}>
              <TutorialPlayer
                id={openId}
                welcome={welcome && openId === "welcome"}
                onClose={() => {
                  const closing = openId;
                  setOpenId(null);
                  if (page && closing === page.id) updateTutorialProgress((current) => dismissHint(current, page.id));
                }}
              />
            </Suspense>,
            document.body,
          )
        : null}
    </>
  );
}

export function TutorialSettings() {
  const progress = useTutorials();
  const ai = useAiEnabled();
  const pages = pageTutorials().flatMap((tutorial) => {
    const visible = tutorialForReader(tutorial, ai);
    return visible ? [visible] : [];
  });
  const advanced = advancedTutorials().flatMap((tutorial) => {
    const visible = tutorialForReader(tutorial, ai);
    return visible ? [visible] : [];
  });
  const [suggestions, setSuggestionDraft] = useDraftValue("tutorial-suggestions", progress.suggestions, (on) => {
    updateTutorialProgress((current) => setSuggestions(current, on));
  });
  const resetGate = useRef(idleResetGate());
  const [resetOpen, setResetOpen] = useState(false);
  const guideReset = resetScope("tutorial-progress");
  const dismissGuideReset = () => {
    dismissReset(resetGate.current);
    setResetOpen(false);
  };
  const runGuideReset = () => {
    if (confirmReset(resetGate.current) !== "tutorial-progress") return;
    try {
      updateTutorialProgress(() => resetProgress());
    } finally {
      finishReset(resetGate.current);
      setResetOpen(false);
    }
  };
  return (
    <div className="grid gap-3 px-1 pb-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" className="rounded-full border border-border px-3 py-2 text-sm" onClick={() => requestTutorial("welcome")}>
          Replay Welcome Tutorial
        </button>
        <button
          type="button"
          className="rounded-full border border-border px-3 py-2 text-sm"
          onClick={() => {
            if (askReset(resetGate.current, "tutorial-progress")) setResetOpen(true);
          }}
        >
          Reset Tutorial Progress
        </button>
      </div>
      <label className="flex items-center justify-between gap-3 text-sm">
        <span>Show tutorial suggestions</span>
        <input
          type="checkbox"
          className="size-4 accent-current"
          checked={suggestions}
          onChange={(event) => setSuggestionDraft(event.target.checked)}
        />
      </label>
      <div>
        <p className="text-xs tracking-[0.14em] text-subtle uppercase">Browse all tutorials</p>
        <ul className="mt-2 grid gap-1">
          {[...pages, ...advanced].map((tutorial) => {
            const done = isTutorialCurrent(progress, tutorial.id, tutorial.version);
            return (
              <li key={tutorial.id}>
                <button type="button" className="flex w-full items-baseline justify-between gap-3 rounded-lg px-2 py-2 text-left hover:bg-surface" onClick={() => requestTutorial(tutorial.id)}>
                  <span>
                    <span className="block text-sm">{tutorial.title}</span>
                    <span className="block text-xs text-subtle">{tutorial.kind === "advanced" ? "Advanced" : "Page"} · {tutorial.description}</span>
                  </span>
                  <span className="shrink-0 text-xs text-subtle">{done ? "Done" : "New"}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      <Dialog open={resetOpen} onOpenChange={(next) => { if (!next) dismissGuideReset(); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{guideReset.title}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted">{guideReset.body}</p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" autoFocus onClick={dismissGuideReset}>Cancel</Button>
            <Button type="button" onClick={runGuideReset}>{guideReset.confirm}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
