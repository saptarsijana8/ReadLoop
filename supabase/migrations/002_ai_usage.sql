-- ----------------------------------------------------------------------------
-- AI usage ledger (recommend / TTS / STT)
-- Daily caps per user, enforced atomically through SECURITY DEFINER RPCs using
-- auth.uid(). Authenticated clients have no direct table privileges, so usage
-- rows cannot be read, updated or deleted to bypass the caps.
-- Demo account caps are enforced additionally in the Next.js server layer.
-- ----------------------------------------------------------------------------

create table if not exists public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('recommend', 'tts', 'stt')),
  created_at timestamptz not null default now()
);

create index if not exists ai_usage_user_kind_created_idx
  on public.ai_usage (user_id, kind, created_at desc);

alter table public.ai_usage enable row level security;

revoke all on public.ai_usage from anon, authenticated;
grant all on public.ai_usage to service_role;

-- ----------------------------------------------------------------------------
-- RPC: reserve_ai_usage(p_kind)
-- Atomically checks the rolling 24-hour cap for one AI kind and records a
-- reservation. Call release_ai_usage(id) when the provider call fails before
-- producing a result.
-- ----------------------------------------------------------------------------

drop function if exists public.reserve_ai_usage(text);

create function public.reserve_ai_usage(p_kind text)
returns table (
  allowed boolean,
  reservation_id uuid,
  retry_after_seconds integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_reservation_id uuid;
  v_count integer;
  v_cap integer;
  v_oldest_allowed timestamptz;
begin
  if v_user_id is null then
    raise exception using errcode = 'PT401', message = 'You must be signed in to use this feature.';
  end if;

  if p_kind not in ('recommend', 'tts', 'stt') then
    raise exception using errcode = 'PT400', message = 'Invalid AI usage kind.';
  end if;

  v_cap := case p_kind
    when 'recommend' then 10
    when 'tts' then 40
    when 'stt' then 20
  end;

  perform pg_advisory_xact_lock(hashtext(v_user_id::text || ':' || p_kind));

  delete from public.ai_usage
  where user_id = v_user_id
    and kind = p_kind
    and created_at < now() - interval '1 day';

  insert into public.ai_usage (user_id, kind)
  values (v_user_id, p_kind)
  returning id into v_reservation_id;

  select count(*) into v_count
  from public.ai_usage
  where user_id = v_user_id
    and kind = p_kind
    and created_at >= now() - interval '1 day';

  if v_count > v_cap then
    delete from public.ai_usage where id = v_reservation_id;

    select created_at + interval '1 day'
    into v_oldest_allowed
    from public.ai_usage
    where user_id = v_user_id
      and kind = p_kind
    order by created_at asc
    limit 1;

    return query select
      false,
      null::uuid,
      greatest(1, ceil(extract(epoch from (v_oldest_allowed - now()))))::integer;
    return;
  end if;

  return query select true, v_reservation_id, 0;
end;
$$;

-- ----------------------------------------------------------------------------
-- RPC: release_ai_usage(p_reservation_id)
-- Removes a reservation when the upstream AI call fails.
-- ----------------------------------------------------------------------------

drop function if exists public.release_ai_usage(uuid);

create function public.release_ai_usage(p_reservation_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception using errcode = 'PT401', message = 'You must be signed in to use this feature.';
  end if;

  if p_reservation_id is null then
    return false;
  end if;

  delete from public.ai_usage
  where id = p_reservation_id
    and user_id = v_user_id;

  return found;
end;
$$;

revoke all on function public.reserve_ai_usage(text) from public, anon;
grant execute on function public.reserve_ai_usage(text) to authenticated, service_role;

revoke all on function public.release_ai_usage(uuid) from public, anon;
grant execute on function public.release_ai_usage(uuid) to authenticated, service_role;
