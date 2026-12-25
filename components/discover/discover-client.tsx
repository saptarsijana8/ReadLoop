'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  BookOpen,
  Clock,
  Compass,
  Library,
  Loader2,
  Mic,
  Plus,
  Sparkles,
  Square,
  ThumbsDown,
} from 'lucide-react';
import { toast } from 'sonner';
import { BookCover } from '@/components/book-cover';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ListenButton } from '@/components/speech/listen-button';
import { apiFetch } from '@/lib/api-client';
import { convertBlobToWav, pickRecorderMimeType } from '@/lib/audio-client';
import { LESSON_LANGUAGES, type LessonLanguage } from '@/lib/languages';
import { cn } from '@/lib/utils';
import {
  MINUTES_PER_DAY,
  RECOMMENDATION_INTERESTS,
  RECOMMENDATION_INTEREST_LABELS,
  RECOMMENDATION_MOODS,
  RECOMMENDATION_MOOD_LABELS,
  recommendationResponseSchema,
  shelfPickResponseSchema,
  type Recommendation,
  type RecommendationInterest,
  type RecommendationMood,
} from '@/lib/validation';

interface ShelfPick {
  id: string;
  title: string;
  author: string;
  reason: string;
  why: string;
}

function chipClass(active: boolean, disabled?: boolean): string {
  return cn(
    'rounded-full border px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
    active
      ? 'border-accent/50 bg-accent/15 text-accent'
      : 'border-border bg-surface-elevated text-foreground hover:bg-white/[0.07]',
    disabled && 'cursor-not-allowed opacity-40',
  );
}

function recommendationKey(book: Pick<Recommendation, 'title' | 'author'>): string {
  return `${book.title.toLowerCase()}::${book.author.toLowerCase()}`;
}

