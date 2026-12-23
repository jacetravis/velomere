import { JOURNAL_BACKUP_LABELS, type JournalToggleKey } from "@/lib/backup/prefs";

/** Shown before the signed-in Reading Table zip is downloaded. Not a new format. */
export const TABLE_BACKUP_EXPORT_COPY =
  "Included: private journal entries already saved for this account (readings, dreams, rituals, conversations, and the personal journal), reading decks, spreads, the room theme, the cut, the overlay, and table settings. Locked standard decks are listed without their card pictures, unless this is a developer account. Left out: Encounter history, the live physical shuffle, sign-in, session credentials, and any other account. Import all can check this file. Replacing the table stays off until the new decks can be finished before the old ones are removed. It is not a Velomere Archive, a journal snapshot, a settings file, or a guest library download. If it cannot be prepared, nothing already stored is changed.";

/** Shown before threshold-settings.zip. Journals stay out. */
export const SETTINGS_EXPORT_COPY =
  "Included: theme, table choices, tutorials, and the AI choice. Left out: private journal entries, deck pictures, sign-in, session credentials, and any other account. This file can be restored from Restore settings. It cannot restore journals, decks, Encounter history, or the Reading Table library. A download starts in the browser and is not a confirmed save. Canceling or a failed download changes nothing already stored.";

/** Shown before one unlocked deck zip. */
export const DECK_ZIP_EXPORT_COPY =
  "Included: this deck’s names, meanings, pictures, picture placement, the card back, and this deck’s table settings. Left out: private journals, Encounter history, other decks, sign-in, session credentials, and the live physical shuffle. It can be uploaded on a deck page. It is not a complete backup and cannot restore the Reading Table. Canceling or a failed export changes nothing already stored.";

/** Shown with the existing spreadsheet control. */
export const STANDARD_SHEET_RESTORE_COPY =
  "This spreadsheet can be imported on the deck page. It cannot restore the Reading Table, private journals, or Encounter history. Canceling or a failed export changes nothing already stored.";

/** Shown with the existing single-deck Velomere archive control. */
export const ARCHIVE_DECK_RESTORE_COPY =
  "This file can be restored from Import deck or archive. It cannot restore private journals or the Reading Table. Canceling or a failed export changes nothing already stored.";

/** Shown with the existing complete Velomere archive control. Journal boxes stay opt-in. */
export const ARCHIVE_COMPLETE_RESTORE_COPY =
  "Private journal entries are included only when a journal box above is checked. Leave those boxes unchecked and journal text stays out. This archive can be restored from Import deck or archive. It is not the Reading Table backup and it is not a guest library file. Canceling or a failed export changes nothing already stored.";

/** Describes the journals actually switched on. Does not turn any journal on. */
export function journalDownloadCopy(journals: Record<JournalToggleKey, boolean>): string {
  const on = (Object.keys(JOURNAL_BACKUP_LABELS) as JournalToggleKey[]).filter((key) => journals[key] === true);
  const which = on.length
    ? `This download contains private journal entries that are switched on: ${on.map((key) => JOURNAL_BACKUP_LABELS[key]).join(", ")}.`
    : "No journal is switched on, so this download does not contain private journal entries.";
  return `${which} It can be merged from Restore from file. It does not replace decks, the Reading Table, Encounter history, or another account. It is not a guest library file and it is not the full table backup. Canceling or a failed download changes nothing already stored.`;
}
