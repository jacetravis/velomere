/** Which guide belongs to a path. Technical routes return null. */
export function tutorialForLocation(pathname: string, search = ""): string | null {
  const path = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  if (path.startsWith("/api/") || path.startsWith("/cards/") || path.startsWith("/encounters/art") || path.startsWith("/auth/")) {
    return null;
  }
  if (path === "/login" || path === "/sign-in") return "arrival";
  if (path === "/") return "table";
  if (path === "/deck/bench") return "bench";
  if (/^\/deck\/spreads\/[^/]+\/edit$/.test(path)) return "spread-editor";
  if (/^\/deck\/spreads\/[^/]+$/.test(path)) return "spread";
  if (path === "/deck/spreads") return "spreads";
  if (path === "/deck") return "decks";
  if (path.startsWith("/deck/")) return "deck";
  if (path === "/encounters/personal") return "personal";
  if (/^\/encounters\/collection\/[^/]+$/.test(path)) return "collection";
  if (path === "/encounters") return "encounters";
  if (path.startsWith("/journal")) return "journal";
  if (path.startsWith("/guide")) return "guide";
  if (path.startsWith("/settings")) return "settings";
  if (path === "/solace") {
    const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
    if (params.get("draft") && params.get("card")) return "adoption";
    return "solace";
  }
  return null;
}

/** User-facing routes that must have a guide, and routes that must not. */
export const TUTORIAL_ROUTES: { path: string; search?: string; id: string | null }[] = [
  { path: "/", id: "table" },
  { path: "/deck", id: "decks" },
  { path: "/deck/", id: "decks" },
  { path: "/deck/bench", id: "bench" },
  { path: "/deck/spreads", id: "spreads" },
  { path: "/deck/spreads/one", id: "spread" },
  { path: "/deck/spreads/one/edit", id: "spread-editor" },
  { path: "/deck/fresh", id: "deck" },
  { path: "/encounters", id: "encounters" },
  { path: "/encounters/", id: "encounters" },
  { path: "/encounters/personal", id: "personal" },
  { path: "/encounters/collection/kept", id: "collection" },
  { path: "/encounters/art/picture", id: null },
  { path: "/journal", id: "journal" },
  { path: "/solace", id: "solace" },
  { path: "/solace", search: "draft=0123456789abcdef0123456789abcdef&card=abcdef0123456789abcdef0123456789", id: "adoption" },
  { path: "/guide", id: "guide" },
  { path: "/settings", id: "settings" },
  { path: "/login", id: "arrival" },
  { path: "/sign-in", id: "arrival" },
  { path: "/api/auth/session", id: null },
  { path: "/cards/owned/x/y", id: null },
];
