-- Google sign-in, one free trial per phone, and Razorpay autopay.

-- is_admin is set by hand (see README). Nothing the app sends can change it.
alter table public.account_access
  add column is_admin boolean not null default false,
  add column trial_blocked boolean not null default false;

-- A phone that has been used by any email cannot start another free trial.
create table public.trial_devices (
  device_hash text primary key,
  email_hash text not null,
  created_at timestamptz not null default now()
);

create table public.subscriptions (
  id text primary key, -- Razorpay's sub_… id
  email_hash text not null references public.account_access (email_hash),
  user_id uuid not null,
  mode text not null check (mode in ('live', 'test')),
  plan text not null check (plan in ('monthly', 'yearly')),
  status text not null default 'created',
  paid_count integer not null default 0,
  start_at timestamptz,
  cancel_at_end boolean not null default false,
  short_url text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index subscriptions_email_idx on public.subscriptions (email_hash, created_at desc);

-- No policies on purpose: phones can neither read nor write these tables.
alter table public.trial_devices enable row level security;
alter table public.subscriptions enable row level security;
revoke all on public.trial_devices, public.subscriptions from anon, authenticated;
grant select, insert, update on public.trial_devices, public.subscriptions to service_role;

-- One-time payment links are gone; autopay replaces them.
drop function public.record_payment(text, text, integer);
drop function public.open_access(text, uuid);

-- Returns the row for an email. The first time, starts 7 free days, unless this
-- phone already had them. Returns null for a new email that sent no phone id.
create function public.open_access(p_email_hash text, p_user uuid, p_device_hash text)
returns public.account_access language plpgsql security definer set search_path = '' as $$
declare
  acc public.account_access;
  owner text;
begin
  update public.account_access set user_id = p_user where email_hash = p_email_hash returning * into acc;
  if found then
    if p_device_hash is not null then
      insert into public.trial_devices (device_hash, email_hash) values (p_device_hash, p_email_hash)
        on conflict (device_hash) do nothing;
    end if;
    return acc;
  end if;
  if p_device_hash is null then return null; end if;

  insert into public.trial_devices (device_hash, email_hash) values (p_device_hash, p_email_hash)
    on conflict (device_hash) do nothing;
  select email_hash into owner from public.trial_devices where device_hash = p_device_hash;
  insert into public.account_access (email_hash, user_id, trial_ends_at, trial_blocked)
    values (p_email_hash, p_user,
      case when owner = p_email_hash then now() + interval '7 days' else now() end,
      owner <> p_email_hash)
    on conflict (email_hash) do update set user_id = excluded.user_id
    returning * into acc;
  return acc;
end $$;

-- Stores what Razorpay says about a subscription and adds the time that was paid
-- for. Safe to repeat: paid time and the number of payments only ever go up.
create function public.apply_subscription(p_sub text, p_mode text, p_status text, p_paid_count integer, p_paid_until timestamptz)
returns public.account_access language plpgsql security definer set search_path = '' as $$
declare
  sub public.subscriptions;
  acc public.account_access;
begin
  select * into sub from public.subscriptions where id = p_sub and mode = p_mode for update;
  if not found then raise exception 'unknown subscription'; end if;
  update public.subscriptions set
    status = case when sub.status in ('cancelled', 'completed', 'expired') then sub.status else p_status end,
    paid_count = greatest(sub.paid_count, p_paid_count), updated_at = now()
    where id = p_sub;
  if p_paid_until is not null and p_paid_count > sub.paid_count then
    update public.account_access set paid_until = greatest(coalesce(paid_until, p_paid_until), p_paid_until),
      plan = sub.plan, updated_at = now() where email_hash = sub.email_hash;
  end if;
  select * into acc from public.account_access where email_hash = sub.email_hash;
  return acc;
end $$;

revoke all on function public.open_access(text, uuid, text) from public, anon, authenticated;
revoke all on function public.apply_subscription(text, text, text, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.open_access(text, uuid, text) to service_role;
grant execute on function public.apply_subscription(text, text, text, integer, timestamptz) to service_role;
