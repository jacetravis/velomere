"use client";

import { useState } from "react";
import { buildIdentity } from "virtual:velomere-build-id";
import { buildIdView } from "@/lib/build-id";
import { Button } from "@/components/ui/button";

export function BuildIdentity() {
  const view = buildIdView(buildIdentity);
  const [note, setNote] = useState("");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(view.copyText);
      setNote("Build ID copied.");
    } catch {
      setNote("Select the fingerprint below and copy it.");
    }
  };
  return (
    <section aria-labelledby="build-id-heading" className="mt-6 border-t border-border pb-4 pt-4">
      <h2 id="build-id-heading" className="text-sm text-fg">Build</h2>
      <p className="mt-1 max-w-xl text-xs text-subtle">
        This is the source bundled into this copy. The source revision appears only when those files match a local Git commit. Nothing is looked up from a remote.
      </p>
      <dl className="mt-3 grid gap-2">
        <div>
          <dt className="text-xs text-subtle">Fingerprint</dt>
          <dd className="mt-1 select-all break-all font-mono text-xs text-fg" aria-label="Build fingerprint">{view.fingerprintLabel}</dd>
        </div>
        <div>
          <dt className="text-xs text-subtle">Source revision</dt>
          <dd className="mt-1 select-all break-all font-mono text-xs text-fg">{view.revisionLabel}</dd>
        </div>
      </dl>
      <Button type="button" variant="secondary" className="mt-3" onClick={() => void copy()} aria-describedby="build-id-copy-text">
        Copy build ID
      </Button>
      <p id="build-id-copy-text" className="sr-only">{view.copyText}</p>
      <p className="mt-2 min-h-4 text-xs text-subtle" role="status" aria-live="polite">{note}</p>
    </section>
  );
}
