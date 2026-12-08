-- Project journey: one task row per lifecycle step a project has touched,
-- from finding land to managing the finished property.
--
-- Additive only: one new table, its policies and triggers. No existing table,
-- column, policy or row is changed. Safe to run more than once.
--
-- Step keys come from src/lib/journey.ts. Rows exist only once a member sets a
-- status, so an untouched step has no row and reads as "to do" in the app.
-- Custom tasks (step_key null) carry their own title.

create table if not exists public.project_tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  step_key text check (step_key is null or step_key ~ '^[a-z0-9_]{2,60}$'),
  title text check (title is null or char_length(btrim(title)) between 1 and 200),
  status text not null default 'todo'
    check (status in ('todo','doing','waiting','done','skipped')),
  due_on date,
  owner_note text check (owner_note is null or char_length(owner_note) <= 200),
  notes text check (notes is null or char_length(notes) <= 2000),
  completed_at timestamptz,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A template step has a key; a custom task has a title.
  constraint project_tasks_key_or_title check (step_key is not null or title is not null)
);
-- Not partial, so upserts can target (project_id, step_key). Custom tasks have
-- a null key, and nulls never collide in a unique index.
create unique index if not exists project_tasks_step_uidx
  on public.project_tasks(project_id, step_key);
create index if not exists project_tasks_project_idx on public.project_tasks(project_id);

alter table public.project_tasks enable row level security;

drop policy if exists halisia_active_account on public.project_tasks;
create policy halisia_active_account on public.project_tasks as restrictive for all to authenticated
  using (public.halisia_account_active()) with check (public.halisia_account_active());

drop policy if exists "members read project tasks" on public.project_tasks;
create policy "members read project tasks" on public.project_tasks for select to authenticated
  using (public.is_project_member(project_id)
         or public.has_role(auth.uid(), 'administrator'::public.app_role));
drop policy if exists "editors add project tasks" on public.project_tasks;
create policy "editors add project tasks" on public.project_tasks for insert to authenticated
  with check (public.is_project_editor(project_id));
drop policy if exists "editors change project tasks" on public.project_tasks;
create policy "editors change project tasks" on public.project_tasks for update to authenticated
  using (public.is_project_editor(project_id)) with check (public.is_project_editor(project_id));
drop policy if exists "editors remove project tasks" on public.project_tasks;
create policy "editors remove project tasks" on public.project_tasks for delete to authenticated
  using (public.is_project_editor(project_id));

-- Stamp completion time from the status, so clients cannot back-date it.
create or replace function public.halisia_project_task_completed()
returns trigger language plpgsql set search_path to '' as $$
begin
  if new.status = 'done' and (tg_op = 'INSERT' or old.status is distinct from 'done') then
    new.completed_at := now();
  elsif new.status <> 'done' then
    new.completed_at := null;
  elsif tg_op = 'UPDATE' then
    new.completed_at := old.completed_at;
  end if;
  if tg_op = 'UPDATE' then
    new.project_id := old.project_id;
    new.created_by := old.created_by;
  end if;
  return new;
end $$;

drop trigger if exists halisia_project_task_completed on public.project_tasks;
create trigger halisia_project_task_completed before insert or update on public.project_tasks
  for each row execute function public.halisia_project_task_completed();
drop trigger if exists project_tasks_set_updated_at on public.project_tasks;
create trigger project_tasks_set_updated_at before update on public.project_tasks
  for each row execute function public.set_updated_at();
drop trigger if exists halisia_reject_suspended_write on public.project_tasks;
create trigger halisia_reject_suspended_write before insert or update or delete on public.project_tasks
  for each row execute function halisia_private.reject_suspended_write();
