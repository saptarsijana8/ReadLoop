/**
 * ReadLoop development seed script.
 *
 *   npm run seed
 *
 * Creates (or reuses) a demo user, then fills the shelf with three books,
 * notes, five-slide lessons and a realistic review history:
 *   - 3 reviews due right now (Day 1 / Day 7 from the past)
 *   - 1 review already answered today
 *   - several upcoming reviews for the following days
 *
 * Requires NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and
 * SEED_PASSWORD in the environment or in .env.local / .env (SEED_EMAIL
 * defaults to demo@readloop.app). The service role key bypasses RLS and is
 * only ever read by this local script - never ship it to the browser.
 * SEED_PASSWORD has no default: choose a private value in .env.local and
 * never commit it. The script never prints the password.
 */

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import type { Database, ReviewInterval, ReviewRow } from '../types/database';

// ---------------------------------------------------------------------------
// Environment
// ---------------------------------------------------------------------------

/** Minimal .env loader so `npm run seed` works without extra tooling. */
function loadEnvFiles(): void {
  for (const filename of ['.env.local', '.env']) {
    const filePath = resolve(process.cwd(), filename);
    if (!existsSync(filePath)) continue;
    const content = readFileSync(filePath, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
      if (!match) continue;
      const key = match[1];
      let value = match[2] ?? '';
      if (!key) continue;
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      } else {
        value = value.replace(/\s+#.*$/, '').trim();
      }
      if (process.env[key] === undefined) process.env[key] = value;
    }
  }
}

loadEnvFiles();

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
const SEED_EMAIL = (process.env.SEED_EMAIL?.trim() || 'demo@readloop.app').toLowerCase();
const rawSeedPassword = process.env.SEED_PASSWORD?.trim();
const DISPLAY_NAME = 'Demo Reader';

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run the seed script with NODE_ENV=production.');
  process.exit(1);
}

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error(
    'Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.\n' +
      'Add them to .env.local (see .env.example) and run `npm run seed` again.',
  );
  process.exit(1);
}

if (!rawSeedPassword || rawSeedPassword.length < 8) {
  console.error(
    'Missing or too-short SEED_PASSWORD.\n' +
      'Set SEED_PASSWORD (at least 8 characters) in .env.local - never commit it - and run `npm run seed` again.',
  );
  process.exit(1);
}

const SEED_PASSWORD: string = rawSeedPassword;

// ---------------------------------------------------------------------------
// Seed data
// ---------------------------------------------------------------------------

const HOUR_MS = 60 * 60 * 1000;
const NOW = Date.now();

function hoursFromNow(hours: number): string {
  return new Date(NOW + hours * HOUR_MS).toISOString();
}

interface SeedReview {
  intervalDays: ReviewInterval;
  /** Hours from now when the review became (or becomes) due. Negative = past. */
  dueOffsetHours: number;
  /** When it was answered. Omit for reviews that are still pending. */
  answeredOffsetHours?: number;
  /** Whether the stored answer was correct. */
  correct?: boolean;
}

interface SeedLesson {
  /** Index into the book's notes array, or null when the note was deleted. */
  noteIndex: number | null;
  conceptTitle: string;
  mainIdea: string;
  whyItMatters: string;
  example: string;
  practicalTip: string;
  quiz: {
    question: string;
    options: [string, string, string, string];
    correctIndex: number;
    explanation: string;
  };
  reviews: SeedReview[];
}

interface SeedBook {
  title: string;
  author: string;
  coverUrl: string;
  externalId: string;
  status: 'want_to_read' | 'reading' | 'finished';
  reason: string;
  notes: Array<{ content: string; reference: string }>;
  lessons: SeedLesson[];
}

