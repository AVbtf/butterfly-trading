-- Phase 5: impact foundation — branding columns + impact_allocations ledger.
-- Applied via Supabase SQL Editor on 2026-11-28; recorded here for version control.

alter table ngos
  add column if not exists logo_url      text,
  add column if not exists mission       text,
  add column if not exists accent_color  text;

alter table campaigns
  add column if not exists image_url     text;

create table if not exists impact_allocations (
  allocation_id uuid primary key default gen_random_uuid(),
  account_id    uuid not null references accounts(account_id),
  campaign_id   uuid not null references campaigns(campaign_id),
  amount_gbp    numeric not null check (amount_gbp > 0),
  status        text not null default 'directed',
  created_at    timestamptz not null default now()
);

create index if not exists idx_alloc_account  on impact_allocations(account_id);
create index if not exists idx_alloc_campaign on impact_allocations(campaign_id);

alter table impact_allocations enable row level security;
