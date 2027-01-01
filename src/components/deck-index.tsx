"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Check, Pencil } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { DeckSections } from "@/components/deck-sections";
import { DeckTabs } from "@/components/deck-tabs";
import { ConsentChecks, requestUploadConsent } from "@/components/upload-consent";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { isDeveloperEmail } from "@/lib/auth/developer";
import { isGuestEmail } from "@/lib/auth/guest";
import { useAiEnabled } from "@/lib/ai/client";
import { StudyInvite, studyOfferFor } from "@/components/study-solace";
import { studyCardFromRecord, templatePlaceholderFields } from "@/lib/study/adapt";
import { attachStudyNotes, beginStudy, rememberPlaceholders } from "@/lib/study/server";
import type { ImportChoice } from "@/lib/study/import-study";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createDeck, deleteDeck, importNewDeck, listCards, listDecks, stageDeckImport, type DeckRecord } from "@/lib/cards/server";
import { fileToDataUrl } from "@/lib/cards/image";
import { importDeckFile, shownImportError } from "@/lib/cards/zip";
import { DeckImportChoice } from "@/components/deck-import-choice";
import { artFromUrl, classifyDeckImport, contentCard, createDeckImportGate, IMPORT_REQUEST_BUDGET, importFailureMessage, splitImportCards, type DeckContentCard, type DeckImportVerdict, type ExistingDeck } from "@/lib/cards/deck-import-guard";
import { isSuit } from "@/lib/cards/types";
import { DEFAULT_LIBRARY_SLUG, LIBRARY, LIBRARY_LOOK_STAMP, libraryByName, libraryBySlug } from "@/lib/cards/library";
import { FAVORITES_DECK_ID } from "@/lib/collections/favorites";
import type { UploadConsent } from "@/lib/consent";
import { DEFAULT_LOOK, applyStarterDecks, completeLook, useJournal, BUILTIN_SECTION_TITLES, cleanCollectionLayout } from "@/lib/journal/store";
import { DECK_BACKS, FRESH_DECK_BACK } from "@/lib/deck-backs";
import { deleteEncounterCollection } from "@/lib/encounters/server";

function pinnedRank(deck: DeckRecord) {
  if (!deck.locked) return null;
  const name = deck.name.trim().toLowerCase();
  if (name === "velomere") return 0;
  const spec = (deck.catalogSlug ? libraryBySlug(deck.catalogSlug) : undefined) ?? libraryByName(deck.name);
  if (!spec) return null;
  const index = LIBRARY.findIndex((item) => item.slug === spec.slug);
  return index >= 0 ? index + 1 : null;
}

