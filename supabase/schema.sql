-- Snipo database. Paste this whole file into Supabase > SQL Editor and press Run.
-- It is safe to run more than once.
--
-- The server only ever holds encrypted text. The keys are made on the user's
-- own computer and never sent here.

create table if not exists public.vaults (
  user_id               uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  wrapped_key           text not null check (length(wrapped_key) between 20 and 500),
  wrapped_key_recovery  text not null check (length(wrapped_key_recovery) between 20 and 500),
  -- Filled only while a password change is under way, so that a change that is
  -- cut off half way can never lock the user out.
  wrapped_key_pending   text check (length(wrapped_key_pending) between 20 and 500),
  created_at            timestamptz not null default now()
);

create table if not exists public.snippets (
  id          uuid primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  ciphertext  text not null check (ciphertext like 'v1.%' and length(ciphertext) <= 200000),
  rev         integer not null default 1,
  updated_at  timestamptz not null default now()
);
create index if not exists snippets_user_idx on public.snippets (user_id, id);

-- rev goes up on every change, so two devices can't silently overwrite each other.
create or replace function public.snippets_before_write() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if (select count(*) from public.snippets where user_id = new.user_id) >= 5000 then
      raise exception 'snippet limit reached';
    end if;
    new.rev := 1;
  else
    new.rev := old.rev + 1;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists snippets_before_write on public.snippets;
create trigger snippets_before_write before insert or update on public.snippets
  for each row execute function public.snippets_before_write();

-- Each signed-in user can reach their own rows and nothing else.
alter table public.vaults   enable row level security;
alter table public.snippets enable row level security;

drop policy if exists "own vault" on public.vaults;
create policy "own vault" on public.vaults for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "own snippets" on public.snippets;
create policy "own snippets" on public.snippets for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

revoke all on public.vaults, public.snippets from anon, authenticated;
grant select, insert, update, delete on public.vaults, public.snippets to authenticated;

-- Lets a user delete their own account. The rows above go with it.
create or replace function public.delete_my_account() returns void
language sql security definer set search_path = '' as $$
  delete from auth.users where id = auth.uid();
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
