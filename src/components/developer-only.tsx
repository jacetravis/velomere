"use client";

import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { isDeveloperEmail } from "@/lib/auth/developer";
import { useCurrentUserState } from "@/lib/auth/use-current-user";

/** Renders developer pages only for the developer account. Everyone else sees a lock. */
export function DeveloperOnly({ children }: { children: ReactNode }) {
  const { user, isPending } = useCurrentUserState();
  if (isPending) {
    return (
      <div className="grid min-h-dvh place-items-center bg-bg">
        <img src="/emblem.jpg" alt="" className="size-12 rounded-full opacity-80" />
      </div>
    );
  }
  if (!isDeveloperEmail(user?.primaryEmail)) {
    return (
      <AppShell>
        <h1 className="font-display text-4xl">Locked</h1>
        <p className="mt-2 text-sm text-subtle">This section stays closed for this account.</p>
      </AppShell>
    );
  }
  return children;
}
