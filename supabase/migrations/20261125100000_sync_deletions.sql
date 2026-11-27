-- Delta sync for the iOS client.
--
-- The app keeps a local copy of the ledger and used to re-download every row on each
-- sync. To fetch only what changed it needs two things from the database: an
-- `updated_at` that moves on every write (all synced tables except `user_categories`
-- already have one), and a record of rows that no longer exist, since a deleted row
-- leaves nothing behind for `updated_at > cursor` to find.
--
-- Deletions are logged in their own table rather than turning every DELETE into a soft
-- delete, so existing tables, RPCs and the web app keep working unchanged.

alter table public.user_categories add column updated_at timestamptz not null default now();
create trigger user_categories_updated_at before update on public.user_categories
  for each row execute function public.update_updated_at();

-- No foreign key to auth.users: deleting an account cascades into the ledger tables,
-- whose triggers then log rows for a user that is already gone. Purging clears them.
create table public.sync_deletions (
  user_id uuid not null,
  table_name text not null,
  row_id uuid not null,
  deleted_at timestamptz not null default now()
);
create index sync_deletions_owner_time on public.sync_deletions(user_id, deleted_at);
alter table public.sync_deletions enable row level security;
revoke all on public.sync_deletions from anon, authenticated;
grant select on public.sync_deletions to authenticated;
-- Read-only for owners: rows are written by the trigger below, never by clients.
create policy "sync_deletions: read own" on public.sync_deletions for select to authenticated
  using ((select auth.uid()) = user_id);

-- Security definer because owners have no insert policy on the log.
create function public.log_sync_deletion() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.sync_deletions(user_id, table_name, row_id)
    values (old.user_id, tg_table_name, old.id);
  return old;
end;
$$;
revoke all on function public.log_sync_deletion() from public, anon, authenticated;

create trigger wallets_log_deletion after delete on public.wallets
  for each row execute function public.log_sync_deletion();
create trigger user_categories_log_deletion after delete on public.user_categories
  for each row execute function public.log_sync_deletion();
create trigger transactions_log_deletion after delete on public.transactions
  for each row execute function public.log_sync_deletion();
create trigger budgets_log_deletion after delete on public.budgets
  for each row execute function public.log_sync_deletion();
create trigger debts_log_deletion after delete on public.debts
  for each row execute function public.log_sync_deletion();
create trigger saving_goals_log_deletion after delete on public.saving_goals
  for each row execute function public.log_sync_deletion();
create trigger recurring_transactions_log_deletion after delete on public.recurring_transactions
  for each row execute function public.log_sync_deletion();

-- The delta cursor is the server's clock when a download starts, not the newest stamp the
-- app received: one table read early in a download can change before another returns.
create function public.sync_clock() returns timestamptz
language sql stable security invoker set search_path = '' as $$
  select now();
$$;
revoke all on function public.sync_clock() from public, anon;
grant execute on function public.sync_clock() to authenticated;

-- The client falls back to a full download once a day, so older entries are never read.
-- ponytail: run by hand or from pg_cron; schedule it if the log grows noticeably.
create function public.purge_sync_deletions(p_keep interval default interval '30 days')
returns bigint language sql security definer set search_path = '' as $$
  with purged as (
    delete from public.sync_deletions where deleted_at < now() - p_keep returning 1
  )
  select count(*) from purged;
$$;
revoke all on function public.purge_sync_deletions(interval) from public, anon, authenticated;
