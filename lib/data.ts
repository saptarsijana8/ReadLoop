import 'server-only';

import { createClient } from '@/lib/supabase/server';
import { parseQuizOptions, sortReviewsByInterval } from '@/lib/concepts';
import {
  formatLongDate,
  startOfTodayInTimeZone,
} from '@/lib/utils';
import { REVIEW_INTERVALS } from '@/lib/validation';
import type {
  BookRow,
  ConceptRow,
  IntervalRetention,
  NoteRow,
  ProfileRow,
  RetentionStats,
  ReviewInterval,
  ReviewRow,
} from '@/types/database';

export const EMPTY_RETENTION: RetentionStats = {
  answeredCount: 0,
  correctCount: 0,
  retentionPercent: null,
};

interface RetentionRpcRow {
  answered_count: number;
  correct_count: number;
  retention_percent: number | null;
}

function normalizeRetention(row: RetentionRpcRow | undefined): RetentionStats {
  if (!row) return EMPTY_RETENTION;
  return {
    answeredCount: Number(row.answered_count ?? 0),
    correctCount: Number(row.correct_count ?? 0),
    retentionPercent:
      row.retention_percent === null || row.retention_percent === undefined
        ? null
        : Number(row.retention_percent),
  };
}

// ---------------------------------------------------------------------------
// Shelf
// ---------------------------------------------------------------------------

export interface ShelfBook extends BookRow {
  retention: RetentionStats;
}

export async function getShelfBooks(userId: string): Promise<ShelfBook[]> {
  const supabase = await createClient();
  const { data: books, error } = await supabase
    .from('books')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) throw new Error(`Could not load your shelf (${error.message}).`);

  const list = books ?? [];
  const retentions = await Promise.all(
    list.map(async (book) => {
      const { data, error: rpcError } = await supabase.rpc('book_retention', {
        book_id: book.id,
      });
      if (rpcError) throw new Error(`Could not load retention scores (${rpcError.message}).`);
      return normalizeRetention(data?.[0]);
    }),
  );

  return list.map((book, index) => ({
    ...book,
    retention: retentions[index] ?? EMPTY_RETENTION,
  }));
}

// ---------------------------------------------------------------------------
// Book page
// ---------------------------------------------------------------------------

export interface ConceptWithReviews extends ConceptRow {
  reviews: ReviewRow[];
}

export interface BookDetails {
  book: BookRow;
  notes: NoteRow[];
  concepts: ConceptWithReviews[];
  retention: RetentionStats;
}

export async function getBookDetails(
  userId: string,
  bookId: string,
): Promise<BookDetails | null> {
  const supabase = await createClient();

  const { data: book, error: bookError } = await supabase
    .from('books')
    .select('*')
    .eq('id', bookId)
    .eq('user_id', userId)
    .maybeSingle();

  if (bookError) throw new Error(`Could not load this book (${bookError.message}).`);
  if (!book) return null;

  const [notesRes, conceptsRes, retentionRes] = await Promise.all([
    supabase
      .from('notes')
      .select('*')
      .eq('book_id', book.id)
      .eq('user_id', userId)
      .order('created_at', { ascending: false }),
    supabase
      .from('concepts')
      .select('*')
      .eq('book_id', book.id)
      .eq('user_id', userId)
      .order('created_at', { ascending: false }),
    supabase.rpc('book_retention', { book_id: book.id }),
  ]);

  if (notesRes.error) throw new Error(`Could not load notes (${notesRes.error.message}).`);
  if (conceptsRes.error) {
    throw new Error(`Could not load lessons (${conceptsRes.error.message}).`);
  }
  if (retentionRes.error) {
    throw new Error(`Could not load retention (${retentionRes.error.message}).`);
  }

  const noteRows = notesRes.data ?? [];
  const conceptRows = conceptsRes.data ?? [];

  let reviews: ReviewRow[] = [];
  if (conceptRows.length > 0) {
    const { data: reviewRows, error: reviewsError } = await supabase
      .from('reviews')
      .select('*')
      .eq('user_id', userId)
      .in(
        'concept_id',
        conceptRows.map((concept) => concept.id),
      );
    if (reviewsError) throw new Error(`Could not load reviews (${reviewsError.message}).`);
    reviews = reviewRows ?? [];
  }

  const reviewsByConcept = new Map<string, ReviewRow[]>();
  for (const review of reviews) {
    const bucket = reviewsByConcept.get(review.concept_id);
    if (bucket) bucket.push(review);
    else reviewsByConcept.set(review.concept_id, [review]);
  }

  return {
    book,
    notes: noteRows,
    concepts: conceptRows.map((concept) => ({
      ...concept,
      reviews: sortReviewsByInterval(reviewsByConcept.get(concept.id) ?? []),
    })),
    retention: normalizeRetention(retentionRes.data?.[0]),
  };
}

