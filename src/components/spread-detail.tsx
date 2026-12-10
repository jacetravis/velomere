"use client";

import { useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SpreadDiagram, SpreadPreviewBody } from "@/components/spread-diagram";
import { downloadSpreads } from "@/components/spread-portability";
import { askReset, confirmReset, dismissReset, finishReset, idleResetGate, resetScope, type ResetKind } from "@/lib/clear-reading";
import { bindSpreadUndoToast } from "@/lib/spread-undo";
import { sourceLabel } from "@/lib/spreads/portable";
import { useSpreads } from "@/lib/spreads/store";

export function SpreadDetail({ spreadId }: { spreadId: string }) {
  const navigate = useNavigate();
  const spread = useSpreads((s) => s.effective(spreadId));
  const activeId = useSpreads((s) => s.activeSpreadId);
  const setActive = useSpreads((s) => s.setActive);
  const duplicate = useSpreads((s) => s.duplicate);
  const resetStandard = useSpreads((s) => s.resetStandard);
  const removeCustom = useSpreads((s) => s.removeCustom);
  const modified = useSpreads((s) => !!s.overlays[spreadId]);
  const [confirm, setConfirm] = useState<ResetKind | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const gate = useRef(idleResetGate());
  const closeConfirm = () => {
    dismissReset(gate.current);
    setConfirm(null);
  };
  const runConfirm = () => {
    const kind = confirmReset(gate.current);
    if (kind == null || !spread) return;
    try {
      if (kind === "custom-spread") {
        const token = removeCustom(spread.id);
        if (!token) {
          toast("That spread was not removed. It is still here.");
          return;
        }
        void navigate({ to: "/deck/spreads" });
        bindSpreadUndoToast(
            token,
            (current) => toast("Custom spread removed.", {
              action: {
                label: "Undo",
                onClick: () => {
                  if (!useSpreads.getState().undoRemovedCustom(current)) toast("That spread was not restored.");
                },
              },
            }),
            (id) => toast.dismiss(id),
        );
      } else if (kind === "spread-overlay") {
        resetStandard(spread.id);
        setConfirm(null);
      }
    } finally {
      finishReset(gate.current);
    }
  };
  if (!spread) {
    return (
      <AppShell>
        <p className="mt-8 text-sm text-muted">That spread is gone.</p>
        <Button asChild className="mt-4" variant="secondary"><Link to="/deck/spreads">Back to spreads</Link></Button>
      </AppShell>
    );
  }
  const custom = spread.categoryId === "my-spreads";
  return (
    <AppShell>
      <Button asChild variant="ghost" className="mb-3"><Link to="/deck/spreads">Spreads</Link></Button>
      <h1 className="font-display text-4xl">{spread.name}</h1>
      <p className="mt-3 max-w-lg text-sm leading-relaxed text-muted">{spread.description}</p>
      <p className="mt-2 text-sm text-fg">Opening question: {spread.openingQuestion}</p>
      {spread.source ? <p className="mt-2 text-xs text-subtle">{sourceLabel(spread.source)}</p> : null}
      {spread.groups?.length ? (
        <ul className="mt-3 grid gap-1 text-sm text-muted">
          {spread.groups.map((group) => (
            <li key={group.cards.join("-")}>Cards {group.cards.join(", ")}: {group.meaning}</li>
          ))}
        </ul>
      ) : null}
      <p className="mt-1 text-xs text-subtle">{activeId === spread.id ? "This is the active spread." : "Not the active spread."}</p>
      <SpreadDiagram spread={spread} className="mt-6" />
      <ol className="mt-6 grid gap-3">
        {spread.positions.map((position) => (
          <li key={position.id} className="rounded-xl bg-surface p-4">
            <p className="text-sm">{position.order}. {position.name} · {position.rotationDeg}°</p>
            <p className="mt-1 text-sm text-muted">{position.question}</p>
            <p className="mt-1 text-xs text-subtle">{position.meaningApplication}</p>
          </li>
        ))}
      </ol>
      <div className="mt-6 flex flex-wrap gap-2">
        {custom ? <Button type="button" variant="secondary" onClick={() => setPreviewing(true)}>Preview</Button> : null}
        <Button type="button" onClick={() => setActive(spread.id)} disabled={activeId === spread.id}>Make active</Button>
        <Button type="button" variant="secondary" onClick={() => void navigate({ to: "/deck/spreads/$spreadId/edit", params: { spreadId: spread.id } })}>Edit</Button>
        <Button type="button" variant="secondary" onClick={() => downloadSpreads([spread], spread.name)}>Export</Button>
        <Button type="button" variant="secondary" onClick={() => {
          const id = duplicate(spread.id);
          if (id) void navigate({ to: "/deck/spreads/$spreadId", params: { spreadId: id } });
        }}>Duplicate</Button>
        {modified && !custom ? <Button type="button" variant="secondary" onClick={() => { if (askReset(gate.current, "spread-overlay")) setConfirm("spread-overlay"); }}>Reset to original</Button> : null}
        {custom ? <Button type="button" variant="secondary" onClick={() => { if (askReset(gate.current, "custom-spread")) setConfirm("custom-spread"); }}>Delete</Button> : null}
      </div>
      <Dialog open={previewing} onOpenChange={setPreviewing}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Preview {spread.name}</DialogTitle>
            <DialogDescription>This does not select the spread or start a reading.</DialogDescription>
          </DialogHeader>
          <SpreadPreviewBody spread={spread} />
          <DialogFooter>
            <Button type="button" variant="ghost" autoFocus onClick={() => setPreviewing(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={confirm != null} onOpenChange={(open) => { if (!open) closeConfirm(); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{confirm ? resetScope(confirm).title : "Reset"}</DialogTitle>
            <DialogDescription>
              {confirm ? resetScope(confirm).body : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" autoFocus onClick={closeConfirm}>Cancel</Button>
            <Button type="button" onClick={runConfirm}>{confirm ? resetScope(confirm).confirm : "Reset"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
