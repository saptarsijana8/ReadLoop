'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  Check,
  Loader2,
  Pencil,
  Plus,
  Sparkles,
  StickyNote,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/empty-state';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { apiFetch } from '@/lib/api-client';
import { cn, formatShortDate, pluralize } from '@/lib/utils';
import { fieldErrorsFromZod, LIMITS, noteCreateSchema } from '@/lib/validation';
import type { NoteRow } from '@/types/database';

interface NotesTabProps {
  bookId: string;
  notes: NoteRow[];
  setNotes: React.Dispatch<React.SetStateAction<NoteRow[]>>;
  timeZone: string;
  /** Called when the user asks to turn a note into a lesson. */
  onGenerate: (noteId: string) => void;
  /** Key of the note or lesson currently being generated ("note:<id>" or "concept:<id>"). */
  generatingKey: string | null;
  /** Inline generation errors keyed the same way. */
  generateErrors: Record<string, string>;
}

interface FieldErrors {
  content?: string;
  reference?: string;
}

function firstMessages(fieldErrors: Record<string, string[]>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, messages] of Object.entries(fieldErrors)) {
    const first = messages[0];
    if (first) result[key] = first;
  }
  return result;
}

/** Shows remaining characters once a note is within 10% of the limit. */
function NoteCharacterCounter({ length, limit }: { length: number; limit: number }) {
  if (length < Math.floor(limit * 0.9)) return null;
  const remaining = limit - length;
  const atLimit = remaining <= 0;
  return (
    <p
      aria-live="polite"
      className={cn(
        'text-right text-xs font-medium tabular-nums',
        atLimit ? 'text-danger' : 'text-warning',
      )}
    >
      {atLimit
        ? `Limit reached: ${limit.toLocaleString()} characters`
        : `${remaining.toLocaleString()} characters left`}
    </p>
  );
}

