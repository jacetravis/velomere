-- Private references a reader attached to a deck they own.
-- These rows are not canonical card text. They do not store the original file.

create table if not exists deck_reference (
  user_id text not null,
  deck_id integer not null,
  reference_id text not null,
  kind text not null,
  name text not null,
  status text not null,
  body text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, reference_id)
);

create index if not exists deck_reference_deck_idx on deck_reference (user_id, deck_id);
