import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { unzipSync, strFromU8 } from "fflate";
import { packSettingsArchive, type SettingsDocument } from "./ai/consent.ts";
import { backupPrefs } from "./backup/prefs.ts";
import {
  ARCHIVE_COMPLETE_RESTORE_COPY,
  ARCHIVE_DECK_RESTORE_COPY,
  DECK_ZIP_EXPORT_COPY,
  SETTINGS_EXPORT_COPY,
  STANDARD_SHEET_RESTORE_COPY,
  TABLE_BACKUP_EXPORT_COPY,
  journalDownloadCopy,
} from "./export-labels.ts";
import { readingToBackup } from "./journal/backup.ts";
import type { Reading } from "./journal/store.ts";
import { packJournalSnapshot, readBackupPayload } from "./journal/snapshot.ts";

const SECRET = /solace-sandbox-guest-token|solace_sandbox_guest|DATABASE_URL|BEGIN [A-Z ]*PRIVATE KEY|solace-physical-v1:/i;

function settingsDocument(): SettingsDocument {
  return {
    kind: "solace-archive",
    version: 1,
    purpose: "settings",
    createdAt: "2026-12-06T00:00:00.000Z",
    id: "settings-21",
    catalogVersion: "test",
    settings: {
      ai: { state: "disabled", revision: 2, setupVersion: 1, setupComplete: true, backupChoice: "device" },
      theme: "rite",
      atmosphere: { enabled: false, softness: 1, dim: 0.2, readAlong: true },
      voice: { listenSeconds: 10, silenceSeconds: 6, handsFree: false, enterSends: false, speak: false, rate: 1 },
      table: { readingHand: "left", velomereHand: "right", includeReversals: true, cutStyle: "turn", spreadOverlay: "on", shuffleLocked: false, global: null, decks: {} },
      tutorials: { welcome: "dismissed", suggestions: true, completed: { table: 1 }, hints: {} },
      journalAccess: { card: false, dream: false, ritual: false, solace: false },
      spreads: null,
      collection: null,
    },
  };
}

test("download labels name contents and whether that file can be restored", () => {
  assert.match(TABLE_BACKUP_EXPORT_COPY, /private journal entries/);
  assert.match(TABLE_BACKUP_EXPORT_COPY, /Replacing the table stays off/);
  assert.doesNotMatch(TABLE_BACKUP_EXPORT_COPY, /can be restored from Import all/);
  assert.match(TABLE_BACKUP_EXPORT_COPY, /live physical shuffle/);
  assert.match(TABLE_BACKUP_EXPORT_COPY, /session credentials/);
  assert.match(TABLE_BACKUP_EXPORT_COPY, /or a guest library download/);
  assert.match(SETTINGS_EXPORT_COPY, /Left out: private journal entries/);
  assert.match(SETTINGS_EXPORT_COPY, /cannot restore journals/);
  assert.match(DECK_ZIP_EXPORT_COPY, /cannot restore the Reading Table/);
  assert.match(STANDARD_SHEET_RESTORE_COPY, /cannot restore the Reading Table/);
  assert.match(ARCHIVE_DECK_RESTORE_COPY, /cannot restore private journals/);
  assert.match(ARCHIVE_COMPLETE_RESTORE_COPY, /only when a journal box above is checked/);
  const defaults = backupPrefs("synthetic-account-21");
  assert.deepEqual(defaults.journals, { card: true, dream: true, ritual: true, solace: true, personal: true });
  const all = journalDownloadCopy(defaults.journals);
  assert.match(all, /private journal entries that are switched on: Card journal, Dream journal, Ritual journal, Solace journal, Personal journal/);
  assert.match(all, /merged from Restore from file/);
  assert.match(all, /not a guest library file/);
  const cardOnly = journalDownloadCopy({ card: true, dream: false, ritual: false, solace: false, personal: false });
  assert.match(cardOnly, /Card journal/);
  assert.doesNotMatch(cardOnly, /Dream journal|Ritual journal|Solace journal|Personal journal/);
  assert.deepEqual(backupPrefs("synthetic-account-21").journals, defaults.journals);
});