const SEED_BOOKS: SeedBook[] = [
  {
    title: 'Atomic Habits',
    author: 'James Clear',
    coverUrl: 'https://covers.openlibrary.org/b/isbn/9780735211292-L.jpg',
    externalId: 'seed:atomic-habits',
    status: 'reading',
    reason: 'Build a daily reading habit that actually sticks',
    notes: [
      {
        reference: 'Ch. 1, p. 27',
        content:
          'Habits are not about willpower; they are about the environment. I leave my book on the pillow every night, so picking it up is easier than reaching for my phone.',
      },
      {
        reference: 'Ch. 5, p. 72',
        content:
          'Habit stacking: after I pour my morning tea, I read one page. The existing habit becomes the cue for the new one. I already pour tea every single day, so the trigger is reliable.',
      },
      {
        reference: 'Ch. 7, p. 102',
        content:
          'The two-minute rule: when a habit feels too hard, shrink it until it takes two minutes. "Read one page" beats "read for an hour" because starting is the hard part, and I can always continue once I have started.',
      },
    ],
    lessons: [
      {
        noteIndex: 0,
        conceptTitle: 'Make the cue obvious',
        mainIdea:
          'You do not need more motivation to build a reading habit; you need a better environment. Small cues around you decide what you do without thinking. When your book is visible and your phone is out of reach, reading becomes the easy choice.',
        whyItMatters:
          'Relying on willpower fails on tired days. Designing your room once works every day after that, so a twenty-minute reading session stops depending on how motivated you feel at 10 pm.',
        example:
          'A student in a hostel keeps his phone charging across the room and leaves his book open on his desk. After dinner he sits down and reads before he even thinks about scrolling.',
        practicalTip:
          'Right now, move your current book to the place where you sit after dinner, and put your phone in another room or a drawer for the next 30 minutes.',
        quiz: {
          question: 'Why does changing your environment beat relying on willpower?',
          options: [
            'Willpower grows stronger every time you resist your phone.',
            'Cues around you make the wanted habit easier to start without a decision.',
            'A tidy room makes you a faster reader.',
            'Reading in a new place improves your memory automatically.',
          ],
          correctIndex: 1,
          explanation:
            'The notes say habits come from cues, not willpower. A visible book and a hidden phone make reading the easy default, even on low-motivation days.',
        },
        reviews: [
          { intervalDays: 1, dueOffsetHours: -48, answeredOffsetHours: -46, correct: true },
          { intervalDays: 7, dueOffsetHours: -3 },
          { intervalDays: 30, dueOffsetHours: 23 * 24 },
        ],
      },
      {
        noteIndex: 1,
        conceptTitle: 'Stack the new habit on a cue you already have',
        mainIdea:
          'Habit stacking ties a new habit to something you already do every day. "After I pour my morning tea, I read one page" works because pouring tea is a reliable cue. The old habit becomes the reminder, so you do not have to remember to start.',
        whyItMatters:
          'The hardest part of a new habit is remembering to do it. Attaching reading to a daily routine you never skip removes that problem and helps the behaviour repeat without extra effort.',
        example:
          'A college student always unlocks her phone when she wakes up. She changes the routine: after she fills her water bottle, she reads one page at her desk before opening any app.',
        practicalTip:
          "Finish this sentence in your phone's notes app: \"After I ____ (a habit I already do), I will read one page.\" Use your most reliable daily routine.",
        quiz: {
          question: 'What makes a good cue for habit stacking?',
          options: [
            'Something you already do reliably every day.',
            'Something you plan to start doing next month.',
            'A reminder alarm that rings once a week.',
            'A big goal you write on a sticky note.',
          ],
          correctIndex: 0,
          explanation:
            'The stack only works when the existing habit is a dependable cue. Pouring tea, brushing teeth or opening the laptop happen daily, so they can trigger reading.',
        },
        reviews: [
          { intervalDays: 1, dueOffsetHours: -10 },
          { intervalDays: 7, dueOffsetHours: 6 * 24 },
          { intervalDays: 30, dueOffsetHours: 29 * 24 },
        ],
      },
      {
        noteIndex: 2,
        conceptTitle: 'Shrink the habit until it takes two minutes',
        mainIdea:
          'The two-minute rule says any habit can be scaled down to a version that takes two minutes or less. "Read one page" is enough to count as a win. Once you have started, continuing is much easier than starting from zero.',
        whyItMatters:
          'A big goal like "read an hour a day" makes you quit on busy days. A tiny version keeps the habit alive on your worst days, and repetition is what makes reading automatic over time.',
        example:
          'A student preparing for exams plans to read just one page after dinner. Most nights he reads five or six pages, but on a late study night he still reads one page and keeps the streak going.',
        practicalTip:
          'Choose a two-minute version of your reading habit and write it down. Tonight, do only that version, even if you feel like reading more.',
        quiz: {
          question: 'Why is "read one page" more effective than "read for an hour"?',
          options: [
            'One page is enough to finish most books quickly.',
            'It removes the pressure to start, so you are more likely to continue.',
            'Reading for an hour does not build lasting habits.',
            'Short sessions improve reading speed more than long ones.',
          ],
          correctIndex: 1,
          explanation:
            'The notes say starting is the hard part. A two-minute version makes starting easy, and once started you often continue for longer.',
        },
        reviews: [
          { intervalDays: 1, dueOffsetHours: 20 },
          { intervalDays: 7, dueOffsetHours: 7 * 24 },
          { intervalDays: 30, dueOffsetHours: 30 * 24 },
        ],
      },
    ],
  },
  {
    title: 'Deep Work',
    author: 'Cal Newport',
    coverUrl: 'https://covers.openlibrary.org/b/isbn/9781455586691-L.jpg',
    externalId: 'seed:deep-work',
    status: 'reading',
    reason: 'Study for exams with fewer distractions and better focus',
    notes: [
      {
        reference: 'Ch. 2, p. 43',
        content:
          'Attention residue: when I switch from Instagram to my notes, part of my attention stays stuck on Instagram. It takes time to fully focus. That is why checking my phone between study blocks makes every block feel slow and foggy.',
      },
      {
        reference: 'Ch. 4, p. 104',
        content:
          'Time blocking: decide every hour of the day in advance. Give each block one job, like "maths problems 7 to 8 pm". When something interrupts, move the block instead of throwing away the plan.',
      },
    ],
    lessons: [
      {
        noteIndex: 0,
        conceptTitle: 'Attention residue makes multitasking expensive',
        mainIdea:
          'When you switch from one task to another, part of your attention stays on the first task. This is called attention residue. Even a quick glance at social media can leave your mind partly elsewhere while you try to study.',
        whyItMatters:
          'You may study for two hours but only half of your brain is present. Removing distractions before you start protects the quality of every study session and helps you learn faster in less time.',
        example:
          'A student checks messages "for one minute", then opens his physics notes. For the next ten minutes he is still thinking about the replies, so he reads the same page three times before it makes sense.',
        practicalTip:
          'Before your next study block, put your phone in another room. Then write one line about the exact task you will finish in the next 30 minutes.',
        quiz: {
          question: 'What is attention residue?',
          options: [
            'The tired feeling you get after studying for a long time.',
            'Part of your attention that stays on the previous task after you switch.',
            'The small amount of focus left at the end of the day.',
            'The habit of forgetting what you read.',
          ],
          correctIndex: 1,
          explanation:
            'Attention residue is the leftover focus on a task you just left. It keeps you from committing fully to the next one, especially after quick phone checks.',
        },
        reviews: [
          { intervalDays: 1, dueOffsetHours: -3, answeredOffsetHours: -1, correct: true },
          { intervalDays: 7, dueOffsetHours: 6 * 24 },
          { intervalDays: 30, dueOffsetHours: 29 * 24 },
        ],
      },
      {
        noteIndex: 1,
        conceptTitle: 'Time blocking turns intentions into a plan',
        mainIdea:
          'Time blocking means giving every hour of your day a job in advance. Instead of a vague to-do list, you decide, "7 to 8 pm: solve ten maths problems". Your attention has one clear target, so you spend less time deciding what to do next.',
        whyItMatters:
          'Without a plan, free hours melt into scrolling and last-minute panic. A time-blocked day makes your priorities visible, and moving a block when life interrupts is easier than feeling like you failed.',
        example:
          'A student who plans to "study chemistry tonight" keeps postponing it. Another writes "8 to 9 pm: revise chapter 3 and write five key formulas" and starts on time, because the task is specific.',
        practicalTip:
          "Open your notes app and write tomorrow's plan in blocks. Give your hardest subject the first full block after breakfast or dinner, and test it for one day.",
        quiz: {
          question: 'What should you do when something interrupts a time block?',
          options: [
            'Give up on the plan for the rest of the day.',
            'Move the block to a new time and keep the plan.',
            'Add the missed hour to tomorrow and work twice as long.',
            'Replace the block with a longer to-do list.',
          ],
          correctIndex: 1,
          explanation:
            'According to the notes, an interruption means you move the block instead of throwing away the plan. The schedule flexes, but your priorities stay visible.',
        },
        reviews: [
          { intervalDays: 1, dueOffsetHours: -49 },
          { intervalDays: 7, dueOffsetHours: 5 * 24 },
          { intervalDays: 30, dueOffsetHours: 28 * 24 },
        ],
      },
    ],
  },
  {
    title: 'The Psychology of Money',
    author: 'Morgan Housel',
    coverUrl: 'https://covers.openlibrary.org/b/isbn/9780857197689-L.jpg',
    externalId: 'seed:psychology-of-money',
    status: 'finished',
    reason: 'Make smarter decisions with my first salary',
    notes: [
      {
        reference: 'Ch. 1, p. 12',
        content:
          'Nobody is crazy with money. A person who grew up during high inflation invests differently from someone who grew up in a bull market. Our money choices come from our own short history, not from spreadsheets.',
      },
    ],
    lessons: [
      {
        noteIndex: 0,
        conceptTitle: 'Your money decisions come from your own history',
        mainIdea:
          'Two people can make opposite money choices and both be reasonable. Our ideas about saving and risk are shaped by what we saw growing up, especially inflation, markets and the jobs our families had. A spreadsheet rarely changes those feelings.',
        whyItMatters:
          'Once you see that your money habits come from your own short experience, you can question them. That helps you avoid copying a friend\'s risky bet or panicking because of one scary headline.',
        example:
          'A student whose parents lost money in a bad investment keeps all his savings in a bank account. His friend saw her family profit from stocks and invests every month. Each is following the lessons of their own home.',
        practicalTip:
          "Write down one money belief you picked up from your family, such as \"loans are always bad\". Then spend ten minutes checking one fact about it before your next money decision.",
        quiz: {
          question: 'Why do two people often handle money very differently?',
          options: [
            'One of them is always financially irrational.',
            'Each person\'s choices are shaped by the different economic history they lived through.',
            'Only people who studied finance make good money choices.',
            'Younger people are naturally better with money.',
          ],
          correctIndex: 1,
          explanation:
            'The notes explain that people are not crazy; their money choices reflect their own short history. Different experiences with inflation or markets lead to different but reasonable choices.',
        },
        reviews: [
          { intervalDays: 1, dueOffsetHours: -216, answeredOffsetHours: -214, correct: true },
          { intervalDays: 7, dueOffsetHours: -72, answeredOffsetHours: -70, correct: false },
          { intervalDays: 30, dueOffsetHours: 21 * 24 },
        ],
      },
    ],
  },
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type AdminClient = SupabaseClient<Database>;

function fail(message: string): never {
  console.error(`\nSeed failed: ${message}`);
  process.exit(1);
}

async function findUserByEmail(admin: AdminClient, email: string): Promise<User | null> {
  const perPage = 200;
  for (let page = 1; page <= 50; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) fail(`could not list auth users (${error.message})`);
    const match = data.users.find((user) => user.email?.toLowerCase() === email);
    if (match) return match;
    if (data.users.length < perPage) break;
  }
  return null;
}

