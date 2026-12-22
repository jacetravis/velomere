-- Creator and deck provenance. Independent of card text, artwork, and journals.
alter table decks add column if not exists about jsonb;