test("a journal snapshot and a settings file keep their own scopes and no session secret", async () => {
  const backed = readingToBackup({
    id: "r-21",
    cardId: 1,
    cardName: "Kept",
    suit: "cups",
    rank: "ace",
    orientation: "upright",
    keywords: "",
    meaningSnapshot: "",
    notes: "private-note-21",
    question: "",
    pulledAt: "2026-12-06T00:00:00.000Z",
    updatedAt: "2026-12-06T00:00:00.000Z",
    deckId: 1,
    deckName: "Synthetic",
    manual: true,
    image: null,
    labelIds: [],
    token: "solace-sandbox-guest-token",
  } as Reading & { token: string });
  assert.equal("token" in backed, false);
  assert.equal(backed.notes, "private-note-21");
  const bytes = packJournalSnapshot({
    createdAt: "2026-12-06T00:00:00.000Z",
    id: "journal-21",
    scope: { readings: "included", dreams: "excluded", rituals: "excluded", conversations: "excluded", personal: "excluded" },
    library: { readings: [backed], dreams: [{ id: "d-21", body: "private-dream-left-out" }] },
  });
  const opened = await readBackupPayload(bytes);
  const row = (opened.library.readings as { notes?: string }[])[0];
  assert.equal(row?.notes, "private-note-21");
  assert.equal(Object.prototype.hasOwnProperty.call(opened.library, "dreams"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(opened.library, "rituals"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(opened.library, "conversations"), false);
  assert.doesNotMatch(JSON.stringify(opened), SECRET);
  assert.doesNotMatch(JSON.stringify(opened), /private-dream-left-out/);

  const settingsBytes = packSettingsArchive(settingsDocument());
  const settings = JSON.parse(strFromU8(unzipSync(settingsBytes)["settings.json"])) as Record<string, unknown>;
  assert.equal("readings" in settings, false);
  assert.equal("dreams" in settings, false);
  assert.equal(settings.theme, "rite");
  assert.doesNotMatch(JSON.stringify(settings), SECRET);
  assert.throws(() => packSettingsArchive({
    ...settingsDocument(),
    settings: { ...settingsDocument().settings, password: "not-a-setting" },
  } as SettingsDocument), /not allowed to hold/);
  assert.throws(() => packSettingsArchive({
    ...settingsDocument(),
    settings: { ...settingsDocument().settings, readings: [{ notes: "private-note-21" }] },
  } as SettingsDocument), /not a settings-only backup/);
});

test("the existing download controls show those labels and the table builder does not add a credential", () => {
  const page = readFileSync(new URL("../components/settings-page.tsx", import.meta.url), "utf8");
  const shell = readFileSync(new URL("../components/app-shell.tsx", import.meta.url), "utf8");
  const journal = readFileSync(new URL("../components/journal-backup.tsx", import.meta.url), "utf8");
  const settings = readFileSync(new URL("../components/settings-portability.tsx", import.meta.url), "utf8");
  const deck = readFileSync(new URL("../components/deck-page.tsx", import.meta.url), "utf8");
  const archiveSettings = readFileSync(new URL("../components/archive-settings.tsx", import.meta.url), "utf8");
  const archive = readFileSync(new URL("./archive.ts", import.meta.url), "utf8");
  assert.match(page, /const exportCopy = TABLE_BACKUP_EXPORT_COPY/);
  assert.equal(page.includes("GUEST_EXPORT_SCOPE"), false);
  assert.equal(page.includes("buildGuestArchive"), false);
  assert.equal(page.includes("restoreArchive("), false);
  assert.doesNotMatch(page, /This is the table backup:/);
  assert.ok(page.indexOf("{exportCopy}") < page.indexOf("Export all"));
  assert.ok(shell.indexOf("TABLE_BACKUP_EXPORT_COPY") < shell.indexOf("Export backup"));
  assert.ok(journal.indexOf("journalDownloadCopy(slice.journals)") < journal.indexOf("Download backup"));
  assert.match(journal, /Unsaved journal switches are not downloaded/);
  assert.ok(settings.indexOf("SETTINGS_EXPORT_COPY") < settings.indexOf("Save to this device"));
  assert.ok(deck.indexOf("DECK_ZIP_EXPORT_COPY") < deck.lastIndexOf("Export zip"));
  assert.ok(archiveSettings.indexOf("STANDARD_SHEET_RESTORE_COPY") < archiveSettings.indexOf("Export Standard Deck"));
  assert.ok(archiveSettings.indexOf("ARCHIVE_DECK_RESTORE_COPY") < archiveSettings.indexOf("Export Velomere Deck Archive"));
  assert.ok(archiveSettings.indexOf("ARCHIVE_COMPLETE_RESTORE_COPY") < archiveSettings.indexOf("Export Complete Velomere Archive"));
  const builder = archive.slice(archive.indexOf("export async function buildArchive"), archive.indexOf("async function cardsFromArchive"));
  assert.match(builder, /readings: state\.readings/);
  assert.match(builder, /dreams: state\.dreams/);
  assert.match(builder, /rituals: state\.rituals/);
  assert.match(builder, /conversations: state\.conversations/);
  assert.match(builder, /personal: state\.personal/);
  assert.doesNotMatch(builder, SECRET);
  assert.doesNotMatch(builder, /applyDraw|applyFlip|applyDeliver/);
});
