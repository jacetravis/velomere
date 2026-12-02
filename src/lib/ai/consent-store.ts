import { consentWrite, type AiChoice, type BackupChoice, type ConsentRecord, type ConsentWrite } from "@/lib/ai/consent";

export type ConsentSql = {
  query: <T>(text: string, params?: unknown[]) => Promise<T[]>;
};

type Row = {
  user_id: string;
  state: AiChoice;
  revision: number | string;
  setup_version: number | string;
  setup_complete: boolean;
  backup_choice: BackupChoice;
  updated_at: string | Date;
};

function recordOf(row: Row): ConsentRecord {
  return {
    userId: row.user_id,
    state: row.state === "enabled" ? "enabled" : "disabled",
    revision: Number(row.revision),
    setupVersion: Number(row.setup_version),
    setupComplete: row.setup_complete === true,
    backupChoice: row.backup_choice === "skipped" || row.backup_choice === "device" || row.backup_choice === "drive" ? row.backup_choice : "pending",
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
  };
}

const READ = `select user_id, state, revision, setup_version, setup_complete, backup_choice, updated_at
  from account_ai_consent where user_id = $1`;

export async function loadConsent(sql: ConsentSql, userId: string): Promise<ConsentRecord | null> {
  const rows = await sql.query<Row>(READ, [userId]);
  return rows[0] ? recordOf(rows[0]) : null;
}

export async function saveConsent(
  sql: ConsentSql,
  userId: string,
  input: ConsentWrite,
): Promise<{ ok: true; record: ConsentRecord } | { ok: false; reason: "stale"; record: ConsentRecord | null }> {
  const current = await loadConsent(sql, userId);
  const decided = consentWrite(current, input);
  if (!decided.ok) return { ok: false, reason: "stale", record: current };
  const next = decided.next;
  if (!current) {
    const inserted = await sql.query<Row>(
      `insert into account_ai_consent (user_id, state, revision, setup_version, setup_complete, backup_choice)
       select $1, $2, $3, $4, $5, $6
       where not exists (select 1 from account_ai_consent where user_id = $1)
       returning user_id, state, revision, setup_version, setup_complete, backup_choice, updated_at`,
      [userId, next.state, next.revision, next.setupVersion, next.setupComplete, next.backupChoice],
    );
    if (!inserted[0]) {
      const raced = await loadConsent(sql, userId);
      return { ok: false, reason: "stale", record: raced };
    }
    return { ok: true, record: recordOf(inserted[0]) };
  }
  const updated = await sql.query<Row>(
    `update account_ai_consent
        set state = $2, revision = $3, setup_version = $4, setup_complete = $5, backup_choice = $6, updated_at = now()
      where user_id = $1 and revision = $7
      returning user_id, state, revision, setup_version, setup_complete, backup_choice, updated_at`,
    [userId, next.state, next.revision, next.setupVersion, next.setupComplete, next.backupChoice, current.revision],
  );
  if (!updated[0]) {
    const raced = await loadConsent(sql, userId);
    return { ok: false, reason: "stale", record: raced };
  }
  return { ok: true, record: recordOf(updated[0]) };
}
