'use client';

import * as React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  BookPlus,
  Check,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { BookCover } from '@/components/book-cover';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { apiFetch } from '@/lib/api-client';
import { cn } from '@/lib/utils';
import {
  BOOK_STATUSES,
  STATUS_LABELS,
  bookCreateSchema,
  bookSearchResponseSchema,
  fieldErrorsFromZod,
  type BookSearchResult,
} from '@/lib/validation';
import type { BookRow, BookStatus } from '@/types/database';

interface BookFormProps {
  onSuccess: (book: BookRow) => void;
  onCancel?: () => void;
}

const SEARCH_DEBOUNCE_MS = 400;

export function BookForm({ onSuccess, onCancel }: BookFormProps) {
  // Search-as-you-type state
  const [query, setQuery] = React.useState('');
  const [results, setResults] = React.useState<BookSearchResult[]>([]);
  const [searching, setSearching] = React.useState(false);
  const [hasSearched, setHasSearched] = React.useState(false);
  const [searchError, setSearchError] = React.useState<string | null>(null);
  const [retryTick, setRetryTick] = React.useState(0);
  const [showList, setShowList] = React.useState(false);

  // Selection from search
  const [selected, setSelected] = React.useState<BookSearchResult | null>(null);

  // Manual entry fields
  const [title, setTitle] = React.useState('');
  const [author, setAuthor] = React.useState('');
  const [status, setStatus] = React.useState<BookStatus>('want_to_read');
  const [reason, setReason] = React.useState('');

  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const titleRef = React.useRef<HTMLInputElement>(null);
  const authorRef = React.useRef<HTMLInputElement>(null);
  const reasonRef = React.useRef<HTMLInputElement>(null);
  const searchRef = React.useRef<HTMLInputElement>(null);

  // Debounced (400ms) Open Library search with cancellation of stale requests.
  React.useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      React.startTransition(() => {
        setResults([]);
        setSearching(false);
        setHasSearched(false);
        setSearchError(null);
      });
      return;
    }

    const controller = new AbortController();
    React.startTransition(() => {
      setResults([]);
      setHasSearched(false);
      setSearchError(null);
      setSearching(true);
    });

    const timer = setTimeout(async () => {
      const response = await apiFetch<unknown>(
        `/api/books/search?q=${encodeURIComponent(trimmed)}`,
        { signal: controller.signal },
      );
      if (controller.signal.aborted) return;

      if (!response.ok) {
        setSearching(false);
        setHasSearched(true);
        setResults([]);
        setSearchError(
          response.error.message ||
            'Book search is unavailable right now. You can still add the book manually.',
        );
        return;
      }

      const parsed = bookSearchResponseSchema.safeParse(response.data);
      if (!parsed.success) {
        setSearching(false);
        setHasSearched(true);
        setResults([]);
        setSearchError('Book search returned an unexpected response. You can add the book manually.');
        return;
      }

      setSearching(false);
      setHasSearched(true);
      setResults(parsed.data.results.slice(0, 8));
      setSearchError(
        parsed.data.unavailable
          ? (parsed.data.message ??
              'Book search is unavailable right now. You can still add the book manually.')
          : null,
      );
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, retryTick]);

  function selectResult(result: BookSearchResult) {
    setSelected(result);
    setShowList(false);
    setTitle(result.title);
    setAuthor(result.author);
    setErrors((prev) => {
      const next = { ...prev };
      delete next.title;
      delete next.author;
      return next;
    });
    setFormError(null);
    // Let the user review the remaining fields.
    window.setTimeout(() => reasonRef.current?.focus(), 0);
  }

  function clearSelection() {
    setSelected(null);
    setShowList(true);
    setErrors((prev) => {
      const next = { ...prev };
      delete next.title;
      delete next.author;
      return next;
    });
    titleRef.current?.focus();
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    setFormError(null);

    const parsed = bookCreateSchema.safeParse({
      title,
      author,
      status,
      reason,
      coverUrl: selected?.coverUrl ?? null,
      externalId: selected?.externalId ?? null,
    });

    if (!parsed.success) {
      const fieldErrors = fieldErrorsFromZod(parsed.error);
      const first: Record<string, string> = {};
      for (const [key, messages] of Object.entries(fieldErrors)) {
        first[key] = messages[0] ?? 'Please check this field.';
      }
      setErrors(first);
      if (first.title) titleRef.current?.focus();
      else if (first.author) authorRef.current?.focus();
      else if (first.reason) reasonRef.current?.focus();
      else if (first.coverUrl) toast.error(first.coverUrl);
      return;
    }

    setErrors({});
    setSubmitting(true);

    const response = await apiFetch<{ book: BookRow }>('/api/books', {
      method: 'POST',
      body: parsed.data,
    });

    if (!response.ok) {
      setSubmitting(false);
      if (response.error.fieldErrors) {
        const first: Record<string, string> = {};
        for (const [key, messages] of Object.entries(response.error.fieldErrors)) {
          first[key] = messages[0] ?? 'Please check this field.';
        }
        setErrors(first);
      }
      if (response.error.code === 'duplicate_book') {
        setFormError(response.error.message);
        toast.error('Duplicate book', { description: response.error.message });
      } else {
        setFormError(response.error.message);
        toast.error(response.error.message);
      }
      return;
    }

    const book = response.data.book;
    toast.success(`"${book.title}" is on your shelf.`, {
      description: 'Add a note from the book page to generate your first lesson.',
    });
    onSuccess(book);
  }

  const showResults = query.trim().length >= 2;

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5">
      {/* Search-as-you-type */}
      <div className="space-y-2">
        <Label htmlFor="book-search">Find the book</Label>
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            ref={searchRef}
            id="book-search"
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setShowList(true);
            }}
            placeholder="Search by title or author (e.g. Atomic Habits)"
            className="pl-9 pr-10 [&::-webkit-search-cancel-button]:hidden"
            autoComplete="off"
            aria-describedby="book-search-hint"
          />
          {searching ? (
            <Loader2
              className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-accent"
              aria-hidden="true"
            />
          ) : query ? (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                searchRef.current?.focus();
              }}
              aria-label="Clear search"
              className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-lg text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>
        <p id="book-search-hint" className="text-xs text-muted-foreground">
          Results come from Open Library. Not finding it? Enter the details manually below.
        </p>

        {showResults && showList ? (
          <div className="rounded-lg border border-border bg-surface-elevated/60 p-1.5">
            {searching && results.length === 0 ? (
              <div className="space-y-2 p-1.5" aria-live="polite" aria-busy="true">
                <span className="sr-only">Searching for books...</span>
                {[0, 1, 2].map((item) => (
                  <div key={item} className="flex items-center gap-3 p-1.5">
                    <div className="h-[54px] w-9 animate-pulse rounded bg-white/[0.06]" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3.5 w-2/3 animate-pulse rounded bg-white/[0.06]" />
                      <div className="h-3 w-1/3 animate-pulse rounded bg-white/[0.06]" />
                    </div>
                  </div>
                ))}
              </div>
            ) : searchError ? (
              <div
                role="alert"
                className="flex flex-col gap-2.5 rounded-md px-2.5 py-3 text-sm sm:flex-row sm:items-center sm:justify-between"
              >
                <span className="flex items-start gap-2 text-warning">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="leading-relaxed">{searchError}</span>
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setRetryTick((tick) => tick + 1)}
                  className="shrink-0"
                >
                  <RefreshCw aria-hidden="true" />
                  Retry search
                </Button>
              </div>
            ) : hasSearched && results.length === 0 ? (
              <p className="px-2.5 py-3 text-sm text-muted-foreground">
                No matches for <span className="text-foreground">&ldquo;{query.trim()}&rdquo;</span>.
                You can add it manually below.
              </p>
            ) : results.length > 0 ? (
              <>
                <p className="sr-only" aria-live="polite">
                  {results.length} search results found.
                </p>
                <ul className="scrollbar-thin max-h-[268px] space-y-0.5 overflow-y-auto">
                  {results.map((result, index) => (
                    <li key={`${result.externalId ?? 'book'}-${index}`}>
                      <button
                        type="button"
                        onClick={() => selectResult(result)}
                        className="group flex w-full items-center gap-3 rounded-md p-2 text-left transition-colors hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <BookCover
                          title={result.title}
                          coverUrl={result.coverUrl}
                          className="h-[54px] w-9 shrink-0 rounded"
                          sizes="36px"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-foreground">
                            {result.title}
                          </span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {result.author}
                            {result.year ? ` · ${result.year}` : ''}
                          </span>
                        </span>
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors group-hover:border-accent/40 group-hover:text-accent">
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        </span>
                        <span className="sr-only">Use {result.title}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Selected result preview */}
      <AnimatePresence initial={false}>
        {selected ? (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.15 }}
            className="flex items-center gap-3 rounded-lg border border-accent/25 bg-accent/[0.06] p-3"
          >
            <BookCover
              title={selected.title}
              coverUrl={selected.coverUrl}
              className="h-[66px] w-11 shrink-0"
              sizes="44px"
            />
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 text-xs font-medium text-accent">
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                Selected from {selected.source === 'google' ? 'Google Books' : 'Open Library'}
              </p>
              <p className="mt-0.5 truncate text-sm font-medium text-foreground">{selected.title}</p>
              <p className="truncate text-xs text-muted-foreground">
                {selected.author}
                {selected.year ? ` · ${selected.year}` : ''}
              </p>
            </div>
            <Button type="button" variant="ghost" size="sm" onClick={clearSelection}>
              Change
            </Button>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <div className="flex items-center gap-3" aria-hidden="true">
        <span className="h-px flex-1 bg-border" />
        <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          Book details
        </span>
        <span className="h-px flex-1 bg-border" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="book-title">Title</Label>
          <Input
            ref={titleRef}
            id="book-title"
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
              if (errors.title) {
                setErrors((prev) => {
                  const next = { ...prev };
                  delete next.title;
                  return next;
                });
              }
            }}
            placeholder="e.g. Atomic Habits"
            maxLength={200}
            autoComplete="off"
            aria-invalid={errors.title ? true : undefined}
            aria-describedby={errors.title ? 'book-title-error' : undefined}
            required
          />
          {errors.title ? (
            <p id="book-title-error" className="text-[13px] text-danger">
              {errors.title}
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="book-author">Author</Label>
          <Input
            ref={authorRef}
            id="book-author"
            value={author}
            onChange={(event) => {
              setAuthor(event.target.value);
              if (errors.author) {
                setErrors((prev) => {
                  const next = { ...prev };
                  delete next.author;
                  return next;
                });
              }
            }}
            placeholder="e.g. James Clear"
            maxLength={160}
            autoComplete="off"
            aria-invalid={errors.author ? true : undefined}
            aria-describedby={errors.author ? 'book-author-error' : undefined}
            required
          />
          {errors.author ? (
            <p id="book-author-error" className="text-[13px] text-danger">
              {errors.author}
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="book-status">Status</Label>
          <Select value={status} onValueChange={(value) => setStatus(value as BookStatus)}>
            <SelectTrigger id="book-status" aria-label="Reading status">
              <SelectValue placeholder="Choose a status" />
            </SelectTrigger>
            <SelectContent>
              {BOOK_STATUSES.map((value) => (
                <SelectItem key={value} value={value}>
                  {STATUS_LABELS[value]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {errors.status ? <p className="text-[13px] text-danger">{errors.status}</p> : null}
        </div>

        <div className="space-y-1.5 sm:col-span-2">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="book-reason">Why are you reading this?</Label>
            <span
              className={cn(
                'text-xs tabular-nums',
                reason.length > 200 ? 'text-danger' : 'text-muted-foreground',
              )}
              aria-hidden="true"
            >
              {reason.length}/200
            </span>
          </div>
          <Input
            ref={reasonRef}
            id="book-reason"
            value={reason}
            onChange={(event) => {
              setReason(event.target.value.slice(0, 200));
              if (errors.reason) {
                setErrors((prev) => {
                  const next = { ...prev };
                  delete next.reason;
                  return next;
                });
              }
            }}
            placeholder="One line, e.g. Build a daily reading habit that sticks"
            maxLength={200}
            autoComplete="off"
            aria-invalid={errors.reason ? true : undefined}
            aria-describedby={cn('book-reason-hint', errors.reason && 'book-reason-error')}
            required
          />
          <p id="book-reason-hint" className="text-xs text-muted-foreground">
            This tells the AI why the book matters to you, so lessons stay relevant.
          </p>
          {errors.reason ? (
            <p id="book-reason-error" className="text-[13px] text-danger">
              {errors.reason}
            </p>
          ) : null}
        </div>
      </div>

      {formError ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-danger/30 bg-danger/10 px-3.5 py-3 text-sm leading-relaxed text-danger"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{formError}</span>
        </div>
      ) : null}

      <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
        {onCancel ? (
          <Button type="button" variant="secondary" onClick={onCancel} disabled={submitting}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" disabled={submitting} aria-busy={submitting}>
          {submitting ? (
            <>
              <Loader2 className="animate-spin" aria-hidden="true" />
              Adding book...
            </>
          ) : (
            <>
              <BookPlus aria-hidden="true" />
              Add to shelf
            </>
          )}
        </Button>
      </div>
    </form>
  );
}
