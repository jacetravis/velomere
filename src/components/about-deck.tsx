"use client";

import { ExternalLink, ChevronDown, ChevronUp, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  aboutSupportAction,
  cleanDeckAbout,
  emptyAbout,
  isAboutEmpty,
  linkKindLabel,
  preferAbout,
  type AboutContact,
  type AboutCreator,
  type AboutLink,
  type AboutLinkKind,
  type AboutOrigin,
  type AboutPurchase,
  type DeckAbout,
} from "@/lib/cards/about";
import { readDeckAbout, saveDeckAbout } from "@/lib/cards/about-server";
import { useJournal } from "@/lib/journal/store";

const KINDS: AboutLinkKind[] = ["website", "youtube", "instagram", "tiktok", "facebook", "kickstarter", "patreon", "store", "other"];

function move<T>(list: T[], index: number, dir: -1 | 1): T[] {
  const next = index + dir;
  if (next < 0 || next >= list.length) return list;
  const copy = list.slice();
  const [item] = copy.splice(index, 1);
  if (item === undefined) return list;
  copy.splice(next, 0, item);
  return copy;
}

function External({ href, children }: { href: string; children: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm text-fg underline">
      {children}
      <ExternalLink className="size-3.5" aria-hidden="true" />
    </a>
  );
}

function originLine(origin: AboutOrigin | undefined) {
  if (origin === "researched") return <p className="text-xs text-subtle">Researched summary. Not a creator statement.</p>;
  if (origin === "creator") return <p className="text-xs text-subtle">From the creator.</p>;
  return null;
}

