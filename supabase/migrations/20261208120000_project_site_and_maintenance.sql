-- Build, handover and management records for a project:
--   project_site_logs   site diary, variations and snags
--   project_maintenance the finished property's maintenance plan
--
-- Additive only: two new tables, their policies and triggers. No existing
-- table, column, policy or row is changed. Safe to run more than once.
-- Reuses public.halisia_project_row_guard() from 20261208110000.

create table if not exists public.project_site_logs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  milestone_id uuid references public.project_milestones(id) on delete set null,
  log_date date not null default current_date,
  kind text not null default 'progress'
    check (kind in ('progress','inspection','delivery','issue','variation','snag')),
  note text not null check (char_length(btrim(note)) between 1 and 2000),
  workers smallint check (workers is null or workers between 0 and 2000),
  -- Variations only: the agreed change to the contract sum (may be negative).
  cost_change_kes numeric(16,2)
    check (cost_change_kes is null or abs(cost_change_kes) < 1e13),
  -- Variations: approved by the owner. Snags and issues: resolved.
  closed boolean not null default false,
  closed_on date,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint project_site_logs_cost_only_variation check (kind = 'variation' or cost_change_kes is null)
);
create index if not exists project_site_logs_project_idx
  on public.project_site_logs(project_id, log_date desc);

create table if not exists public.project_maintenance (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  item text not null check (char_length(btrim(item)) between 1 and 160),
  interval_months smallint not null check (interval_months between 1 and 240),
  last_done_on date,
  provider text check (provider is null or char_length(provider) <= 160),
  notes text check (notes is null or char_length(notes) <= 1000),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint project_maintenance_item_uniq unique (project_id, item)
);

-- A log's milestone must belong to the same project.
create or replace function public.halisia_site_log_milestone_guard()
returns trigger language plpgsql set search_path to '' as $$
begin
  if new.milestone_id is not null and not exists (
    select 1 from public.project_milestones m
    where m.id = new.milestone_id and m.project_id = new.project_id
  ) then
    raise exception 'site log milestone belongs to another project' using errcode = '23514';
  end if;
  if new.closed and new.closed_on is null then
    new.closed_on := current_date;
  elsif not new.closed then
    new.closed_on := null;
  end if;
  return new;
end $$;

drop trigger if exists halisia_site_log_milestone_guard on public.project_site_logs;
create trigger halisia_site_log_milestone_guard before insert or update on public.project_site_logs
  for each row execute function public.halisia_site_log_milestone_guard();

do $$
declare t text;
begin
  foreach t in array array['project_site_logs','project_maintenance'] loop
    execute format('alter table public.%I enable row level security', t);

    execute format('drop policy if exists halisia_active_account on public.%I', t);
    execute format('create policy halisia_active_account on public.%I as restrictive for all to authenticated
                    using (public.halisia_account_active()) with check (public.halisia_account_active())', t);
    execute format('drop policy if exists "members read" on public.%I', t);
    execute format('create policy "members read" on public.%I for select to authenticated
                    using (public.is_project_member(project_id)
                           or public.has_role(auth.uid(), ''administrator''::public.app_role))', t);
    execute format('drop policy if exists "editors add" on public.%I', t);
    execute format('create policy "editors add" on public.%I for insert to authenticated
                    with check (public.is_project_editor(project_id))', t);
    execute format('drop policy if exists "editors change" on public.%I', t);
    execute format('create policy "editors change" on public.%I for update to authenticated
                    using (public.is_project_editor(project_id)) with check (public.is_project_editor(project_id))', t);
    execute format('drop policy if exists "editors remove" on public.%I', t);
    execute format('create policy "editors remove" on public.%I for delete to authenticated
                    using (public.is_project_editor(project_id))', t);

    execute format('drop trigger if exists halisia_project_row_guard on public.%I', t);
    execute format('create trigger halisia_project_row_guard before update on public.%I
                    for each row execute function public.halisia_project_row_guard()', t);
    execute format('drop trigger if exists %I on public.%I', t || '_set_updated_at', t);
    execute format('create trigger %I before update on public.%I
                    for each row execute function public.set_updated_at()', t || '_set_updated_at', t);
    execute format('drop trigger if exists halisia_reject_suspended_write on public.%I', t);
    execute format('create trigger halisia_reject_suspended_write before insert or update or delete on public.%I
                    for each row execute function halisia_private.reject_suspended_write()', t);
  end loop;
end $$;
