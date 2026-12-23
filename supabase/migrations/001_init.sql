-- ============================================================================
-- ReadLoop - initial schema
-- Run this migration in the Supabase SQL editor or with `supabase db push`.
-- Every table has Row Level Security enabled and every policy restricts rows
-- to auth.uid() = user_id (profiles uses auth.uid() = id because id IS the user).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Tables
-- ----------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now()
);

create table if not exists public.books (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  author text not null check (char_length(btrim(author)) between 1 and 160),
  cover_url text null,
  external_id text null,
  status text not null default 'want_to_read'
    check (status in ('want_to_read', 'reading', 'finished')),
  reason text not null check (char_length(btrim(reason)) between 1 and 200 and char_length(reason) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint books_user_title_author_key unique (user_id, title, author)
);

create table if not exists public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  book_id uuid not null references public.books (id) on delete cascade,
  content text not null check (char_length(content) between 1 and 8000),
  reference text null check (reference is null or char_length(reference) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.concepts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  book_id uuid not null references public.books (id) on delete cascade,
  note_id uuid null references public.notes (id) on delete set null,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  main_idea text not null check (char_length(btrim(main_idea)) between 1 and 4000),
  why_it_matters text not null check (char_length(btrim(why_it_matters)) between 1 and 4000),
  example text not null check (char_length(btrim(example)) between 1 and 4000),
  practical_tip text not null check (char_length(btrim(practical_tip)) between 1 and 4000),
  quiz_question text not null check (char_length(btrim(quiz_question)) between 1 and 1000),
  quiz_options jsonb not null check (
    jsonb_typeof(quiz_options) = 'array' and jsonb_array_length(quiz_options) = 4
  ),
  quiz_correct_index smallint not null check (quiz_correct_index between 0 and 3),
  quiz_explanation text not null check (char_length(btrim(quiz_explanation)) between 1 and 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  concept_id uuid not null references public.concepts (id) on delete cascade,
  interval_days smallint not null check (interval_days in (1, 7, 30)),
  due_at timestamptz not null,
  answered_at timestamptz null,
  selected_index smallint null check (selected_index between 0 and 3),
  is_correct boolean null,
  constraint reviews_concept_interval_key unique (concept_id, interval_days),
  constraint reviews_answer_all_or_nothing check (
    (answered_at is null and selected_index is null and is_correct is null)
    or (answered_at is not null and selected_index is not null and is_correct is not null)
  )
);

-- Rate-limit ledger for lesson generation (10 generations per user per hour).
create table if not exists public.lesson_generations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- Indexes
-- ----------------------------------------------------------------------------

create index if not exists books_user_id_idx on public.books (user_id);
create index if not exists notes_book_id_idx on public.notes (book_id);
create index if not exists concepts_book_id_idx on public.concepts (book_id);
create index if not exists reviews_user_due_pending_idx
  on public.reviews (user_id, due_at) where answered_at is null;
create index if not exists reviews_concept_id_idx on public.reviews (concept_id);
create index if not exists lesson_generations_user_created_idx
  on public.lesson_generations (user_id, created_at desc);

-- ----------------------------------------------------------------------------
-- updated_at trigger
-- ----------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists books_set_updated_at on public.books;
create trigger books_set_updated_at
  before update on public.books
  for each row execute function public.set_updated_at();

drop trigger if exists notes_set_updated_at on public.notes;
create trigger notes_set_updated_at
  before update on public.notes
  for each row execute function public.set_updated_at();

drop trigger if exists concepts_set_updated_at on public.concepts;
create trigger concepts_set_updated_at
  before update on public.concepts
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- Auto-create a profile row for every new auth user
-- ----------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    left(
      coalesce(
        nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
        nullif(btrim(new.raw_user_meta_data ->> 'name'), ''),
        nullif(split_part(coalesce(new.email, ''), '@', 1), '')
      ),
      80
    )
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill profiles for users that already existed before this migration ran.
insert into public.profiles (id, display_name)
select
  u.id,
  left(
    coalesce(
      nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
      nullif(btrim(u.raw_user_meta_data ->> 'name'), ''),
      nullif(split_part(coalesce(u.email, ''), '@', 1), '')
    ),
    80
  )
from auth.users u
on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- RPC: book_retention(book_id)
-- Returns answered_count, correct_count and retention_percent (whole number,
-- null when nothing has been answered). Runs as the caller so RLS applies.
-- ----------------------------------------------------------------------------

create or replace function public.book_retention(book_id uuid)
returns table (
  answered_count bigint,
  correct_count bigint,
  retention_percent integer
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    count(r.id) filter (where r.answered_at is not null) as answered_count,
    count(r.id) filter (where r.answered_at is not null and r.is_correct) as correct_count,
    round(
      100.0 * count(r.id) filter (where r.answered_at is not null and r.is_correct)
      / nullif(count(r.id) filter (where r.answered_at is not null), 0)
    )::integer as retention_percent
  from public.concepts c
  join public.reviews r on r.concept_id = c.id
  where c.book_id = book_retention.book_id
    and c.user_id = auth.uid()
    and r.user_id = auth.uid();
$$;

-- ----------------------------------------------------------------------------
-- RPC: overall_retention() - overall score for the signed-in user
-- ----------------------------------------------------------------------------

create or replace function public.overall_retention()
returns table (
  answered_count bigint,
  correct_count bigint,
  retention_percent integer
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    count(r.id) filter (where r.answered_at is not null) as answered_count,
    count(r.id) filter (where r.answered_at is not null and r.is_correct) as correct_count,
    round(
      100.0 * count(r.id) filter (where r.answered_at is not null and r.is_correct)
      / nullif(count(r.id) filter (where r.answered_at is not null), 0)
    )::integer as retention_percent
  from public.reviews r
  where r.user_id = auth.uid();
$$;

-- ----------------------------------------------------------------------------
-- RPC: interval_retention() - accuracy per review interval (1, 7, 30 days)
-- Always returns three rows, one per interval.
-- ----------------------------------------------------------------------------

create or replace function public.interval_retention()
returns table (
  interval_days smallint,
  answered_count bigint,
  correct_count bigint,
  retention_percent integer
)
language sql
stable
security invoker
set search_path = ''
as $$
  with intervals(interval_days) as (
    values (1::smallint), (7::smallint), (30::smallint)
  ),
  answered as (
    select
      r.interval_days,
      count(*) as answered_count,
      count(*) filter (where r.is_correct) as correct_count
    from public.reviews r
    where r.user_id = auth.uid()
      and r.answered_at is not null
    group by r.interval_days
  )
  select
    i.interval_days,
    coalesce(a.answered_count, 0)::bigint as answered_count,
    coalesce(a.correct_count, 0)::bigint as correct_count,
    case
      when coalesce(a.answered_count, 0) = 0 then null
      else round(100.0 * a.correct_count / a.answered_count)::integer
    end as retention_percent
  from intervals i
  left join answered a on a.interval_days = i.interval_days
  order by i.interval_days;
$$;

-- ----------------------------------------------------------------------------
-- RPC: create_concept_with_reviews(...)
-- Inserts one concept and its three fixed reviews (Day 1, Day 7, Day 30) in a
-- single transaction. SECURITY DEFINER so reviews stay read-only for clients.
-- Any failure rolls the whole call back: nothing is saved.
-- ----------------------------------------------------------------------------

drop function if exists public.create_concept_with_reviews(
  uuid, uuid, text, text, text, text, text, text, jsonb, smallint, text
);

create function public.create_concept_with_reviews(
  p_book_id uuid,
  p_note_id uuid,
  p_title text,
  p_main_idea text,
  p_why_it_matters text,
  p_example text,
  p_practical_tip text,
  p_quiz_question text,
  p_quiz_options jsonb,
  p_quiz_correct_index smallint,
  p_quiz_explanation text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_concept_id uuid;
  v_options text[];
begin
  if v_user_id is null then
    raise exception using errcode = 'PT401', message = 'You must be signed in to save a lesson.';
  end if;

  -- Ownership checks: SECURITY DEFINER bypasses RLS, so verify explicitly.
  if p_book_id is null or not exists (
    select 1 from public.books b where b.id = p_book_id and b.user_id = v_user_id
  ) then
    raise exception using errcode = 'PT404', message = 'Book not found.';
  end if;

  if p_note_id is not null and not exists (
    select 1 from public.notes n
    where n.id = p_note_id and n.user_id = v_user_id and n.book_id = p_book_id
  ) then
    raise exception using errcode = 'PT404', message = 'Note not found for this book.';
  end if;

  -- Field validation (mirrors the Zod schemas on the server).
  if p_title is null or char_length(btrim(p_title)) not between 1 and 200 then
    raise exception using errcode = 'PT400', message = 'Concept title must be between 1 and 200 characters.';
  end if;
  if p_main_idea is null or char_length(btrim(p_main_idea)) not between 1 and 4000 then
    raise exception using errcode = 'PT400', message = 'Main idea must be between 1 and 4000 characters.';
  end if;
  if p_why_it_matters is null or char_length(btrim(p_why_it_matters)) not between 1 and 4000 then
    raise exception using errcode = 'PT400', message = 'Why it matters must be between 1 and 4000 characters.';
  end if;
  if p_example is null or char_length(btrim(p_example)) not between 1 and 4000 then
    raise exception using errcode = 'PT400', message = 'Example must be between 1 and 4000 characters.';
  end if;
  if p_practical_tip is null or char_length(btrim(p_practical_tip)) not between 1 and 4000 then
    raise exception using errcode = 'PT400', message = 'Practical tip must be between 1 and 4000 characters.';
  end if;
  if p_quiz_question is null or char_length(btrim(p_quiz_question)) not between 1 and 1000 then
    raise exception using errcode = 'PT400', message = 'Quiz question must be between 1 and 1000 characters.';
  end if;
  if p_quiz_explanation is null or char_length(btrim(p_quiz_explanation)) not between 1 and 2000 then
    raise exception using errcode = 'PT400', message = 'Quiz explanation must be between 1 and 2000 characters.';
  end if;

  if p_quiz_options is null
     or jsonb_typeof(p_quiz_options) <> 'array'
     or jsonb_array_length(p_quiz_options) <> 4 then
    raise exception using errcode = 'PT400', message = 'Quiz options must be an array of exactly 4 answers.';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_quiz_options) as e(value)
    where jsonb_typeof(e.value) <> 'string'
      or char_length(btrim(e.value #>> '{}')) = 0
      or char_length(e.value #>> '{}') > 300
  ) then
    raise exception using errcode = 'PT400', message = 'Each quiz option must be a non-empty string of at most 300 characters.';
  end if;

  select array_agg(btrim(e.value #>> '{}') order by e.ordinality)
  into v_options
  from jsonb_array_elements(p_quiz_options) with ordinality as e(value, ordinality);

  if (select count(distinct lower(o)) from unnest(v_options) as o) <> 4 then
    raise exception using errcode = 'PT400', message = 'Quiz options must be four distinct answers.';
  end if;

  if p_quiz_correct_index is null or p_quiz_correct_index not between 0 and 3 then
    raise exception using errcode = 'PT400', message = 'Correct answer index must be between 0 and 3.';
  end if;

  insert into public.concepts (
    user_id, book_id, note_id, title,
    main_idea, why_it_matters, example, practical_tip,
    quiz_question, quiz_options, quiz_correct_index, quiz_explanation
  )
  values (
    v_user_id, p_book_id, p_note_id, btrim(p_title),
    btrim(p_main_idea), btrim(p_why_it_matters), btrim(p_example), btrim(p_practical_tip),
    btrim(p_quiz_question), to_jsonb(v_options), p_quiz_correct_index, btrim(p_quiz_explanation)
  )
  returning id into v_concept_id;

  insert into public.reviews (user_id, concept_id, interval_days, due_at)
  select v_user_id, v_concept_id, d.interval_days, now() + make_interval(days => d.interval_days)
  from (values (1::smallint), (7::smallint), (30::smallint)) as d(interval_days);

  return v_concept_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- RPC: answer_review(review_id, selected_index)
-- Locks the review row, verifies ownership, rejects a second answer, computes
-- is_correct on the server from the concept's stored answer key, stores the
-- result and returns is_correct, correct_index and explanation.
-- ----------------------------------------------------------------------------

drop function if exists public.answer_review(uuid, smallint);

create function public.answer_review(p_review_id uuid, p_selected_index smallint)
returns table (
  is_correct boolean,
  correct_index smallint,
  explanation text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_review public.reviews%rowtype;
  v_correct_index smallint;
  v_explanation text;
  v_is_correct boolean;
begin
  if v_user_id is null then
    raise exception using errcode = 'PT401', message = 'You must be signed in to answer a review.';
  end if;
  if p_review_id is null then
    raise exception using errcode = 'PT400', message = 'Review id is required.';
  end if;
  if p_selected_index is null or p_selected_index not between 0 and 3 then
    raise exception using errcode = 'PT400', message = 'Selected option must be between 0 and 3.';
  end if;

  -- Lock the row so two concurrent submissions cannot both succeed.
  select r.* into v_review
  from public.reviews r
  where r.id = p_review_id
  for update;

  if not found or v_review.user_id <> v_user_id then
    raise exception using errcode = 'PT404', message = 'Review not found.';
  end if;

  if v_review.answered_at is not null then
    raise exception using errcode = 'PT409', message = 'This review has already been answered.';
  end if;

  if v_review.due_at > now() then
    raise exception using errcode = 'PT400', message = 'This review is not due yet.';
  end if;

  select c.quiz_correct_index, c.quiz_explanation
  into v_correct_index, v_explanation
  from public.concepts c
  where c.id = v_review.concept_id and c.user_id = v_user_id;

  if not found then
    raise exception using errcode = 'PT404', message = 'Review not found.';
  end if;

  v_is_correct := (p_selected_index = v_correct_index);

  update public.reviews r
  set answered_at = now(),
      selected_index = p_selected_index,
      is_correct = v_is_correct
  where r.id = v_review.id
    and r.answered_at is null;

  return query select v_is_correct, v_correct_index, v_explanation;
end;
$$;

-- ----------------------------------------------------------------------------
-- RPC: reserve_lesson_generation()
-- Atomically reserves one lesson-generation attempt. The authenticated client
-- cannot directly read or mutate the ledger, preventing users from bypassing
-- the hourly limit by deleting rows.
-- ----------------------------------------------------------------------------

drop function if exists public.reserve_lesson_generation();

create function public.reserve_lesson_generation()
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
  v_oldest_allowed timestamptz;
begin
  if v_user_id is null then
    raise exception using errcode = 'PT401', message = 'You must be signed in to generate a lesson.';
  end if;

  perform pg_advisory_xact_lock(hashtext(v_user_id::text));

  delete from public.lesson_generations
  where user_id = v_user_id
    and created_at < now() - interval '1 hour';

  insert into public.lesson_generations (user_id)
  values (v_user_id)
  returning id into v_reservation_id;

  select count(*) into v_count
  from public.lesson_generations
  where user_id = v_user_id
    and created_at >= now() - interval '1 hour';

  if v_count > 10 then
    delete from public.lesson_generations
    where id = v_reservation_id;

    select created_at + interval '1 hour'
    into v_oldest_allowed
    from public.lesson_generations
    where user_id = v_user_id
    order by created_at asc
    limit 1;

    return query select
      false,
      null::uuid,
      greatest(1, ceil(extract(epoch from (v_oldest_allowed - now()))))::integer;
  end if;

  return query select true, v_reservation_id, 0;
end;
$$;

-- ----------------------------------------------------------------------------
-- RPC: release_lesson_generation(reservation_id)
-- Removes a reservation after a vague result or LLM failure.
-- ----------------------------------------------------------------------------

drop function if exists public.release_lesson_generation(uuid);

create function public.release_lesson_generation(p_reservation_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception using errcode = 'PT401', message = 'You must be signed in to generate a lesson.';
  end if;

  if p_reservation_id is null then
    return false;
  end if;

  delete from public.lesson_generations
  where id = p_reservation_id
    and user_id = v_user_id;

  return found;
end;
$$;

-- ----------------------------------------------------------------------------
-- Row Level Security
-- ----------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.books enable row level security;
alter table public.notes enable row level security;
alter table public.concepts enable row level security;
alter table public.reviews enable row level security;
alter table public.lesson_generations enable row level security;

-- profiles (id is the user id)
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select to authenticated
  using (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated
  with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- books
drop policy if exists "books_select_own" on public.books;
create policy "books_select_own" on public.books
  for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "books_insert_own" on public.books;
create policy "books_insert_own" on public.books
  for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "books_update_own" on public.books;
create policy "books_update_own" on public.books
  for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "books_delete_own" on public.books;
create policy "books_delete_own" on public.books
  for delete to authenticated
  using (auth.uid() = user_id);

-- notes (a note can only point at a book owned by the same user)
drop policy if exists "notes_select_own" on public.notes;
create policy "notes_select_own" on public.notes
  for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "notes_insert_own" on public.notes;
create policy "notes_insert_own" on public.notes
  for insert to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.books b
      where b.id = notes.book_id and b.user_id = auth.uid()
    )
  );

drop policy if exists "notes_update_own" on public.notes;
create policy "notes_update_own" on public.notes
  for update to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.books b
      where b.id = notes.book_id and b.user_id = auth.uid()
    )
  );

drop policy if exists "notes_delete_own" on public.notes;
create policy "notes_delete_own" on public.notes
  for delete to authenticated
  using (auth.uid() = user_id);

-- concepts (book and optional note must belong to the same user)
drop policy if exists "concepts_select_own" on public.concepts;
create policy "concepts_select_own" on public.concepts
  for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "concepts_insert_own" on public.concepts;
create policy "concepts_insert_own" on public.concepts
  for insert to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.books b
      where b.id = concepts.book_id and b.user_id = auth.uid()
    )
    and (
      note_id is null
      or exists (
        select 1 from public.notes n
        where n.id = concepts.note_id
          and n.user_id = auth.uid()
          and n.book_id = concepts.book_id
      )
    )
  );

drop policy if exists "concepts_update_own" on public.concepts;
create policy "concepts_update_own" on public.concepts
  for update to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.books b
      where b.id = concepts.book_id and b.user_id = auth.uid()
    )
    and (
      note_id is null
      or exists (
        select 1 from public.notes n
        where n.id = concepts.note_id
          and n.user_id = auth.uid()
          and n.book_id = concepts.book_id
      )
    )
  );

drop policy if exists "concepts_delete_own" on public.concepts;
create policy "concepts_delete_own" on public.concepts
  for delete to authenticated
  using (auth.uid() = user_id);

-- reviews are read-only for clients. Rows are created by create_concept_with_reviews
-- and answered only through answer_review, both SECURITY DEFINER functions that
-- check auth.uid(). Clients therefore can never choose is_correct, due_at or
-- another user's review.
drop policy if exists "reviews_select_own" on public.reviews;
create policy "reviews_select_own" on public.reviews
  for select to authenticated
  using (auth.uid() = user_id);

-- lesson_generations is server-managed. Authenticated clients have no table
-- grants and cannot read, insert or delete ledger rows directly.
drop policy if exists "lesson_generations_select_own" on public.lesson_generations;
drop policy if exists "lesson_generations_insert_own" on public.lesson_generations;
drop policy if exists "lesson_generations_delete_own" on public.lesson_generations;

-- ----------------------------------------------------------------------------
-- Privileges
-- ----------------------------------------------------------------------------

revoke all on public.profiles, public.books, public.notes, public.concepts,
  public.reviews, public.lesson_generations from anon;
revoke all on public.lesson_generations from authenticated;

grant select, insert, update, delete on public.profiles, public.books, public.notes,
  public.concepts to authenticated;
grant select on public.reviews to authenticated;

grant all on public.profiles, public.books, public.notes, public.concepts,
  public.reviews, public.lesson_generations to service_role;

revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.set_updated_at() from public, anon, authenticated;

revoke all on function public.book_retention(uuid) from public, anon;
grant execute on function public.book_retention(uuid) to authenticated, service_role;

revoke all on function public.overall_retention() from public, anon;
grant execute on function public.overall_retention() to authenticated, service_role;

revoke all on function public.interval_retention() from public, anon;
grant execute on function public.interval_retention() to authenticated, service_role;

revoke all on function public.create_concept_with_reviews(
  uuid, uuid, text, text, text, text, text, text, jsonb, smallint, text
) from public, anon;
grant execute on function public.create_concept_with_reviews(
  uuid, uuid, text, text, text, text, text, text, jsonb, smallint, text
) to authenticated, service_role;

revoke all on function public.answer_review(uuid, smallint) from public, anon;
grant execute on function public.answer_review(uuid, smallint) to authenticated, service_role;

revoke all on function public.reserve_lesson_generation() from public, anon;
grant execute on function public.reserve_lesson_generation() to authenticated, service_role;

revoke all on function public.release_lesson_generation(uuid) from public, anon;
grant execute on function public.release_lesson_generation(uuid) to authenticated, service_role;