function ReadAbout({ about }: { about: DeckAbout }) {
  const support = aboutSupportAction(about);
  const authors = about.creators.filter((item) => item.role === "author");
  const artists = about.creators.filter((item) => item.role === "artist");
  const others = about.creators.filter((item) => item.role !== "author" && item.role !== "artist");
  const deck = about.deck;
  const showCreator = about.creators.length > 0 || !!about.publisher;
  const showDeck = !isAboutEmpty({ ...emptyAbout(), deck, creators: [], links: [], contacts: [], purchaseLinks: [], sources: [] });
  return (
    <div className="grid gap-6">
      {support ? (
        <a
          href={support.href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-12 items-center justify-center gap-2 rounded-md bg-accent px-4 text-sm font-medium text-accent-fg"
        >
          {support.label}
          <ExternalLink className="size-4" aria-hidden="true" />
        </a>
      ) : null}
      {showCreator ? (
        <section className="grid gap-3">
          <h3 className="font-display text-2xl">About the creator</h3>
          {authors.length ? <p className="text-sm text-fg">Author. {authors.map((item) => item.name).join(", ")}</p> : null}
          {artists.length ? <p className="text-sm text-fg">Artist. {artists.map((item) => item.name).join(", ")}</p> : null}
          {others.map((item) => (
            <p key={`${item.role}-${item.name}`} className="text-sm text-fg">{item.role}. {item.name}</p>
          ))}
          {about.creators.map((item) =>
            item.portrait ? (
              <img key={`${item.name}-face`} src={item.portrait} alt="" className="h-24 w-24 rounded-full object-cover" referrerPolicy="no-referrer" />
            ) : null,
          )}
          {about.creators.map((item) =>
            item.biography ? (
              <p key={`${item.name}-bio`} className="text-sm leading-relaxed text-muted">{item.biography}</p>
            ) : null,
          )}
          {about.publisher ? <p className="text-sm text-fg">Publisher. {about.publisher}</p> : null}
        </section>
      ) : null}
      {showDeck ? (
        <section className="grid gap-2">
          <h3 className="font-display text-2xl">About the deck</h3>
          {deck.title ? <p className="text-sm text-fg">{deck.title}</p> : null}
          {deck.description ? <p className="text-sm leading-relaxed text-muted">{deck.description}</p> : null}
          {originLine(deck.descriptionOrigin)}
          {deck.inspiration ? <p className="text-sm leading-relaxed text-muted">{deck.inspiration}</p> : null}
          {originLine(deck.inspirationOrigin)}
          {deck.tradition ? <p className="text-sm text-fg">Tradition. {deck.tradition}</p> : null}
          {deck.published ? <p className="text-sm text-fg">Published. {deck.published}</p> : null}
          {deck.edition ? <p className="text-sm text-fg">Edition. {deck.edition}</p> : null}
          {deck.cardCount ? <p className="text-sm text-fg">Cards. {deck.cardCount}</p> : null}
          {deck.companions ? <p className="text-sm text-fg">Related. {deck.companions}</p> : null}
          {deck.guidebook ? <p className="text-sm text-fg">Guidebook. {deck.guidebook}</p> : null}
        </section>
      ) : null}
      {about.links.length ? (
        <section className="grid gap-2">
          <h3 className="font-display text-2xl">Explore the creator's work</h3>
          {about.links.map((item) => (
            <p key={item.url}>
              <External href={item.url}>{item.label || linkKindLabel(item.kind)}</External>
            </p>
          ))}
        </section>
      ) : null}
      {about.contacts.length ? (
        <section className="grid gap-2">
          <h3 className="font-display text-2xl">Contact</h3>
          {about.contacts.map((item) =>
            item.kind === "email" ? (
              <a key={item.value} href={`mailto:${item.value}`} className="text-sm text-fg underline">{item.label || item.value}</a>
            ) : item.kind === "page" ? (
              <External key={item.value} href={item.value}>{item.label || "Contact page"}</External>
            ) : (
              <p key={item.value} className="text-sm text-fg">{item.label ? `${item.label}. ` : ""}{item.value}</p>
            ),
          )}
        </section>
      ) : null}
      {about.sources.length ? (
        <section className="grid gap-2">
          <h3 className="text-sm text-subtle">Sources</h3>
          {about.sources.map((item) => (
            <p key={item.url}>
              <External href={item.url}>{item.note || item.url}</External>
            </p>
          ))}
        </section>
      ) : null}
    </div>
  );
}

export function AboutDeck({
  deckId,
  deckName,
  locked,
  open,
  onOpenChange,
}: {
  deckId: number;
  deckName: string;
  locked: boolean;
  open: boolean;
  onOpenChange: (next: boolean) => void;
}) {
  const remember = useJournal((state) => state.rememberDeckAbout);
  const [about, setAbout] = useState<DeckAbout | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<DeckAbout>(emptyAbout());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancel = false;
    setEditing(false);
    void (async () => {
      let server: DeckAbout | null = null;
      try {
        server = await readDeckAbout({ data: { deckId } });
      } catch {
        server = null;
      }
      if (cancel) return;
      const stored = useJournal.getState().deckAbouts?.[String(deckId)] ?? null;
      const shown = preferAbout(server, stored);
      setAbout(shown);
      setDraft(shown ?? emptyAbout());
    })();
    return () => {
      cancel = true;
    };
  }, [open, deckId]);

  const save = async () => {
    const cleaned = cleanDeckAbout(draft).about;
    if (!cleaned) {
      toast("That note could not be saved.");
      return;
    }
    setSaving(true);
    try {
      await saveDeckAbout({ data: { deckId, about: cleaned } });
      remember(deckId, cleaned);
      setAbout(isAboutEmpty(cleaned) ? null : cleaned);
      setEditing(false);
      toast("About Deck saved");
    } catch (err) {
      toast(err instanceof Error ? err.message : "About Deck was not saved.");
    } finally {
      setSaving(false);
    }
  };

  const setCreator = (index: number, patch: Partial<AboutCreator>) => {
    setDraft((current) => ({
      ...current,
      creators: current.creators.map((item, at) => (at === index ? { ...item, ...patch } : item)),
    }));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[min(86vh,44rem)] flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>About Deck</DialogTitle>
          <DialogDescription>{deckName}. Creator credits stay with the deck, apart from the cards and the journal.</DialogDescription>
        </DialogHeader>
        <div className="grid min-h-0 gap-4 overflow-y-auto pr-1">
          {!editing ? (
            about && !isAboutEmpty(about) ? <ReadAbout about={about} /> : <p className="text-sm text-muted">Nothing has been recorded about this deck yet.</p>
          ) : (
            <div className="grid gap-5">
              <section className="grid gap-3">
                <h3 className="text-sm text-fg">About the creator</h3>
                {draft.creators.map((item, index) => (
                  <div key={index} className="grid gap-2 rounded-xl border border-border p-3">
                    <div className="flex flex-wrap gap-2">
                      <Label className="sr-only" htmlFor={`about-name-${index}`}>Name</Label>
                      <Input id={`about-name-${index}`} value={item.name} placeholder="Name" onChange={(event) => setCreator(index, { name: event.target.value })} />
                      <Label className="sr-only" htmlFor={`about-role-${index}`}>Role</Label>
                      <select
                        id={`about-role-${index}`}
                        className="h-11 rounded-md border border-border bg-bg px-3 text-sm"
                        value={item.role === "author" || item.role === "artist" ? item.role : "contributor"}
                        onChange={(event) => setCreator(index, { role: event.target.value })}
                      >
                        <option value="author">Author</option>
                        <option value="artist">Artist</option>
                        <option value="contributor">Contributor</option>
                      </select>
                      {item.role !== "author" && item.role !== "artist" ? (
                        <Input value={item.role === "contributor" ? "" : item.role} placeholder="Role" onChange={(event) => setCreator(index, { role: event.target.value || "contributor" })} />
                      ) : null}
                    </div>
                    <Input value={item.portrait ?? ""} placeholder="Portrait link, https://" onChange={(event) => setCreator(index, { portrait: event.target.value })} />
                    <Textarea value={item.biography ?? ""} placeholder="Biography" onChange={(event) => setCreator(index, { biography: event.target.value })} />
                    <div className="flex gap-2">
                      <Button type="button" variant="ghost" size="icon" aria-label="Move creator up" onClick={() => setDraft((current) => ({ ...current, creators: move(current.creators, index, -1) }))}><ChevronUp /></Button>
                      <Button type="button" variant="ghost" size="icon" aria-label="Move creator down" onClick={() => setDraft((current) => ({ ...current, creators: move(current.creators, index, 1) }))}><ChevronDown /></Button>
                      <Button type="button" variant="ghost" size="icon" aria-label="Remove creator" onClick={() => setDraft((current) => ({ ...current, creators: current.creators.filter((_, at) => at !== index) }))}><Trash2 /></Button>
                    </div>
                  </div>
                ))}
                <Button type="button" variant="secondary" onClick={() => setDraft((current) => ({ ...current, creators: [...current.creators, { name: "", role: "contributor" }] }))}>
                  <Plus /> Add a creator
                </Button>
                <Label htmlFor="about-publisher">Publisher</Label>
                <Input id="about-publisher" value={draft.publisher ?? ""} onChange={(event) => setDraft((current) => ({ ...current, publisher: event.target.value }))} />
              </section>
              <section className="grid gap-2">
                <h3 className="text-sm text-fg">About the deck</h3>
                <Input value={draft.deck.title ?? ""} placeholder="Official title" onChange={(event) => setDraft((current) => ({ ...current, deck: { ...current.deck, title: event.target.value } }))} />
                <Textarea value={draft.deck.description ?? ""} placeholder="Description" onChange={(event) => setDraft((current) => ({ ...current, deck: { ...current.deck, description: event.target.value } }))} />
                <select
                  className="h-11 rounded-md border border-border bg-bg px-3 text-sm"
                  aria-label="Description source"
                  value={draft.deck.descriptionOrigin ?? "creator"}
                  onChange={(event) => setDraft((current) => ({ ...current, deck: { ...current.deck, descriptionOrigin: event.target.value as AboutOrigin } }))}
                >
                  <option value="creator">Creator-provided</option>
                  <option value="researched">Researched summary</option>
                </select>
                <Textarea value={draft.deck.inspiration ?? ""} placeholder="Inspiration and philosophy" onChange={(event) => setDraft((current) => ({ ...current, deck: { ...current.deck, inspiration: event.target.value } }))} />
                <Input value={draft.deck.tradition ?? ""} placeholder="Deck type and tradition" onChange={(event) => setDraft((current) => ({ ...current, deck: { ...current.deck, tradition: event.target.value } }))} />
                <Input value={draft.deck.published ?? ""} placeholder="Original publication date" onChange={(event) => setDraft((current) => ({ ...current, deck: { ...current.deck, published: event.target.value } }))} />
                <Input value={draft.deck.edition ?? ""} placeholder="Edition or version" onChange={(event) => setDraft((current) => ({ ...current, deck: { ...current.deck, edition: event.target.value } }))} />
                <Input
                  value={draft.deck.cardCount ?? ""}
                  inputMode="numeric"
                  placeholder="Official card count"
                  onChange={(event) => {
                    const cardCount = Number(event.target.value);
                    setDraft((current) => ({ ...current, deck: { ...current.deck, cardCount: Number.isInteger(cardCount) ? cardCount : undefined } }));
                  }}
                />
                <Input value={draft.deck.companions ?? ""} placeholder="Companion or related decks" onChange={(event) => setDraft((current) => ({ ...current, deck: { ...current.deck, companions: event.target.value } }))} />
                <Input value={draft.deck.guidebook ?? ""} placeholder="Guidebook" onChange={(event) => setDraft((current) => ({ ...current, deck: { ...current.deck, guidebook: event.target.value } }))} />
              </section>
              <LinkEditor
                links={draft.links}
                onChange={(links) => setDraft((current) => ({ ...current, links }))}
              />
              <ContactEditor
                contacts={draft.contacts}
                onChange={(contacts) => setDraft((current) => ({ ...current, contacts }))}
              />
              <PurchaseEditor
                links={draft.purchaseLinks}
                onChange={(purchaseLinks) => setDraft((current) => ({ ...current, purchaseLinks }))}
              />
              <section className="grid gap-2">
                <h3 className="text-sm text-fg">Sources</h3>
                {draft.sources.map((item, index) => (
                  <div key={index} className="flex flex-wrap gap-2">
                    <Input className="min-w-0 flex-1" value={item.url} placeholder="https://" onChange={(event) => setDraft((current) => ({ ...current, sources: current.sources.map((row, at) => at === index ? { ...row, url: event.target.value } : row) }))} />
                    <Input className="min-w-0 flex-1" value={item.note ?? ""} placeholder="What this source supports" onChange={(event) => setDraft((current) => ({ ...current, sources: current.sources.map((row, at) => at === index ? { ...row, note: event.target.value } : row) }))} />
                    <Button type="button" variant="ghost" size="icon" aria-label="Remove source" onClick={() => setDraft((current) => ({ ...current, sources: current.sources.filter((_, at) => at !== index) }))}><Trash2 /></Button>
                  </div>
                ))}
                <Button type="button" variant="secondary" onClick={() => setDraft((current) => ({ ...current, sources: [...current.sources, { url: "" }] }))}><Plus /> Add a source</Button>
              </section>
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {locked ? null : editing ? (
            <>
              <Button type="button" disabled={saving} onClick={() => void save()}>{saving ? "Saving…" : "Save"}</Button>
              <Button type="button" variant="ghost" onClick={() => { setDraft(about ?? emptyAbout()); setEditing(false); }}>Discard</Button>
            </>
          ) : (
            <Button type="button" variant="secondary" onClick={() => { setDraft(about ?? emptyAbout()); setEditing(true); }}>Edit</Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function LinkEditor({ links, onChange }: { links: AboutLink[]; onChange: (next: AboutLink[]) => void }) {
  return (
    <section className="grid gap-2">
      <h3 className="text-sm text-fg">Explore the creator's work</h3>
      {links.map((item, index) => (
        <div key={index} className="grid gap-2">
          <div className="flex flex-wrap gap-2">
            <select className="h-11 rounded-md border border-border bg-bg px-3 text-sm" aria-label="Link type" value={item.kind} onChange={(event) => onChange(links.map((row, at) => at === index ? { ...row, kind: event.target.value as AboutLinkKind } : row))}>
              {KINDS.map((kind) => <option key={kind} value={kind}>{linkKindLabel(kind)}</option>)}
            </select>
            <Input className="min-w-0 flex-1" value={item.url} placeholder="https://" onChange={(event) => onChange(links.map((row, at) => at === index ? { ...row, url: event.target.value } : row))} />
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" size="icon" aria-label="Move link up" onClick={() => onChange(move(links, index, -1))}><ChevronUp /></Button>
            <Button type="button" variant="ghost" size="icon" aria-label="Move link down" onClick={() => onChange(move(links, index, 1))}><ChevronDown /></Button>
            <Button type="button" variant="ghost" size="icon" aria-label="Remove link" onClick={() => onChange(links.filter((_, at) => at !== index))}><Trash2 /></Button>
          </div>
        </div>
      ))}
      <Button type="button" variant="secondary" onClick={() => onChange([...links, { kind: "website", url: "" }])}><Plus /> Add a link</Button>
    </section>
  );
}

function ContactEditor({ contacts, onChange }: { contacts: AboutContact[]; onChange: (next: AboutContact[]) => void }) {
  return (
    <section className="grid gap-2">
      <h3 className="text-sm text-fg">Contact</h3>
      {contacts.map((item, index) => (
        <div key={index} className="flex flex-wrap gap-2">
          <select className="h-11 rounded-md border border-border bg-bg px-3 text-sm" aria-label="Contact type" value={item.kind} onChange={(event) => onChange(contacts.map((row, at) => at === index ? { ...row, kind: event.target.value as AboutContact["kind"] } : row))}>
            <option value="email">Email</option>
            <option value="page">Contact page</option>
            <option value="other">Other</option>
          </select>
          <Input className="min-w-0 flex-1" value={item.value} placeholder={item.kind === "email" ? "name@studio.com" : "https://"} onChange={(event) => onChange(contacts.map((row, at) => at === index ? { ...row, value: event.target.value } : row))} />
          <Button type="button" variant="ghost" size="icon" aria-label="Move contact up" onClick={() => onChange(move(contacts, index, -1))}><ChevronUp /></Button>
          <Button type="button" variant="ghost" size="icon" aria-label="Move contact down" onClick={() => onChange(move(contacts, index, 1))}><ChevronDown /></Button>
          <Button type="button" variant="ghost" size="icon" aria-label="Remove contact" onClick={() => onChange(contacts.filter((_, at) => at !== index))}><Trash2 /></Button>
        </div>
      ))}
      <Button type="button" variant="secondary" onClick={() => onChange([...contacts, { kind: "email", value: "" }])}><Plus /> Add a contact</Button>
    </section>
  );
}

function PurchaseEditor({ links, onChange }: { links: AboutPurchase[]; onChange: (next: AboutPurchase[]) => void }) {
  return (
    <section className="grid gap-2">
      <h3 className="text-sm text-fg">Support the creator</h3>
      <p className="text-xs text-subtle">Use a destination the creator controls. Direct store first, then an official campaign, a publisher, or a verified retailer.</p>
      {links.map((item, index) => (
        <div key={index} className="flex flex-wrap gap-2">
          <select className="h-11 rounded-md border border-border bg-bg px-3 text-sm" aria-label="Purchase kind" value={String(item.rank)} onChange={(event) => onChange(links.map((row, at) => at === index ? { ...row, rank: Number(event.target.value) as AboutPurchase["rank"] } : row))}>
            <option value="1">Direct store</option>
            <option value="2">Crowdfunding</option>
            <option value="3">Publisher</option>
            <option value="4">Retailer</option>
          </select>
          <Input className="min-w-0 flex-1" value={item.url} placeholder="https://" onChange={(event) => onChange(links.map((row, at) => at === index ? { ...row, url: event.target.value } : row))} />
          <Button type="button" variant="ghost" size="icon" aria-label="Remove purchase link" onClick={() => onChange(links.filter((_, at) => at !== index))}><Trash2 /></Button>
        </div>
      ))}
      <Button type="button" variant="secondary" onClick={() => onChange([...links, { rank: 1, url: "", label: "Purchase original deck" }])}><Plus /> Add a purchase link</Button>
    </section>
  );
}
