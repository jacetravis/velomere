"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { listReferences, removeReference, saveReference, saveReferenceUrl } from "@/lib/reference/server";
import { extractDocument } from "@/lib/reference/extract";

export function ReferenceLibrary({ deckId, locked }: { deckId: number; locked: boolean }) {
  const queryClient = useQueryClient();
  const [note, setNote] = useState("");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const references = useQuery({
    queryKey: ["references", deckId],
    queryFn: () => listReferences({ data: { deckId } }),
  });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ["references", deckId] });
  const keep = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await work();
      refresh();
    } catch (error) {
      toast(error instanceof Error ? error.message : "That reference was not kept.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="mt-4 rounded-2xl border border-border p-4">
      <h2 className="font-display text-xl">Reference library</h2>
      <p className="mt-1 text-sm text-subtle">
        Optional notes, a text file, or a public page for this collection. Adding one does not study the cards and does not send it anywhere until you ask.
      </p>
      {locked ? null : (
        <div className="mt-3 grid gap-2">
          <label className="grid gap-1 text-sm">
            Note
            <textarea
              className="min-h-20 rounded-xl border border-border bg-bg px-3 py-2 text-sm"
              value={note}
              maxLength={4000}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
          <Button
            type="button"
            variant="secondary"
            disabled={busy || !note.trim()}
            onClick={() => void keep(async () => {
              await saveReference({ data: { deckId, kind: "note", name: "Note", text: note } });
              setNote("");
            })}
          >
            Add note
          </Button>
          <label className="grid gap-1 text-sm">
            Text file or text PDF
            <input
              type="file"
              accept=".txt,.md,.pdf,text/plain,application/pdf"
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (!file) return;
                void keep(async () => {
                  const bytes = new Uint8Array(await file.arrayBuffer());
                  const extracted = extractDocument(bytes, file.name);
                  if (extracted.status === "unavailable") throw new Error(extracted.note);
                  const text = extracted.pages.map((page) => page.text).join("\n\n");
                  await saveReference({ data: { deckId, kind: "document", name: file.name, text: text || extracted.note } });
                });
              }}
            />
          </label>
          <label className="grid gap-1 text-sm">
            Public https page
            <input
              className="h-11 rounded-xl border border-border bg-bg px-3 text-sm"
              value={url}
              placeholder="https://"
              onChange={(event) => setUrl(event.target.value)}
            />
          </label>
          <Button
            type="button"
            variant="secondary"
            disabled={busy || !url.trim()}
            onClick={() => void keep(async () => {
              await saveReferenceUrl({ data: { deckId, url } });
              setUrl("");
            })}
          >
            Add website
          </Button>
        </div>
      )}
      <ul className="mt-3 grid gap-2">
        {(references.data ?? []).map((reference) => (
          <li key={reference.id} className="rounded-xl border border-border px-3 py-2 text-sm">
            <p className="font-medium">{reference.name}</p>
            <p className="text-xs text-subtle">
              {reference.kind} · {reference.status}
              {reference.note ? ` · ${reference.note}` : ""}
            </p>
            {locked ? null : (
              <button
                type="button"
                className="mt-1 text-xs underline"
                onClick={() => void keep(() => removeReference({ data: { deckId, referenceId: reference.id } }))}
              >
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
