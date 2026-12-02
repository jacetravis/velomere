-- Account-scoped AI consent. Absence of a row means the reader has not chosen.
-- enabled and disabled are both explicit. A missing or failed read is not permission.

create table if not exists account_ai_consent (
  user_id text primary key,
  state text not null check (state in ('enabled', 'disabled')),
  revision bigint not null,
  setup_version integer not null,
  setup_complete boolean not null,
  backup_choice text not null check (backup_choice in ('pending', 'skipped', 'device', 'drive')),
  updated_at timestamptz not null default now()
);
