-- Mana Ledger owns its own table. No access to other applications is granted.
create table if not exists public.mana_ledger_progress (
  user_id uuid primary key references auth.users(id) on delete cascade,
  progress jsonb not null,
  revision integer not null default 1 check (revision > 0),
  updated_at timestamptz not null default now()
);
alter table public.mana_ledger_progress enable row level security;
revoke all on public.mana_ledger_progress from anon, authenticated;
grant select on public.mana_ledger_progress to authenticated;
drop policy if exists "Read own Mana Ledger progress" on public.mana_ledger_progress;
create policy "Read own Mana Ledger progress" on public.mana_ledger_progress
  for select to authenticated using (auth.uid() = user_id);

create or replace function public.save_mana_ledger_progress(expected_revision integer, new_progress jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare next_revision integer;
begin
  if auth.uid() is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if expected_revision is null or expected_revision < 0
    or new_progress is null or jsonb_typeof(new_progress) <> 'object'
    or octet_length(new_progress::text) > 2000000
    or not (new_progress ?& array['deck','phase','decks','collection','rarities','wallet','settings','panels'])
    or jsonb_typeof(new_progress->'collection') <> 'object'
    or jsonb_typeof(new_progress->'wallet') <> 'object'
    or jsonb_typeof(new_progress->'settings') <> 'object'
    or jsonb_typeof(new_progress->'decks') <> 'array' then
    raise exception 'Invalid progress' using errcode = '22023';
  end if;
  if expected_revision = 0 then
    insert into public.mana_ledger_progress(user_id, progress)
    values(auth.uid(), new_progress) on conflict do nothing returning revision into next_revision;
  else
    update public.mana_ledger_progress set progress = new_progress,
      revision = revision + 1, updated_at = now()
      where user_id = auth.uid() and revision = expected_revision returning revision into next_revision;
  end if;
  -- NULL denotes a stale revision. Callers must fetch and resolve the conflict.
  return next_revision;
end $$;
revoke all on function public.save_mana_ledger_progress(integer, jsonb) from public, anon;
grant execute on function public.save_mana_ledger_progress(integer, jsonb) to authenticated;
