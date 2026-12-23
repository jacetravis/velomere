export type JournalToggleKey = "card" | "dream" | "ritual" | "solace" | "personal";

export type BackupDestination = "download" | "folder" | "drive";

export type BackupPrefs = {
  auto: boolean;
  destination: BackupDestination;
  journals: Record<JournalToggleKey, boolean>;
  protect: boolean;
  cadenceMinutes: number;
  onlyWhenChanged: boolean;
  folderName: string;
  driveFolderId: string;
  lastPreparedAt: string | null;
  lastDownloadRequestedAt: string | null;
  lastLocalWriteAt: string | null;
  lastDriveUploadAt: string | null;
  lastVerifiedAt: string | null;
  contentDigest: string | null;
  status: string;
};

const CADENCE = [15, 60, 360, 1440];

export const JOURNAL_BACKUP_LABELS: Record<JournalToggleKey, string> = {
  card: "Card journal",
  dream: "Dream journal",
  ritual: "Ritual journal",
  solace: "Solace journal",
  personal: "Personal journal",
};

function emptyPrefs(): BackupPrefs {
  return {
    auto: false,
    destination: "download",
    journals: { card: true, dream: true, ritual: true, solace: true, personal: true },
    protect: false,
    cadenceMinutes: 60,
    onlyWhenChanged: true,
    folderName: "",
    driveFolderId: "",
    lastPreparedAt: null,
    lastDownloadRequestedAt: null,
    lastLocalWriteAt: null,
    lastDriveUploadAt: null,
    lastVerifiedAt: null,
    contentDigest: null,
    status: "",
  };
}

function prefsKey(accountId: string) {
  return `solace-backup-prefs:${accountId || "signed-out"}`;
}

export function backupPrefs(accountId: string): BackupPrefs {
  if (typeof window === "undefined") return emptyPrefs();
  const raw = window.localStorage.getItem(prefsKey(accountId));
  if (!raw) return emptyPrefs();
  try {
    const parsed = JSON.parse(raw) as Partial<BackupPrefs>;
    const cadence = CADENCE.includes(Number(parsed.cadenceMinutes)) ? Number(parsed.cadenceMinutes) : 60;
    const destination = parsed.destination === "folder" || parsed.destination === "drive" ? parsed.destination : "download";
    return {
      ...emptyPrefs(),
      auto: parsed.auto === true,
      destination,
      journals: {
        card: parsed.journals?.card !== false,
        dream: parsed.journals?.dream !== false,
        ritual: parsed.journals?.ritual !== false,
        solace: parsed.journals?.solace !== false,
        personal: parsed.journals?.personal !== false,
      },
      protect: parsed.protect === true,
      cadenceMinutes: cadence,
      onlyWhenChanged: parsed.onlyWhenChanged !== false,
      folderName: typeof parsed.folderName === "string" ? parsed.folderName : "",
      driveFolderId: typeof parsed.driveFolderId === "string" ? parsed.driveFolderId : "",
      lastPreparedAt: typeof parsed.lastPreparedAt === "string" ? parsed.lastPreparedAt : null,
      lastDownloadRequestedAt: typeof parsed.lastDownloadRequestedAt === "string" ? parsed.lastDownloadRequestedAt : null,
      lastLocalWriteAt: typeof parsed.lastLocalWriteAt === "string" ? parsed.lastLocalWriteAt : null,
      lastDriveUploadAt: typeof parsed.lastDriveUploadAt === "string" ? parsed.lastDriveUploadAt : null,
      lastVerifiedAt: typeof parsed.lastVerifiedAt === "string" ? parsed.lastVerifiedAt : null,
      contentDigest: typeof parsed.contentDigest === "string" ? parsed.contentDigest : null,
      status: typeof parsed.status === "string" ? parsed.status : "",
    };
  } catch {
    return emptyPrefs();
  }
}

export function rememberBackupPrefs(accountId: string, patch: Partial<BackupPrefs>) {
  const next = { ...backupPrefs(accountId), ...patch };
  if (patch.journals) next.journals = { ...backupPrefs(accountId).journals, ...patch.journals };
  if (typeof window !== "undefined") window.localStorage.setItem(prefsKey(accountId), JSON.stringify(next));
  return next;
}
