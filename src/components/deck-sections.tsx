"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useBlocker, useNavigate } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, ChevronDown, ChevronLeft, ChevronRight, FolderInput, Lock, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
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
import { deleteDeck, setActiveDeck, type DeckRecord } from "@/lib/cards/server";
import { isDeveloperEmail } from "@/lib/auth/developer";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { DEFAULT_LIBRARY_SLUG, LIBRARY, libraryByName, libraryBySlug } from "@/lib/cards/library";
import { createEncounterCollection, deleteEncounterCollection, listEncounterCollections, listPersonalVelomereDeck } from "@/lib/encounters/server";
import { FRESH_DECK_BACK } from "@/lib/deck-backs";
import { FAVORITES_BACK, FAVORITES_CAPACITY, FAVORITES_DECK_ID, FAVORITES_NAME, favoritesOf, sourceDeckCount } from "@/lib/collections/favorites";
import { BUILTIN_SECTION_TITLES, useJournal, type CollectionSection } from "@/lib/journal/store";
import { cn } from "@/lib/utils";

function storedOrder(key: string) {
  if (typeof window === "undefined") return [] as string[];
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function saveOrder(key: string, order: string[]) {
  localStorage.setItem(key, JSON.stringify(order));
}

function libraryRank(deck: DeckRecord) {
  const spec = (deck.catalogSlug ? libraryBySlug(deck.catalogSlug) : undefined) ?? libraryByName(deck.name);
  const index = spec ? LIBRARY.findIndex((item) => item.slug === spec.slug) : -1;
  return index >= 0 ? index : 100;
}

function byStored<T>(items: T[], order: string[], idOf: (item: T) => string) {
  const rank = new Map(order.map((id, index) => [id, index]));
  return [...items].sort((a, b) => (rank.get(idOf(a)) ?? 10000) - (rank.get(idOf(b)) ?? 10000) || idOf(a).localeCompare(idOf(b)));
}

function move(list: string[], dragged: string, target: string) {
  const next = list.filter((item) => item !== dragged);
  const index = next.indexOf(target);
  if (index < 0) next.push(dragged);
  else next.splice(index, 0, dragged);
  return next;
}

export function DeckSections({
  arranging,
  onArranging,
  bind,
  open,
  onToggle,
  decks,
  deckLooks,
  onOrderDecks,
  onNewDeck,
}: {
  arranging: boolean;
  onArranging: (next: boolean) => void;
  bind: (api: { startArrange: () => void; finishArrange: () => void }) => void;
  open: Record<string, boolean>;
  onToggle: (id: string) => void;
  decks: DeckRecord[];
  deckLooks: Record<string, { cardBack?: string | null; backX?: number; backY?: number; backScale?: number; backRotate?: number }>;
  onOrderDecks: (order: number[]) => void;
  onNewDeck: () => void;
}) {
  const personal = useQuery({ queryKey: ["personal-velomere"], queryFn: () => listPersonalVelomereDeck() });
  const collections = useQuery({ queryKey: ["encounter-collections"], queryFn: () => listEncounterCollections() });
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { user } = useCurrentUserState();
  const showVelomere = isDeveloperEmail(user?.primaryEmail);
  const activeId = useJournal((s) => s.activeDeckId);
  const curated = useJournal((s) => s.curated);
  const setActiveDeckId = useJournal((s) => s.setActiveDeckId);
  const [collectionName, setCollectionName] = useState("");
  const savedSections = useJournal((s) => s.collectionSections ?? []);
  const savedOrder = useJournal((s) => s.collectionSectionOrder ?? []);
  const collectionMembers = useJournal((s) => s.collectionMembers ?? {});
  const pageOrder = useJournal((s) => s.pageOrder ?? {});
  const setPageOrder = useJournal((s) => s.setPageOrder);
  const setCollectionLayout = useJournal((s) => s.setCollectionLayout);
  const [pendingSections, setPendingSections] = useState<CollectionSection[]>([]);
  const [namingSection, setNamingSection] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [sectionRenames, setSectionRenames] = useState<Record<string, string>>({});
  const [sectionName, setSectionName] = useState("");
  const collectionOrder = pageOrder.velomere?.length ? pageOrder.velomere : storedOrder("velomere-collection-order");
  const libraryOrder = pageOrder.reference?.length ? pageOrder.reference : storedOrder("velomere-library-order");
  const customIds = savedSections.map((section) => section.id);
  const sectionOrder = normalizeSections(savedOrder.length ? savedOrder : storedOrder("velomere-section-order"), customIds);
  const [arrangeDraft, setArrangeDraft] = useState<string[] | null>(null);
  const [editing, setEditing] = useState<EditDraft | null>(null);
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [busy, setBusy] = useState(false);
  const [moving, setMoving] = useState<{ deckId: number; name: string; from: string } | null>(null);
  const [pendingRemove, setPendingRemove] = useState<Deleted | null>(null);
  const createCollection = useMutation({
    mutationFn: () => createEncounterCollection({ data: { name: collectionName.trim() } }),
    onSuccess: () => {
      setCollectionName("");
      void queryClient.invalidateQueries({ queryKey: ["encounter-collections"] });
      void queryClient.invalidateQueries({ queryKey: ["decks"] });
    },
    onError: (err: Error) => toast(err.message),
  });
  const backing = new Set((collections.data ?? []).map((deck: { deckId: number }) => deck.deckId));
  const placed = new Set(Object.values(collectionMembers).flat());
  const library = byStored(decks.filter((deck) => deck.locked), libraryOrder, (deck) => String(deck.id)).sort((a, b) => {
    const rank = new Map(libraryOrder.map((id, index) => [id, index]));
    const place = (deck: DeckRecord) => {
      if (rank.has(String(deck.id))) return rank.get(String(deck.id))!;
      if (deck.catalogSlug === DEFAULT_LIBRARY_SLUG) return -1;
      return 10000 + libraryRank(deck);
    };
    return place(a) - place(b) || a.id - b.id;
  });
  const yours = decks.filter((deck) => !deck.locked && !backing.has(deck.id) && deck.name.trim().toLowerCase() !== "landing zone" && !placed.has(deck.id));
  const velomere = byStored(
    ((collections.data ?? []) as Collection[]).filter((deck) => !deck.landing && deck.name.trim().toLowerCase() !== "landing zone"),
    collectionOrder,
    (deck) => deck.id,
  );
  const landing = ((collections.data ?? []) as Collection[]).find((deck) => deck.landing);
  const waiting = landing?.cards ?? 0;
  const velomereOrder = normalizeIds(
    ["personal", ...velomere.map((deck) => deck.id)],
    collectionOrder.includes("personal") ? collectionOrder : ["personal", ...collectionOrder],
  );
  const libraryIds = library.map((deck) => String(deck.id));
  const yoursIds = (pageOrder.yours?.length ? byStored(yours, pageOrder.yours, (deck) => String(deck.id)) : yours).map((deck) => String(deck.id));
  const membersOf = (sectionId: string) => {
    const byId = new Map(decks.map((deck) => [deck.id, deck]));
    return (collectionMembers[sectionId] ?? [])
      .map((id) => byId.get(id))
      .filter((deck): deck is (typeof decks)[number] => !!deck && !deck.locked && !backing.has(deck.id));
  };
  const orders: Record<string, string[]> = {
    velomere: velomereOrder,
    reference: libraryIds,
    yours: yoursIds,
    oracle: (pageOrder.oracle?.length ? byStored(membersOf("oracle"), pageOrder.oracle, (deck) => String(deck.id)) : membersOf("oracle")).map((deck) => String(deck.id)),
  };
  for (const section of [...savedSections, ...pendingSections]) {
    const members = membersOf(section.id);
    orders[section.id] = (pageOrder[section.id]?.length ? byStored(members, pageOrder[section.id], (deck) => String(deck.id)) : members).map((deck) => String(deck.id));
  }
  const ordersRef = useRef(orders);
  ordersRef.current = orders;
  const shownSections = arrangeDraft ?? sectionOrder;
  const renameDirty = Object.entries(sectionRenames).some(([id, name]) => savedSections.find((section) => section.id === id)?.name !== name);
  const arrangeDirty = !!arrangeDraft && (arrangeDraft.join() !== sectionOrder.join() || pendingSections.length > 0 || renameDirty);
  const sectionNodes = useRef(new Map<string, HTMLDivElement>());
  const flipFrom = useRef<Map<string, number> | null>(null);
  useLayoutEffect(() => {
    const from = flipFrom.current;
    if (!from) return;
    flipFrom.current = null;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    sectionNodes.current.forEach((node, key) => {
      const previous = from.get(key);
      if (previous == null) return;
      const delta = previous - node.getBoundingClientRect().top;
      if (Math.abs(delta) < 1) return;
      node.animate(
        [{ transform: `translateY(${delta}px)` }, { transform: "translateY(0)" }],
        { duration: 460, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
      );
    });
  }, [shownSections.join()]);
  useEffect(() => {
    const state = useJournal.getState();
    if ((state.collectionSectionOrder ?? []).length) return;
    const local = storedOrder("velomere-section-order");
    if (!local.length) return;
    state.setCollectionLayout(state.collectionSections ?? [], local);
  }, []);
  const editDirty = !!editing && (editing.deleted.length > 0 || editing.order.join() !== editing.base.filter((id) => !editing.deleted.some((item) => item.id === id)).join());
  const dirtyRef = useRef(false);
  dirtyRef.current = arrangeDirty || editDirty;
  const blocker = useBlocker({
    shouldBlockFn: () => dirtyRef.current,
    withResolver: true,
    enableBeforeUnload: () => dirtyRef.current,
    disabled: !dirtyRef.current,
  });

  const beginEdit = (section: string) => {
    const order = [...(ordersRef.current[section] ?? [])];
    setEditing({ section, order, base: order, deleted: [] });
    if (!open[section]) onToggle(section);
  };

  const startArrange = () => {
    if (editing && editDirty) {
      setPrompt({ kind: "before-arrange" });
      return;
    }
    setEditing(null);
    setArrangeDraft(sectionOrder);
    onArranging(true);
  };

  const finishArrange = () => {
    if (arrangeDirty) {
      setPrompt({ kind: "arrange" });
      return;
    }
    setArrangeDraft(null);
    onArranging(false);
  };

  useEffect(() => {
    bind({ startArrange, finishArrange });
  });

  useEffect(() => {
    if (blocker.status === "blocked") setPrompt((current) => current ?? { kind: "leave" });
  }, [blocker.status]);

  const namesFor = (section: string, ids: string[]) => {
    const collectionNames = new Map(velomere.map((deck) => [deck.id, deck.name]));
    const deckNames = new Map(decks.map((deck) => [String(deck.id), deck.name]));
    return ids.map((id) => (id === "personal" ? "Velomere" : collectionNames.get(id) || deckNames.get(id) || "Deck"));
  };

  const lines = () => {
    const next: string[] = [];
    const titleOf = (id: string) =>
      SECTION_TITLES[id as SectionId]
      ?? sectionRenames[id]
      ?? savedSections.find((section) => section.id === id)?.name
      ?? pendingSections.find((section) => section.id === id)?.name
      ?? "Section";
    if (arrangeDirty && arrangeDraft) {
      next.push(`Category order: ${arrangeDraft.map(titleOf).join(", then ")}.`);
      const added = pendingSections.filter((section) => arrangeDraft.includes(section.id));
      if (added.length) next.push(`Add ${added.map((section) => section.name).join(", ")}.`);
      const renamed = Object.entries(sectionRenames)
        .filter(([id, name]) => savedSections.find((section) => section.id === id)?.name !== name && arrangeDraft.includes(id))
        .map(([, name]) => name);
      if (renamed.length) next.push(`Rename to ${renamed.join(", ")}.`);
      const removed = savedSections.filter((section) => !arrangeDraft.includes(section.id));
      if (removed.length) next.push(`Remove ${removed.map((section) => section.name).join(", ")}.`);
    }
    if (editing && editDirty) {
      const gone = new Set(editing.deleted.map((item) => item.id));
      const survivors = editing.base.filter((id) => !gone.has(id));
      if (editing.order.join() !== survivors.join()) {
        next.push(`${titleOf(editing.section)} order: ${namesFor(editing.section, editing.order).join(", ")}.`);
      }
      for (const item of editing.deleted) {
        next.push(item.kind === "deck" ? `Delete ${item.name} and its cards.` : `Delete ${item.name}. Committed encounters stay.`);
      }
    }
    return next;
  };

  const closePrompt = (stay: boolean) => {
    if (stay && blocker.status === "blocked") blocker.reset?.();
    setPrompt(null);
  };

  const discard = () => {
    const kind = prompt?.kind;
    const nextSection = prompt?.section;
    setEditing(null);
    setArrangeDraft(null);
    setPendingSections([]);
    setSectionRenames({});
    setRenamingId(null);
    if (arranging) onArranging(false);
    setPrompt(null);
    if (kind === "leave") blocker.proceed?.();
    if (kind === "before-arrange") {
      setArrangeDraft(sectionOrder);
      onArranging(true);
    }
    if (kind === "switch" && nextSection) beginEdit(nextSection);
  };

  const commit = async () => {
    const kind = prompt?.kind;
    const nextSection = prompt?.section;
    setBusy(true);
    try {
      if (arrangeDraft && (arrangeDraft.join() !== sectionOrder.join() || pendingSections.length > 0 || renameDirty)) {
        const sections = [...savedSections, ...pendingSections]
          .filter((section) => arrangeDraft.includes(section.id))
          .map((section) => ({ ...section, name: sectionRenames[section.id] ?? section.name }));
        setCollectionLayout(sections, arrangeDraft);
        saveOrder("velomere-section-order", arrangeDraft);
        setPendingSections([]);
        setSectionRenames({});
      }
      if (editing && editDirty) {
        const gone = new Set(editing.deleted.map((item) => item.id));
        const order = editing.order.filter((id) => !gone.has(id));
        if (editing.section === "velomere") {
          saveOrder("velomere-collection-order", order);
          for (const item of editing.deleted) {
            if (item.kind === "collection") await deleteEncounterCollection({ data: { id: item.id } });
          }
        } else if (editing.section === "reference") {
          saveOrder("velomere-library-order", order);
        } else if (editing.section === "yours") {
          onOrderDecks(order.map(Number));
        } else {
          const members = { ...(useJournal.getState().collectionMembers ?? {}) };
          const next = order.map(Number).filter((id) => Number.isInteger(id) && id > 0);
          if (next.length) members[editing.section] = next;
          else delete members[editing.section];
          useJournal.setState({ collectionMembers: members });
        }
        setPageOrder(editing.section, order);
        for (const item of editing.deleted) {
          if (item.kind === "deck") await deleteDeck({ data: { id: Number(item.id) } });
        }
        const removed = new Set(editing.deleted.filter((item) => item.kind === "deck").map((item) => Number(item.id)));
        if (removed.size) {
          const members = { ...(useJournal.getState().collectionMembers ?? {}) };
          for (const key of Object.keys(members)) {
            members[key] = (members[key] ?? []).filter((id) => !removed.has(id));
            if (!members[key].length) delete members[key];
          }
          useJournal.setState({ collectionMembers: members });
        }
        void queryClient.invalidateQueries({ queryKey: ["decks"] });
        void queryClient.invalidateQueries({ queryKey: ["cards"] });
        void queryClient.invalidateQueries({ queryKey: ["encounter-collections"] });
      }
      setEditing(null);
      setArrangeDraft(null);
      if (kind === "arrange" || kind === "leave") onArranging(false);
      if (kind === "before-arrange") {
        setArrangeDraft(arrangeDraft ?? sectionOrder);
        onArranging(true);
      }
      setPrompt(null);
      if (kind === "leave") blocker.proceed?.();
      if (kind === "switch" && nextSection) beginEdit(nextSection);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Those changes were not kept.");
      if (kind === "leave" && blocker.status === "blocked") blocker.reset?.();
    } finally {
      setBusy(false);
    }
  };

  const requestCloseEdit = () => {
    if (!editing) return;
    if (!editDirty) {
      setEditing(null);
      return;
    }
    setPrompt({ kind: "edit" });
  };

  const requestEdit = (section: string) => {
    if (arranging) return;
    if (editing?.section === section) {
      requestCloseEdit();
      return;
    }
    if (editing && editDirty) {
      setPrompt({ kind: "switch", section });
      return;
    }
    beginEdit(section);
  };

  const shift = (id: string, dir: -1 | 1) => {
    const list = [...(arrangeDraft ?? sectionOrder)];
    const index = list.indexOf(id);
    const next = index + dir;
    if (index < 0 || next < 0 || next >= list.length) return;
    const from = new Map<string, number>();
    sectionNodes.current.forEach((node, key) => from.set(key, node.getBoundingClientRect().top));
    flipFrom.current = from;
    const copy = [...list];
    const [item] = copy.splice(index, 1);
    copy.splice(next, 0, item);
    setArrangeDraft(copy);
  };

  const activate = async (id: number) => {
    if (!Number.isInteger(id) || id <= 0 || activeId === id) return;
    await setActiveDeck({ data: { id } });
    setActiveDeckId(id);
    void queryClient.invalidateQueries({ queryKey: ["decks"] });
  };

  const openTable = async (id: number | null, where: "reading" | "velomere") => {
    try {
      if (id) await activate(id);
      void navigate({ to: where === "velomere" ? "/encounters" : "/" });
    } catch (err) {
      toast(err instanceof Error ? err.message : "That deck could not be made active.");
    }
  };

  const displayIds = (section: string) => (editing?.section === section ? editing.order : orders[section] ?? []);

  const place = (section: string, dragged: string, target: string) => {
    setEditing((current) => (current && current.section === section ? { ...current, order: move(current.order, dragged, target) } : current));
  };

  const nudge = (section: string, id: string, dir: -1 | 1) => {
    setEditing((current) => {
      if (!current || current.section !== section) return current;
      const index = current.order.indexOf(id);
      const next = index + dir;
      if (index < 0 || next < 0 || next >= current.order.length) return current;
      const order = [...current.order];
      const [item] = order.splice(index, 1);
      order.splice(next, 0, item);
      return { ...current, order };
    });
  };

  const askDelete = (item: Deleted) => setPendingRemove(item);

  const markDeleted = (item: Deleted) => {
    setEditing((current) => {
      if (!current) return current;
      return {
        ...current,
        order: current.order.filter((id) => id !== item.id),
        deleted: [...current.deleted, item],
      };
    });
  };

  const isActive = (id: number | null | undefined) => id != null && id > 0 && activeId === id;

  const startMove = (deckId: number, name: string, from: string) => setMoving({ deckId, name, from });

  const chooseSection = (sectionId: string) => {
    if (!moving) return;
    const from = moving.from;
    const deckId = moving.deckId;
    if (sectionId !== from) {
      useJournal.getState().setDeckSection(deckId, sectionId);
      setEditing((current) => {
        if (!current || current.section !== from) return current;
        const gone = String(deckId);
        return { ...current, order: current.order.filter((item) => item !== gone), base: current.base.filter((item) => item !== gone) };
      });
    }
    setMoving(null);
    if (!open[from]) onToggle(from);
  };

  const guestTiles = (sectionId: string) =>
    membersOf(sectionId).map((deck) => (
      <Tile
        key={deck.id}
        name={deck.name}
        dragId={String(deck.id)}
        count={deck.cardCount ?? 0}
        back={deckLooks[String(deck.id)]?.cardBack || FRESH_DECK_BACK}
        place={deckLooks[String(deck.id)]}
        onView={() => void navigate({ to: "/deck/$deckId", params: { deckId: String(deck.id) } })}
        active={isActive(deck.id)}
        onActivate={() => void activate(deck.id).catch((err: Error) => toast(err.message))}
        editing={editing?.section === sectionId}
        onMove={() => startMove(deck.id, deck.name, sectionId)}
        onDelete={() => askDelete({ kind: "deck", id: String(deck.id), name: deck.name })}
      />
    ));

  const addSection = () => {
    const name = sectionName.trim().slice(0, 40);
    if (!name) return;
    const taken = new Set([
      "velomere",
      "standard decks",
      "tarot",
      "oracle",
      ...savedSections.map((section) => (sectionRenames[section.id] ?? section.name).trim().toLowerCase()),
      ...pendingSections.map((section) => section.name.trim().toLowerCase()),
    ]);
    if (renamingId) taken.delete((sectionRenames[renamingId] ?? [...savedSections, ...pendingSections].find((section) => section.id === renamingId)?.name ?? "").trim().toLowerCase());
    if (taken.has(name.toLowerCase())) {
      toast("A section already has that name.");
      return;
    }
    if (renamingId) {
      setSectionRenames((current) => ({ ...current, [renamingId]: name }));
      setPendingSections((current) => current.map((section) => (section.id === renamingId ? { ...section, name } : section)));
      setSectionName("");
      setRenamingId(null);
      setNamingSection(false);
      return;
    }
    const id = `custom-${Date.now().toString(36)}`;
    setPendingSections((current) => [...current, { id, name }]);
    setArrangeDraft((current) => [...(current ?? sectionOrder), id]);
    setSectionName("");
    setNamingSection(false);
  };

  const sections: Record<SectionId, ReactNode> = {
    velomere: (
      <Section
        title={SECTION_TITLES.velomere}
        count={velomere.length + 1 + membersOf("velomere").length}
        expanded={moving ? false : Boolean(open.velomere)}
        onToggle={() => onToggle("velomere")}
        choosing={moving != null}
        onChoose={() => chooseSection("velomere")}
        arranging={arranging}
        editing={editing?.section === "velomere"}
        canUp={shownSections[0] !== "velomere"}
        canDown={shownSections[shownSections.length - 1] !== "velomere"}
        onUp={() => shift("velomere", -1)}
        onDown={() => shift("velomere", 1)}
        onEdit={() => requestEdit("velomere")}
      >
        <div className="grid grid-cols-3 gap-2">
          {displayIds("velomere").map((id, index, list) => {
            if (id === "personal") {
              return (
                <Tile
                  key="personal"
                  name="Velomere"
                  dragId="personal"
                  count={personal.data?.cards.length ?? 0}
                  back="/card-back.jpg"
                  onView={() => void navigate({ to: "/encounters/personal", hash: "cards" })}
                  useLabel="Velomere table"
                  onUse={() => void openTable(null, "velomere")}
                  editing={editing?.section === "velomere"}
                  draggable
                  canLeft={index > 0}
                  canRight={index < list.length - 1}
                  onNudge={(dir) => nudge("velomere", id, dir)}
                  onPlace={(dragged, target) => place("velomere", dragged, target)}
                />
              );
            }
            const deck = velomere.find((item) => item.id === id);
            if (!deck) return null;
            return (
              <Tile
                key={deck.id}
                name={deck.name}
                dragId={deck.id}
                count={deck.cards}
                back={deckLooks[String(deck.deckId)]?.cardBack || "/card-back.jpg"}
                place={deckLooks[String(deck.deckId)]}
                onStylize={() => void navigate({ to: "/encounters/collection/$id", params: { id: deck.id }, hash: "style" })}
                onView={() => {
                  if (deck.deckId) void navigate({ to: "/deck/$deckId", params: { deckId: String(deck.deckId) } });
                  else void navigate({ to: "/encounters/collection/$id", params: { id: deck.id }, hash: "cards" });
                }}
                active={isActive(deck.deckId)}
                onActivate={deck.deckId ? () => void activate(Number(deck.deckId)).catch((err: Error) => toast(err.message)) : undefined}
                editing={editing?.section === "velomere"}
                draggable
                canLeft={index > 0}
                canRight={index < list.length - 1}
                onNudge={(dir) => nudge("velomere", id, dir)}
                onPlace={(dragged, target) => place("velomere", dragged, target)}
                onDelete={() => askDelete({ kind: "collection", id: deck.id, name: deck.name })}
              />
            );
          })}
          {guestTiles("velomere")}
        </div>
        {editing?.section === "velomere" ? <EditNote onDone={requestCloseEdit} /> : null}
        <form className="mt-3 flex gap-2" onSubmit={(event) => { event.preventDefault(); if (collectionName.trim()) createCollection.mutate(); }}>
          <Input value={collectionName} onChange={(event) => setCollectionName(event.target.value)} placeholder="New Encounter deck" aria-label="New Encounter deck" />
          <Button type="submit" disabled={!collectionName.trim() || createCollection.isPending}>Create</Button>
        </form>
      </Section>
    ),
    reference: (
      <Section
        title={SECTION_TITLES.reference}
        count={library.length + membersOf("reference").length + 1}
        expanded={moving ? false : Boolean(open.reference)}
        onToggle={() => onToggle("reference")}
        choosing={moving != null}
        onChoose={() => chooseSection("reference")}
        arranging={arranging}
        editing={editing?.section === "reference"}
        canUp={shownSections[0] !== "reference"}
        canDown={shownSections[shownSections.length - 1] !== "reference"}
        onUp={() => shift("reference", -1)}
        onDown={() => shift("reference", 1)}
        onEdit={() => requestEdit("reference")}
      >
        <div className="grid grid-cols-3 gap-2">
          <Tile
            name={FAVORITES_NAME}
            count={favoritesOf(curated).length}
            countLabel={`${favoritesOf(curated).length} of ${FAVORITES_CAPACITY}`}
            note={sourceDeckCount(curated) ? `${sourceDeckCount(curated)} ${sourceDeckCount(curated) === 1 ? "deck" : "decks"}` : "Star a card to begin"}
            back={FAVORITES_BACK}
            onView={() => void navigate({ to: "/deck/favorites" })}
            useLabel="Reading table"
            onUse={() => {
              setActiveDeckId(FAVORITES_DECK_ID);
              void navigate({ to: "/" });
            }}
            active={activeId === FAVORITES_DECK_ID}
            onActivate={() => setActiveDeckId(FAVORITES_DECK_ID)}
          />
          {displayIds("reference").map((id, index, list) => {
            const deck = library.find((item) => String(item.id) === id);
            if (!deck) return null;
            return (
              <Tile
                key={deck.id}
                name={deck.name}
                dragId={String(deck.id)}
                count={deck.cardCount ?? 0}
                back={deckLooks[String(deck.id)]?.cardBack || FRESH_DECK_BACK}
                place={deckLooks[String(deck.id)]}
                onView={() => void navigate({ to: "/deck/$deckId", params: { deckId: String(deck.id) } })}
                useLabel="Reading table"
                onUse={() => void openTable(deck.id, "reading")}
                active={isActive(deck.id) || (activeId == null && deck.active)}
                onActivate={() => void activate(deck.id).catch((err: Error) => toast(err.message))}
                locked
                editing={editing?.section === "reference"}
                draggable
                canLeft={index > 0}
                canRight={index < list.length - 1}
                onNudge={(dir) => nudge("reference", id, dir)}
                onPlace={(dragged, target) => place("reference", dragged, target)}
              />
            );
          })}
          {guestTiles("reference")}
        </div>
        {editing?.section === "reference" ? <EditNote onDone={requestCloseEdit} /> : null}
      </Section>
    ),
    yours: (
      <Section
        title={SECTION_TITLES.yours}
        count={yours.length}
        expanded={moving ? false : Boolean(open.yours)}
        onToggle={() => onToggle("yours")}
        choosing={moving != null}
        onChoose={() => chooseSection("yours")}
        arranging={arranging}
        editing={editing?.section === "yours"}
        canUp={shownSections[0] !== "yours"}
        canDown={shownSections[shownSections.length - 1] !== "yours"}
        onUp={() => shift("yours", -1)}
        onDown={() => shift("yours", 1)}
        onEdit={() => requestEdit("yours")}
      >
        <div className="grid grid-cols-3 gap-2">
          {displayIds("yours").map((id, index, list) => {
            const deck = yours.find((item) => String(item.id) === id);
            if (!deck) return null;
            return (
              <Tile
                key={deck.id}
                name={deck.name}
                dragId={String(deck.id)}
                count={deck.cardCount ?? 0}
                back={deckLooks[String(deck.id)]?.cardBack || FRESH_DECK_BACK}
                place={deckLooks[String(deck.id)]}
                onView={() => void navigate({ to: "/deck/$deckId", params: { deckId: String(deck.id) } })}
                useLabel="Reading table"
                onUse={() => void openTable(deck.id, "reading")}
                active={isActive(deck.id) || (activeId == null && deck.active)}
                onActivate={() => void activate(deck.id).catch((err: Error) => toast(err.message))}
                editing={editing?.section === "yours"}
                draggable
                onPlace={(dragged, target) => place("yours", dragged, target)}
                onDelete={() => askDelete({ kind: "deck", id: String(deck.id), name: deck.name })}
                onMove={() => startMove(deck.id, deck.name, "yours")}
                canLeft={index > 0}
                canRight={index < list.length - 1}
                onNudge={(dir) => nudge("yours", id, dir)}
              />
            );
          })}
        </div>
        {editing?.section === "yours" ? <EditNote onDone={requestCloseEdit} /> : null}
      </Section>
    ),
    oracle: (
      <Section
        title={SECTION_TITLES.oracle}
        count={membersOf("oracle").length}
        expanded={moving ? false : Boolean(open.oracle)}
        onToggle={() => onToggle("oracle")}
        choosing={moving != null}
        onChoose={() => chooseSection("oracle")}
        arranging={arranging}
        editing={editing?.section === "oracle"}
        canUp={shownSections[0] !== "oracle"}
        canDown={shownSections[shownSections.length - 1] !== "oracle"}
        onUp={() => shift("oracle", -1)}
        onDown={() => shift("oracle", 1)}
        onEdit={() => requestEdit("oracle")}
      >
        {membersOf("oracle").length === 0 ? <p className="text-sm text-subtle">No decks in this section yet.</p> : null}
        <div className="grid grid-cols-3 gap-2">
          {displayIds("oracle").map((id, index, list) => {
            const deck = membersOf("oracle").find((item) => String(item.id) === id) ?? decks.find((item) => String(item.id) === id);
            if (!deck || deck.locked) return null;
            return (
              <Tile
                key={deck.id}
                name={deck.name}
                dragId={String(deck.id)}
                count={deck.cardCount ?? 0}
                back={deckLooks[String(deck.id)]?.cardBack || FRESH_DECK_BACK}
                place={deckLooks[String(deck.id)]}
                onView={() => void navigate({ to: "/deck/$deckId", params: { deckId: String(deck.id) } })}
                useLabel="Reading table"
                onUse={() => void openTable(deck.id, "reading")}
                active={isActive(deck.id) || (activeId == null && deck.active)}
                onActivate={() => void activate(deck.id).catch((err: Error) => toast(err.message))}
                editing={editing?.section === "oracle"}
                draggable
                onPlace={(dragged, target) => place("oracle", dragged, target)}
                onDelete={() => askDelete({ kind: "deck", id: String(deck.id), name: deck.name })}
                onMove={() => startMove(deck.id, deck.name, "oracle")}
                canLeft={index > 0}
                canRight={index < list.length - 1}
                onNudge={(dir) => nudge("oracle", id, dir)}
              />
            );
          })}
        </div>
        {editing?.section === "oracle" ? <EditNote onDone={requestCloseEdit} /> : null}
      </Section>
    ),
  };

  const changeLines = lines();
  return (
    <div className="mt-6 grid gap-3">
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          className="flex min-h-11 items-center justify-center rounded-2xl border border-border bg-surface px-2 text-sm disabled:opacity-50"
          disabled={!landing}
          onClick={() => {
            if (!landing) return;
            void navigate({ to: "/encounters/collection/$id", params: { id: landing.id }, hash: "style" });
          }}
        >
          Landing Zone
          <span className="ml-1.5 text-subtle">{waiting} {waiting === 1 ? "card" : "cards"}</span>
        </button>
        <button type="button" className="flex min-h-11 items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-surface px-2 text-sm" onClick={onNewDeck}>
          <Plus className="size-4" />
          New Deck
        </button>
      </div>
      {moving ? (
        <p className="flex items-center justify-between gap-3 text-sm text-subtle">
          <span>Choose a section for {moving.name}.</span>
          <button type="button" className="text-fg underline-offset-2 hover:underline" onClick={() => setMoving(null)}>Cancel</button>
        </p>
      ) : null}
      {shownSections.filter((id) => showVelomere || id !== "velomere").map((id) => {
        const custom = id === "velomere" || id === "reference" || id === "yours" || id === "oracle" ? null : [...savedSections, ...pendingSections].find((item) => item.id === id);
        if (!sections[id as SectionId] && !custom) return null;
        const members = custom ? membersOf(custom.id) : [];
        return (
          <div
            key={id}
            className="min-w-0"
            ref={(node) => {
              if (node) sectionNodes.current.set(id, node);
              else sectionNodes.current.delete(id);
            }}
          >
            {custom ? (
              <Section
                title={sectionRenames[custom.id] ?? custom.name}
                count={members.length}
                expanded={moving ? false : Boolean(open[custom.id])}
                onToggle={() => onToggle(custom.id)}
                choosing={moving != null}
                onChoose={() => chooseSection(custom.id)}
                arranging={arranging}
                editing={editing?.section === custom.id}
                canUp={shownSections[0] !== custom.id}
                canDown={shownSections[shownSections.length - 1] !== custom.id}
                onUp={() => shift(custom.id, -1)}
                onDown={() => shift(custom.id, 1)}
                onEdit={() => requestEdit(custom.id)}
                onRename={() => {
                  setRenamingId(custom.id);
                  setSectionName(sectionRenames[custom.id] ?? custom.name);
                  setNamingSection(true);
                }}
                onRemove={
                  arranging
                    ? () => {
                        setArrangeDraft((current) => (current ?? shownSections).filter((item) => item !== custom.id));
                        setPendingSections((current) => current.filter((item) => item.id !== custom.id));
                      }
                    : undefined
                }
              >
                {members.length === 0 ? <p className="text-sm text-subtle">No decks in this section yet.</p> : null}
                <div className="grid grid-cols-3 gap-2">
                  {displayIds(custom.id).map((deckId, index, list) => {
                    const deck = members.find((item) => String(item.id) === deckId) ?? decks.find((item) => String(item.id) === deckId);
                    if (!deck || deck.locked) return null;
                    return (
                      <Tile
                        key={deck.id}
                        name={deck.name}
                        dragId={String(deck.id)}
                        count={deck.cardCount ?? 0}
                        back={deckLooks[String(deck.id)]?.cardBack || FRESH_DECK_BACK}
                        place={deckLooks[String(deck.id)]}
                        onView={() => void navigate({ to: "/deck/$deckId", params: { deckId: String(deck.id) } })}
                        active={isActive(deck.id)}
                        onActivate={() => void activate(deck.id).catch((err: Error) => toast(err.message))}
                        editing={editing?.section === custom.id}
                        draggable
                        onPlace={(dragged, target) => place(custom.id, dragged, target)}
                        onDelete={() => askDelete({ kind: "deck", id: String(deck.id), name: deck.name })}
                        onMove={() => startMove(deck.id, deck.name, custom.id)}
                        canLeft={index > 0}
                        canRight={index < list.length - 1}
                        onNudge={(dir) => nudge(custom.id, deckId, dir)}
                      />
                    );
                  })}
                </div>
                {editing?.section === custom.id ? <EditNote onDone={requestCloseEdit} /> : null}
              </Section>
            ) : (
              sections[id as SectionId]
            )}
          </div>
        );
      })}
      {arranging && !moving ? (
        <button
          type="button"
          className="flex min-h-14 w-full items-center gap-2 rounded-2xl border border-dotted border-border bg-surface px-3 py-3 text-left opacity-60"
          onClick={() => {
            setRenamingId(null);
            setSectionName("");
            setNamingSection(true);
          }}
        >
          <span className="min-w-0 flex-1 truncate font-display text-2xl">Add new section</span>
          <ChevronDown className="size-5 shrink-0 text-muted" />
        </button>
      ) : null}
      <Dialog
        open={prompt != null}
        onOpenChange={(next) => {
          if (!next && !busy) closePrompt(true);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Commit these changes?</DialogTitle>
            <DialogDescription>Nothing is saved until you commit. Leaving, or closing edit, discards this list.</DialogDescription>
          </DialogHeader>
          <ul className="grid gap-2 text-sm text-fg">
            {changeLines.map((line, index) => <li key={`${line}-${index}`}>{line}</li>)}
          </ul>
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={busy} onClick={discard}>Discard</Button>
            <Button type="button" disabled={busy || changeLines.length === 0} onClick={() => void commit()}>{busy ? "Committing…" : "Commit"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={pendingRemove != null} onOpenChange={(next) => { if (!next) setPendingRemove(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this deck?</DialogTitle>
            <DialogDescription>
              {pendingRemove?.name} will be marked for deletion. It stays in the deck until you finish editing and commit.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setPendingRemove(null)}>Cancel</Button>
            <Button
              type="button"
              onClick={() => {
                if (pendingRemove) markDeleted(pendingRemove);
                setPendingRemove(null);
              }}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={namingSection} onOpenChange={(next) => { if (!next) { setNamingSection(false); setRenamingId(null); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{renamingId ? "Rename this section" : "Name this section"}</DialogTitle>
            <DialogDescription>{renamingId ? "Velomere, Standard decks, Tarot, and Oracle keep their names." : "It is added at the bottom. Nothing is kept until you commit the arrangement."}</DialogDescription>
          </DialogHeader>
          <Input
            value={sectionName}
            autoFocus
            maxLength={40}
            placeholder="Section name"
            aria-label="Section name"
            onChange={(event) => setSectionName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                addSection();
              }
            }}
          />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => { setNamingSection(false); setRenamingId(null); }}>Cancel</Button>
            <Button type="button" disabled={!sectionName.trim()} onClick={addSection}>{renamingId ? "Rename" : "Add"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function EditNote({ onDone }: { onDone: () => void }) {
  return (
    <div className="mt-3 flex justify-end">
      <Button type="button" variant="secondary" onClick={onDone}>Done</Button>
    </div>
  );
}

function Section({
  title,
  count,
  expanded,
  onToggle,
  arranging,
  editing = false,
  canUp,
  canDown,
  onUp,
  onDown,
  onEdit,
  onRename,
  onRemove,
  choosing = false,
  onChoose,
  children,
}: {
  title: string;
  count: number;
  expanded: boolean;
  onToggle: () => void;
  arranging: boolean;
  editing?: boolean;
  canUp: boolean;
  canDown: boolean;
  onUp: () => void;
  onDown: () => void;
  onEdit?: () => void;
  onRename?: () => void;
  onRemove?: () => void;
  choosing?: boolean;
  onChoose?: () => void;
  children: ReactNode;
}) {
  return (
    <section className={cn("overflow-hidden rounded-2xl border border-border bg-surface", choosing && "section-glow")}>
      <div className="flex min-h-14 items-center gap-2 px-3 py-3">
        {arranging && !choosing ? (
          <span className="flex shrink-0 flex-col overflow-hidden rounded-lg border border-border bg-bg">
            <button type="button" aria-label={`Move ${title} earlier`} disabled={!canUp} className="flex h-7 w-8 items-center justify-center border-b border-border text-fg disabled:opacity-30" onClick={onUp}>
              <ArrowUp className="size-3.5" />
            </button>
            <button type="button" aria-label={`Move ${title} later`} disabled={!canDown} className="flex h-7 w-8 items-center justify-center text-fg disabled:opacity-30" onClick={onDown}>
              <ArrowDown className="size-3.5" />
            </button>
          </span>
        ) : null}
        <button type="button" className="flex min-w-0 flex-1 items-baseline gap-2 text-left" aria-expanded={choosing ? false : expanded} aria-label={choosing ? `Move deck to ${title}` : undefined} onClick={choosing ? onChoose : onToggle}>
          <span className="truncate font-display text-2xl">{title}</span>
          <span className="shrink-0 text-sm text-subtle">{count} {count === 1 ? "deck" : "decks"}</span>
        </button>
        {onRename && arranging && !choosing ? (
          <button type="button" aria-label={`Rename ${title}`} className="flex size-9 shrink-0 items-center justify-center rounded-full text-muted" onClick={onRename}>
            <Pencil className="size-4" />
          </button>
        ) : null}
        {onEdit && !arranging && !choosing && expanded ? (
          <button type="button" aria-label={`Edit ${title}`} className={cn("flex size-9 shrink-0 items-center justify-center rounded-full", editing ? "bg-fg text-bg" : "text-muted")} onClick={onEdit}>
            <Pencil className="size-4" />
          </button>
        ) : null}
        {onRemove && arranging ? (
          <button type="button" aria-label={`Remove ${title}`} className="flex size-9 shrink-0 items-center justify-center text-muted" onClick={onRemove}>
            <Trash2 className="size-4" />
          </button>
        ) : null}
        <button type="button" aria-label={choosing ? `Move deck to ${title}` : expanded ? `Collapse ${title}` : `Expand ${title}`} className="flex size-9 shrink-0 items-center justify-center text-muted" onClick={choosing ? onChoose : onToggle}>
          <ChevronDown className={cn("size-5 transition-transform", expanded && "rotate-180")} />
        </button>
      </div>
      {expanded && !choosing ? <div className="border-t border-border px-3 py-3">{children}</div> : null}
    </section>
  );
}

function Tile({
  name,
  dragId,
  count,
  countLabel,
  note,
  back,
  place,
  onView,
  onStylize,
  active,
  onActivate,
  locked,
  editing,
  draggable,
  onDelete,
  onMove,
  onPlace,
  canLeft = false,
  canRight = false,
  onNudge,
}: {
  name: string;
  dragId?: string;
  count: number;
  countLabel?: string;
  note?: string;
  back: string;
  place?: { backX?: number; backY?: number; backScale?: number; backRotate?: number };
  onView: () => void;
  onStylize?: () => void;
  useLabel?: string;
  onUse?: () => void;
  active?: boolean;
  onActivate?: () => void;
  locked?: boolean;
  editing?: boolean;
  draggable?: boolean;
  onDelete?: () => void;
  onMove?: () => void;
  onPlace?: (dragged: string, target: string) => void;
  canLeft?: boolean;
  canRight?: boolean;
  onNudge?: (dir: -1 | 1) => void;
}) {
  const [dragging, setDragging] = useState(false);
  return (
    <div
      data-reorder={dragId || name}
      className={`relative flex min-h-0 flex-col rounded-2xl bg-bg p-3 ${dragging ? "opacity-60" : ""}`}
      onPointerDown={(event) => {
        if (!editing || !draggable || event.button !== 0) return;
        if ((event.target as HTMLElement).closest("button, input, label")) return;
        event.preventDefault();
        const origin = dragId || "";
        let hover = origin;
        setDragging(true);
        const movePointer = (ev: PointerEvent) => {
          const hit = document.elementFromPoint(ev.clientX, ev.clientY)?.closest("[data-reorder]");
          const over = hit?.getAttribute("data-reorder");
          if (over) hover = over;
        };
        const up = () => {
          window.removeEventListener("pointermove", movePointer);
          window.removeEventListener("pointerup", up);
          window.removeEventListener("pointercancel", up);
          setDragging(false);
          if (hover && hover !== origin) onPlace?.(origin, hover);
        };
        window.addEventListener("pointermove", movePointer);
        window.addEventListener("pointerup", up);
        window.addEventListener("pointercancel", up);
      }}
    >
      <div className="relative mx-auto aspect-[2/3] w-full max-w-[5.6rem] shrink-0">
        <button
          type="button"
          aria-label={editing ? name : `View ${name}`}
          className="absolute inset-0 overflow-hidden rounded-md bg-[#2c2926] shadow-card"
          onClick={() => {
            if (editing) return;
            onView();
          }}
        >
          <img
            src={back}
            alt=""
            draggable={false}
            loading="lazy"
            decoding="async"
            className="absolute inset-0 h-full w-full object-cover"
            style={{
              transform: `translate(${place?.backX ?? 0}%, ${place?.backY ?? 0}%) rotate(${place?.backRotate ?? 0}deg) scale(${Math.max(place?.backScale ?? 100, 100) / 100})`,
            }}
          />
          {editing ? null : <span className="pointer-events-none absolute bottom-1.5 left-1/2 -translate-x-1/2 rounded-full bg-black/70 px-2 py-0.5 text-[10px] tracking-wide text-white">View</span>}
        </button>
        {editing && onNudge ? (
          <>
            <button
              type="button"
              aria-label={`Move ${name} left`}
              disabled={!canLeft}
              className="absolute top-1/2 left-0.5 z-10 flex size-7 -translate-y-1/2 items-center justify-center rounded-full bg-black/75 text-white shadow-card disabled:opacity-25"
              onClick={() => onNudge(-1)}
            >
              <ChevronLeft className="size-5" />
            </button>
            <button
              type="button"
              aria-label={`Move ${name} right`}
              disabled={!canRight}
              className="absolute top-1/2 right-0.5 z-10 flex size-7 -translate-y-1/2 items-center justify-center rounded-full bg-black/75 text-white shadow-card disabled:opacity-25"
              onClick={() => onNudge(1)}
            >
              <ChevronRight className="size-5" />
            </button>
          </>
        ) : null}
        {onStylize ? (
          <button
            type="button"
            className="absolute top-1.5 left-1/2 z-10 -translate-x-1/2 rounded-full bg-black/70 px-2 py-0.5 text-[10px] tracking-wide text-white"
            onClick={onStylize}
          >
            Stylize
          </button>
        ) : null}
      </div>
      <span title={name} className={`mt-3 flex items-start gap-1 text-sm text-fg ${editing && draggable ? "cursor-grab" : ""}`}>
        <span className="min-w-0 line-clamp-2 leading-snug">{name}</span>
        {locked ? <Lock className="size-3.5 shrink-0 text-muted" /> : null}
      </span>
      <div className="mt-1 flex items-center justify-between gap-2">
        <span className="text-[11px] text-subtle">{countLabel ?? `${count} ${count === 1 ? "card" : "cards"}`}</span>
        {onActivate ? (
          <label className="flex items-center gap-1.5 text-[11px] text-muted">
            <input
              type="checkbox"
              className="size-3.5 accent-current"
              checked={!!active}
              onChange={() => {
                if (!active) onActivate();
              }}
              aria-label={active ? `${name} is the active deck` : `Make ${name} the active deck`}
            />
            Active deck
          </label>
        ) : null}
      </div>
      {note ? <p className="mt-1 text-[11px] leading-snug text-subtle">{note}</p> : null}
      {editing && (onDelete || onMove) ? (
        <div className="mt-2 flex items-center justify-between">
          {onDelete ? (
            <button type="button" aria-label={`Delete ${name}`} className="flex size-9 items-center justify-center rounded-full text-red-500" onClick={onDelete}>
              <Trash2 className="size-4" />
            </button>
          ) : <span />}
          {onMove ? (
            <button type="button" aria-label={`Move ${name}`} className="flex size-9 items-center justify-center rounded-full text-subtle" onClick={onMove}>
              <FolderInput className="size-4" />
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

const SECTION_TITLES = BUILTIN_SECTION_TITLES;

type SectionId = "velomere" | "reference" | "yours" | "oracle";

type Collection = { id: string; name: string; landing: boolean; cards: number; deckId?: number };

type Deleted = { kind: "deck" | "collection"; id: string; name: string };

type EditDraft = { section: string; order: string[]; base: string[]; deleted: Deleted[] };

type Prompt = { kind: "edit" | "arrange" | "leave" | "before-arrange" | "switch"; section?: string };

function normalizeSections(order: string[], customIds: string[] = []) {
  const ids = ["velomere", "reference", "yours", "oracle", ...customIds];
  const next = order.filter((id) => ids.includes(id));
  for (const id of ids) if (!next.includes(id)) next.push(id);
  return next;
}

function normalizeIds(fallback: string[], order: string[]) {
  const known = new Set(fallback);
  const next = order.filter((id) => known.has(id));
  for (const id of fallback) if (!next.includes(id)) next.push(id);
  return next;
}