// ---------------------------------------------------------------------------
// Today
// ---------------------------------------------------------------------------

export interface QuizItem {
  reviewId: string;
  conceptId: string;
  conceptTitle: string;
  bookTitle: string;
  intervalDays: ReviewInterval;
  dueAt: string;
  question: string;
  options: [string, string, string, string];
}

export interface TodayData {
  timeZone: string;
  nowIso: string;
  dateLabel: string;
  dueCount: number;
  doneToday: number;
  correctToday: number;
  nextReviewAt: string | null;
  items: QuizItem[];
  totalLessons: number;
}

export async function getTodayData(userId: string, timeZone: string): Promise<TodayData> {
  const supabase = await createClient();
  const now = new Date();
  const nowIso = now.toISOString();
  const dayStartIso = startOfTodayInTimeZone(timeZone, now).toISOString();

  const [dueRes, doneRes, nextRes, lessonsRes] = await Promise.all([
    supabase
      .from('reviews')
      .select('*')
      .eq('user_id', userId)
      .is('answered_at', null)
      .lte('due_at', nowIso)
      .order('due_at', { ascending: true }),
    supabase
      .from('reviews')
      .select('id, is_correct')
      .eq('user_id', userId)
      .gte('answered_at', dayStartIso),
    supabase
      .from('reviews')
      .select('due_at')
      .eq('user_id', userId)
      .is('answered_at', null)
      .gt('due_at', nowIso)
      .order('due_at', { ascending: true })
      .limit(1),
    supabase.from('concepts').select('id', { count: 'exact', head: true }).eq('user_id', userId),
  ]);

  if (dueRes.error) throw new Error(`Could not load due reviews (${dueRes.error.message}).`);
  if (doneRes.error) throw new Error(`Could not load today's answers (${doneRes.error.message}).`);
  if (nextRes.error) throw new Error(`Could not load upcoming reviews (${nextRes.error.message}).`);
  if (lessonsRes.error) throw new Error(`Could not load your lessons (${lessonsRes.error.message}).`);

  const dueReviews = dueRes.data ?? [];
  const doneRows = doneRes.data ?? [];

  const conceptIds = Array.from(new Set(dueReviews.map((review) => review.concept_id)));
  const conceptsById = new Map<string, ConceptRow>();
  const booksById = new Map<string, BookRow>();

  if (conceptIds.length > 0) {
    const { data: concepts, error: conceptsError } = await supabase
      .from('concepts')
      .select('*')
      .eq('user_id', userId)
      .in('id', conceptIds);
    if (conceptsError) throw new Error(`Could not load lesson questions (${conceptsError.message}).`);

    const conceptRows = concepts ?? [];
    for (const concept of conceptRows) conceptsById.set(concept.id, concept);

    const bookIds = Array.from(new Set(conceptRows.map((concept) => concept.book_id)));
    if (bookIds.length > 0) {
      const { data: books, error: booksError } = await supabase
        .from('books')
        .select('*')
        .eq('user_id', userId)
        .in('id', bookIds);
      if (booksError) throw new Error(`Could not load books (${booksError.message}).`);
      for (const book of books ?? []) booksById.set(book.id, book);
    }
  }

  const items: QuizItem[] = [];
  for (const review of dueReviews) {
    const concept = conceptsById.get(review.concept_id);
    if (!concept) continue;
    const book = booksById.get(concept.book_id);
    const options = parseQuizOptions(concept.quiz_options);
    if (!book || !options) continue;
    items.push({
      reviewId: review.id,
      conceptId: concept.id,
      conceptTitle: concept.title,
      bookTitle: book.title,
      intervalDays: review.interval_days,
      dueAt: review.due_at,
      question: concept.quiz_question,
      options,
    });
  }

  return {
    timeZone,
    nowIso,
    dateLabel: formatLongDate(now, timeZone),
    dueCount: items.length,
    doneToday: doneRows.length,
    correctToday: doneRows.filter((row) => row.is_correct === true).length,
    nextReviewAt: nextRes.data?.[0]?.due_at ?? null,
    items,
    totalLessons: lessonsRes.count ?? 0,
  };
}

// ---------------------------------------------------------------------------
// Account
// ---------------------------------------------------------------------------

export interface AccountData {
  profile: ProfileRow | null;
  overall: RetentionStats;
  intervals: IntervalRetention[];
  bookCount: number;
  noteCount: number;
  conceptCount: number;
  answeredCount: number;
  exportRowCount: number;
}

