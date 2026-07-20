-- ============================================================
-- DealDex — plans, seats & billing
-- Run AFTER 0001_init.sql (SQL Editor → paste → Run).
-- Adds paid tiers to workspaces:
--   plan    'solo' | 'team'      (solo = 1 seat, no invites)
--   seat_limit                    (total seats incl. the owner)
--   seeded  bool                  (was it created pre-loaded with content)
--   subscription_status           (inactive | active | past_due | canceled)
-- Seat limits are enforced server-side (trigger) as well as in the app.
-- ============================================================

alter table public.workspaces
  add column if not exists plan text not null default 'solo'
    check (plan in ('solo', 'team')),
  add column if not exists seat_limit integer not null default 1,
  add column if not exists seeded boolean not null default false,
  add column if not exists subscription_status text not null default 'inactive',
  add column if not exists stripe_customer_id text,
  add column if not exists stripe_subscription_id text;

-- ---------- server-side seat enforcement ----------
-- A "seat" = one current member OR one pending invite. Blocking happens
-- at invite time; accepting an invite (member insert) just converts a
-- seat that was already reserved, so it is not re-checked.
create or replace function public.enforce_seat_limit()
returns trigger language plpgsql security definer
set search_path = public as $$
declare
  lim integer;
  used integer;
begin
  select seat_limit into lim from workspaces where id = new.workspace_id;
  select (select count(*) from workspace_members where workspace_id = new.workspace_id)
       + (select count(*) from invites          where workspace_id = new.workspace_id)
    into used;
  if used >= lim then
    raise exception 'Seat limit reached for this workspace (limit %). Upgrade the plan to add seats.', lim;
  end if;
  return new;
end;
$$;

drop trigger if exists invites_seat_check on public.invites;
create trigger invites_seat_check
  before insert on public.invites
  for each row execute function public.enforce_seat_limit();

-- ---------- owner: set / change plan (manual + dev, no Stripe needed) ----------
-- Lets the owner assign a plan directly. Useful for testing, for granting
-- comps, and as a fallback if you haven't wired Stripe yet. Stripe's webhook
-- updates the same columns via the service role (bypassing RLS).
create or replace function public.set_plan(ws uuid, new_plan text, new_seats integer)
returns void language plpgsql security definer
set search_path = public as $$
begin
  if not exists (select 1 from workspaces w where w.id = ws and w.owner = auth.uid()) then
    raise exception 'Only the workspace owner can change the plan.';
  end if;
  if new_plan not in ('solo', 'team') then
    raise exception 'Unknown plan %', new_plan;
  end if;
  update workspaces
     set plan = new_plan,
         seat_limit = greatest(1, coalesce(new_seats, case when new_plan = 'solo' then 1 else 5 end))
   where id = ws;
end;
$$;

-- Mark a workspace as seeded (called once after the starter pack is loaded).
create or replace function public.mark_seeded(ws uuid)
returns void language plpgsql security definer
set search_path = public as $$
begin
  if not exists (select 1 from workspaces w where w.id = ws and w.owner = auth.uid()) then
    raise exception 'Only the workspace owner can seed the workspace.';
  end if;
  update workspaces set seeded = true where id = ws;
end;
$$;
