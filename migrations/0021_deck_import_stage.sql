-- Pieces of a deck import that is too large for one request.
-- Rows are private to the signed-in user and are removed when the deck commits or the import stops.
-- They are not a deck and are not shown in the library.

create table if not exists deck_import_stage (
  id serial primary key,
  user_id text not null,
  attempt_id text not null,
  seq integer not null,
  payload text not null,
  created_at timestamptz not null default now(),
  unique (user_id, attempt_id, seq)
);

create index if not exists deck_import_stage_user_idx on deck_import_stage (user_id, attempt_id);
