"use client";

import { Star } from "lucide-react";
import { cn } from "@/lib/utils";

export function FavoriteStar({
  on,
  onToggle,
  className,
}: {
  on: boolean;
  onToggle: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={on ? "Remove from Favorites" : "Add to Favorites"}
      className={cn(
        "absolute top-3 right-16 z-30 flex size-11 items-center justify-center rounded-full bg-black/55 text-white shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70",
        className,
      )}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onToggle();
      }}
    >
      <Star className="size-5" fill={on ? "currentColor" : "none"} strokeWidth={1.6} />
    </button>
  );
}
