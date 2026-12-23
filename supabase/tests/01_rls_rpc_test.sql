-- ============================================================================
-- ReadLoop SQL test suite: schema, RLS isolation with two users, RPC behaviour,
-- server-side correctness, double-answer rejection and retention maths.
-- Run after 00_local_supabase_stub.sql and 001_init.sql. Every check raises an
-- exception on failure, so psql stops with a non-zero exit code.
-- ============================================================================

\set ON_ERROR_STOP on

-- Fixed ids so assertions are readable.
\set user_a '11111111-1111-4111-8111-111111111111'
\set user_b '22222222-2222-4222-8222-222222222222'

-- Clean slate (as superuser) --------------------------------------------------
truncate table public.lesson_generations, public.reviews, public.concepts, public.notes, public.books, public.profiles, auth.users cascade;

-- 1. Profile trigger ------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  (:'user_a', 'asha@example.com', '{"full_name": "Asha Rao"}'),
  (:'user_b', 'bob@example.com', '{"name": "Bob Sen"}');

do $$
begin
  if (select display_name from public.profiles where id = '11111111-1111-4111-8111-111111111111') <> 'Asha Rao' then
    raise exception 'FAIL: profile trigger did not copy full_name';
  end if;
  if (select display_name from public.profiles where id = '22222222-2222-4222-8222-222222222222') <> 'Bob Sen' then
    raise exception 'FAIL: profile trigger did not copy name';
  end if;
end;
$$;

-- 2. User A creates data --------------------------------------------------------
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';

insert into public.books (user_id, title, author, status, reason)
values (:'user_a', 'Atomic Habits', 'James Clear', 'reading', 'Build better reading habits');

insert into public.notes (user_id, book_id, content, reference)
select :'user_a', id, 'Small habits compound. Make cues obvious and reduce friction.', 'Chapter 1'
from public.books where title = 'Atomic Habits';

select public.create_concept_with_reviews(
  (select id from public.books where title = 'Atomic Habits'),
  (select id from public.notes limit 1),
  'Make Good Habits Obvious',
  'Small changes in your environment make good habits easier to start.',
  'You do not need more willpower; you need a better setup.',
  'A student keeps the physics textbook on the study table at night so it is the first thing they see in the morning.',
  'Put the one book you want to read tonight on your pillow right now.',
  'Why does removing friction help a good habit stick?',
  '["It makes the habit require more willpower", "It makes the habit easier to start without motivation", "It guarantees you will never miss a day", "It replaces the need for a clear goal"]'::jsonb,
  1::smallint,
  'Habits are easier when the first step takes less effort, so less motivation is needed.'
) as concept_a1 \gset

select set_config('test.concept_a1', :'concept_a1', false);

do $$
declare
  v_concept uuid := current_setting('test.concept_a1')::uuid;
  v_count integer;
begin
  if v_concept is null then raise exception 'FAIL: RPC did not return a concept id'; end if;

  select count(*) into v_count from public.reviews where concept_id = v_concept;
  if v_count <> 3 then raise exception 'FAIL: expected 3 reviews, got %', v_count; end if;

  select count(*) into v_count from public.reviews
  where concept_id = v_concept and interval_days = 1
    and due_at between now() + interval '1 day' - interval '5 seconds' and now() + interval '1 day' + interval '5 seconds';
  if v_count <> 1 then raise exception 'FAIL: Day 1 due_at is wrong'; end if;

  select count(*) into v_count from public.reviews
  where concept_id = v_concept and interval_days = 7
    and due_at between now() + interval '7 days' - interval '5 seconds' and now() + interval '7 days' + interval '5 seconds';
  if v_count <> 1 then raise exception 'FAIL: Day 7 due_at is wrong'; end if;

  select count(*) into v_count from public.reviews
  where concept_id = v_concept and interval_days = 30
    and due_at between now() + interval '30 days' - interval '5 seconds' and now() + interval '30 days' + interval '5 seconds';
  if v_count <> 1 then raise exception 'FAIL: Day 30 due_at is wrong'; end if;

  select count(*) into v_count from public.reviews where concept_id = v_concept and answered_at is not null;
  if v_count <> 0 then raise exception 'FAIL: new reviews must be unanswered'; end if;

  -- retention with zero answered reviews -> null
  select count(*) into v_count from public.book_retention((select id from public.books where title = 'Atomic Habits'))
  where answered_count = 0 and correct_count = 0 and retention_percent is null;
  if v_count <> 1 then raise exception 'FAIL: book_retention should be 0/0/null before answering'; end if;
