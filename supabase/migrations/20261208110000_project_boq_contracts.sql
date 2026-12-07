-- Project delivery: the project's bill of quantities, its building
-- contracts, and the contract's payment / progress milestones.
--
-- Additive only: three new tables, their policies and triggers. Existing
-- bid_requests and bid_proposals are only referenced, never altered.
-- Safe to run more than once.

-- ------------------------------------------------------------ project_boqs
-- One current BOQ per project: a snapshot of priced lines the owner may edit.
create table if not exists public.project_boqs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null unique references public.projects(id) on delete cascade,
  typology text not null check (char_length(typology) <= 40),
  structure text not null check (char_length(structure) <= 40),
  finish text not null check (char_length(finish) <= 40),
  county text check (county is null or char_length(county) <= 80),
  lines jsonb not null default '[]'::jsonb
    check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) <= 600),
  contingency_pct numeric(5,2) not null default 10 check (contingency_pct between 0 and 50),
  total_kes numeric(16,2) check (total_kes is null or total_kes >= 0),
  total_high_kes numeric(16,2) check (total_high_kes is null or total_high_kes >= 0),
  priced_share numeric(5,4) check (priced_share is null or priced_share between 0 and 1),
  notes text check (notes is null or char_length(notes) <= 2000),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ------------------------------------------------------- project_contracts
create table if not exists public.project_contracts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  bid_request_id uuid references public.bid_requests(id) on delete set null,
  bid_proposal_id uuid references public.bid_proposals(id) on delete set null,
  contractor_name text not null check (char_length(btrim(contractor_name)) between 1 and 160),
  contractor_nca_no text check (contractor_nca_no is null or char_length(contractor_nca_no) <= 60),
  scope text check (scope is null or char_length(scope) <= 2000),
  contract_sum_kes numeric(16,2) not null check (contract_sum_kes > 0),
  retention_pct numeric(5,2) not null default 10 check (retention_pct between 0 and 20),
  status text not null default 'draft'
    check (status in ('draft','signed','active','completed','terminated')),
  signed_on date,
  start_on date,
  completion_on date,
  defects_end_on date,
  notes text check (notes is null or char_length(notes) <= 2000),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint project_contracts_dates check (completion_on is null or start_on is null or completion_on >= start_on)
);
create index if not exists project_contracts_project_idx on public.project_contracts(project_id);

-- ------------------------------------------------------ project_milestones
create table if not exists public.project_milestones (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  contract_id uuid references public.project_contracts(id) on delete cascade,
  seq smallint not null default 0 check (seq between 0 and 200),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  share_pct numeric(5,2) check (share_pct is null or share_pct between 0 and 100),
  amount_kes numeric(16,2) check (amount_kes is null or amount_kes >= 0),
  status text not null default 'planned'
    check (status in ('planned','in_progress','completed','certified','paid')),
  progress_pct smallint not null default 0 check (progress_pct between 0 and 100),
  due_on date,
  certified_on date,
  paid_on date,
  notes text check (notes is null or char_length(notes) <= 2000),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists project_milestones_project_idx on public.project_milestones(project_id, seq);
create index if not exists project_milestones_contract_idx on public.project_milestones(contract_id);

-- A milestone's contract must belong to the same project.
create or replace function public.halisia_milestone_contract_guard()
returns trigger language plpgsql set search_path to '' as $$
begin
  if new.contract_id is not null and not exists (
    select 1 from public.project_contracts c
    where c.id = new.contract_id and c.project_id = new.project_id
  ) then
    raise exception 'milestone contract belongs to another project' using errcode = '23514';
  end if;
  return new;
end $$;

drop trigger if exists halisia_milestone_contract_guard on public.project_milestones;
create trigger halisia_milestone_contract_guard before insert or update on public.project_milestones
  for each row execute function public.halisia_milestone_contract_guard();

-- ---------------------------------------------------- shared policies etc.
-- Rows never move between projects or change author.
create or replace function public.halisia_project_row_guard()
returns trigger language plpgsql set search_path to '' as $$
begin
  new.project_id := old.project_id;
  new.created_by := old.created_by;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['project_boqs','project_contracts','project_milestones'] loop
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
