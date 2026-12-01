"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { externalUrl } from "@/lib/links";

export function openExternal(href: string) {
  const url = externalUrl(href);
  if (!url) return;
  const opened = window.open(url, "_blank", "noopener,noreferrer");
  if (opened) return;
  const link = document.createElement("a");
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export function ExternalLink({
  href,
  children,
  className = "",
}: {
  href: string;
  children: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const url = externalUrl(href);
  if (!url) return <span className={className}>{children}</span>;
  return (
    <>
      <button
        type="button"
        className={`break-all text-left text-link underline decoration-link underline-offset-4 ${className}`}
        onClick={() => setOpen(true)}
      >
        {children}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Leave Velomere?</DialogTitle>
            <DialogDescription>This opens in your browser. Velomere stays open here.</DialogDescription>
          </DialogHeader>
          <p className="truncate text-sm text-subtle">{url}</p>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Stay
            </Button>
            <Button
              type="button"
              onClick={() => {
                openExternal(url);
                setOpen(false);
              }}
            >
              Open link
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