end;
$$;

-- Invalid lesson input is rejected and nothing is saved (atomicity).
do $$
declare
  v_before integer;
  v_book uuid := (select id from public.books where title = 'Atomic Habits');
  v_after integer;
begin
  select count(*) into v_before from public.concepts;

  begin
    perform public.create_concept_with_reviews(
      v_book, null, 'Duplicate options lesson',
      'Main', 'Why', 'Example', 'Tip', 'Question?',
      '["Same", "same", "Third", "Fourth"]'::jsonb, 0::smallint, 'Because'
    );
    raise exception 'FAIL: duplicate quiz options should have been rejected';
  exception when sqlstate 'PT400' then
    null; -- expected
  end;

  begin
    perform public.create_concept_with_reviews(
      v_book, null, 'Bad index lesson',
      'Main', 'Why', 'Example', 'Tip', 'Question?',
      '["A", "B", "C", "D"]'::jsonb, 4::smallint, 'Because'
    );
    raise exception 'FAIL: correct index 4 should have been rejected';
  exception when sqlstate 'PT400' then
    null; -- expected
  end;

  begin
    perform public.create_concept_with_reviews(
      v_book, null, 'Too few options lesson',
      'Main', 'Why', 'Example', 'Tip', 'Question?',
      '["A", "B", "C"]'::jsonb, 0::smallint, 'Because'
    );
    raise exception 'FAIL: three options should have been rejected';
  exception when sqlstate 'PT400' then
    null; -- expected
  end;

  select count(*) into v_after from public.concepts;
  if v_after <> v_before then raise exception 'FAIL: failed lesson left partial data behind'; end if;
  select count(*) into v_after from public.reviews;
  if v_after <> 3 * v_before then raise exception 'FAIL: failed lesson left reviews behind'; end if;
end;
$$;

-- Answering: wrong answer first, server computes is_correct.
reset role;
update public.reviews set due_at = now() - interval '1 minute'
where concept_id = current_setting('test.concept_a1')::uuid and interval_days = 1;
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
select id as review_a1_day1 from public.reviews
where concept_id = current_setting('test.concept_a1')::uuid and interval_days = 1 \gset
select set_config('test.review_a1_day1', :'review_a1_day1', false);

select * from public.answer_review(current_setting('test.review_a1_day1')::uuid, 0::smallint) \gset
select set_config('test.is_correct', :'is_correct', false);
select set_config('test.correct_index', :'correct_index', false);

do $$
begin
  if current_setting('test.is_correct') <> 'f' then raise exception 'FAIL: wrong answer was marked correct'; end if;
  if current_setting('test.correct_index') <> '1' then raise exception 'FAIL: correct_index should be 1'; end if;

  begin
    perform public.answer_review(
      (select id from public.reviews
       where concept_id = current_setting('test.concept_a1')::uuid
         and interval_days = 30),
      1::smallint
    );
    raise exception 'FAIL: future review was accepted';
  exception when sqlstate 'PT400' then
    null; -- expected
  end;

  -- A second answer must be rejected.
  begin
    perform public.answer_review(current_setting('test.review_a1_day1')::uuid, 1::smallint);
    raise exception 'FAIL: second answer was accepted';
  exception when sqlstate 'PT409' then
    null; -- expected
  end;

  -- Out-of-range option must be rejected.
  begin
    perform public.answer_review(
      (select id from public.reviews where concept_id = current_setting('test.concept_a1')::uuid and interval_days = 7),
      9::smallint
    );
    raise exception 'FAIL: option 9 was accepted';
  exception when sqlstate 'PT400' then
    null; -- expected
  end;
end;
$$;

-- Add two more concepts and answer 3 of 5 correctly overall -> 60%.
select public.create_concept_with_reviews(
  (select id from public.books where title = 'Atomic Habits'), null, 'Habit Stacking',
  'Anchor a new habit to an existing one.', 'Existing routines act as reliable reminders.',
  'A student reads one page right after brushing their teeth at night.',
  'Write "After I brush my teeth, I will read one page" on a sticky note now.',
  'What is the anchor in habit stacking?',
  '["A brand new habit", "An existing routine you already do", "A reward you buy", "A friend who reminds you"]'::jsonb, 1::smallint, 'The anchor is an existing routine that cues the new habit.'
) as concept_a2 \gset
select set_config('test.concept_a2', :'concept_a2', false);

