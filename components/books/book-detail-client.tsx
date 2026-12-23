'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Check,
  GraduationCap,
  Loader2,
  Pencil,
  StickyNote,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { BookCover } from '@/components/book-cover';
import { LessonsTab } from '@/components/books/lessons-tab';
import { NotesTab } from '@/components/books/notes-tab';
import { SlideViewer } from '@/components/lessons/slide-viewer';
import { RetentionRing } from '@/components/retention-ring';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { apiFetch } from '@/lib/api-client';
import { conceptRowToDraft } from '@/lib/concepts';
import type { ConceptWithReviews } from '@/lib/data';
import { formatShortDate } from '@/lib/utils';
import {
  BOOK_STATUSES,
  STATUS_LABELS,
  bookUpdateSchema,
  generateLessonResponseSchema,
  type ConceptDraft,
} from '@/lib/validation';
import type { BookRow, BookStatus, NoteRow, RetentionStats } from '@/types/database';

interface BookDetailClientProps {
  book: BookRow;
  notes: NoteRow[];
  concepts: ConceptWithReviews[];
  retention: RetentionStats;
  nowIso: string;
  timeZone: string;
}

type TabValue = 'notes' | 'lessons';

interface ViewerState {
  key: number;
  conceptId: string | null;
  noteId: string | null;
  draft: ConceptDraft;
  /** Persisted version when it differs from `draft` (regenerated drafts for saved lessons). */
  savedDraft: ConceptDraft | null;
  startInEdit: boolean;
}

type DraftResult =
  | { ok: true; draft: ConceptDraft }
  | { ok: false; code: string; message: string };

function generateErrorTitle(code: string): string {
  if (code === 'rate_limited') return 'Hourly limit reached';
  if (code === 'notes_too_vague') return 'Notes too vague';
  if (code === 'llm_not_configured') return 'Lesson generation is not set up';
  return 'Could not generate the lesson';
}

