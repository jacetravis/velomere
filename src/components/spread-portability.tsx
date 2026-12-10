"use client";

import { useState } from "react";
import { toast } from "sonner";
import { FilePicker } from "@/components/file-picker";
import { SpreadDiagram } from "@/components/spread-diagram";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { SpreadDefinition } from "@/lib/spreads/engine";
import { applyImportPlan, definitionFromPortable, exportDocument, parseSpreadFile, previewImport, spreadsEquivalent, type ImportAction, type ImportPreview, type SpreadFile } from "@/lib/spreads/portable";
import { factorySpreads, useSpreads } from "@/lib/spreads/store";

export function downloadSpreads(spreads: SpreadDefinition[], title: string) {
  if (!spreads.length || typeof document === "undefined") return;
  const blob = new Blob([JSON.stringify(exportDocument(spreads), null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const safe = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "spreads";
  link.href = url;
  link.download = `${safe}.spread.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function existingCopy(kind: ImportPreview["existing"], name?: string) {
  if (kind === "identical") return "This matches a spread already on this device. It can be skipped.";
  if (kind === "factory") return "This is a built-in spread. Import keeps a separate copy in My Spreads.";
  if (kind === "different") return `${name ?? "An editable spread"} already uses this identity and is different.`;
  return "This is not on this device yet.";
}

export function SpreadImportButton() {
  const custom = useSpreads((s) => s.custom);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [file, setFile] = useState<SpreadFile | null>(null);
  const [rows, setRows] = useState<{ id: string; action: ImportAction; preview: ImportPreview }[]>([]);
  const [busy, setBusy] = useState(false);
  const factoryIds = new Set(factorySpreads().map((spread) => spread.id));

  const close = () => {
    setOpen(false);
    setError("");
    setFile(null);
    setRows([]);
    setBusy(false);
  };

  const onFile = async (picked: File) => {
    setError("");
    setFile(null);
    setRows([]);
    let text = "";
    try {
      text = await picked.text();
    } catch {
      setError("That file could not be read.");
      return;
    }
    const parsed = parseSpreadFile(text);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    const previews = previewImport(parsed.file, { custom: useSpreads.getState().custom, factory: factorySpreads() });
    setFile(parsed.file);
    setRows(previews.map((preview) => ({
      id: preview.id,
      preview,
      action: preview.existing === "identical" ? "skip" : "keep",
    })));
  };

  const commit = () => {
    if (!file || busy) return;
    setBusy(true);
    try {
      const state = useSpreads.getState();
      const planned = applyImportPlan({
        custom: state.custom,
        factoryIds,
        file,
        choices: rows.map((row) => ({ id: row.id, action: row.action })),
      });
      if (!planned.ok) {
        setError(planned.error);
        return;
      }
      const before = new Map(state.custom.map((spread) => [spread.id, spread]));
      const changed = planned.spreads.filter((spread) => {
        const previous = before.get(spread.id);
        return !previous || !spreadsEquivalent(previous, spread);
      });
      if (!changed.length) {
        toast("Nothing new to import.");
        close();
        return;
      }
      const saved = state.importCustom(changed);
      if (saved.status !== "saved") {
        setError("Those spreads were not saved. The library is unchanged.");
        return;
      }
      const read = useSpreads.getState().custom;
      if (saved.ids.some((id) => !read.some((spread) => spread.id === id))) {
        setError("Those spreads were not saved. The library is unchanged.");
        return;
      }
      toast(saved.ids.length === 1 ? "Spread imported into My Spreads." : `${saved.ids.length} spreads imported into My Spreads.`);
      close();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button type="button" variant="secondary" onClick={() => setOpen(true)}>Import</Button>
      <Dialog open={open} onOpenChange={(next) => { if (!next) close(); }}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Import spreads</DialogTitle>
            <DialogDescription>A spread file is a layout, not a reading. Nothing is saved until you confirm.</DialogDescription>
          </DialogHeader>
          <FilePicker id="spread-import" accept="application/json,.json" label="Choose a spread file" onFile={(picked) => void onFile(picked)} />
          {error ? <p role="alert" className="text-sm text-subtle">{error}</p> : null}
          {file && !rows.length ? <p className="text-sm text-muted">That file has no spreads to import.</p> : null}
          <div className="grid gap-4">
            {rows.map((row) => {
              const portable = file?.spreads.find((item) => item.id === row.id);
              const picture = portable ? definitionFromPortable(portable, `preview-${row.id}`) : null;
              const canReplace = row.preview.existing === "different" && !factoryIds.has(row.id) && custom.some((item) => item.id === row.id);
              return (
                <article key={row.id} className="rounded-xl bg-bg p-3">
                  <p className="text-sm">{row.preview.name}</p>
                  <p className="mt-1 text-xs text-subtle">{row.preview.cards} {row.preview.cards === 1 ? "card" : "cards"} · Stack {Math.round(row.preview.waitingStack.x * 100)}% across, {Math.round(row.preview.waitingStack.y * 100)}% down</p>
                  <p className="mt-1 text-xs text-subtle">{row.preview.source}</p>
                  <p className="mt-1 text-xs text-muted">{existingCopy(row.preview.existing, row.preview.existingName)}</p>
                  <p className="mt-1 text-xs text-subtle">{row.preview.issues.length ? row.preview.issues.join(" ") : "No problems found."}</p>
                  {picture ? <SpreadDiagram spread={picture} className="mt-2 max-h-52" /> : null}
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button type="button" variant={row.action === "skip" ? "default" : "secondary"} onClick={() => setRows((current) => current.map((item) => item.id === row.id ? { ...item, action: "skip" } : item))}>Skip</Button>
                    <Button type="button" variant={row.action === "keep" ? "default" : "secondary"} onClick={() => setRows((current) => current.map((item) => item.id === row.id ? { ...item, action: "keep" } : item))}>Keep both</Button>
                    {canReplace ? <Button type="button" variant={row.action === "replace" ? "default" : "secondary"} onClick={() => setRows((current) => current.map((item) => item.id === row.id ? { ...item, action: "replace" } : item))}>Replace</Button> : null}
                  </div>
                </article>
              );
            })}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={close}>Cancel</Button>
            <Button type="button" disabled={!file || !rows.length || busy} onClick={commit}>Import</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