select public.create_concept_with_reviews(
  (select id from public.books where title = 'Atomic Habits'), null, 'Environment Design',
  'Make good cues visible and bad cues invisible.', 'Your surroundings shape your choices more than you notice.',
  'A student keeps their phone in a drawer while studying and puts notes on the desk.',
  'Move your phone to another room for the next 10 minutes of study.', 'What does environment design mainly change?',
  '["Your willpower", "Your memory", "The cues you see around you", "Your goals"]'::jsonb, 2::smallint, 'It changes the cues around you so good habits are easier to choose.'
) as concept_a3 \gset
select set_config('test.concept_a3', :'concept_a3', false);

-- concept_a2 day 1: correct (index 1); concept_a3 day 1: correct (index 2); concept_a3 day 7: wrong (index 0).
reset role;
update public.reviews r set due_at = now() - interval '1 minute'
from public.concepts c
where r.concept_id = c.id
  and c.title in ('Habit Stacking', 'Environment Design')
  and r.interval_days in (1, 7);
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
select (public.answer_review(r.id, 1::smallint)).is_correct as a2_d1 from public.reviews r
where r.concept_id = current_setting('test.concept_a2')::uuid and r.interval_days = 1 \gset
select set_config('test.a2_d1_correct', :'a2_d1', false);

select (public.answer_review(r.id, 2::smallint)).is_correct as a3_d1 from public.reviews r
where r.concept_id = current_setting('test.concept_a3')::uuid and r.interval_days = 1 \gset
select set_config('test.a3_d1_correct', :'a3_d1', false);

select (public.answer_review(r.id, 0::smallint)).is_correct as a3_d7 from public.reviews r
where r.concept_id = current_setting('test.concept_a3')::uuid and r.interval_days = 7 \gset
select set_config('test.a3_d7_correct', :'a3_d7', false);

do $$
begin
  if current_setting('test.a2_d1_correct') <> 't'
     or current_setting('test.a3_d1_correct') <> 't'
     or current_setting('test.a3_d7_correct') <> 'f' then
    raise exception 'FAIL: unexpected server-side grading results (% % %)',
      current_setting('test.a2_d1_correct'), current_setting('test.a3_d1_correct'), current_setting('test.a3_d7_correct');
  end if;

  -- book: 4 answered, 2 correct -> 50%
  if (select answered_count from public.book_retention((select id from public.books where title = 'Atomic Habits'))) <> 4 then
    raise exception 'FAIL: book_retention answered_count should be 4';
  end if;
  if (select correct_count from public.book_retention((select id from public.books where title = 'Atomic Habits'))) <> 2 then
    raise exception 'FAIL: book_retention correct_count should be 2';
  end if;
  if (select retention_percent from public.book_retention((select id from public.books where title = 'Atomic Habits'))) <> 50 then
    raise exception 'FAIL: book_retention should be 50';
  end if;

  -- overall: 4 answered, 2 correct -> 50%
  if (select retention_percent from public.overall_retention()) <> 50 then
    raise exception 'FAIL: overall_retention should be 50';
  end if;

  -- intervals: day 1 -> 3 answered 2 correct 67%; day 7 -> 1 answered 0 correct 0%; day 30 -> 0/null
  if (select retention_percent from public.interval_retention() where interval_days = 1) <> 67 then
    raise exception 'FAIL: Day 1 interval accuracy should be 67';
  end if;
  if (select answered_count from public.interval_retention() where interval_days = 1) <> 3 then
    raise exception 'FAIL: Day 1 answered count should be 3';
  end if;
  if (select retention_percent from public.interval_retention() where interval_days = 7) <> 0 then
    raise exception 'FAIL: Day 7 interval accuracy should be 0';
  end if;
  if (select retention_percent from public.interval_retention() where interval_days = 30) is not null then
    raise exception 'FAIL: Day 30 interval accuracy should be null';
  end if;
  if (select count(*) from public.interval_retention()) <> 3 then
    raise exception 'FAIL: interval_retention must always return three rows';
  end if;
end;
$$;

