-- One row per email. The email is kept only as a hash, so the 7 free days stay
-- used up even after someone deletes the account and signs up again.
create table public.account_access (
  email_hash text primary key,
  user_id uuid,
  trial_started_at timestamptz not null default now(),
  trial_ends_at timestamptz not null default now() + interval '7 days',
  paid_until timestamptz,
  plan text check (plan in ('monthly', 'yearly')),
  updated_at timestamptz not null default now()
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  email_hash text not null references public.account_access (email_hash),
  user_id uuid not null,
  plan text not null check (plan in ('monthly', 'yearly')),
  amount integer not null check (amount > 0), -- paise
  link_id text not null unique,
  link_url text not null,
  payment_id text unique,
  status text not null default 'created' check (status in ('created', 'paid', 'closed')),
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  covers_from timestamptz,
  covers_until timestamptz
);
create index payments_open_idx on public.payments (email_hash, created_at desc) where status = 'created';

-- No policies on purpose: phones can neither read nor write these tables.
alter table public.account_access enable row level security;
alter table public.payments enable row level security;
revoke all on public.account_access, public.payments from anon, authenticated;
grant select, insert, update on public.account_access, public.payments to service_role;

-- Returns the row for an email, starting its free days the first time only.
create function public.open_access(p_email_hash text, p_user uuid)
returns public.account_access language sql security definer set search_path = '' as $$
  insert into public.account_access as a (email_hash, user_id) values (p_email_hash, p_user)
  on conflict (email_hash) do update set user_id = excluded.user_id
  returning a.*;
$$;

-- Marks a link paid and adds the time. Safe to call twice for the same payment:
-- the app and the webhook usually both report it.
create function public.record_payment(p_link text, p_payment text, p_amount integer)
returns public.account_access language plpgsql security definer set search_path = '' as $$
declare
  pay public.payments;
  acc public.account_access;
  starts timestamptz;
  ends timestamptz;
begin
  select * into pay from public.payments where link_id = p_link for update;
  if not found then raise exception 'unknown payment link'; end if;
  select * into acc from public.account_access where email_hash = pay.email_hash for update;
  if pay.status = 'paid' then return acc; end if;
  if p_amount is distinct from pay.amount then raise exception 'amount does not match'; end if;

  -- Paying early never loses days that are left.
  starts := greatest(now(), acc.trial_ends_at, coalesce(acc.paid_until, now()));
  ends := starts + case pay.plan when 'yearly' then interval '1 year' else interval '1 month' end;
  update public.payments set status = 'paid', payment_id = p_payment, paid_at = now(),
    covers_from = starts, covers_until = ends where id = pay.id;
  update public.account_access set paid_until = ends, plan = pay.plan, updated_at = now()
    where email_hash = pay.email_hash returning * into acc;
  return acc;
end $$;

revoke all on function public.open_access(text, uuid) from public, anon, authenticated;
revoke all on function public.record_payment(text, text, integer) from public, anon, authenticated;
grant execute on function public.open_access(text, uuid) to service_role;
grant execute on function public.record_payment(text, text, integer) to service_role;
