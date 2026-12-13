"use client";

import { directTransferBlocker, scriptoriumHref } from "@/lib/bridge/contract";

export function ScriptoriumEntry() {
  return (
    <section className="mt-4 rounded-2xl border border-border p-4">
      <h2 className="font-display text-xl">Create a collection</h2>
      <p className="mt-1 text-sm text-subtle">
        Open The Scriptorium to prepare artwork, then bring the collection back with Export / Import. This page stays as you left it.
      </p>
      <a
        className="mt-3 inline-flex min-h-11 items-center rounded-xl border border-border px-4 text-sm"
        href={scriptoriumHref()}
      >
        Open The Scriptorium
      </a>
      <p className="mt-2 text-xs text-subtle">{directTransferBlocker()}</p>
    </section>
  );
}
