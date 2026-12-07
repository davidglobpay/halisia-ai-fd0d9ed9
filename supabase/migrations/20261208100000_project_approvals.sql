-- Approvals and EIA tracker: one row per permit, licence or certificate a
-- project needs (planning, NEMA, county building permit, NCA, occupation...).
--
-- Additive only: one new table, its policies and triggers. No existing table,
-- column, policy or row is changed. Safe to run more than once.
--
-- Kinds come from src/lib/approvals.ts. HALISIA records what the owner tells
-- it; it does not file applications or talk to any authority.

create table if not exists public.project_approvals (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  kind text not null check (kind ~ '^[a-z0-9_]{2,40}$'),
  status text not null default 'not_started'
    check (status in ('not_started','preparing','submitted','queried','approved','rejected','not_required')),
  authority text check (authority is null or char_length(authority) <= 160),
  reference_no text check (reference_no is null or char_length(reference_no) <= 80),
  submitted_on date,
  decided_on date,
  expires_on date,
  -- Keys of checklist documents the owner has marked as ready, e.g. ["title","drawings"].
  documents_ready jsonb not null default '[]'::jsonb
    check (jsonb_typeof(documents_ready) = 'array' and jsonb_array_length(documents_ready) <= 40),
  -- EIA screening answers and the indicative category shown at the time.
  screening jsonb check (screening is null or jsonb_typeof(screening) = 'object'),
  notes text check (notes is null or char_length(notes) <= 2000),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint project_approvals_kind_uniq unique (project_id, kind),
  constraint project_approvals_dates check (
    decided_on is null or submitted_on is null or decided_on >= submitted_on
  )
);
create index if not exists project_approvals_project_idx on public.project_approvals(project_id);

alter table public.project_approvals enable row level security;

drop policy if exists halisia_active_account on public.project_approvals;
create policy halisia_active_account on public.project_approvals as restrictive for all to authenticated
  using (public.halisia_account_active()) with check (public.halisia_account_active());

drop policy if exists "members read project approvals" on public.project_approvals;
create policy "members read project approvals" on public.project_approvals for select to authenticated
  using (public.is_project_member(project_id)
         or public.has_role(auth.uid(), 'administrator'::public.app_role));
drop policy if exists "editors add project approvals" on public.project_approvals;
create policy "editors add project approvals" on public.project_approvals for insert to authenticated
  with check (public.is_project_editor(project_id));
drop policy if exists "editors change project approvals" on public.project_approvals;
create policy "editors change project approvals" on public.project_approvals for update to authenticated
  using (public.is_project_editor(project_id)) with check (public.is_project_editor(project_id));
drop policy if exists "editors remove project approvals" on public.project_approvals;
create policy "editors remove project approvals" on public.project_approvals for delete to authenticated
  using (public.is_project_editor(project_id));

-- A row cannot move to another project or change its author.
create or replace function public.halisia_project_approval_guard()
returns trigger language plpgsql set search_path to '' as $$
begin
  new.project_id := old.project_id;
  new.created_by := old.created_by;
  return new;
end $$;

drop trigger if exists halisia_project_approval_guard on public.project_approvals;
create trigger halisia_project_approval_guard before update on public.project_approvals
  for each row execute function public.halisia_project_approval_guard();
drop trigger if exists project_approvals_set_updated_at on public.project_approvals;
create trigger project_approvals_set_updated_at before update on public.project_approvals
  for each row execute function public.set_updated_at();
drop trigger if exists halisia_reject_suspended_write on public.project_approvals;
create trigger halisia_reject_suspended_write before insert or update or delete on public.project_approvals
  for each row execute function halisia_private.reject_suspended_write();
