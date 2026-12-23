'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  GraduationCap,
  Loader2,
  RefreshCw,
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
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { apiFetch } from '@/lib/api-client';
import {
  getReviewDotStatus,
  REVIEW_DOT_LABELS,
  type ReviewDotStatus,
} from '@/lib/concepts';
import type { ConceptWithReviews } from '@/lib/data';
import { cn, formatShortDate, pluralize } from '@/lib/utils';
import type { ReviewRow } from '@/types/database';

interface LessonsTabProps {
  concepts: ConceptWithReviews[];
  setConcepts: React.Dispatch<React.SetStateAction<ConceptWithReviews[]>>;
  timeZone: string;
  /** Server render time, so due/pending labels match between server and client. */
  nowMs: number;
  onOpen: (concept: ConceptWithReviews) => void;
  onRegenerate: (concept: ConceptWithReviews) => void;
  onGoToNotes: () => void;
  generatingKey: string | null;
  generateErrors: Record<string, string>;
}

const DOT_STYLES: Record<ReviewDotStatus, string> = {
  pending: 'border-white/10 bg-white/[0.03] text-muted-foreground',
  due: 'border-warning/30 bg-warning/10 text-warning',
  correct: 'border-success/30 bg-success/10 text-success',
  wrong: 'border-danger/30 bg-danger/10 text-danger',
};

const DOT_COLORS: Record<ReviewDotStatus, string> = {
  pending: '#6E6E77',
  due: '#FBBF24',
  correct: '#34D399',
  wrong: '#F87171',
};

function ReviewPill({
  review,
  nowMs,
  timeZone,
}: {
  review: ReviewRow;
  nowMs: number;
  timeZone: string;
}) {
  const status = getReviewDotStatus(review, nowMs);
  const detail =
    status === 'pending' ? formatShortDate(review.due_at, timeZone) : REVIEW_DOT_LABELS[status];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium leading-5',
        DOT_STYLES[status],
      )}
    >
      <span
        aria-hidden="true"
        className="h-1.5 w-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: DOT_COLORS[status] }}
      />
      <span>
        Day {review.interval_days} · {detail}
      </span>
    </span>
  );
}

export function LessonsTab({
  concepts,
  setConcepts,
  timeZone,
  nowMs,
  onOpen,
  onRegenerate,
  onGoToNotes,
  generatingKey,
  generateErrors,
}: LessonsTabProps) {
  const router = useRouter();
  const [deleteTarget, setDeleteTarget] = React.useState<ConceptWithReviews | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const deleteLock = React.useRef(false);

  async function handleDelete() {
    if (!deleteTarget || deleteLock.current || deleting) return;
    deleteLock.current = true;
    setDeleting(true);
    const target = deleteTarget;
    try {
      const response = await apiFetch(`/api/concepts/${target.id}`, { method: 'DELETE' });
      if (!response.ok) {
        toast.error('Could not delete the lesson', { description: response.error.message });
        return;
      }
      setConcepts((current) => current.filter((concept) => concept.id !== target.id));
      setDeleteTarget(null);
      toast.success(`"${target.title}" was deleted.`, {
        description: 'Its reviews were removed too. Your note is still on the Notes tab.',
      });
      router.refresh();
    } finally {
      deleteLock.current = false;
      setDeleting(false);
    }
  }

  if (concepts.length === 0) {
    return (
      <EmptyState
        icon={GraduationCap}
        title="No lessons yet"
        description="Open a note and choose Generate lesson. You will get five short slides, a quiz, and reviews on Day 1, Day 7 and Day 30 to lock it in."
        action={
          <Button onClick={onGoToNotes}>
            <GraduationCap aria-hidden="true" />
            Go to notes
          </Button>
        }
      />
    );
  }

  return (
    <div className="space-y-3">
      <h2 className="text-sm font-medium text-muted-foreground">
        {concepts.length} {pluralize(concepts.length, 'lesson')}
      </h2>

      <ul className="space-y-3">
        {concepts.map((concept) => {
          const generateKey = `concept:${concept.id}`;
          const isGenerating = generatingKey === generateKey;
          const generateError = generateErrors[generateKey];
          const canRegenerate = concept.note_id !== null;
          const dateLabel = formatShortDate(concept.created_at, timeZone);

          return (
            <li key={concept.id}>
              <Card className="p-4 sm:p-5">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <h3 className="break-words text-base font-semibold leading-snug tracking-tight text-foreground">
                      {concept.title}
                    </h3>
                    <p className="mt-1 line-clamp-2 break-words text-sm leading-relaxed text-muted-foreground">
                      {concept.main_idea}
                    </p>
                    <p className="mt-2 text-xs text-muted-foreground">
                      Added {dateLabel} · 5 slides · 3 reviews
                    </p>
                    <div
                      className="mt-3 flex flex-wrap items-center gap-1.5"
                      aria-label="Review schedule"
                    >
                      {concept.reviews.map((review) => (
                        <ReviewPill
                          key={review.id}
                          review={review}
                          nowMs={nowMs}
                          timeZone={timeZone}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    <Button
                      size="sm"
                      onClick={() => onOpen(concept)}
                      aria-label={`Open lesson ${concept.title}`}
                    >
                      Open lesson
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="h-9 w-9 text-muted-foreground hover:text-foreground"
                      onClick={() => onRegenerate(concept)}
                      disabled={!canRegenerate || generatingKey !== null}
                      aria-label={`Regenerate lesson ${concept.title}`}
                      title={
                        canRegenerate
                          ? 'Generate a fresh draft from the original note'
                          : 'The original note was deleted, so this lesson cannot be regenerated'
                      }
                    >
                      {isGenerating ? (
                        <Loader2 className="animate-spin" aria-hidden="true" />
                      ) : (
                        <RefreshCw aria-hidden="true" />
                      )}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="h-9 w-9 text-muted-foreground hover:text-danger"
                      onClick={() => setDeleteTarget(concept)}
                      disabled={isGenerating}
                      aria-label={`Delete lesson ${concept.title}`}
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </div>
                </div>

                {generateError ? (
                  <div
                    role="alert"
                    className="mt-3 flex items-start gap-2.5 rounded-lg border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-sm leading-relaxed text-warning"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{generateError}</span>
                  </div>
                ) : null}
              </Card>
            </li>
          );
        })}
      </ul>

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete &ldquo;{deleteTarget?.title}&rdquo;?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes the lesson, its quiz and its review schedule (Day 1, 7 and
              30), including past results. The note it was made from stays on the Notes tab. This
              cannot be undone.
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
                  Delete lesson
                </>
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
