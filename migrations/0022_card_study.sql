-- Private study notes for a deck the reader already owns.
-- These rows are not canonical card text and they do not turn AI on.
-- They never store picture bytes.

create table if not exists card_study (
  user_id text not null,
  deck_id integer not null,
  card_id integer not null,
  artwork_key text not null,
  record text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, card_id)
);

create index if not exists card_study_deck_idx on card_study (user_id, deck_id);

create table if not exists study_job (
  user_id text not null,
  deck_id integer not null,
  job_id text not null,
  mode text not null,
  consent_revision integer not null,
  status text not null,
  summary text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, deck_id)
);
