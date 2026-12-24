'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Library,
  Loader2,
  MinusCircle,
  Plus,
  Sparkles,
  StickyNote,
  X,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/empty-state';
import { RetentionRing } from '@/components/retention-ring';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { apiFetch } from '@/lib/api-client';
import type { QuizItem, TodayData } from '@/lib/data';
import { cn, formatDateTime, pluralize } from '@/lib/utils';
import {
  answerReviewResponseSchema,
  type AnswerReviewResponse,
} from '@/lib/validation';

interface TodayClientProps {
  data: TodayData;
}

interface SessionResult {
  item: QuizItem;
  selectedIndex: number | null;
  correctIndex: number | null;
  isCorrect: boolean | null;
  explanation: string | null;
  skipped: boolean;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

interface StatChipProps {
  label: string;
  value: number;
  tone?: 'default' | 'accent' | 'success';
}

function StatChip({ label, value, tone = 'default' }: StatChipProps) {
  return (
    <div className="rounded-xl border border-border bg-surface px-3 py-2.5 sm:px-4 sm:py-3">
      <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
        {label}
      </p>
      <p
        className={cn(
          'mt-0.5 text-2xl font-semibold tabular-nums leading-tight',
          tone === 'accent' ? 'text-accent' : tone === 'success' ? 'text-success' : 'text-foreground',
        )}
      >
        {value}
      </p>
    </div>
  );
}

function GettingStarted() {
  const steps: Array<{ icon: LucideIcon; title: string; text: string }> = [
    { icon: Library, title: 'Add a book', text: 'Search Open Library or type it in yourself.' },
    { icon: StickyNote, title: 'Save a note', text: 'One clear idea from the book, in your own words.' },
    {
      icon: Sparkles,
      title: 'Generate a lesson',
      text: 'Five short slides and a quiz. Day 1, 7 and 30 reviews start automatically.',
    },
  ];
  return (
    <ol className="grid gap-3 sm:grid-cols-3">
      {steps.map((step, index) => {
        const Icon = step.icon;
        return (
          <li
            key={step.title}
            className="rounded-xl border border-border bg-surface p-4"
          >
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-surface-elevated text-accent">
                <Icon className="h-4 w-4" aria-hidden="true" />
              </span>
              <p className="text-sm font-semibold text-foreground">
                <span className="mr-1.5 text-muted-foreground">{index + 1}.</span>
                {step.title}
              </p>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{step.text}</p>
          </li>
        );
      })}
    </ol>
  );
}

export function TodayClient({ data }: TodayClientProps) {
  const router = useRouter();
  const { timeZone } = data;

  // Snapshot of the queue and counters at page load. Answers are submitted one at a
  // time, and router.refresh() re-renders this component with new server props, so
  // the counters are captured once to avoid adding the session's answers twice.
  const [queue] = React.useState<QuizItem[]>(data.items);
  const [baseline] = React.useState(() => ({
    doneToday: data.doneToday,
    correctToday: data.correctToday,
  }));
  const [phase, setPhase] = React.useState<'quiz' | 'summary'>(
    data.items.length > 0 ? 'quiz' : 'summary',
  );
  const [index, setIndex] = React.useState(0);
  const [selected, setSelected] = React.useState<number | null>(null);
  const [verdict, setVerdict] = React.useState<AnswerReviewResponse | null>(null);
  const [skippedMessage, setSkippedMessage] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<{ code: string; message: string } | null>(null);
  const [choiceError, setChoiceError] = React.useState(false);
  const [results, setResults] = React.useState<SessionResult[]>([]);

  const submitLock = React.useRef(false);
  const nextLock = React.useRef(false);

  const current = queue[index];
  const resolved = verdict !== null || skippedMessage !== null;
  const isLast = index >= queue.length - 1;

  // Live counters: start from server totals and add this session's answers.
  const sessionAnswered = results.filter((result) => !result.skipped).length;
  const sessionCorrect = results.filter((result) => result.isCorrect === true).length;
  const liveDue = Math.max(0, queue.length - results.length);
  const liveDoneToday = baseline.doneToday + sessionAnswered;
  const liveCorrectToday = baseline.correctToday + sessionCorrect;

  const announcement = verdict
    ? verdict.isCorrect
      ? 'Correct.'
      : `Incorrect. The correct answer is ${OPTION_LETTERS[verdict.correctIndex]}.`
    : skippedMessage
      ? skippedMessage
      : '';

  async function handleSubmit() {
    if (!current || submitLock.current || submitting || resolved) return;
    if (selected === null) {
      setChoiceError(true);
      return;
    }

    submitLock.current = true;
    setSubmitting(true);
    setError(null);
    const chosen = selected;

    try {
      const response = await apiFetch<unknown>('/api/reviews/answer', {
        method: 'POST',
        body: { reviewId: current.reviewId, selectedIndex: chosen },
      });

      if (response.ok) {
        const parsed = answerReviewResponseSchema.safeParse(response.data);
        if (!parsed.success) {
          setError({
            code: 'invalid_response',
            message: 'The server sent an unexpected response. Please try again.',
          });
          toast.error('Could not check your answer', {
            description: 'The server sent an unexpected response. Please try again.',
          });
          return;
        }
        setVerdict(parsed.data);
        setResults((prev) => [
          ...prev,
          {
            item: current,
            selectedIndex: chosen,
            correctIndex: parsed.data.correctIndex,
            isCorrect: parsed.data.isCorrect,
            explanation: parsed.data.explanation,
            skipped: false,
          },
        ]);
        return;
      }

      if (response.error.code === 'already_answered') {
        setSkippedMessage('This question was already answered, so it has been skipped.');
        setResults((prev) => [
          ...prev,
          {
            item: current,
            selectedIndex: null,
            correctIndex: null,
            isCorrect: null,
            explanation: null,
            skipped: true,
          },
        ]);
        toast('Already answered', {
          description: 'This review was answered in another tab, so it was skipped.',
        });
        router.refresh();
        return;
      }

      if (response.error.code === 'not_found') {
        setSkippedMessage('This review is no longer available, so it has been skipped.');
        setResults((prev) => [
          ...prev,
          {
            item: current,
            selectedIndex: null,
            correctIndex: null,
            isCorrect: null,
            explanation: null,
            skipped: true,
          },
        ]);
        toast('Review unavailable', {
          description: 'It may have been removed with its lesson.',
        });
        router.refresh();
        return;
      }

      // Network or server error: keep the selection so the user can retry.
      setError({ code: response.error.code, message: response.error.message });
      toast.error('Could not submit your answer', { description: response.error.message });
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  }

  function handleNext() {
    if (nextLock.current) return;
    nextLock.current = true;
    // Release on the next tick so a rapid double click cannot skip a question.
    window.setTimeout(() => {
      nextLock.current = false;
    }, 0);

    if (isLast) {
      setPhase('summary');
      router.refresh();
      return;
    }
    setIndex((value) => value + 1);
    setSelected(null);
    setVerdict(null);
    setSkippedMessage(null);
    setError(null);
  }

  // ---- header ---------------------------------------------------------------

  const header = (
    <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p className="text-xs font-medium uppercase tracking-wider text-accent">{data.dateLabel}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">Today</h1>
        <p className="mt-1.5 max-w-xl text-[15px] leading-relaxed text-muted-foreground">
          Review what you learned right before you forget it.
        </p>
      </div>
      <div className="grid grid-cols-3 gap-2 sm:flex sm:items-stretch">
        <StatChip label="Due now" value={liveDue} tone={liveDue > 0 ? 'accent' : 'default'} />
        <StatChip label="Done today" value={liveDoneToday} />
        <StatChip label="Correct" value={liveCorrectToday} tone="success" />
      </div>
    </header>
  );

  // ---- caught up / onboarding (no reviews were due at load) ----------------

  if (queue.length === 0) {
    const nextReviewLabel = data.nextReviewAt
      ? formatDateTime(data.nextReviewAt, timeZone)
      : null;

    return (
      <div className="space-y-6">
        {header}
        {data.totalLessons === 0 ? (
          <>
            <EmptyState
              icon={Sparkles}
              title="Your first review starts with a note"
              description="ReadLoop turns a short note from your book into a five-slide lesson and a quiz. Then it asks you one question on Day 1, Day 7 and Day 30 so the idea sticks."
              action={
                <Button asChild>
                  <Link href="/books/new">
                    <Plus aria-hidden="true" />
                    Add your first book
                  </Link>
                </Button>
              }
            />
            <GettingStarted />
          </>
        ) : (
          <>
            <EmptyState
              icon={CheckCircle2}
              title="You're all caught up"
              description={
                liveDoneToday > 0
                  ? `No reviews are due right now. You answered ${liveDoneToday} ${pluralize(liveDoneToday, 'review')} today (${liveCorrectToday} correct). Come back when the next one unlocks - consistency beats cramming.`
                  : 'No reviews are due right now. Come back when the next one unlocks - consistency beats cramming.'
              }
              action={
                <Button asChild variant="secondary">
                  <Link href="/shelf">
                    <Library aria-hidden="true" />
                    Go to shelf
                  </Link>
                </Button>
              }
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <Card className="flex items-center gap-3 p-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-surface-elevated text-accent">
                  <CalendarClock className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    Next review
                  </p>
                  <p className="text-sm font-medium text-foreground">
                    {nextReviewLabel ?? 'Nothing scheduled yet'}
                  </p>
                </div>
              </Card>
              <Card className="flex items-center gap-3 p-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-surface-elevated text-success">
                  <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    Done today
                  </p>
                  <p className="text-sm font-medium text-foreground">
                    {liveDoneToday} {pluralize(liveDoneToday, 'review')} · {liveCorrectToday} correct
                  </p>
                </div>
              </Card>
            </div>
            <p className="text-center text-sm text-muted-foreground">
              Want more to review?{' '}
              <Link
                href="/shelf"
                className="rounded-sm font-medium text-accent underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                Add a note to a book
              </Link>{' '}
              and generate a new lesson.
            </p>
          </>
        )}
      </div>
    );
  }

  // ---- end-of-session summary ----------------------------------------------

  if (phase === 'summary' || !current) {
    const answeredResults = results.filter((result) => !result.skipped);
    const correctCount = answeredResults.filter((result) => result.isCorrect === true).length;
    const skippedCount = results.filter((result) => result.skipped).length;
    const accuracy =
      answeredResults.length > 0
        ? Math.round((correctCount / answeredResults.length) * 100)
        : null;
    const nextReviewLabel = data.nextReviewAt
      ? formatDateTime(data.nextReviewAt, timeZone)
      : null;

    return (
      <div className="space-y-6">
        {header}
        <Card className="p-5 sm:p-8">
          <div className="flex flex-col items-center gap-5 text-center sm:flex-row sm:text-left">
            <RetentionRing percent={accuracy} size="lg" label="Session accuracy" />
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-wider text-accent">
                Session complete
              </p>
              <h2 className="mt-1 text-2xl font-semibold tracking-tight">
                {answeredResults.length > 0
                  ? `You got ${correctCount} of ${answeredResults.length} correct`
                  : 'Session complete'}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                {skippedCount > 0
                  ? `${skippedCount} ${pluralize(skippedCount, 'question')} had already been answered or was no longer available. `
                  : ''}
                Day 7 and Day 30 reviews unlock automatically, so keep coming back.
                {nextReviewLabel ? ` Next review: ${nextReviewLabel}.` : ''}
              </p>
            </div>
          </div>

          <ul className="mt-6 divide-y divide-border border-t border-border">
            {results.map((result, resultIndex) => {
              const resultCorrect = result.isCorrect === true;
              const ResultIcon = result.skipped
                ? MinusCircle
                : resultCorrect
                  ? CheckCircle2
                  : XCircle;
              return (
                <li key={`${result.item.reviewId}-${resultIndex}`} className="flex items-start gap-3 py-3.5">
                  <ResultIcon
                    className={cn(
                      'mt-0.5 h-5 w-5 shrink-0',
                      result.skipped
                        ? 'text-muted-foreground'
                        : resultCorrect
                          ? 'text-success'
                          : 'text-danger',
                    )}
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-medium text-foreground">
                      {result.item.conceptTitle}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {result.item.bookTitle} · Day {result.item.intervalDays} review
                    </p>
                    {result.isCorrect === false &&
                    result.selectedIndex !== null &&
                    result.correctIndex !== null ? (
                      <p className="mt-1.5 break-words text-sm leading-relaxed text-muted-foreground">
                        You chose{' '}
                        <span className="font-medium text-foreground">
                          {OPTION_LETTERS[result.selectedIndex]}.{' '}
                          {result.item.options[result.selectedIndex]}
                        </span>
                        <br />
                        Correct answer:{' '}
                        <span className="text-[#DDDDE2]">
                          {OPTION_LETTERS[result.correctIndex]}.{' '}
                          {result.item.options[result.correctIndex]}
                        </span>
                      </p>
                    ) : null}
                    {result.explanation ? (
                      <p className="mt-1.5 break-words text-sm leading-relaxed text-muted-foreground">
                        {result.explanation}
                      </p>
                    ) : null}
                  </div>
                  <Badge
                    variant={
                      result.skipped ? 'secondary' : resultCorrect ? 'success' : 'danger'
                    }
                    className="shrink-0"
                  >
                    {result.skipped ? 'Skipped' : resultCorrect ? 'Correct' : 'Incorrect'}
                  </Badge>
                </li>
              );
            })}
          </ul>

          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button asChild variant="secondary">
              <Link href="/account">View my progress</Link>
            </Button>
            <Button asChild>
              <Link href="/shelf">
                <Library aria-hidden="true" />
                Go to shelf
              </Link>
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  // ---- active quiz ----------------------------------------------------------

  const progressPercent = queue.length > 0 ? (results.length / queue.length) * 100 : 0;
  const correctIndex = verdict?.correctIndex ?? null;
  const questionNumber = index + 1;

  return (
    <div className="space-y-6">
      {header}

      <div aria-live="polite" className="sr-only">
        {announcement}
      </div>

      <Card className="p-5 sm:p-7">
        {/* Session progress */}
        <div
          className="h-1 w-full overflow-hidden rounded-full bg-white/[0.06]"
          aria-hidden="true"
        >
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-500 ease-out"
            style={{ width: `${Math.min(100, Math.max(0, progressPercent))}%` }}
          />
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <Badge variant="accent">
            <Clock className="h-3 w-3" aria-hidden="true" />
            Day {current.intervalDays} review
          </Badge>
          <span className="text-xs font-medium tabular-nums text-muted-foreground">
            Question {questionNumber} of {queue.length}
          </span>
        </div>

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={current.reviewId}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
          >
            <p className="mt-4 break-words text-xs font-medium uppercase tracking-wider text-muted-foreground">
              {current.conceptTitle} · {current.bookTitle}
            </p>
            <h2
              id="quiz-question"
              className="mt-2 break-words text-xl font-semibold leading-snug tracking-tight text-foreground sm:text-2xl"
            >
              {current.question}
            </h2>

            {choiceError ? (
              <p
                id="quiz-choice-error"
                role="alert"
                className="mt-4 flex items-center gap-2 text-sm font-medium text-danger"
              >
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                Choose an answer before submitting.
              </p>
            ) : null}

            <div
              role="radiogroup"
              aria-labelledby="quiz-question"
              aria-describedby={choiceError ? 'quiz-choice-error' : undefined}
              aria-invalid={choiceError || undefined}
              className="mt-5 space-y-2.5"
            >
              {current.options.map((option, optionIndex) => {
                const isSelected = selected === optionIndex;
                const isCorrectOption = verdict !== null && correctIndex === optionIndex;
                const isWrongSelected =
                  verdict !== null && isSelected && correctIndex !== optionIndex;
                const letter = OPTION_LETTERS[optionIndex];

                return (
                  <label
                    key={optionIndex}
                    className={cn(
                      'flex items-start gap-3 rounded-xl border px-3.5 py-3.5 transition-colors sm:px-4',
                      resolved ? 'cursor-default' : 'cursor-pointer',
                      isCorrectOption
                        ? 'border-success/60 bg-success/10'
                        : isWrongSelected
                          ? 'border-danger/60 bg-danger/10'
                          : isSelected
                            ? 'border-primary bg-accent/10 ring-1 ring-primary/40'
                            : resolved
                              ? 'border-border bg-surface/60 opacity-70'
                              : 'border-border bg-surface-elevated/30 hover:border-white/20 hover:bg-white/[0.04]',
                      'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-background',
                    )}
                  >
                    <input
                      type="radio"
                      name="quiz-option"
                      value={optionIndex}
                      checked={isSelected}
                      onChange={() => {
                        setSelected(optionIndex);
                        setChoiceError(false);
                      }}
                      disabled={submitting || resolved}
                      className="peer sr-only"
                    />
                    <span
                      aria-hidden="true"
                      className={cn(
                        'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-xs font-semibold',
                        isCorrectOption
                          ? 'bg-success/20 text-success'
                          : isWrongSelected
                            ? 'bg-danger/20 text-danger'
                            : isSelected
                              ? 'bg-primary text-primary-foreground'
                              : 'bg-white/[0.06] text-muted-foreground',
                      )}
                    >
                      {letter}
                    </span>
                    <span
                      className={cn(
                        'min-w-0 flex-1 break-words text-[15px] leading-relaxed sm:text-base',
                        isCorrectOption || isWrongSelected || isSelected
                          ? 'text-foreground'
                          : resolved
                            ? 'text-muted-foreground'
                            : 'text-[#DDDDE2]',
                      )}
                    >
                      {option}
                    </span>
                    {isCorrectOption ? (
                      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-success">
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        Correct
                      </span>
                    ) : isWrongSelected ? (
                      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-danger">
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                        Your answer
                      </span>
                    ) : null}
                  </label>
                );
              })}
            </div>

            <div className="mt-5">
              {verdict ? (
                <div
                  role="status"
                  className={cn(
                    'rounded-xl border p-4 sm:p-5',
                    verdict.isCorrect
                      ? 'border-success/30 bg-success/[0.07]'
                      : 'border-danger/30 bg-danger/[0.07]',
                  )}
                >
                  <div className="flex items-center gap-2.5">
                    {verdict.isCorrect ? (
                      <CheckCircle2 className="h-5 w-5 shrink-0 text-success" aria-hidden="true" />
                    ) : (
                      <XCircle className="h-5 w-5 shrink-0 text-danger" aria-hidden="true" />
                    )}
                    <p className="text-base font-semibold tracking-tight text-foreground">
                      {verdict.isCorrect ? 'Correct!' : 'Not quite.'}
                    </p>
                  </div>
                  {!verdict.isCorrect ? (
                    <p className="mt-2 break-words text-sm leading-relaxed text-muted-foreground">
                      The correct answer is{' '}
                      <span className="font-medium text-foreground">
                        {OPTION_LETTERS[verdict.correctIndex]}.{' '}
                        {current.options[verdict.correctIndex]}
                      </span>
                    </p>
                  ) : null}
                  <p className="mt-2.5 break-words text-sm leading-relaxed text-[#DDDDE2]">
                    {verdict.explanation}
                  </p>
                  <div className="mt-4 flex justify-end">
                    <Button onClick={handleNext} size="lg">
                      {isLast ? 'See summary' : 'Next question'}
                      <ArrowRight aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              ) : skippedMessage ? (
                <div
                  role="status"
                  className="rounded-xl border border-warning/30 bg-warning/[0.07] p-4 sm:p-5"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm leading-relaxed text-foreground">{skippedMessage}</p>
                      <div className="mt-3 flex justify-end">
                        <Button onClick={handleNext} size="lg">
                          {isLast ? 'See summary' : 'Next question'}
                          <ArrowRight aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  {error ? (
                    <div
                      role="alert"
                      className="mb-4 flex items-start gap-2.5 rounded-lg border border-danger/30 bg-danger/10 px-3.5 py-3 text-sm leading-relaxed text-danger"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>
                        {error.message}
                        {error.code === 'unauthorized' ? (
                          <>
                            {' '}
                            <Link
                              href="/login"
                              className="rounded-sm font-medium underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              Sign in again
                            </Link>
                          </>
                        ) : null}
                      </span>
                    </div>
                  ) : null}

                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Answers are checked on the server. Each review can only be answered once.
                    </p>
                    <Button
                      size="lg"
                      onClick={() => void handleSubmit()}
                      disabled={submitting || selected === null}
                      aria-busy={submitting || undefined}
                      className="sm:min-w-[168px]"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="animate-spin" aria-hidden="true" />
                          Checking...
                        </>
                      ) : (
                        <>{error ? 'Try again' : 'Submit answer'}</>
                      )}
                    </Button>
                  </div>
                </>
              )}
            </div>
          </motion.div>
        </AnimatePresence>
      </Card>
    </div>
  );
}
