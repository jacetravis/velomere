"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { SaveButton } from "@/components/ui/button";
import { useDraftValue, useSettingsDraft } from "@/lib/settings-draft";
import { readArtPreferences, saveArtPreferences } from "@/lib/encounters/server";
import { freedomDescription } from "@/lib/encounters/interpretive-freedom.mjs";
import { ENCOUNTER_STYLE_CHOICES } from "@/lib/encounters/style-default.mjs";

const STYLES = ENCOUNTER_STYLE_CHOICES;

export function FreedomControl({
  id,
  value,
  onChange,
  hideNote = false,
}: {
  id: string;
  value: number;
  onChange: (level: number) => void;
  hideNote?: boolean;
}) {
  const desc = freedomDescription(value);
  return (
    <div className="grid gap-1">
      <div className="flex items-baseline justify-between gap-3">
        <label className="text-sm" htmlFor={id}>Interpretive freedom</label>
        <span className="text-sm">{desc.label} · {desc.level}</span>
      </div>
      <input
        id={id}
        className="h-11 w-full"
        type="range"
        min={0}
        max={100}
        step={1}
        value={value}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value}
        aria-valuetext={`${desc.label}, ${value}`}
        aria-describedby={`${id}-note`}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <div className="flex justify-between text-[11px] text-subtle">
        <span>0 Structural</span>
        <span>100 Intuitive</span>
      </div>
      {hideNote ? null : <p id={`${id}-note`} className="text-sm text-subtle">{desc.text}</p>}
    </div>
  );
}

export function ArtPreferences({ embedded = false }: { embedded?: boolean }) {
  const prefs = useQuery({ queryKey: ["art-preferences"], queryFn: () => readArtPreferences() });
  if (!prefs.data) return <p className="text-sm text-subtle">Loading art preferences…</p>;
  return <ArtPreferenceFields embedded={embedded} saved={prefs.data} />;
}

function ArtPreferenceFields({ embedded, saved }: { embedded: boolean; saved: { style: string; freedom: number } }) {
  const queryClient = useQueryClient();
  const session = useSettingsDraft();
  const [draft, setDraft, dirty] = useDraftValue(
    "art-preferences",
    saved,
    async (next) => {
      const value = await saveArtPreferences({ data: next });
      queryClient.setQueryData(["art-preferences"], value);
    },
    (left, right) => left.style === right.style && left.freedom === right.freedom,
  );
  const save = useMutation({
    mutationFn: (input: { style: string; freedom: number }) => saveArtPreferences({ data: input }),
    onSuccess: (value) => {
      queryClient.setQueryData(["art-preferences"], value);
      toast("Saved. Approved cards and locks were not changed.");
    },
    onError: (err: Error) => toast(err.message),
  });
  const label = STYLES.find((item) => item.id === draft.style)?.label ?? "Veiled Luminescence";
  const desc = freedomDescription(draft.freedom);
  const form = (
    <div className={embedded ? "mt-3 grid gap-3" : "mt-3 grid gap-3"}>
        <p className="text-sm text-subtle">Your default for companion art. A deck’s saved style still wins until you pick a style on that deck. Geometry stays. Locked cards stay locked. Saving this does not rewrite pictures you already approved. Codex of Becoming is personal and opt-in. Veiled Luminescence remains the default until you choose otherwise.</p>
      <label className="text-sm" htmlFor="reader-default-style">Default artistic style</label>
      <select
        id="reader-default-style"
        className="min-h-11 w-full rounded-xl border border-border bg-bg px-3 py-3"
        value={draft.style}
        onChange={(event) => setDraft({ ...draft, style: event.target.value })}
      >
        {STYLES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select>
      <FreedomControl id="reader-freedom" value={draft.freedom} onChange={(freedom) => setDraft({ ...draft, freedom })} />
      {session ? null : (
        <SaveButton dirty={dirty} pending={save.isPending} className="w-full sm:w-auto" onClick={() => save.mutate(draft)}>
          {save.isPending ? "Saving…" : "Save preferences"}
        </SaveButton>
      )}
    </div>
  );
  if (embedded) return form;
  return (
    <details className="mt-4 rounded-2xl bg-surface p-3">
      <summary className="flex min-h-11 cursor-pointer items-center text-sm">
        Art Preferences · {label} · {desc.label} {draft.freedom}
      </summary>
      {form}
    </details>
  );
}