-- Make one review overdue and check it can be answered and counted.
-- (Backdating due_at is done as superuser because clients cannot write reviews.)
reset role;
update public.reviews set due_at = now() - interval '2 days'
where concept_id = current_setting('test.concept_a2')::uuid and interval_days = 7;
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
select (public.answer_review(r.id, 1::smallint)).is_correct as a2_d7 from public.reviews r
where r.concept_id = current_setting('test.concept_a2')::uuid and r.interval_days = 7 \gset
select set_config('test.a2_d7_correct', :'a2_d7', false);

do $$
begin
  if current_setting('test.a2_d7_correct') <> 't' then raise exception 'FAIL: overdue review grading failed'; end if;
  -- book: 5 answered, 3 correct -> 60%
  if (select retention_percent from public.book_retention((select id from public.books where title = 'Atomic Habits'))) <> 60 then
    raise exception 'FAIL: book_retention should now be 60';
  end if;
end;
$$;

-- updated_at trigger moves forward on update.
do $$
declare
  v_before timestamptz;
  v_after timestamptz;
begin
  select updated_at into v_before from public.books where title = 'Atomic Habits';
  perform pg_sleep(0.05);
  update public.books set reason = 'Build better reading habits!' where title = 'Atomic Habits';
  select updated_at into v_after from public.books where title = 'Atomic Habits';
  if v_after <= v_before then raise exception 'FAIL: books.updated_at trigger did not fire'; end if;
end;
$$;

-- Reviews are read-only for authenticated clients: no forging is_correct.
do $$
declare
  v_concept uuid := current_setting('test.concept_a1')::uuid;
  v_user uuid := current_setting('request.jwt.claim.sub')::uuid;
begin
  begin
    update public.reviews r set is_correct = true, answered_at = now(), selected_index = 1
    where r.concept_id = v_concept;
    raise exception 'FAIL: client was allowed to update reviews';
  exception when insufficient_privilege then
    null; -- expected: permission denied for table reviews
  end;

  begin
    insert into public.reviews (user_id, concept_id, interval_days, due_at)
    values (v_user, v_concept, 30, now());
    raise exception 'FAIL: client was allowed to insert reviews';
  exception when insufficient_privilege then
    null; -- expected
  end;
end;
$$;

-- 3. User B is fully isolated from User A --------------------------------------
set request.jwt.claim.sub = '22222222-2222-4222-8222-222222222222';

do $$
declare
  v_count integer;
begin
  if exists (select 1 from public.books) then raise exception 'FAIL: B can read A''s books'; end if;
  select count(*) into v_count from public.notes;
  if v_count <> 0 then raise exception 'FAIL: B sees % notes', v_count; end if;
  if (select count(*) from public.concepts) <> 0 then raise exception 'FAIL: B can read A''s concepts'; end if;
  if (select count(*) from public.reviews) <> 0 then raise exception 'FAIL: B can read A''s reviews'; end if;
  if (select count(*) from public.profiles) <> 1 then raise exception 'FAIL: B should only see their own profile'; end if;
  begin
    perform count(*) from public.lesson_generations;
    raise exception 'FAIL: B was allowed to read the generation ledger';
  exception when insufficient_privilege then null; end;
  if (select display_name from public.profiles) <> 'Bob Sen' then raise exception 'FAIL: B sees the wrong profile'; end if;
end;
$$;

-- B tries every write against A's rows using A's ids (read as superuser below).
reset role;
select set_config('test.a_book', id::text, false) from public.books where title = 'Atomic Habits';
select set_config('test.a_note', id::text, false) from public.notes limit 1;
select set_config('test.a_concept', id::text, false) from public.concepts where title = 'Make Good Habits Obvious';
select set_config('test.a_review7', id::text, false) from public.reviews
  where concept_id = current_setting('test.concept_a1')::uuid and interval_days = 7;
select set_config('test.a_review30', id::text, false) from public.reviews
  where concept_id = current_setting('test.concept_a3')::uuid and interval_days = 30;
set role authenticated;
set request.jwt.claim.sub = '22222222-2222-4222-8222-222222222222';

do $$
declare
  v_rows integer;
  v_book uuid := current_setting('test.a_book')::uuid;
  v_note uuid := current_setting('test.a_note')::uuid;
  v_concept uuid := current_setting('test.a_concept')::uuid;
  v_review7 uuid := current_setting('test.a_review7')::uuid;
  v_user_b uuid := current_setting('request.jwt.claim.sub')::uuid;
  v_user_a uuid := '11111111-1111-4111-8111-111111111111';
