alter table public.payment_requests
  add column if not exists payment_signature_hash text;

create unique index if not exists payment_requests_signature_hash_unique
  on public.payment_requests (payment_signature_hash) where payment_signature_hash is not null;