async function ensureUser(admin: AdminClient): Promise<{ user: User; created: boolean }> {
  const existing = await findUserByEmail(admin, SEED_EMAIL);
  if (existing) {
    // Keep the demo account's password in sync with the private SEED_PASSWORD
    // in .env.local. The password is never printed.
    const { data, error } = await admin.auth.admin.updateUserById(existing.id, {
      password: SEED_PASSWORD,
      email_confirm: true,
      user_metadata: { full_name: DISPLAY_NAME },
    });
    if (error || !data.user) {
      fail(`could not update the demo user (${error?.message ?? 'no user returned'})`);
    }
    return { user: data.user, created: false };
  }

  const { data, error } = await admin.auth.admin.createUser({
    email: SEED_EMAIL,
    password: SEED_PASSWORD,
    email_confirm: true,
    user_metadata: { full_name: DISPLAY_NAME },
  });
  if (error || !data.user) {
    fail(`could not create the demo user (${error?.message ?? 'no user returned'})`);
  }
  return { user: data.user, created: true };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const admin = createClient<Database>(SUPABASE_URL as string, SERVICE_ROLE_KEY as string, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  console.log('ReadLoop seed');
  console.log(`  Supabase: ${SUPABASE_URL}`);

  const { user, created } = await ensureUser(admin);
  console.log(
    `  User:     ${SEED_EMAIL} (${created ? 'created' : 'already existed; password synced from SEED_PASSWORD'})`,
  );

  // Make sure a profile exists (the auth trigger normally creates it).
  const profileRes = await admin
    .from('profiles')
    .upsert({ id: user.id, display_name: DISPLAY_NAME }, { onConflict: 'id' });
  if (profileRes.error) fail(`could not upsert the profile (${profileRes.error.message})`);

  // Start from a clean slate for this demo user. Deleting books cascades to
  // notes, concepts and reviews. lesson_generations resets the rate limit.
  const wipeBooks = await admin.from('books').delete().eq('user_id', user.id);
  if (wipeBooks.error) fail(`could not clear old books (${wipeBooks.error.message})`);
  const wipeGenerations = await admin.from('lesson_generations').delete().eq('user_id', user.id);
  if (wipeGenerations.error) {
    fail(`could not clear old lesson generations (${wipeGenerations.error.message})`);
  }

  let noteCount = 0;
  let lessonCount = 0;
  let reviewCount = 0;
  let dueCount = 0;
  let answeredToday = 0;
  const nowIso = new Date(NOW).toISOString();
  const startOfToday = new Date(NOW);
  startOfToday.setUTCHours(0, 0, 0, 0);

  for (const seedBook of SEED_BOOKS) {
    const { data: book, error: bookError } = await admin
      .from('books')
      .insert({
        user_id: user.id,
        title: seedBook.title,
        author: seedBook.author,
        cover_url: seedBook.coverUrl,
        external_id: seedBook.externalId,
        status: seedBook.status,
        reason: seedBook.reason,
        created_at: hoursFromNow(-(SEED_BOOKS.indexOf(seedBook) + 1) * 24 * 9),
      })
      .select('id')
      .single();
    if (bookError || !book) fail(`could not insert "${seedBook.title}" (${bookError?.message})`);

    const noteIds: string[] = [];
    for (const seedNote of seedBook.notes) {
      const { data: note, error: noteError } = await admin
        .from('notes')
        .insert({
          user_id: user.id,
          book_id: book.id,
          content: seedNote.content,
          reference: seedNote.reference,
        })
        .select('id')
        .single();
      if (noteError || !note) {
        fail(`could not insert a note for "${seedBook.title}" (${noteError?.message})`);
      }
      noteIds.push(note.id);
      noteCount += 1;
    }

    for (const lesson of seedBook.lessons) {
      const noteId =
        lesson.noteIndex === null ? null : (noteIds[lesson.noteIndex] ?? null);

      const { data: concept, error: conceptError } = await admin
        .from('concepts')
        .insert({
          user_id: user.id,
          book_id: book.id,
          note_id: noteId,
          title: lesson.conceptTitle,
          main_idea: lesson.mainIdea,
          why_it_matters: lesson.whyItMatters,
          example: lesson.example,
          practical_tip: lesson.practicalTip,
          quiz_question: lesson.quiz.question,
          quiz_options: lesson.quiz.options,
          quiz_correct_index: lesson.quiz.correctIndex,
          quiz_explanation: lesson.quiz.explanation,
        })
        .select('id')
        .single();
      if (conceptError || !concept) {
        fail(`could not insert lesson "${lesson.conceptTitle}" (${conceptError?.message})`);
      }
      lessonCount += 1;

      const reviewRows: Array<Omit<ReviewRow, 'id' | 'concept_id' | 'user_id'>> = lesson.reviews.map(
        (review) => {
          const answered = review.answeredOffsetHours !== undefined;
          const isCorrect = answered ? review.correct === true : null;
          const selectedIndex = answered
            ? isCorrect
              ? lesson.quiz.correctIndex
              : (lesson.quiz.correctIndex + 1) % 4
            : null;
          return {
            interval_days: review.intervalDays,
            due_at: hoursFromNow(review.dueOffsetHours),
            answered_at: answered ? hoursFromNow(review.answeredOffsetHours as number) : null,
            selected_index: selectedIndex,
            is_correct: isCorrect,
          };
        },
      );

      const { error: reviewsError } = await admin.from('reviews').insert(
        reviewRows.map((row) => ({
          ...row,
          user_id: user.id,
          concept_id: concept.id,
        })),
      );
      if (reviewsError) {
        fail(`could not insert reviews for "${lesson.conceptTitle}" (${reviewsError.message})`);
      }
      reviewCount += reviewRows.length;

      for (const row of reviewRows) {
        if (row.answered_at === null && row.due_at <= nowIso) dueCount += 1;
        if (row.answered_at !== null && new Date(row.answered_at) >= startOfToday) {
          answeredToday += 1;
        }
      }
    }
  }

  console.log('\nSeed complete.');
  console.log(`  Books:              ${SEED_BOOKS.length}`);
  console.log(`  Notes:              ${noteCount}`);
  console.log(`  Lessons:            ${lessonCount}`);
  console.log(`  Reviews:            ${reviewCount}`);
  console.log(`  Due right now:      ${dueCount}`);
  console.log(`  Answered today:     ${answeredToday}`);
  console.log('\nSign in at /login with the SEED_EMAIL and SEED_PASSWORD from your private .env.local.');
  console.log('(The password is not printed or stored in this repository.)');
  console.log('Open /today to answer the due reviews, or /shelf to browse the books.');
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  fail(message);
});