begin
  -- Reads by id return nothing.
  if exists (select 1 from public.books b where b.id = v_book) then raise exception 'FAIL: B can read A''s book by id'; end if;
  if exists (select 1 from public.notes n where n.id = v_note) then raise exception 'FAIL: B can read A''s note by id'; end if;
  if exists (select 1 from public.concepts c where c.id = v_concept) then raise exception 'FAIL: B can read A''s concept by id'; end if;
  if exists (select 1 from public.reviews r where r.concept_id = v_concept) then raise exception 'FAIL: B can read A''s reviews'; end if;

  -- Updates and deletes touch zero rows.
  update public.books set reason = 'hacked' where id = v_book;
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then raise exception 'FAIL: B updated A''s book'; end if;

  delete from public.books where id = v_book;
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then raise exception 'FAIL: B deleted A''s book'; end if;

  update public.notes set content = 'hacked' where id = v_note;
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then raise exception 'FAIL: B updated A''s note'; end if;

  delete from public.notes where id = v_note;
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then raise exception 'FAIL: B deleted A''s note'; end if;

  update public.concepts set title = 'hacked' where id = v_concept;
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then raise exception 'FAIL: B updated A''s concept'; end if;

  delete from public.concepts where id = v_concept;
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then raise exception 'FAIL: B deleted A''s concept'; end if;

  -- Inserts claiming A's rows or pointing at A's data are rejected by RLS.
  begin
    insert into public.books (user_id, title, author, status, reason)
    values (v_user_a, 'Injected', 'Mallory', 'reading', 'spoof');
    raise exception 'FAIL: B inserted a book as A';
  exception when insufficient_privilege then null; end;

  begin
    insert into public.notes (user_id, book_id, content)
    values (v_user_b, v_book, 'note on someone else''s book');
    raise exception 'FAIL: B attached a note to A''s book';
  exception when insufficient_privilege then null; end;

  begin
    insert into public.concepts (user_id, book_id, title, main_idea, why_it_matters, example, practical_tip,
      quiz_question, quiz_options, quiz_correct_index, quiz_explanation)
    values (v_user_b, v_book, 't', 'm', 'w', 'e', 'p', 'q', '["a","b","c","d"]'::jsonb, 0::smallint, 'x');
    raise exception 'FAIL: B attached a concept to A''s book';
  exception when insufficient_privilege then null; end;

  -- RPCs reject A's data for B.
  begin
    perform public.create_concept_with_reviews(v_book, null, 't', 'm', 'w', 'e', 'p', 'q',
      '["a","b","c","d"]'::jsonb, 0::smallint, 'x');
    raise exception 'FAIL: B created a concept on A''s book via RPC';
  exception when sqlstate 'PT404' then null; end;

  begin
    perform public.answer_review(v_review7, 1::smallint);
    raise exception 'FAIL: B answered A''s review';
  exception when sqlstate 'PT404' then null; end;

  -- Retention RPCs only count the caller's rows.
  if (select answered_count from public.book_retention(v_book)) <> 0 then
    raise exception 'FAIL: B sees A''s retention for a book';
  end if;
  if (select retention_percent from public.book_retention(v_book)) is not null then
    raise exception 'FAIL: B sees A''s retention percent for a book';
  end if;
  if (select answered_count from public.overall_retention()) <> 0 then
    raise exception 'FAIL: B overall_retention leaked A''s reviews';
  end if;
  if (select count(*) from public.interval_retention() where answered_count > 0) <> 0 then
    raise exception 'FAIL: B interval_retention leaked A''s reviews';
  end if;

  -- B can create their own data.
  insert into public.books (user_id, title, author, status, reason)
  values (v_user_b, 'Bob''s Book', 'Bob Sen', 'want_to_read', 'for testing');
end;
$$;

-- 4. Back to A: still sees only their own rows, B's book is invisible ----------
set request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';

do $$
declare
  v_book uuid := current_setting('test.a_book')::uuid;
  v_review7 uuid := current_setting('test.a_review7')::uuid;
  v_review30 uuid := current_setting('test.a_review30')::uuid;
