-- Guest access. One row per guest user. Not the shared dev user.
-- Absence of a profile means the account is not a guest, so AI limits do not apply.

create table if not exists guest_profile (
  user_id text primary key,
  device_hash text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists guest_ai_usage (
  user_id text not null,
  day date not null,
  calls integer not null default 0,
  primary key (user_id, day)
);

create table if not exists guest_mint (
  ip_hash text not null,
  created_at timestamptz not null default now()
);

create index if not exists guest_mint_ip_time on guest_mint (ip_hash, created_at);