export function DeckIndex() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const deckLooks = useJournal((s) => s.deckLooks);
  const deckOrder = useJournal((s) => s.deckOrder);
  const collectionSections = useJournal((s) => s.collectionSections ?? []);
  const collectionSectionOrder = useJournal((s) => s.collectionSectionOrder ?? []);
  const setDeckOrder = useJournal((s) => s.setDeckOrder);
  const ensureActiveLook = useJournal((s) => s.ensureActiveLook);
  const saveDeckLook = useJournal((s) => s.saveDeckLook);
  const setActiveDeckId = useJournal((s) => s.setActiveDeckId);
  const { user } = useCurrentUserState();
  const aiOn = useAiEnabled();
  const { data: decks, isLoading, isError, refetch } = useQuery({
    queryKey: ["decks"],
    queryFn: () => listDecks(),
    refetchOnMount: "always",
    enabled: user !== null,
  });

  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [home, setHome] = useState("yours");
  const [theming, setTheming] = useState(false);
  const [back, setBack] = useState(FRESH_DECK_BACK);
  const [terms, setTerms] = useState(false);
  const [rights, setRights] = useState(false);
  const [dragId, setDragId] = useState<number | null>(null);
  const [overTrash, setOverTrash] = useState(false);
  const [liveIds, setLiveIds] = useState<number[] | null>(null);
  const [pendingDelete, setPendingDelete] = useState<DeckRecord | null>(null);
  const [arranging, setArranging] = useState(false);
  const [importingZip, setImportingZip] = useState(false);
  const [pendingImport, setPendingImport] = useState<null | {
    attemptId: string;
    name: string;
    cards: DeckContentCard[];
    rows: {
      name: string;
      suit: string;
      rank: string;
      keywords: string;
      upright: string;
      reversed: string;
      imageUrl: string | null;
      sortOrder?: number;
      imageScale?: number;
      imageScaleX?: number | null;
      imageX?: number;
      imageY?: number;
      imageRadius?: number;
      learnUrl?: string | null;
    }[];
    archive: Awaited<ReturnType<typeof importDeckFile>>;
    verdict: DeckImportVerdict;
    chosen: "import" | "keep-both" | null;
    awaitingStudy?: boolean;
  }>(null);
  const importGate = useRef(createDeckImportGate());
  const importingRef = useRef(false);
  const zipInput = useRef<HTMLInputElement>(null);
  const arrangeControls = useRef<{ startArrange: () => void; finishArrange: () => void } | null>(null);
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({});
  const [pendingCollection, setPendingCollection] = useState<{ id: string; name: string } | null>(null);
  const liveRef = useRef<number[] | null>(null);
  const suppress = useRef(false);
  const trashRef = useRef<HTMLDivElement>(null);
  const keepName = useRef(false);
  const dragRef = useRef<number | null>(null);
  const orderedRef = useRef<DeckRecord[]>([]);
  const gridRef = useRef<HTMLDivElement>(null);
  const floatRef = useRef<HTMLDivElement>(null);
  const liftRef = useRef({ width: 0, height: 0, grabX: 0, grabY: 0 });
  const hoverRef = useRef(18);
  const placeRef = useRef(new Map<number, DOMRect>());

  useEffect(() => {
    if (!decks) return;
    applyStarterDecks(decks);
    const active = decks.find((item) => item.active);
    if (active) ensureActiveLook(active.id);
  }, [decks, ensureActiveLook, LIBRARY_LOOK_STAMP]);

  const sectionChoices = useMemo(() => {
    const clean = cleanCollectionLayout(collectionSections, collectionSectionOrder);
    const names = new Map(clean.sections.map((section) => [section.id, section.name]));
    const developer = isDeveloperEmail(user?.primaryEmail);
    return clean.order
      .filter((id) => developer || id !== "velomere")
      .map((id) => ({ id, name: BUILTIN_SECTION_TITLES[id] ?? names.get(id) ?? "Section" }));
  }, [collectionSections, collectionSectionOrder, user?.primaryEmail]);

  const ordered = useMemo(() => {
    const list = [...(decks ?? [])];
    const pinned = list
      .filter((deck) => pinnedRank(deck) != null)
      .sort((a, b) => (pinnedRank(a) ?? 0) - (pinnedRank(b) ?? 0) || a.id - b.id);
    const pinnedIds = new Set(pinned.map((deck) => deck.id));
    const rest = list.filter((deck) => !pinnedIds.has(deck.id));
    const rank = new Map((deckOrder ?? []).map((id, index) => [id, index]));
    rest.sort((a, b) => {
      if (!deckOrder?.length) return a.id - b.id;
      const ar = rank.has(a.id) ? rank.get(a.id)! : 10000 + a.id;
      const br = rank.has(b.id) ? rank.get(b.id)! : 10000 + b.id;
      return ar - br;
    });
    return [...pinned, ...rest];
  }, [decks, deckOrder]);
  orderedRef.current = ordered;

  const shown = useMemo(() => {
    if (!liveIds) return ordered;
    const byId = new Map(ordered.map((deck) => [deck.id, deck]));
    return liveIds.map((id) => byId.get(id)).filter((deck): deck is DeckRecord => !!deck);
  }, [ordered, liveIds]);

  const orderKey = shown.map((deck) => deck.id).join(",");
  useLayoutEffect(() => {
    const nodes = gridRef.current?.querySelectorAll<HTMLElement>("[data-deck-id]");
    if (!nodes) return;
    const next = new Map<number, DOMRect>();
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    nodes.forEach((node) => {
      const id = Number(node.getAttribute("data-deck-id"));
      const rect = node.getBoundingClientRect();
      const prev = placeRef.current.get(id);
      if (prev && id !== dragRef.current) {
        const dx = prev.left - rect.left;
        const dy = prev.top - rect.top;
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
          node.animate(
            [
              { transform: `translate(${dx}px, ${dy}px)` },
              { transform: "translate(0px, 0px)" },
            ],
            { duration: reduce ? 0 : 480, easing: "cubic-bezier(0.22, 1.35, 0.32, 1)" },
          );
        }
      }
      next.set(id, rect);
    });
    placeRef.current = next;
  }, [orderKey]);

  const create = useMutation({
    mutationFn: (input: { name: string; back: string; consent: UploadConsent; section: string }) => createDeck({ data: { name: input.name } }),
    onSuccess: (deck, input) => {
      useJournal.getState().setDeckConsent(deck.id, input.consent);
      saveDeckLook(deck.id, { ...DEFAULT_LOOK, cardBack: input.back });
      const current = useJournal.getState().deckOrder ?? [];
      const visual = current.length ? current : ordered.map((item) => item.id);
      setDeckOrder([...visual.filter((id) => id !== deck.id), deck.id]);
      if (input.section && input.section !== "yours") useJournal.getState().setDeckSection(deck.id, input.section);
      void queryClient.invalidateQueries({ queryKey: ["decks"] });
      setNaming(false);
      setTheming(false);
      setName("");
      setBack(FRESH_DECK_BACK);
      void navigate({ to: "/deck/$deckId", params: { deckId: String(deck.id) } });
    },
    onError: (err: Error) => toast(err.message),
  });

  const comparableDecks = async (): Promise<ExistingDeck[]> => {
    const rows = await listDecks();
    const found: ExistingDeck[] = [];
    for (const deck of rows) {
      try {
        const listed = await listCards({ data: { deckId: deck.id, compare: true } });
        found.push({
          id: deck.id,
          name: deck.name,
          locked: deck.locked,
          cards: listed.map((card) =>
            contentCard({
              ...card,
              art: card.imageMark ? { state: "bytes", mark: card.imageMark } : artFromUrl(card.imageUrl),
            }),
          ),
        });
      } catch {
        found.push({ id: deck.id, name: deck.name, locked: deck.locked, cards: null });
      }
    }
    return found;
  };

  const uploadZip = async (file: File) => {
    if (!file.name.toLowerCase().endsWith(".zip")) {
      toast("Choose a deck .zip. A spreadsheet is uploaded from inside a deck. A table backup is restored from Settings. Nothing was added.");
      return;
    }
    const deckName = file.name.replace(/\.zip$/i, "").trim().slice(0, 60) || "Deck";
    if (deckName.toLowerCase() === "velomere") {
      toast("Velomere is already on the Decks page. Nothing was changed.");
      return;
    }
    if (importingRef.current || pendingImport) return;
    importingRef.current = true;
    setImportingZip(true);
    try {
      const archive = await importDeckFile(new Uint8Array(await file.arrayBuffer()));
      const rows = [];
      for (const draft of archive.cards) {
        let imageUrl: string | null = null;
        if (draft.image) {
          try {
            imageUrl = await fileToDataUrl(new File([draft.image.bytes], draft.image.name, { type: draft.image.type }));
          } catch {
            toast("A picture in that file could not be read. Nothing was changed.");
            return;
          }
        }
        rows.push({
          name: draft.name,
          suit: draft.suit,
          rank: draft.rank,
          keywords: draft.keywords,
          upright: draft.upright,
          reversed: draft.reversed,
          imageUrl,
          sortOrder: draft.sortOrder,
          imageScale: draft.imageScale,
          imageScaleX: draft.imageScaleX ?? null,
          imageX: draft.imageX,
          imageY: draft.imageY,
          imageRadius: draft.imageRadius,
          learnUrl: draft.learnUrl || null,
        });
      }
      const cards = rows.map((row) => contentCard({ ...row, art: artFromUrl(row.imageUrl) }));
      let existing: ExistingDeck[];
      try {
        existing = await comparableDecks();
      } catch {
        setPendingImport({ attemptId: crypto.randomUUID(), name: deckName, cards, rows, archive, verdict: { kind: "ambiguous", cause: "unreadable" }, chosen: null, awaitingStudy: false });
        return;
      }
      const verdict = classifyDeckImport(existing, { name: deckName, cards });
      const attemptId = crypto.randomUUID();
      const offer = studyOfferFor(rows, aiOn, true);
      if (verdict.kind !== "fresh") {
        setPendingImport({ attemptId, name: deckName, cards, rows, archive, verdict, chosen: null, awaitingStudy: false });
        return;
      }
      if (offer.show) {
        setPendingImport({ attemptId, name: deckName, cards, rows, archive, verdict, chosen: "import", awaitingStudy: true });
        return;
      }
      await commitZip(attemptId, "import", deckName, cards, rows, archive, "manual");
    } catch (err) {
      toast(shownImportError(err, "That deck was not imported. Nothing was changed. Try again."));
    } finally {
      importingRef.current = false;
      setImportingZip(false);
      if (zipInput.current) zipInput.current.value = "";
    }
  };

  const commitZip = async (
    attemptId: string,
    decision: "skip" | "import" | "keep-both",
    deckName: string,
    cards: DeckContentCard[],
    rows: NonNullable<typeof pendingImport>["rows"],
    archive: Awaited<ReturnType<typeof importDeckFile>>,
    studyChoice: ImportChoice,
  ) => {
    if (decision !== "skip") {
      const consent = await requestUploadConsent();
      if (!consent) return;
      const known = new Set((await listDecks().catch(() => [])).map((deck) => deck.id));
      let outcome = await importGate.current.commit({
        attemptId,
        decision,
        incoming: { name: deckName, cards },
        writer: {
          commitAtomic: async ({ decision: chosen, incoming }) => {
            const batches = splitImportCards(rows);
            const single = batches.length === 1 && JSON.stringify(batches[0]).length <= IMPORT_REQUEST_BUDGET;
            if (single) {
              return importNewDeck({ data: { decision: chosen, name: incoming.name, cards: rows, about: archive.about } });
            }
            for (let seq = 0; seq < batches.length; seq += 1) {
              await stageDeckImport({ data: { attemptId, seq, cards: batches[seq] } });
            }
            return importNewDeck({ data: { decision: chosen, name: incoming.name, attemptId, parts: batches.length, about: archive.about } });
          },
        },
      });
      if (!outcome.wrote || outcome.deckId == null) {
        const saved = (await listDecks().catch(() => [])).find(
          (deck) => !known.has(deck.id) && deck.name.trim().toLowerCase().replace(/\s+/g, " ") === deckName.trim().toLowerCase().replace(/\s+/g, " "),
        );
        if (saved) {
          outcome = { wrote: true, partial: false, reason: "created", deckId: saved.id, replay: false };
        } else if (outcome.verdict && outcome.verdict.kind !== "fresh") {
          setPendingImport({ attemptId, name: deckName, cards, rows, archive, verdict: outcome.verdict, chosen: decision, awaitingStudy: false });
          return;
        } else if (outcome.reason === "name-taken" || outcome.reason === "protected") {
          toast("A deck already has that name. Nothing was replaced.");
          return;
        } else {
          toast(importFailureMessage(outcome.failure));
          setPendingImport({
            attemptId,
            name: deckName,
            cards,
            rows,
            archive,
            verdict: { kind: "fresh" },
            chosen: decision,
            awaitingStudy: false,
          });
          return;
        }
      }
      let localNote = "";
      const importedId = outcome.deckId;
      if (importedId == null) return;
      try {
      const journal = useJournal.getState();
      journal.setDeckConsent(importedId, consent);
      if (archive.about && outcome.reason === "created") journal.rememberDeckAbout(importedId, archive.about);
      for (const suit of archive.settings?.customSuits ?? []) journal.rememberSuit(suit);
      for (const draft of archive.cards) {
        if (draft.suit && !isSuit(draft.suit)) journal.rememberSuit(draft.suit);
        journal.setCardConsent(importedId, draft.name, consent);
      }
      const settings = archive.settings;
      let cardBack: string | null = null;
      let tableImage: string | null = null;
      if (settings?.cardBack) {
        try {
          cardBack = await fileToDataUrl(new File([settings.cardBack.bytes], settings.cardBack.name, { type: settings.cardBack.type }), 480);
        } catch {
          cardBack = null;
        }
      }
      if (settings?.tableImage) {
        try {
          tableImage = await fileToDataUrl(new File([settings.tableImage.bytes], settings.tableImage.name, { type: settings.tableImage.type }), 1280);
        } catch {
          tableImage = null;
        }
      }
      const stockPath = settings?.stockBackPath ?? null;
      let stockBack: string | null = stockPath;
      if (settings?.stockBack) {
        try {
          stockBack = await fileToDataUrl(new File([settings.stockBack.bytes], settings.stockBack.name, { type: settings.stockBack.type }), 480);
        } catch {
          stockBack = stockPath;
        }
      }
      journal.commitDeckLook(
        importedId,
        completeLook({
          ...(settings
            ? {
                edge: settings.edge,
                edgeColor: settings.edgeColor,
                edgeSat: settings.edgeSat,
                edgeLight: settings.edgeLight,
                cardThickness: settings.cardThickness,
                cardRadius: settings.cardRadius,
                cardWidth: settings.cardWidth,
                cardLength: settings.cardLength,
                cardLocked: settings.cardLocked,
                cardTemplate: settings.cardTemplate,
                backX: settings.backX,
                backY: settings.backY,
                backScale: settings.backScale,
                backRotate: settings.backRotate,
                tableX: settings.tableX,
                tableY: settings.tableY,
                tableScale: settings.tableScale,
                tableRotate: settings.tableRotate,
                tableColor: settings.tableColor,
                tableSat: settings.tableSat,
                tableLight: settings.tableLight,
                tableContrast: settings.tableContrast,
                tableVignette: settings.tableVignette,
                deckScale: settings.deckScale,
              }
            : {}),
          cardBack: cardBack ?? FRESH_DECK_BACK,
          ...(stockBack != null ? { stockBack } : {}),
          tableImage,
        }),
      );
      if (settings?.tablePrefs) journal.saveTableDefaults({ deckId: importedId, deck: settings.tablePrefs });
      const current = journal.deckOrder ?? [];
      journal.setDeckOrder([...current.filter((id) => id !== importedId), importedId]);
      if (home !== "yours") journal.setDeckSection(importedId, home);
      } catch {
        localNote = " The deck was saved. Its local table settings were not kept.";
      }
      try {
        const placeholders = rows.flatMap((row) => {
          const card = studyCardFromRecord({ ...row, id: "row", imageUrl: row.imageUrl });
          const fields = templatePlaceholderFields(card);
          return fields.length && card.artworkKey !== "none" ? [{ artworkKey: card.artworkKey, placeholderFields: fields }] : [];
        });
        if (placeholders.length) await rememberPlaceholders({ data: { deckId: importedId, cards: placeholders } });
        if (archive.studyText) await attachStudyNotes({ data: { deckId: importedId, note: archive.studyText } });
      } catch {
        localNote += " Study notes from the file were not kept.";
      }
      if (studyChoice !== "manual") {
        try {
          await beginStudy({ data: { deckId: importedId, mode: studyChoice, expectedAccount: user?.id ?? "" } });
          sessionStorage.setItem("solace-study-autostart", JSON.stringify({ deckId: importedId, accountId: user?.id ?? "" }));
        } catch {
          localNote += " Study did not start. The deck is still here.";
        }
      }
      void queryClient.invalidateQueries({ queryKey: ["decks"] });
      setNaming(false);
      setName("");
      setPendingImport(null);
      const note = archive.warnings[0];
      const more = archive.warnings.length > 1 ? ` ${archive.warnings.length - 1} more notes were not shown here.` : "";
      toast(note ? `${deckName} imported. ${note}${more}${localNote}` : `${deckName} imported.${localNote}`);
      void navigate({ to: "/deck/$deckId", params: { deckId: String(importedId) } });
      return;
    }
    await importGate.current.commit({
      attemptId,
      decision: "skip",
      incoming: { name: deckName, cards },
      writer: {
        commitAtomic: async () => {
          throw new Error("Skip does not write a deck.");
        },
      },
    });
    setPendingImport(null);
    toast("Nothing was changed.");
  };

  const remove = useMutation({
    mutationFn: (deck: DeckRecord) => deleteDeck({ data: { id: deck.id } }),
    onSuccess: (_result, deck) => {
      const current = liveRef.current ?? useJournal.getState().deckOrder ?? [];
      setDeckOrder(current.filter((id) => id !== deck.id));
      liveRef.current = null;
      setLiveIds(null);
      setPendingDelete(null);
      if (deck.active && useJournal.getState().activeDeckId !== FAVORITES_DECK_ID) {
        const fallback =
          decks?.find((item) => item.catalogSlug === DEFAULT_LIBRARY_SLUG && item.id !== deck.id) ??
          decks?.find((item) => item.locked && item.id !== deck.id);
        if (fallback) setActiveDeckId(fallback.id);
      }
      void queryClient.invalidateQueries({ queryKey: ["decks"] });
      void queryClient.invalidateQueries({ queryKey: ["cards"] });
      toast("Deck deleted");
    },
    onError: (err: Error) => toast(err.message),
  });

  const removeCollection = useMutation({
    mutationFn: (deck: { id: string }) => deleteEncounterCollection({ data: { id: deck.id } }),
    onSuccess: () => {
      setPendingCollection(null);
      void queryClient.invalidateQueries({ queryKey: ["encounter-collections"] });
      void queryClient.invalidateQueries({ queryKey: ["decks"] });
      toast("Deck deleted");
    },
    onError: (err: Error) => toast(err.message),
  });

  const rememberLive = (ids: number[]) => {
    liveRef.current = ids;
    setLiveIds(ids);
  };

  const onTilePointerDown = (event: ReactPointerEvent<HTMLDivElement>, deckId: number) => {
    if (event.button !== 0 || dragRef.current != null) return;
    const held = orderedRef.current.find((item) => item.id === deckId);
    const locked = !!held?.locked;
    const startX = event.clientX;
    const startY = event.clientY;
    const pointerId = event.pointerId;
    const target = event.currentTarget;
    let mode: "pending" | "drag" | "scroll" = "pending";
    let tx = startX;
    let ty = startY;
    let cx = startX;
    let cy = startY;
    let lift = 0;
    let raf = 0;
    const stopLift = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    };
    const tick = () => {
      const node = floatRef.current;
      const box = liftRef.current;
      if (node && box.width) {
        const vx = tx - cx;
        cx += vx * 0.28;
        cy += (ty - cy) * 0.28;
        lift += (hoverRef.current - lift) * 0.2;
        const tilt = Math.max(-7, Math.min(7, vx * 0.12));
        node.style.opacity = "1";
        node.style.transform = `translate3d(${cx - box.grabX}px, ${cy - box.grabY - lift}px, 0) rotate(${tilt}deg) scale(1.045)`;
      }
      raf = requestAnimationFrame(tick);
    };
    let dwellTimer: number | null = null;
    let pendingOver = Number.NaN;
    let timer: number | null = null;

    const stop = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (dwellTimer != null) window.clearTimeout(dwellTimer);
      if (timer != null) window.clearTimeout(timer);
      timer = null;
      stopLift();
      target.style.touchAction = "";
    };
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (mode === "pending") {
        const distance = Math.hypot(ev.clientX - startX, ev.clientY - startY);
        if (distance > 8) {
          if (timer != null) window.clearTimeout(timer);
          timer = null;
          mode = "scroll";
          suppress.current = true;
        }
        return;
      }
      if (mode === "scroll") return;
      ev.preventDefault();
      tx = ev.clientX;
      ty = ev.clientY;
      const trash = trashRef.current?.getBoundingClientRect();
      const onTrash =
        !!trash &&
        ev.clientX >= trash.left &&
        ev.clientX <= trash.right &&
        ev.clientY >= trash.top &&
        ev.clientY <= trash.bottom;
      setOverTrash(onTrash);
      hoverRef.current = onTrash ? 4 : 18;
      if (onTrash) return;
      let overId = Number.NaN;
      for (const tile of document.querySelectorAll<HTMLElement>("[data-deck-id]")) {
        const id = Number(tile.getAttribute("data-deck-id"));
        if (!Number.isFinite(id) || id === deckId) continue;
        const rect = tile.getBoundingClientRect();
        if (
          ev.clientX >= rect.left &&
          ev.clientX <= rect.right &&
          ev.clientY >= rect.top &&
          ev.clientY <= rect.bottom
        ) {
          overId = id;
          break;
        }
      }
      if (!Number.isFinite(overId)) {
        if (dwellTimer != null) window.clearTimeout(dwellTimer);
        dwellTimer = null;
        pendingOver = Number.NaN;
        return;
      }
      if (pendingOver === overId) return;
      pendingOver = overId;
      if (dwellTimer != null) window.clearTimeout(dwellTimer);
      dwellTimer = window.setTimeout(() => {
        dwellTimer = null;
        if (pendingOver !== overId) return;
        const ids = [...(liveRef.current ?? orderedRef.current.map((item) => item.id))];
        const from = ids.indexOf(deckId);
        const to = ids.indexOf(overId);
        const lockedIds = new Set(orderedRef.current.filter((item) => item.locked).map((item) => item.id));
        if (from < 0 || to < 0 || from === to || lockedIds.has(overId) || lockedIds.has(deckId)) return;
        ids.splice(from, 1);
        ids.splice(to, 0, deckId);
        rememberLive(ids);
      }, 280);
    };
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (timer != null) window.clearTimeout(timer);
      stop();
      if (ev.type === "pointercancel") {
        dragRef.current = null;
        setDragId(null);
        setOverTrash(false);
        liveRef.current = null;
        setLiveIds(null);
        suppress.current = true;
        window.setTimeout(() => {
          suppress.current = false;
        }, 400);
        return;
      }
      if (mode === "scroll") {
        suppress.current = true;
        window.setTimeout(() => {
          suppress.current = false;
        }, 400);
        return;
      }
      if (mode !== "drag") {
        suppress.current = true;
        window.setTimeout(() => {
          suppress.current = false;
        }, 400);
        void navigate({ to: "/deck/$deckId", params: { deckId: String(deckId) } });
        return;
      }
      const trash = trashRef.current?.getBoundingClientRect();
      const onTrash =
        !!trash &&
        ev.clientX >= trash.left &&
        ev.clientX <= trash.right &&
        ev.clientY >= trash.top &&
        ev.clientY <= trash.bottom;
      dragRef.current = null;
      setDragId(null);
      setOverTrash(false);
      const deck = orderedRef.current.find((item) => item.id === deckId);
      if (onTrash) {
        if (deck?.locked) {
          toast(deck.name.trim().toLowerCase() === "velomere" ? "The Velomere deck stays." : "This deck stays.");
          liveRef.current = null;
          setLiveIds(null);
        } else if (deck) {
          setPendingDelete(deck);
        }
      } else if (liveRef.current) {
        setDeckOrder(liveRef.current);
        liveRef.current = null;
        setLiveIds(null);
      }
      window.setTimeout(() => {
        suppress.current = false;
      }, 400);
    };
    if (!locked) {
      timer = window.setTimeout(() => {
        timer = null;
        if (mode !== "pending") return;
        mode = "drag";
        suppress.current = true;
        dragRef.current = deckId;
        const rect = target.getBoundingClientRect();
        liftRef.current = {
          width: rect.width,
          height: rect.height,
          grabX: startX - rect.left,
          grabY: startY - rect.top,
        };
        hoverRef.current = 18;
        lift = 0;
        target.style.touchAction = "none";
        window.removeEventListener("pointermove", onMove);
        window.addEventListener("pointermove", onMove, { passive: false });
        rememberLive(orderedRef.current.map((item) => item.id));
        setDragId(deckId);
        try {
          target.setPointerCapture(pointerId);
        } catch {
          /* pointer already released */
        }
        raf = requestAnimationFrame(tick);
      }, 180);
    }
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  return (
    <AppShell>
      <DeckTabs current="collection" />
      <div className="mt-6 flex items-center justify-between gap-3">
        <h1 className="font-display text-4xl font-medium tracking-tight">Deck Collection</h1>
        <button
          type="button"
          aria-label={arranging ? "Done editing sections" : "Edit sections"}
          className="flex size-11 shrink-0 items-center justify-center rounded-full bg-surface text-fg"
          onClick={() => {
            if (arranging) arrangeControls.current?.finishArrange();
            else arrangeControls.current?.startArrange();
          }}
        >
          {arranging ? <Check className="size-5" /> : <Pencil className="size-5" />}
        </button>
      </div>
      {arranging ? <p className="mt-2 text-xs text-subtle">Use the order arrows to arrange the sections. Add a section at the bottom. Nothing is kept until you commit.</p> : null}
      {isError ? (
        <button
          type="button"
          className="mt-4 w-full rounded-2xl bg-surface p-4 text-center text-sm text-muted"
          onClick={() => void refetch()}
        >
          The decks did not open. Tap to try again.
        </button>
      ) : (
        <DeckSections
          arranging={arranging}
          onArranging={setArranging}
          bind={(api) => {
            arrangeControls.current = api;
          }}
          open={openSections}
          onToggle={(id) => setOpenSections((current) => ({ ...current, [id]: !current[id] }))}
          decks={isLoading ? [] : shown}
          deckLooks={deckLooks}
          onOrderDecks={setDeckOrder}
          onNewDeck={() => {
            setName("");
            setHome("yours");
            setNaming(true);
          }}
        />
      )}

      <Dialog open={naming} onOpenChange={setNaming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>What will you call this deck?</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="deck-name">Deck name</Label>
            <Input
              id="deck-name"
              value={name}
              autoFocus
              maxLength={60}
              placeholder="Velvet"
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && name.trim()) {
                  event.preventDefault();
                  const next = name.trim().toLowerCase();
                  if ((decks ?? []).some((deck) => deck.name.trim().toLowerCase() === next)) {
                    toast("A deck already has that name.");
                    return;
                  }
                  setNaming(false);
                  setBack(FRESH_DECK_BACK);
                  setTerms(false);
                  setRights(false);
                  setTheming(true);
                }
              }}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="deck-section">Section</Label>
            <select
              id="deck-section"
              className="h-11 w-full rounded-xl border border-border bg-bg px-3 text-sm"
              value={home}
              onChange={(event) => setHome(event.target.value)}
            >
              {sectionChoices.map((section) => (
                <option key={section.id} value={section.id}>{section.name}</option>
              ))}
            </select>
          </div>
          <input
            ref={zipInput}
            type="file"
            accept=".zip,application/zip"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void uploadZip(file);
            }}
          />
          <Button type="button" variant="secondary" disabled={importingZip || pendingImport !== null} onClick={() => zipInput.current?.click()}>
            {importingZip ? "Importing…" : "Upload a deck zip"}
          </Button>
          {pendingImport?.awaitingStudy ? (
            <StudyInvite
              count={studyOfferFor(pendingImport.rows, true, true).eligible}
              busy={importingZip}
              guest={isGuestEmail(user?.primaryEmail)}
              onChoose={(choice) => {
                const decision = pendingImport.chosen === "keep-both" ? "keep-both" : "import";
                setImportingZip(true);
                void commitZip(pendingImport.attemptId, decision, pendingImport.name, pendingImport.cards, pendingImport.rows, pendingImport.archive, choice)
                  .catch(() => {
                    toast("That deck was not imported. Nothing was changed.");
                  })
                  .finally(() => setImportingZip(false));
              }}
            />
          ) : pendingImport ? (
            <DeckImportChoice
              verdict={pendingImport.verdict}
              busy={importingZip}
              onSkip={() => {
                void commitZip(pendingImport.attemptId, "skip", pendingImport.name, pendingImport.cards, pendingImport.rows, pendingImport.archive, "manual").catch(() => {
                  toast("That deck was not imported. Nothing was changed.");
                });
              }}
              onRetry={() => {
                setImportingZip(true);
                void (async () => {
                  const existing = await comparableDecks().catch(() => []);
                  const verdict = classifyDeckImport(existing, { name: pendingImport.name, cards: pendingImport.cards });
                  const attemptId = crypto.randomUUID();
                  const keepAgain = pendingImport.chosen === "keep-both" && verdict.kind === "exact" && verdict.keepBoth === "available";
                  if (verdict.kind === "fresh" || keepAgain) {
                    const decision = verdict.kind === "fresh" ? "import" : "keep-both";
                    if (studyOfferFor(pendingImport.rows, aiOn, true).show) {
                      setPendingImport({ ...pendingImport, attemptId, verdict, chosen: decision, awaitingStudy: true });
                      return;
                    }
                    await commitZip(attemptId, decision, pendingImport.name, pendingImport.cards, pendingImport.rows, pendingImport.archive, "manual");
                    return;
                  }
                  setPendingImport({ ...pendingImport, attemptId, verdict, awaitingStudy: false });
                })()
                  .catch(() => {
                    toast("That deck was not imported. Nothing was changed.");
                  })
                  .finally(() => setImportingZip(false));
              }}
              onKeepBoth={() => {
                if (studyOfferFor(pendingImport.rows, aiOn, true).show) {
                  setPendingImport({ ...pendingImport, chosen: "keep-both", awaitingStudy: true });
                  return;
                }
                setImportingZip(true);
                void commitZip(pendingImport.attemptId, "keep-both", pendingImport.name, pendingImport.cards, pendingImport.rows, pendingImport.archive, "manual")
                  .catch(() => {
                    toast("That deck was not imported. Nothing was changed.");
                  })
                  .finally(() => setImportingZip(false));
              }}
            />
          ) : null}
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => {
                setNaming(false);
                setName("");
              }}
            >
              Cancel
            </Button>
            <Button
              disabled={!name.trim()}
              onClick={() => {
                const next = name.trim().toLowerCase();
                if ((decks ?? []).some((deck) => deck.name.trim().toLowerCase() === next)) {
                  toast("A deck already has that name.");
                  return;
                }
                setNaming(false);
                setBack(FRESH_DECK_BACK);
                setTerms(false);
                setRights(false);
                setTheming(true);
              }}
            >
              Continue
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={theming}
        onOpenChange={(open) => {
          if (open || create.isPending) return;
          setTheming(false);
          if (keepName.current) {
            keepName.current = false;
            return;
          }
          setName("");
          setBack(FRESH_DECK_BACK);
          setTerms(false);
          setRights(false);
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Choose a back</DialogTitle>
            <DialogDescription>Fresh is the plain new deck. The others match the rooms. Velomere’s own back stays on Velomere.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-3 gap-2">
            {DECK_BACKS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`flex flex-col items-center gap-2 rounded-xl bg-bg p-2 ${back === item.src ? "ring-1 ring-accent" : ""}`}
                onClick={() => setBack(item.src)}
              >
                <img src={item.src} alt="" className="h-24 w-[3.9rem] rounded-md object-cover shadow-card" />
                <span className="text-xs text-fg">{item.name}</span>
              </button>
            ))}
          </div>
          <ConsentChecks terms={terms} rights={rights} onTerms={setTerms} onRights={setRights} />
          <DialogFooter>
            <Button
              variant="ghost"
              disabled={create.isPending}
              onClick={() => {
                keepName.current = true;
                setTheming(false);
                setNaming(true);
              }}
            >
              Back
            </Button>
            <Button
              disabled={!name.trim() || create.isPending || !terms || !rights}
              onClick={() =>
                create.mutate({
                  name: name.trim(),
                  back,
                  section: home,
                  consent: { terms: true, rights: true, at: new Date().toISOString() },
                })
              }
            >
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={pendingDelete != null}
        onOpenChange={(open) => {
          if (!open && !remove.isPending) {
            setPendingDelete(null);
            liveRef.current = null;
            setLiveIds(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this deck?</DialogTitle>
            <DialogDescription>
              {pendingDelete
                ? `${pendingDelete.name} and its cards will be removed.`
                : "This deck and its cards will be removed."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="ghost"
              disabled={remove.isPending}
              onClick={() => {
                setPendingDelete(null);
                liveRef.current = null;
                setLiveIds(null);
              }}
            >
              Cancel
            </Button>
            <Button
              disabled={remove.isPending || !pendingDelete}
              onClick={() => pendingDelete && remove.mutate(pendingDelete)}
            >
              {remove.isPending ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={pendingCollection != null}
        onOpenChange={(open) => {
          if (!open && !removeCollection.isPending) setPendingCollection(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this deck?</DialogTitle>
            <DialogDescription>
              {pendingCollection
                ? `${pendingCollection.name} leaves the Decks page. Committed encounters, the personal Velomere deck, and canonical cards stay.`
                : "This Encounter deck leaves the Decks page. Committed encounters stay."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" disabled={removeCollection.isPending} onClick={() => setPendingCollection(null)}>Cancel</Button>
            <Button disabled={removeCollection.isPending || !pendingCollection} onClick={() => pendingCollection && removeCollection.mutate(pendingCollection)}>
              {removeCollection.isPending ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