export function DiscoverClient() {
  const [mood, setMood] = React.useState<RecommendationMood | null>(null);
  const [interests, setInterests] = React.useState<RecommendationInterest[]>([]);
  const [minutesPerDay, setMinutesPerDay] = React.useState<(typeof MINUTES_PER_DAY)[number]>(15);
  const [language, setLanguage] = React.useState<LessonLanguage>('en');
  const [freeText, setFreeText] = React.useState('');

  const [books, setBooks] = React.useState<Recommendation[]>([]);
  const [shelfPick, setShelfPick] = React.useState<ShelfPick | null>(null);
  const [excluded, setExcluded] = React.useState<Array<{ title: string; author: string }>>([]);
  const [addedKeys, setAddedKeys] = React.useState<Set<string>>(new Set());
  const [addingKey, setAddingKey] = React.useState<string | null>(null);

  const [loading, setLoading] = React.useState<'recommend' | 'shelf' | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [emptyMessage, setEmptyMessage] = React.useState<string | null>(null);

  const [micState, setMicState] = React.useState<'idle' | 'recording' | 'transcribing'>('idle');
  const [micError, setMicError] = React.useState<string | null>(null);
  const [recordSeconds, setRecordSeconds] = React.useState(0);
  const recorderRef = React.useRef<MediaRecorder | null>(null);
  const streamRef = React.useRef<MediaStream | null>(null);
  const chunksRef = React.useRef<Blob[]>([]);
  const autoStopRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const tickRef = React.useRef<ReturnType<typeof setInterval> | null>(null);

  const resultsRef = React.useRef<HTMLDivElement>(null);

  const canFind = mood !== null && interests.length > 0 && loading === null;

  function clearMicTimers() {
    if (autoStopRef.current) clearTimeout(autoStopRef.current);
    if (tickRef.current) clearInterval(tickRef.current);
    autoStopRef.current = null;
    tickRef.current = null;
  }

  function releaseMicStream() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    recorderRef.current = null;
  }

  React.useEffect(() => () => {
    clearMicTimers();
    if (recorderRef.current?.state === 'recording') {
      recorderRef.current.onstop = null;
      recorderRef.current.stop();
    }
    releaseMicStream();
  }, []);

  async function uploadAudio(blob: Blob, filename: string, attempt = 0): Promise<string> {
    const form = new FormData();
    form.append('file', blob, filename);
    let response: Response;
    try {
      response = await fetch('/api/speech/transcribe', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        body: form,
      });
    } catch {
      throw new Error('Network error. Check your connection and try again.');
    }
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as
        | { error?: { message?: string } }
        | null;
      const message = payload?.error?.message ?? 'Could not transcribe that recording.';
      // Sarvam accepts WebM/MP4, but if a browser's container is rejected,
      // convert to WAV with Web Audio and retry once.
      if (response.status === 400 && attempt === 0) {
        try {
          const wav = await convertBlobToWav(blob);
          return await uploadAudio(wav, 'recording.wav', 1);
        } catch {
          // Fall through to the original error.
        }
      }
      throw new Error(message);
    }
    const payload = (await response.json().catch(() => null)) as { transcript?: string } | null;
    if (!payload?.transcript) throw new Error('No transcript came back. Please try again.');
    return payload.transcript;
  }

  async function finishRecording() {
    clearMicTimers();
    const mimeType = recorderRef.current?.mimeType?.split(';')[0] ?? 'audio/webm';
    releaseMicStream();
    const chunks = chunksRef.current;
    chunksRef.current = [];
    if (chunks.length === 0) {
      setMicState('idle');
      setMicError('No audio was captured. Please try again.');
      return;
    }
    const blob = new Blob(chunks, { type: mimeType });
    if (blob.size > 2 * 1024 * 1024) {
      setMicState('idle');
      setMicError('That recording is too large (max 2 MB). Try a shorter one.');
      return;
    }
    setMicState('transcribing');
    setMicError(null);
    try {
      const transcript = await uploadAudio(blob, `recording.${mimeType.includes('mp4') ? 'm4a' : 'webm'}`);
      setFreeText((prev) => `${prev}${prev.trim() ? ' ' : ''}${transcript}`.slice(0, 300));
      toast.success('Transcript added to your preferences.');
    } catch (error) {
      setMicError(error instanceof Error ? error.message : 'Could not transcribe that recording.');
    } finally {
      setMicState('idle');
    }
  }

  async function startRecording() {
    setMicError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMicError('Your browser does not support microphone recording. You can still type.');
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      setMicError('Your browser does not support microphone recording. You can still type.');
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setMicError('Microphone permission denied. You can still type your preferences.');
      return;
    }

    streamRef.current = stream;
    chunksRef.current = [];
    const mimeType = pickRecorderMimeType();
    let recorder: MediaRecorder;
    try {
      recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    } catch {
      stream.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setMicError('Could not start recording on this browser. You can still type.');
      return;
    }

    recorderRef.current = recorder;
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunksRef.current.push(event.data);
    };
    recorder.onstop = () => void finishRecording();
    recorder.onerror = () => {
      clearMicTimers();
      releaseMicStream();
      setMicState('idle');
      setMicError('Recording failed. You can still type your preferences.');
    };
    recorder.start();
    setRecordSeconds(0);
    setMicState('recording');
    tickRef.current = setInterval(() => setRecordSeconds((value) => value + 1), 1000);
    // Auto-stop at 29 s so the clip stays within Sarvam's 30 s limit.
    autoStopRef.current = setTimeout(() => {
      if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
    }, 29_000);
  }

  function stopRecording() {
    clearMicTimers();
    if (recorderRef.current?.state === 'recording') {
      recorderRef.current.stop();
    }
  }

  function toggleInterest(value: RecommendationInterest) {
    setInterests((prev) => {
      if (prev.includes(value)) return prev.filter((item) => item !== value);
      if (prev.length >= 3) return prev;
      return [...prev, value];
    });
  }

  async function handleFind() {
    if (!canFind || !mood) return;
    setError(null);
    setEmptyMessage(null);
    setShelfPick(null);
    setLoading('recommend');
    try {
      const response = await apiFetch<unknown>('/api/recommendations', {
        method: 'POST',
        body: {
          mood,
          interests,
          minutesPerDay,
          language,
          freeText,
          excluded,
        },
      });
      if (!response.ok) {
        setError(response.error.message);
        return;
      }
      const parsed = recommendationResponseSchema.safeParse(response.data);
      if (!parsed.success) {
        setError('We could not read the recommendations. Please try again.');
        return;
      }
      setBooks(parsed.data.books);
      setEmptyMessage(parsed.data.message ?? (parsed.data.books.length === 0 ? 'No books found.' : null));
      if (parsed.data.books.length > 0) {
        // Move focus to the results heading for screen reader users.
        requestAnimationFrame(() => resultsRef.current?.focus());
      }
    } catch {
      setError('Network error. Check your connection and try again.');
    } finally {
      setLoading(null);
    }
  }

  async function handleShelfPick() {
    if (!mood || loading !== null) return;
    setError(null);
    setEmptyMessage(null);
    setBooks([]);
    setLoading('shelf');
    try {
      const response = await apiFetch<unknown>('/api/recommendations/shelf', {
        method: 'POST',
        body: { mood, language },
      });
      if (!response.ok) {
        setError(response.error.message);
        return;
      }
      const parsed = shelfPickResponseSchema.safeParse(response.data);
      if (!parsed.success) {
        setError('We could not read the shelf pick. Please try again.');
        return;
      }
      setShelfPick(parsed.data.book);
      setEmptyMessage(parsed.data.message ?? null);
      requestAnimationFrame(() => resultsRef.current?.focus());
    } catch {
      setError('Network error. Check your connection and try again.');
    } finally {
      setLoading(null);
    }
  }

  async function handleAdd(book: Recommendation) {
    const key = recommendationKey(book);
    if (addingKey || addedKeys.has(key)) return;
    setAddingKey(key);
    try {
      const response = await apiFetch<{ book: { id: string; title: string } }>('/api/books', {
        method: 'POST',
        body: {
          title: book.title,
          author: book.author,
          status: 'want_to_read',
          reason: book.why.slice(0, 200) || `Recommended for a ${mood} mood`,
          ...(book.coverUrl ? { coverUrl: book.coverUrl } : {}),
          ...(book.externalId ? { externalId: book.externalId } : {}),
        },
      });
      if (!response.ok && response.error.code !== 'duplicate_book') {
        toast.error(response.error.message);
        return;
      }
      setAddedKeys((prev) => new Set(prev).add(key));
      toast.success(`"${book.title}" is on your shelf.`, {
        description: 'Open it to add a note and generate a lesson.',
      });
    } catch {
      toast.error('Network error. Check your connection and try again.');
    } finally {
      setAddingKey(null);
    }
  }

  function handleNotForMe(book: Recommendation) {
    setBooks((prev) => prev.filter((item) => recommendationKey(item) !== recommendationKey(book)));
    setExcluded((prev) => {
      if (prev.length >= 10) return prev;
      if (prev.some((item) => recommendationKey(item) === recommendationKey(book))) return prev;
      return [...prev, { title: book.title, author: book.author }];
    });
  }

  return (
    <div className="space-y-8">
      <header>
        <p className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-accent">
          <Compass className="h-3.5 w-3.5" aria-hidden="true" />
          Discover
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
          What should I read next?
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
          Three quick taps tell us your mood, interests and reading time. We suggest real published
          books and explain why they fit.
        </p>
      </header>

      <Card className="space-y-6 p-5 sm:p-6">
        <fieldset className="space-y-2.5">
          <legend className="text-sm font-semibold">1. How do you feel?</legend>
          <div className="flex flex-wrap gap-2">
            {RECOMMENDATION_MOODS.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={mood === value}
                onClick={() => setMood(value)}
                className={chipClass(mood === value)}
              >
                {RECOMMENDATION_MOOD_LABELS[value]}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="space-y-2.5">
          <legend className="text-sm font-semibold">2. What interests you?</legend>
          <p className="text-xs text-muted-foreground">
            Choose 1 to 3{interests.length > 0 ? ` (${interests.length}/3 selected)` : '.'}
          </p>
          <div className="flex flex-wrap gap-2">
            {RECOMMENDATION_INTERESTS.map((value) => {
              const active = interests.includes(value);
              const disabled = !active && interests.length >= 3;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={active}
                  disabled={disabled}
                  onClick={() => toggleInterest(value)}
                  className={chipClass(active, disabled)}
                >
                  {RECOMMENDATION_INTEREST_LABELS[value]}
                </button>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="space-y-2.5">
          <legend className="text-sm font-semibold">3. Time per day</legend>
          <div className="flex flex-wrap gap-2">
            {MINUTES_PER_DAY.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={minutesPerDay === value}
                onClick={() => setMinutesPerDay(value)}
                className={chipClass(minutesPerDay === value)}
              >
                <Clock className="mr-1.5 inline h-3.5 w-3.5" aria-hidden="true" />
                {value} min
              </button>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="discover-language" className="text-sm font-semibold">
              Language
            </label>
            <select
              id="discover-language"
              value={language}
              onChange={(event) => setLanguage(event.target.value as LessonLanguage)}
              className="h-10 w-full rounded-lg border border-border bg-surface-elevated px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {LESSON_LANGUAGES.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="discover-preferences" className="text-sm font-semibold">
              Reading preferences <span className="font-normal text-muted-foreground">(optional)</span>
            </label>
            <span className="text-xs text-muted-foreground">{freeText.length}/300</span>
          </div>
          <div className="flex items-start gap-2">
            <textarea
              id="discover-preferences"
              value={freeText}
              onChange={(event) => setFreeText(event.target.value.slice(0, 300))}
              maxLength={300}
              rows={2}
              placeholder="Type or speak what you like to read..."
              className="min-w-0 flex-1 resize-none rounded-lg border border-border bg-surface-elevated px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <Button
              type="button"
              variant={micState === 'recording' ? 'destructive' : 'secondary'}
              size="icon"
              className="h-10 w-10 shrink-0"
              aria-label={
                micState === 'recording'
                  ? 'Stop recording'
                  : micState === 'transcribing'
                    ? 'Transcribing recording'
                    : 'Speak your mood'
              }
              aria-pressed={micState === 'recording'}
              disabled={micState === 'transcribing'}
              onClick={() => (micState === 'recording' ? stopRecording() : void startRecording())}
            >
              {micState === 'transcribing' ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : micState === 'recording' ? (
                <Square aria-hidden="true" />
              ) : (
                <Mic aria-hidden="true" />
              )}
            </Button>
          </div>
          <div aria-live="polite" className="min-h-[18px] text-xs">
            {micState === 'recording' ? (
              <span className="text-accent">Recording... {recordSeconds}s / 29s · tap to stop</span>
            ) : micState === 'transcribing' ? (
              <span className="text-muted-foreground">Transcribing your recording...</span>
            ) : micError ? (
              <span role="alert" className="text-danger">
                {micError}
              </span>
            ) : (
              <span className="text-muted-foreground">
                Up to 29 seconds. Your recording is transcribed and never stored.
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row">
          <Button
            type="button"
            size="lg"
            className="w-full sm:flex-1"
            onClick={() => void handleFind()}
            disabled={!canFind}
            aria-busy={loading === 'recommend'}
          >
            {loading === 'recommend' ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles aria-hidden="true" />
            )}
            {loading === 'recommend' ? 'Finding books...' : 'Find my next book'}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="lg"
            className="w-full sm:w-auto"
            onClick={() => void handleShelfPick()}
            disabled={mood === null || loading !== null}
            aria-busy={loading === 'shelf'}
          >
            {loading === 'shelf' ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <Library aria-hidden="true" />
            )}
            Pick from my shelf
          </Button>
        </div>
        {!mood || interests.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Pick a mood and at least one interest to find books.
          </p>
        ) : null}
      </Card>

      <div ref={resultsRef} tabIndex={-1} className="space-y-4 focus:outline-none">
        {loading !== null ? (
          <div role="status" aria-live="polite" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            {loading === 'recommend'
              ? 'Checking real book records and matching them to your mood...'
              : 'Looking through your Want to read shelf...'}
          </div>
        ) : null}

        {error ? (
          <div role="alert" className="rounded-xl border border-danger/30 bg-danger/10 p-4 text-sm text-danger">
            {error}
          </div>
        ) : null}

        {!loading && emptyMessage ? (
          <Card className="p-5 text-sm leading-relaxed text-muted-foreground">
            {emptyMessage}
          </Card>
        ) : null}

        {books.length > 0 ? (
          <section aria-labelledby="discover-results-heading" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="discover-results-heading" className="text-lg font-semibold tracking-tight">
                Suggested for you
              </h2>
              <span className="rounded-full border border-border bg-surface-elevated px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                AI-generated descriptions · verified against book records
              </span>
            </div>
            <ul className="space-y-3">
              {books.map((book) => {
                const key = recommendationKey(book);
                const added = addedKeys.has(key);
                return (
                  <li key={key}>
                    <Card className="flex gap-3.5 p-3.5 sm:gap-4 sm:p-4">
                      <BookCover
                        title={book.title}
                        coverUrl={book.coverUrl}
                        className="h-28 w-20 shrink-0 sm:h-40 sm:w-28"
                        sizes="(max-width: 640px) 80px, 112px"
                      />
                      <div className="flex min-w-0 flex-1 flex-col gap-2">
                        <div className="min-w-0">
                          <h3 className="text-base font-semibold leading-snug tracking-tight">
                            {book.title}
                          </h3>
                          <p className="text-sm text-muted-foreground">
                            {book.author}
                            {book.year ? ` · ${book.year}` : ''}
                          </p>
                        </div>
                        <div className="space-y-1.5 text-sm leading-relaxed">
                          <p>
                            <span className="mr-1.5 rounded bg-accent/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent">
                              AI-generated
                            </span>
                            <span className="font-medium">Why:</span> {book.why}
                          </p>
                          <p className="text-muted-foreground">
                            <span className="font-medium text-foreground">The taste:</span>{' '}
                            {book.taste}
                          </p>
                        </div>
                        <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                          <Button
                            type="button"
                            size="sm"
                            disabled={added || addingKey === key}
                            onClick={() => void handleAdd(book)}
                          >
                            {addingKey === key ? (
                              <Loader2 className="animate-spin" aria-hidden="true" />
                            ) : added ? (
                              <BookOpen aria-hidden="true" />
                            ) : (
                              <Plus aria-hidden="true" />
                            )}
                            {added ? 'On your shelf' : 'Add to shelf'}
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => handleNotForMe(book)}
                          >
                            <ThumbsDown aria-hidden="true" />
                            Not for me
                          </Button>
                          <ListenButton
                            text={`${book.title} by ${book.author}. ${book.why} ${book.taste}`}
                            label={`the description of ${book.title}`}
                            language={language}
                          />
                        </div>
                      </div>
                    </Card>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}

        {shelfPick ? (
          <Card className="space-y-2 p-5">
            <p className="text-xs font-medium uppercase tracking-wider text-accent">
              Pick from my shelf · AI-generated
            </p>
            <h2 className="text-lg font-semibold tracking-tight">{shelfPick.title}</h2>
            <p className="text-sm text-muted-foreground">{shelfPick.author}</p>
            <p className="text-sm leading-relaxed">{shelfPick.why}</p>
            <div className="pt-2">
              <Button asChild size="sm">
                <Link href={`/books/${shelfPick.id}`}>Open book</Link>
              </Button>
            </div>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
