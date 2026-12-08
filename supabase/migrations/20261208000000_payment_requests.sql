create table if not exists public.payment_requests (
  id uuid primary key default gen_random_uuid(),
  agent_id text not null check (agent_id ~ '^[a-z0-9]{1,63}\.ai$'),
  payee_address text not null check (payee_address ~ '^0x[0-9a-f]{40}$'),
  amount_atomic numeric(78, 0) not null check (amount_atomic > 0),
  owner_token_hash text not null check (owner_token_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'created' check (status in ('created', 'seen', 'submitted', 'confirmed', 'failed')),
  seen_count integer not null default 0 check (seen_count >= 0),
  created_at timestamptz not null default now(),
  first_seen_at timestamptz,
  confirmed_at timestamptz,
  payment_tx_hash text,
  payer_address text,
  constraint payment_tx_hash_format check (payment_tx_hash is null or payment_tx_hash ~ '^0x[0-9a-f]{64}$'),
  constraint payer_address_format check (payer_address is null or payer_address ~ '^0x[0-9a-f]{40}$')
);

create unique index if not exists payment_requests_tx_hash_unique
  on public.payment_requests (payment_tx_hash) where payment_tx_hash is not null;
create index if not exists payment_requests_agent_created_idx
  on public.payment_requests (agent_id, created_at desc);

create table if not exists public.payment_request_views (
  request_id uuid not null references public.payment_requests(id) on delete cascade,
  viewer_hash text not null check (viewer_hash ~ '^[0-9a-f]{64}$'),
  seen_at timestamptz not null default now(),
  primary key (request_id, viewer_hash)
);

alter table public.payment_requests enable row level security;
alter table public.payment_request_views enable row level security;
revoke all on public.payment_requests, public.payment_request_views from anon, authenticated;
grant usage on schema public to service_role;
grant select, insert, update, delete on public.payment_requests, public.payment_request_views to service_role;

create or replace function public.create_agentrail_payment_request(
  p_agent_id text,
  p_payee_address text,
  p_amount_atomic numeric,
  p_owner_token_hash text
) returns setof public.payment_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  recent_count integer;
begin
  if p_agent_id !~ '^[a-z0-9]{1,63}\.ai$' or
     p_payee_address !~ '^0x[0-9a-f]{40}$' or
     p_owner_token_hash !~ '^[0-9a-f]{64}$' or
     p_amount_atomic <= 0 then
    raise exception 'Invalid payment request.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_agent_id));
  select count(*) into recent_count
    from public.payment_requests
    where agent_id = p_agent_id and created_at > now() - interval '1 hour';
  if recent_count >= 12 then
    raise exception 'Request creation limit reached for this Agent ID.' using errcode = 'P0001';
  end if;

  return query
    insert into public.payment_requests(agent_id, payee_address, amount_atomic, owner_token_hash)
    values (p_agent_id, p_payee_address, p_amount_atomic, p_owner_token_hash)
    returning *;
end;
$$;

create or replace function public.mark_agentrail_payment_request_seen(
  p_request_id uuid,
  p_viewer_hash text
) returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  inserted_count integer;
  current_count integer;
begin
  if p_viewer_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid viewer token.' using errcode = '22023';
  end if;

  insert into public.payment_request_views(request_id, viewer_hash)
    values (p_request_id, p_viewer_hash)
    on conflict (request_id, viewer_hash) do nothing;
  get diagnostics inserted_count = row_count;

  if inserted_count > 0 then
    update public.payment_requests
      set seen_count = seen_count + 1,
          first_seen_at = coalesce(first_seen_at, now()),
          status = case when status = 'created' then 'seen' else status end
      where id = p_request_id;
  end if;

  select seen_count into current_count from public.payment_requests where id = p_request_id;
  if current_count is null then
    raise exception 'Payment request not found.' using errcode = 'P0002';
  end if;
  return current_count;
end;
$$;

revoke all on function public.create_agentrail_payment_request(text, text, numeric, text) from public, anon, authenticated;
revoke all on function public.mark_agentrail_payment_request_seen(uuid, text) from public, anon, authenticated;
grant execute on function public.create_agentrail_payment_request(text, text, numeric, text) to service_role;
grant execute on function public.mark_agentrail_payment_request_seen(uuid, text) to service_role;