export async function getAccountData(userId: string): Promise<AccountData> {
  const supabase = await createClient();

  const [profileRes, overallRes, intervalsRes, booksRes, notesRes, conceptsRes, exportRes] =
    await Promise.all([
      supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
      supabase.rpc('overall_retention'),
      supabase.rpc('interval_retention'),
      supabase.from('books').select('id', { count: 'exact', head: true }).eq('user_id', userId),
      supabase.from('notes').select('id', { count: 'exact', head: true }).eq('user_id', userId),
      supabase.from('concepts').select('id', { count: 'exact', head: true }).eq('user_id', userId),
      supabase
        .from('reviews')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .not('answered_at', 'is', null),
    ]);

  if (profileRes.error && profileRes.error.code !== 'PGRST116') {
    throw new Error(`Could not load your profile (${profileRes.error.message}).`);
  }
  if (overallRes.error) throw new Error(`Could not load your retention score (${overallRes.error.message}).`);
  if (intervalsRes.error) throw new Error(`Could not load interval accuracy (${intervalsRes.error.message}).`);
  if (booksRes.error) throw new Error(`Could not load your books (${booksRes.error.message}).`);
  if (notesRes.error) throw new Error(`Could not load your notes (${notesRes.error.message}).`);
  if (conceptsRes.error) throw new Error(`Could not load your lessons (${conceptsRes.error.message}).`);
  if (exportRes.error) throw new Error(`Could not count your reviews (${exportRes.error.message}).`);

  const intervalRows = intervalsRes.data ?? [];
  const intervals: IntervalRetention[] = REVIEW_INTERVALS.map((intervalDays) => {
    const row = intervalRows.find((item) => Number(item.interval_days) === intervalDays);
    return {
      intervalDays,
      answeredCount: Number(row?.answered_count ?? 0),
      correctCount: Number(row?.correct_count ?? 0),
      retentionPercent:
        row?.retention_percent === null || row?.retention_percent === undefined
          ? null
          : Number(row.retention_percent),
    };
  });

  return {
    profile: profileRes.data ?? null,
    overall: normalizeRetention(overallRes.data?.[0]),
    intervals,
    bookCount: booksRes.count ?? 0,
    noteCount: notesRes.count ?? 0,
    conceptCount: conceptsRes.count ?? 0,
    answeredCount: exportRes.count ?? 0,
    exportRowCount: exportRes.count ?? 0,
  };
}

// ---------------------------------------------------------------------------
// CSV export
// ---------------------------------------------------------------------------

export interface ExportRow {
  book: string;
  concept: string;
  interval_days: number;
  due_at: string;
  answered_at: string | null;
  is_correct: boolean;
}

/** All answered reviews for the user, joined to concept and book titles. */
export async function getExportRows(userId: string): Promise<ExportRow[]> {
  const supabase = await createClient();

  const { data: reviews, error } = await supabase
    .from('reviews')
    .select('*')
    .eq('user_id', userId)
    .not('answered_at', 'is', null)
    .order('answered_at', { ascending: false });
  if (error) throw new Error(`Could not export reviews (${error.message}).`);

  const reviewRows = reviews ?? [];
  if (reviewRows.length === 0) return [];

  const conceptIds = Array.from(new Set(reviewRows.map((review) => review.concept_id)));
  const { data: concepts, error: conceptsError } = await supabase
    .from('concepts')
    .select('id, book_id, title')
    .eq('user_id', userId)
    .in('id', conceptIds);
  if (conceptsError) throw new Error(`Could not export lessons (${conceptsError.message}).`);

  const bookIds = Array.from(new Set((concepts ?? []).map((concept) => concept.book_id)));
  const booksById = new Map<string, string>();
  if (bookIds.length > 0) {
    const { data: books, error: booksError } = await supabase
      .from('books')
      .select('id, title')
      .eq('user_id', userId)
      .in('id', bookIds);
    if (booksError) throw new Error(`Could not export books (${booksError.message}).`);
    for (const book of books ?? []) booksById.set(book.id, book.title);
  }

  const conceptsById = new Map((concepts ?? []).map((concept) => [concept.id, concept]));

  return reviewRows.map((review) => {
    const concept = conceptsById.get(review.concept_id);
    return {
      book: concept ? (booksById.get(concept.book_id) ?? '') : '',
      concept: concept?.title ?? '',
      interval_days: review.interval_days,
      due_at: review.due_at,
      answered_at: review.answered_at,
      is_correct: review.is_correct === true,
    };
  });
}
