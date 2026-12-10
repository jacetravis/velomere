import { getSql } from "@/lib/db";
import { GUEST_DAILY_AI_LIMIT, SHARED_DEV_USER_ID, isGuestEmail } from "@/lib/auth/guest";

/** Charges one model call for a guest profile. Authenticated accounts are unchanged. */
export async function chargeGuestAiUse(userId: string, email: string | null): Promise<void> {
  if (!userId || userId === SHARED_DEV_USER_ID || !isGuestEmail(email)) return;
  const sql = await getSql();
  const profile = await sql.query<{ user_id: string }>(
    "select user_id from guest_profile where user_id = $1 limit 1",
    [userId],
  );
  if (!profile.length) throw new Error("This guest session cannot use AI.");
  const rows = await sql.query<{ calls: number }>(
    `insert into guest_ai_usage (user_id, day, calls)
     values ($1, current_date, 1)
     on conflict (user_id, day) do update
     set calls = guest_ai_usage.calls + 1
     where guest_ai_usage.calls < $2
     returning calls`,
    [userId, GUEST_DAILY_AI_LIMIT],
  );
  if (!rows.length) throw new Error("Guest AI use for today is full. The table still works without it.");
}