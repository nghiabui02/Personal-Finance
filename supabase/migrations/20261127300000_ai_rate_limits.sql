-- Per-user call limits for the AI routes. Every call there is a paid model
-- request; a counter in server memory forgot everything on each restart and
-- was separate on every serverless instance, so it limited almost nothing.
--
-- Fixed window per (user, bucket): the first hit after the window has passed
-- starts a new one. One row per user and bucket, so the table stays tiny.

create table public.api_rate_limits (
  user_id      uuid        not null references auth.users (id) on delete cascade,
  bucket       text        not null,
  window_start timestamptz not null,
  hits         integer     not null,
  primary key (user_id, bucket)
);
-- Only hit_rate_limit() below touches it.
alter table public.api_rate_limits enable row level security;
revoke all on public.api_rate_limits from public, anon, authenticated;

-- Counts one call for the signed-in user and returns whether it is within
-- p_limit calls per p_window_seconds. Bucket names are a fixed list so a
-- client calling this directly cannot grow the table with made-up ones.
create function public.hit_rate_limit(p_bucket text, p_limit integer, p_window_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_hits integer;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = 'P0001';
  end if;
  if p_bucket not in ('ai-parse', 'ai-analysis') then
    raise exception 'Unknown rate limit bucket: %', p_bucket using errcode = 'P0001';
  end if;

  insert into public.api_rate_limits as r (user_id, bucket, window_start, hits)
  values (v_uid, p_bucket, now(), 1)
  on conflict (user_id, bucket) do update
    set window_start = case when r.window_start <= now() - make_interval(secs => p_window_seconds)
                            then now() else r.window_start end,
        hits         = case when r.window_start <= now() - make_interval(secs => p_window_seconds)
                            then 1 else r.hits + 1 end
  returning hits into v_hits;

  return v_hits <= p_limit;
end;
$$;

revoke all on function public.hit_rate_limit(text, integer, integer) from public, anon;
grant execute on function public.hit_rate_limit(text, integer, integer) to authenticated;

notify pgrst, 'reload schema';