begin
  if exists (select 1 from public.books where title = 'Bob''s Book') then
    raise exception 'FAIL: A can see B''s book';
  end if;
  if (select count(*) from public.books) <> 1 then
    raise exception 'FAIL: A should see exactly one book';
  end if;
  -- A's saved review state is intact after B's attempts.
  if (select retention_percent from public.book_retention(v_book)) <> 60 then
    raise exception 'FAIL: A''s retention changed after B''s attempts';
  end if;
  if (select answered_at from public.reviews where id = v_review7) is not null then
    raise exception 'FAIL: answered review was modified';
  end if;
  if exists (select 1 from public.reviews where id = v_review30 and answered_at is not null) then
    raise exception 'FAIL: unanswered review has answered_at set';
  end if;
end;
$$;

-- 5. Constraints (as superuser, bypassing RLS) ---------------------------------
reset role;
set request.jwt.claim.sub = '';

do $$
declare
  v_concept uuid := current_setting('test.concept_a1')::uuid;
  v_user_a uuid := '11111111-1111-4111-8111-111111111111';
  v_review uuid;
begin
  -- all-or-nothing answer fields
  begin
    update public.reviews set answered_at = now() where concept_id = v_concept and interval_days = 7;
    raise exception 'FAIL: partial answer fields were accepted';
  exception when check_violation then null; end;

  -- duplicate interval per concept
  begin
    insert into public.reviews (user_id, concept_id, interval_days, due_at)
    values (v_user_a, v_concept, 1, now());
    raise exception 'FAIL: duplicate (concept, interval) was accepted';
  exception when unique_violation then null; end;

  -- invalid interval
  begin
    insert into public.reviews (user_id, concept_id, interval_days, due_at)
    values (v_user_a, v_concept, 2, now());
    raise exception 'FAIL: interval 2 was accepted';
  exception when check_violation then null; end;

  -- duplicate book per user
  begin
    insert into public.books (user_id, title, author, status, reason)
    values (v_user_a, 'Atomic Habits', 'James Clear', 'reading', 'dup');
    raise exception 'FAIL: duplicate book was accepted';
  exception when unique_violation then null; end;

  -- overlong reason
  begin
    insert into public.books (user_id, title, author, status, reason)
    values (v_user_a, 'Other Book', 'Someone', 'reading', repeat('x', 201));
    raise exception 'FAIL: overlong reason was accepted';
  exception when check_violation then null; end;

  -- deleting a book cascades to notes, concepts and reviews
  insert into public.books (user_id, title, author, status, reason)
  values (v_user_a, 'Temporary Book', 'Someone', 'reading', 'temp');
  insert into public.notes (user_id, book_id, content)
  select v_user_a, id, 'temp note' from public.books where title = 'Temporary Book';
  perform set_config('request.jwt.claim.sub', v_user_a::text, false);
  perform public.create_concept_with_reviews(
    (select id from public.books where title = 'Temporary Book'),
    (select id from public.notes where content = 'temp note'),
    'Temp', 'm', 'w', 'e', 'p', 'q', '["a","b","c","d"]'::jsonb, 0::smallint, 'x');
  delete from public.books where title = 'Temporary Book';
  if exists (select 1 from public.notes where content = 'temp note') then
    raise exception 'FAIL: notes were not cascaded on book delete';
  end if;
  if exists (select 1 from public.concepts where title = 'Temp') then
    raise exception 'FAIL: concepts were not cascaded on book delete';
  end if;
  if exists (
    select 1 from public.reviews r join public.concepts c on c.id = r.concept_id where c.title = 'Temp'
  ) then
    raise exception 'FAIL: reviews were not cascaded on book delete';
  end if;

  -- auth.uid() null (anon-like) cannot execute the definer RPCs
  perform set_config('request.jwt.claim.sub', '', false);
  select id into v_review from public.reviews limit 1;
  begin
    perform public.answer_review(v_review, 1::smallint);
    raise exception 'FAIL: RPC ran without an authenticated user';
  exception when sqlstate 'PT401' then null; end;
end;
$$;

-- 6. Anon role has no access ---------------------------------------------------
set role anon;
do $$
begin
  begin
    perform 1 from public.books;
    raise exception 'FAIL: anon can read books';
  exception when insufficient_privilege then null; end;

  begin
    perform public.overall_retention();
    raise exception 'FAIL: anon can call overall_retention';
  exception when insufficient_privilege then null; end;
end;
$$;
reset role;

\echo 'ALL SQL TESTS PASSED'