export function BookDetailClient({
  book,
  notes: initialNotes,
  concepts: initialConcepts,
  retention,
  nowIso,
  timeZone,
}: BookDetailClientProps) {
  const router = useRouter();
  const nowMs = React.useMemo(() => new Date(nowIso).getTime(), [nowIso]);

  // ---- server data synced into local state --------------------------------
  const [notes, setNotes] = React.useState<NoteRow[]>(initialNotes);
  const [concepts, setConcepts] = React.useState<ConceptWithReviews[]>(initialConcepts);
  React.useEffect(() => {
    React.startTransition(() => setNotes(initialNotes));
  }, [initialNotes]);
  React.useEffect(() => {
    React.startTransition(() => setConcepts(initialConcepts));
  }, [initialConcepts]);

  const [tab, setTab] = React.useState<TabValue>(
    initialNotes.length === 0 && initialConcepts.length > 0 ? 'lessons' : 'notes',
  );

  // ---- book header state ---------------------------------------------------
  const [status, setStatus] = React.useState<BookStatus>(book.status);
  const [statusSaving, setStatusSaving] = React.useState(false);
  const [reason, setReason] = React.useState(book.reason);
  const [editingReason, setEditingReason] = React.useState(false);
  const [reasonDraft, setReasonDraft] = React.useState(book.reason);
  const [reasonError, setReasonError] = React.useState<string | null>(null);
  const [reasonSaving, setReasonSaving] = React.useState(false);
  const statusLock = React.useRef(false);
  const reasonLock = React.useRef(false);
  const reasonInputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    React.startTransition(() => {
      setStatus(book.status);
      setReason(book.reason);
    });
  }, [book.status, book.reason]);

  async function handleStatusChange(next: BookStatus) {
    if (next === status || statusLock.current || statusSaving) return;
    const previous = status;
    statusLock.current = true;
    setStatusSaving(true);
    setStatus(next);
    try {
      const response = await apiFetch<{ book: BookRow }>(`/api/books/${book.id}`, {
        method: 'PATCH',
        body: { status: next },
      });
      if (!response.ok) {
        setStatus(previous);
        toast.error('Could not update the status', { description: response.error.message });
        return;
      }
      toast.success(`Moved to ${STATUS_LABELS[next]}.`);
      router.refresh();
    } finally {
      statusLock.current = false;
      setStatusSaving(false);
    }
  }

  function startEditReason() {
    setReasonDraft(reason);
    setReasonError(null);
    setEditingReason(true);
    window.setTimeout(() => reasonInputRef.current?.focus(), 0);
  }

  function cancelEditReason() {
    if (reasonSaving) return;
    setEditingReason(false);
    setReasonError(null);
    setReasonDraft(reason);
  }

  async function handleReasonSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (reasonLock.current || reasonSaving) return;

    const parsed = bookUpdateSchema.safeParse({ reason: reasonDraft });
    if (!parsed.success) {
      setReasonError(parsed.error.issues[0]?.message ?? 'Enter a reason for reading this book.');
      return;
    }

    reasonLock.current = true;
    setReasonSaving(true);
    setReasonError(null);
    try {
      const response = await apiFetch<{ book: BookRow }>(`/api/books/${book.id}`, {
        method: 'PATCH',
        body: { reason: parsed.data.reason },
      });
      if (!response.ok) {
        setReasonError(response.error.message);
        toast.error('Could not update the reason', { description: response.error.message });
        return;
      }
      setReason(response.data.book.reason);
      setEditingReason(false);
      toast.success('Reason updated.');
      router.refresh();
    } finally {
      reasonLock.current = false;
      setReasonSaving(false);
    }
  }

  // ---- lesson generation ---------------------------------------------------
  const [generatingKey, setGeneratingKey] = React.useState<string | null>(null);
  const [generateErrors, setGenerateErrors] = React.useState<Record<string, string>>({});
  const generateLock = React.useRef(false);
  const viewerCounter = React.useRef(0);
  const [viewer, setViewer] = React.useState<ViewerState | null>(null);

  function clearGenerateError(key: string) {
    setGenerateErrors((current) => {
      if (!(key in current)) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  function openViewer(input: Omit<ViewerState, 'key'>) {
    viewerCounter.current += 1;
    setViewer({ ...input, key: viewerCounter.current });
  }

  async function requestDraft(noteId: string): Promise<DraftResult> {
    const response = await apiFetch<unknown>('/api/concepts/generate', {
      method: 'POST',
      body: { noteId },
    });
    if (!response.ok) {
      return { ok: false, code: response.error.code, message: response.error.message };
    }
    const parsed = generateLessonResponseSchema.safeParse(response.data);
    if (!parsed.success) {
      return {
        ok: false,
        code: 'invalid_response',
        message: 'The AI returned an unexpected draft. Please try again.',
      };
    }
    return { ok: true, draft: parsed.data.draft };
  }

  async function handleGenerateFromNote(noteId: string) {
    const key = `note:${noteId}`;
    if (generateLock.current || generatingKey) return;
    generateLock.current = true;
    setGeneratingKey(key);
    clearGenerateError(key);
    try {
      const result = await requestDraft(noteId);
      if (!result.ok) {
        setGenerateErrors((current) => ({ ...current, [key]: result.message }));
        toast.error(generateErrorTitle(result.code), { description: result.message });
        return;
      }
      openViewer({
        conceptId: null,
        noteId,
        draft: result.draft,
        savedDraft: null,
        startInEdit: false,
      });
    } finally {
      generateLock.current = false;
      setGeneratingKey(null);
    }
  }

  async function handleRegenerateFromConcept(concept: ConceptWithReviews) {
    if (!concept.note_id) return;
    const key = `concept:${concept.id}`;
    if (generateLock.current || generatingKey) return;

    const original = conceptRowToDraft(concept);
    if (!original) {
      toast.error('This lesson could not be regenerated', {
        description: 'Its saved content is incomplete. Delete it and generate a fresh lesson.',
      });
      return;
    }

    generateLock.current = true;
    setGeneratingKey(key);
    clearGenerateError(key);
    try {
      const result = await requestDraft(concept.note_id);
      if (!result.ok) {
        setGenerateErrors((current) => ({ ...current, [key]: result.message }));
        toast.error(generateErrorTitle(result.code), { description: result.message });
        return;
      }
      // Open as the existing lesson with the new draft: saving updates it in place.
      openViewer({
        conceptId: concept.id,
        noteId: concept.note_id,
        draft: result.draft,
        savedDraft: original,
        startInEdit: false,
      });
    } finally {
      generateLock.current = false;
      setGeneratingKey(null);
    }
  }

  function handleOpenConcept(concept: ConceptWithReviews) {
    const draft = conceptRowToDraft(concept);
    if (!draft) {
      toast.error('This lesson could not be opened', {
        description: 'Its saved content is incomplete. Try regenerating it from the original note.',
      });
      return;
    }
    openViewer({
      conceptId: concept.id,
      noteId: concept.note_id,
      draft,
      savedDraft: null,
      startInEdit: false,
    });
  }

  function handleViewerSaved() {
    setViewer(null);
    setTab('lessons');
    router.refresh();
  }

  // ---- header rendering ----------------------------------------------------

  const coverTitle = `Cover of ${book.title}`;
  const retentionPercent = retention.retentionPercent;

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/shelf"
          className="inline-flex items-center gap-1.5 rounded-sm text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to shelf
        </Link>
      </div>

      {/* Book header */}
      <Card className="p-4 sm:p-6">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
          <BookCover
            title={book.title}
            coverUrl={book.cover_url}
            className="h-[150px] w-[100px] shrink-0 sm:h-[180px] sm:w-[120px]"
            sizes="(max-width: 640px) 100px, 120px"
            priority
          />

          <div className="min-w-0 flex-1 space-y-3">
            <div>
              <h1 className="break-words text-2xl font-semibold leading-tight tracking-tight sm:text-3xl">
                {book.title}
              </h1>
              <p className="mt-1 text-[15px] text-muted-foreground">{book.author}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Added {formatShortDate(book.created_at, timeZone)}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label
                htmlFor="book-status"
                className="text-xs font-medium uppercase tracking-wider text-muted-foreground"
              >
                Status
              </label>
              <Select
                value={status}
                onValueChange={(value) => void handleStatusChange(value as BookStatus)}
                disabled={statusSaving}
              >
                <SelectTrigger
                  id="book-status"
                  className="h-9 w-[156px] text-sm"
                  aria-label="Reading status"
                  aria-busy={statusSaving || undefined}
                >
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
            </div>

            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Why you are reading this
              </p>
              {editingReason ? (
                <form onSubmit={handleReasonSubmit} noValidate className="mt-1.5 space-y-2">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <label htmlFor="book-reason-input" className="sr-only">
                      Why you are reading this book
                    </label>
                    <Input
                      ref={reasonInputRef}
                      id="book-reason-input"
                      value={reasonDraft}
                      onChange={(event) => {
                        setReasonDraft(event.target.value.slice(0, 200));
                        if (reasonError) setReasonError(null);
                      }}
                      maxLength={200}
                      autoComplete="off"
                      placeholder="One line about what you want from this book"
                      aria-invalid={reasonError ? true : undefined}
                      aria-describedby={reasonError ? 'book-reason-input-error' : undefined}
                      className="h-9 flex-1 text-sm"
                    />
                    <div className="flex items-center gap-2">
                      <Button type="submit" size="sm" disabled={reasonSaving}>
                        {reasonSaving ? (
                          <Loader2 className="animate-spin" aria-hidden="true" />
                        ) : (
                          <Check aria-hidden="true" />
                        )}
                        {reasonSaving ? 'Saving...' : 'Save'}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={cancelEditReason}
                        disabled={reasonSaving}
                      >
                        <X aria-hidden="true" />
                        Cancel
                      </Button>
                    </div>
                  </div>
                  {reasonError ? (
                    <p
                      id="book-reason-input-error"
                      role="alert"
                      className="text-[13px] text-danger"
                    >
                      {reasonError}
                    </p>
                  ) : null}
                </form>
              ) : (
                <div className="mt-1 flex items-start gap-2">
                  <p className="min-w-0 flex-1 break-words text-[15px] leading-relaxed text-[#DDDDE2]">
                    {reason}
                  </p>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
                    onClick={startEditReason}
                    aria-label="Edit reason for reading this book"
                  >
                    <Pencil aria-hidden="true" />
                  </Button>
                </div>
              )}
            </div>
          </div>

          {/* Retention */}
          <div className="flex shrink-0 items-center gap-3 self-stretch rounded-xl border border-border bg-surface-elevated/50 p-3 sm:flex-col sm:justify-center sm:self-auto sm:px-4 sm:py-4">
            <RetentionRing
              percent={retentionPercent}
              size="md"
              label={
                retentionPercent === null
                  ? `${coverTitle}. Retention: no quizzes yet`
                  : `${coverTitle}. Retention ${retentionPercent} percent`
              }
            />
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Retention
              </p>
              <p className="text-sm font-medium leading-snug text-foreground">
                {retentionPercent === null
                  ? 'No quizzes yet'
                  : `${retention.correctCount} of ${retention.answeredCount} correct`}
              </p>
              <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
                {retentionPercent === null
                  ? 'Answer a due review to see your score'
                  : 'Across all answered reviews'}
              </p>
            </div>
          </div>
        </div>
      </Card>

      {/* Notes and lessons */}
      <Tabs
        value={tab}
        onValueChange={(value) => setTab(value === 'lessons' ? 'lessons' : 'notes')}
      >
        <TabsList aria-label="Book content" className="w-full sm:w-auto">
          <TabsTrigger value="notes" className="flex-1 sm:flex-none">
            <StickyNote aria-hidden="true" />
            Notes
            <span className="rounded-full bg-white/[0.08] px-1.5 text-[11px] tabular-nums leading-5 text-foreground">
              {notes.length}
            </span>
          </TabsTrigger>
          <TabsTrigger value="lessons" className="flex-1 sm:flex-none">
            <GraduationCap aria-hidden="true" />
            Lessons
            <span className="rounded-full bg-white/[0.08] px-1.5 text-[11px] tabular-nums leading-5 text-foreground">
              {concepts.length}
            </span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="notes">
          <NotesTab
            bookId={book.id}
            notes={notes}
            setNotes={setNotes}
            timeZone={timeZone}
            onGenerate={(noteId) => void handleGenerateFromNote(noteId)}
            generatingKey={generatingKey}
            generateErrors={generateErrors}
          />
        </TabsContent>

        <TabsContent value="lessons">
          <LessonsTab
            concepts={concepts}
            setConcepts={setConcepts}
            timeZone={timeZone}
            nowMs={nowMs}
            onOpen={handleOpenConcept}
            onRegenerate={(concept) => void handleRegenerateFromConcept(concept)}
            onGoToNotes={() => setTab('notes')}
            generatingKey={generatingKey}
            generateErrors={generateErrors}
          />
        </TabsContent>
      </Tabs>

      {/* Full-screen lesson viewer */}
      {viewer ? (
        <SlideViewer
          key={viewer.key}
          bookId={book.id}
          bookTitle={book.title}
          noteId={viewer.noteId}
          conceptId={viewer.conceptId}
          initialDraft={viewer.draft}
          savedDraft={viewer.savedDraft ?? undefined}
          startInEdit={viewer.startInEdit}
          onClose={() => setViewer(null)}
          onSaved={handleViewerSaved}
        />
      ) : null}
    </div>
  );
}
