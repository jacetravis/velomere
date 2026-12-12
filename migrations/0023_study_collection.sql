-- Account-scoped research already retrieved for one deck.
-- Not canonical card text. No picture bytes. Unknown claims stay absent.

create table if not exists study_collection (
  user_id text not null,
  deck_id integer not null,
  context text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, deck_id)
);
