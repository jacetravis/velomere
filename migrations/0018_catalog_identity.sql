-- Stable identity for official standard decks. Display names can change.
-- Null slugs stay allowed so personal decks are not forced into the catalog.

alter table decks add column if not exists catalog_slug text;
alter table decks add column if not exists catalog_version text;

create unique index if not exists decks_user_catalog_slug_idx
  on decks (user_id, catalog_slug);
