alter table public.payment_requests
  add column if not exists expires_at timestamptz not null default (now() + interval '24 hours');

update public.payment_requests set status = 'submitted'
  where status = 'pending' and payment_tx_hash is not null;
update public.payment_requests set status = 'seen'
  where status = 'pending' and payment_tx_hash is null;

alter table public.payment_requests
  drop constraint if exists payment_requests_status_check;

alter table public.payment_requests
  add constraint payment_requests_status_check
  check (status in ('created', 'seen', 'submitted', 'confirmed', 'failed'));

drop index if exists public.payment_requests_signature_hash_unique;
alter table public.payment_requests drop column if exists payment_signature_hash;

create table if not exists public.wallet_sessions (
  payer_id uuid primary key,
  blob text not null,
  updated_at timestamptz not null default now()
);

alter table public.wallet_sessions enable row level security;
revoke all on table public.wallet_sessions from public, anon, authenticated;
grant all on table public.wallet_sessions to service_role;