export function NotesTab({
  bookId,
  notes,
  setNotes,
  timeZone,
  onGenerate,
  generatingKey,
  generateErrors,
}: NotesTabProps) {
  const router = useRouter();

  // ---- add note form ------------------------------------------------------
  const [content, setContent] = React.useState('');
  const [reference, setReference] = React.useState('');
  const [fieldErrors, setFieldErrors] = React.useState<FieldErrors>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const addLock = React.useRef(false);
  const contentRef = React.useRef<HTMLTextAreaElement>(null);
  const referenceRef = React.useRef<HTMLInputElement>(null);

  // ---- inline edit --------------------------------------------------------
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editContent, setEditContent] = React.useState('');
  const [editReference, setEditReference] = React.useState('');
  const [editErrors, setEditErrors] = React.useState<FieldErrors>({});
  const [editFormError, setEditFormError] = React.useState<string | null>(null);
  const [savingEdit, setSavingEdit] = React.useState(false);
  const editLock = React.useRef(false);

  // ---- delete -------------------------------------------------------------
  const [deleteTarget, setDeleteTarget] = React.useState<NoteRow | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const deleteLock = React.useRef(false);

  async function handleAddNote(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (addLock.current || submitting) return;
    setFormError(null);

    const parsed = noteCreateSchema.safeParse({
      bookId,
      content,
      reference: reference.trim() === '' ? null : reference,
    });
    if (!parsed.success) {
      const messages = firstMessages(fieldErrorsFromZod(parsed.error));
      setFieldErrors({ content: messages.content, reference: messages.reference });
      if (messages.content) contentRef.current?.focus();
      else if (messages.reference) referenceRef.current?.focus();
      if (messages.bookId) setFormError(messages.bookId);
      return;
    }

    setFieldErrors({});
    addLock.current = true;
    setSubmitting(true);
    try {
      const response = await apiFetch<{ note: NoteRow }>('/api/notes', {
        method: 'POST',
        body: parsed.data,
      });
      if (!response.ok) {
        if (response.error.fieldErrors) {
          const messages = firstMessages(response.error.fieldErrors);
          setFieldErrors({ content: messages.content, reference: messages.reference });
        }
        setFormError(response.error.message);
        toast.error('Could not save the note', { description: response.error.message });
        return;
      }
      const saved = response.data.note;
      setNotes((current) => [saved, ...current]);
      setContent('');
      setReference('');
      setFormError(null);
      toast.success('Note saved.', {
        description: 'Choose Generate lesson to turn it into five short slides.',
      });
      router.refresh();
    } finally {
      addLock.current = false;
      setSubmitting(false);
    }
  }

  function startEditing(note: NoteRow) {
    setEditingId(note.id);
    setEditContent(note.content);
    setEditReference(note.reference ?? '');
    setEditErrors({});
    setEditFormError(null);
  }

  function cancelEditing() {
    if (savingEdit) return;
    setEditingId(null);
    setEditErrors({});
    setEditFormError(null);
  }

  async function handleSaveEdit(noteId: string) {
    if (editLock.current || savingEdit) return;
    setEditFormError(null);

    const parsed = noteCreateSchema.safeParse({
      bookId,
      content: editContent,
      reference: editReference.trim() === '' ? null : editReference,
    });
    if (!parsed.success) {
      const messages = firstMessages(fieldErrorsFromZod(parsed.error));
      setEditErrors({ content: messages.content, reference: messages.reference });
      return;
    }

    setEditErrors({});
    editLock.current = true;
    setSavingEdit(true);
    try {
      const response = await apiFetch<{ note: NoteRow }>(`/api/notes/${noteId}`, {
        method: 'PATCH',
        body: { content: parsed.data.content, reference: parsed.data.reference },
      });
      if (!response.ok) {
        if (response.error.fieldErrors) {
          const messages = firstMessages(response.error.fieldErrors);
          setEditErrors({ content: messages.content, reference: messages.reference });
        }
        setEditFormError(response.error.message);
        toast.error('Could not update the note', { description: response.error.message });
        return;
      }
      const updated = response.data.note;
      setNotes((current) => current.map((note) => (note.id === updated.id ? updated : note)));
      setEditingId(null);
      toast.success('Note updated.');
      router.refresh();
    } finally {
      editLock.current = false;
      setSavingEdit(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget || deleteLock.current || deleting) return;
    deleteLock.current = true;
    setDeleting(true);
    const target = deleteTarget;
    try {
      const response = await apiFetch(`/api/notes/${target.id}`, { method: 'DELETE' });
      if (!response.ok) {
        toast.error('Could not delete the note', { description: response.error.message });
        return;
      }
      setNotes((current) => current.filter((note) => note.id !== target.id));
      if (editingId === target.id) setEditingId(null);
      setDeleteTarget(null);
      toast.success('Note deleted.', {
        description: 'Lessons made from it are kept on the Lessons tab.',
      });
      router.refresh();
    } finally {
      deleteLock.current = false;
      setDeleting(false);
    }
  }

  function focusComposer() {
    contentRef.current?.focus();
    contentRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  const noteCountLabel = `${notes.length} ${pluralize(notes.length, 'note')}`;

  return (
    <div className="space-y-5">
      {/* Add note */}
      <Card className="p-4 sm:p-5">
        <form onSubmit={handleAddNote} noValidate className="space-y-3.5">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="note-content" className="text-[15px]">
                Add a note
              </Label>
              <span
                className={cn(
                  'text-xs tabular-nums',
                  content.length > LIMITS.note ? 'text-danger' : 'text-muted-foreground',
                )}
                aria-hidden="true"
              >
                {content.length}/{LIMITS.note}
              </span>
            </div>
            <Textarea
              ref={contentRef}
              id="note-content"
              value={content}
              onChange={(event) => {
                setContent(event.target.value);
                if (fieldErrors.content) {
                  setFieldErrors((prev) => ({ ...prev, content: undefined }));
                }
              }}
              placeholder="What did you learn? Write it in your own words, with an example if you can. One clear idea per note works best."
              rows={4}
              maxLength={LIMITS.note}
              aria-invalid={fieldErrors.content ? true : undefined}
              aria-describedby={
                fieldErrors.content ? 'note-content-error' : 'note-content-hint'
              }
              className="min-h-[112px] text-base leading-relaxed"
            />
            {fieldErrors.content ? (
              <p id="note-content-error" role="alert" className="text-[13px] text-danger">
                {fieldErrors.content}
              </p>
            ) : (
              <p id="note-content-hint" className="text-xs leading-relaxed text-muted-foreground">
                Specific notes make better lessons. Vague notes will be sent back by the AI with a
                hint to add more detail.
              </p>
            )}
            <NoteCharacterCounter length={content.length} limit={LIMITS.note} />
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="note-reference" className="text-sm font-normal text-muted-foreground">
                Chapter or page <span className="text-xs">(optional)</span>
              </Label>
              <Input
                ref={referenceRef}
                id="note-reference"
                value={reference}
                onChange={(event) => {
                  setReference(event.target.value);
                  if (fieldErrors.reference) {
                    setFieldErrors((prev) => ({ ...prev, reference: undefined }));
                  }
                }}
                placeholder="e.g. Ch. 3, p. 42"
                maxLength={LIMITS.reference}
                autoComplete="off"
                aria-invalid={fieldErrors.reference ? true : undefined}
                aria-describedby={fieldErrors.reference ? 'note-reference-error' : undefined}
              />
              {fieldErrors.reference ? (
                <p id="note-reference-error" role="alert" className="text-[13px] text-danger">
                  {fieldErrors.reference}
                </p>
              ) : null}
            </div>
            <Button type="submit" disabled={submitting} aria-busy={submitting} className="sm:w-auto">
              {submitting ? (
                <>
                  <Loader2 className="animate-spin" aria-hidden="true" />
                  Saving...
                </>
              ) : (
                <>
                  <Plus aria-hidden="true" />
                  Save note
                </>
              )}
            </Button>
          </div>

          {formError ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-sm leading-relaxed text-danger"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          ) : null}
        </form>
      </Card>

      {/* Notes list */}
      {notes.length === 0 ? (
        <EmptyState
          icon={StickyNote}
          title="No notes yet"
          description="Save a sentence or two from your reading in your own words. Then choose Generate lesson to turn it into five short slides with a quiz."
          action={
            <Button variant="secondary" onClick={focusComposer}>
              <Pencil aria-hidden="true" />
              Write your first note
            </Button>
          }
        />
      ) : (
        <section aria-label={`Your notes (${noteCountLabel})`} className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-medium text-muted-foreground">{noteCountLabel}</h2>
          </div>

          <ul className="space-y-3">
            {notes.map((note) => {
              const isEditing = editingId === note.id;
              const generateKey = `note:${note.id}`;
              const isGenerating = generatingKey === generateKey;
              const generateError = generateErrors[generateKey];
              const dateLabel = formatShortDate(note.created_at, timeZone);

              return (
                <li key={note.id}>
                  <Card className="p-4 sm:p-5">
                    {isEditing ? (
                      <div className="space-y-3.5">
                        <div className="space-y-1.5">
                          <Label htmlFor={`edit-note-content-${note.id}`}>Edit note</Label>
                          <Textarea
                            id={`edit-note-content-${note.id}`}
                            value={editContent}
                            onChange={(event) => {
                              setEditContent(event.target.value);
                              if (editErrors.content) {
                                setEditErrors((prev) => ({ ...prev, content: undefined }));
                              }
                            }}
                            rows={4}
                            maxLength={LIMITS.note}
                            aria-invalid={editErrors.content ? true : undefined}
                            aria-describedby={
                              editErrors.content ? `edit-note-error-${note.id}` : undefined
                            }
                            className="min-h-[112px] text-base leading-relaxed"
                            autoFocus
                          />
                          <NoteCharacterCounter
                            length={editContent.length}
                            limit={LIMITS.note}
                          />
                          {editErrors.content ? (
                            <p
                              id={`edit-note-error-${note.id}`}
                              role="alert"
                              className="text-[13px] text-danger"
                            >
                              {editErrors.content}
                            </p>
                          ) : null}
                        </div>
                        <div className="space-y-1.5">
                          <Label
                            htmlFor={`edit-note-reference-${note.id}`}
                            className="text-sm font-normal text-muted-foreground"
                          >
                            Chapter or page <span className="text-xs">(optional)</span>
                          </Label>
                          <Input
                            id={`edit-note-reference-${note.id}`}
                            value={editReference}
                            onChange={(event) => {
                              setEditReference(event.target.value);
                              if (editErrors.reference) {
                                setEditErrors((prev) => ({ ...prev, reference: undefined }));
                              }
                            }}
                            placeholder="e.g. Ch. 3, p. 42"
                            maxLength={LIMITS.reference}
                            autoComplete="off"
                            aria-invalid={editErrors.reference ? true : undefined}
                          />
                          {editErrors.reference ? (
                            <p role="alert" className="text-[13px] text-danger">
                              {editErrors.reference}
                            </p>
                          ) : null}
                        </div>
                        {editFormError ? (
                          <div
                            role="alert"
                            className="flex items-start gap-2.5 rounded-lg border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-sm leading-relaxed text-danger"
                          >
                            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>{editFormError}</span>
                          </div>
                        ) : null}
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={cancelEditing}
                            disabled={savingEdit}
                          >
                            Cancel
                          </Button>
                          <Button
                            size="sm"
                            onClick={() => void handleSaveEdit(note.id)}
                            disabled={savingEdit}
                          >
                            {savingEdit ? (
                              <Loader2 className="animate-spin" aria-hidden="true" />
                            ) : (
                              <Check aria-hidden="true" />
                            )}
                            {savingEdit ? 'Saving...' : 'Save changes'}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-center gap-2">
                          {note.reference ? (
                            <Badge variant="secondary" className="max-w-full truncate">
                              {note.reference}
                            </Badge>
                          ) : null}
                          <span className="text-xs text-muted-foreground">Added {dateLabel}</span>
                        </div>
                        <p className="mt-2.5 whitespace-pre-wrap break-words text-[15px] leading-relaxed text-[#DDDDE2]">
                          {note.content}
                        </p>

                        {generateError ? (
                          <div
                            role="alert"
                            className="mt-3 flex items-start gap-2.5 rounded-lg border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-sm leading-relaxed text-warning"
                          >
                            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>{generateError}</span>
                          </div>
                        ) : null}

                        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                          <span className="text-xs text-muted-foreground">
                            Turn this note into a 5-slide lesson
                          </span>
                          <div className="flex items-center gap-1.5">
                            <Button
                              size="sm"
                              onClick={() => onGenerate(note.id)}
                              disabled={generatingKey !== null}
                              aria-label={`Generate lesson from note: ${note.content.slice(0, 60)}`}
                            >
                              {isGenerating ? (
                                <Loader2 className="animate-spin" aria-hidden="true" />
                              ) : (
                                <Sparkles aria-hidden="true" />
                              )}
                              {isGenerating ? 'Generating...' : 'Generate lesson'}
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              className="h-9 w-9 text-muted-foreground hover:text-foreground"
                              onClick={() => startEditing(note)}
                              disabled={isGenerating}
                              aria-label={`Edit note added ${dateLabel}`}
                            >
                              <Pencil aria-hidden="true" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              className="h-9 w-9 text-muted-foreground hover:text-danger"
                              onClick={() => setDeleteTarget(note)}
                              disabled={isGenerating}
                              aria-label={`Delete note added ${dateLabel}`}
                            >
                              <Trash2 aria-hidden="true" />
                            </Button>
                          </div>
                        </div>
                      </>
                    )}
                  </Card>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Delete confirmation */}
      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this note?</AlertDialogTitle>
            <AlertDialogDescription>
              &ldquo;
              {deleteTarget && deleteTarget.content.length > 140
                ? `${deleteTarget.content.slice(0, 140)}...`
                : deleteTarget?.content}
              &rdquo; will be removed. Lessons you already generated from it are kept, and so are
              their reviews.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                void handleDelete();
              }}
              disabled={deleting}
              className="bg-danger text-destructive-foreground hover:bg-danger/90"
            >
              {deleting ? (
                <>
                  <Loader2 className="animate-spin" aria-hidden="true" />
                  Deleting...
                </>
              ) : (
                <>
                  <Trash2 aria-hidden="true" />
                  Delete note
                </>
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
