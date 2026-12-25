'use client';

import * as React from 'react';
import type { ZodError } from 'zod';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  Glasses,
  HelpCircle,
  Info,
  Lightbulb,
  Loader2,
  Pencil,
  RefreshCw,
  Save,
  Target,
  X,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ListenButton } from '@/components/speech/listen-button';
import { apiFetch } from '@/lib/api-client';
import { cn } from '@/lib/utils';
import {
  conceptDraftSchema,
  generateLessonResponseSchema,
  saveConceptResponseSchema,
  type ApiErrorInfo,
  type ConceptDraft,
} from '@/lib/validation';

export interface SlideViewerProps {
  bookId: string;
  bookTitle: string;
  /** Note the lesson was generated from. Null when the note was deleted. */
  noteId: string | null;
  /** Saved concept id, or null for an unsaved draft. */
  conceptId: string | null;
  /** The draft to show. For saved concepts this is the saved content (or a fresh AI draft). */
  initialDraft: ConceptDraft;
  /**
   * The last persisted version, when it differs from `initialDraft` (e.g. a freshly
   * regenerated draft for an existing lesson). Defaults to `initialDraft`.
   */
  savedDraft?: ConceptDraft;
  /** Open directly in edit mode (e.g. when regenerating from the lessons list). */
  startInEdit?: boolean;
  onClose: () => void;
  /** Called after a successful save (create or update) with the concept id. */
  onSaved: (conceptId: string) => void;
}

type SlideId = 'mainIdea' | 'whyItMatters' | 'example' | 'practicalTip' | 'quiz';
type TextSlideKey = Exclude<SlideId, 'quiz'>;

const SLIDES: ReadonlyArray<{ id: SlideId; label: string; icon: LucideIcon }> = [
  { id: 'mainIdea', label: 'Main idea', icon: Lightbulb },
  { id: 'whyItMatters', label: 'Why it matters', icon: Target },
  { id: 'example', label: 'Example', icon: Glasses },
  { id: 'practicalTip', label: 'Practical tip', icon: Zap },
  { id: 'quiz', label: 'Quick check', icon: HelpCircle },
];

const TOTAL_SLIDES = SLIDES.length;

const TEXT_FIELD_CONFIG: Record<
  TextSlideKey,
  { label: string; prompt: string; placeholder: string }
> = {
  mainIdea: {
    label: 'Main idea',
    prompt: 'What is the one idea you want to remember?',
    placeholder: 'Explain the core idea in a few plain sentences...',
  },
  whyItMatters: {
    label: 'Why it matters',
    prompt: 'Why should this idea matter to you?',
    placeholder: 'Connect the idea to your goal for reading this book...',
  },
  example: {
    label: 'Example',
    prompt: 'A realistic, everyday example',
    placeholder: 'Describe a concrete situation where this idea shows up...',
  },
  practicalTip: {
    label: 'Practical tip',
    prompt: 'One specific action you can do today in under 10 minutes',
    placeholder: 'e.g. Write the cue and the habit on a sticky note and put it on your desk...',
  },
};

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

type ConfirmKind = 'discard-draft' | 'discard-changes' | 'close-dirty' | 'regenerate';

function validationErrorsFrom(error: ZodError): Record<string, string> {
  const result: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join('.') : '_form';
    if (!result[key]) result[key] = issue.message;
  }
  return result;
}

function firstErrorSlide(errors: Record<string, string>): number {
  const keys = Object.keys(errors);
  if (keys.some((key) => key === 'conceptTitle' || key === 'mainIdea' || key === '_form')) return 0;
  if (keys.some((key) => key === 'whyItMatters')) return 1;
  if (keys.some((key) => key === 'example')) return 2;
  if (keys.some((key) => key === 'practicalTip')) return 3;
  if (keys.some((key) => key.startsWith('quiz'))) return 4;
  return 0;
}

const slideVariants = {
  enter: (direction: number) => ({ opacity: 0, x: direction >= 0 ? 28 : -28 }),
  center: { opacity: 1, x: 0 },
  exit: (direction: number) => ({ opacity: 0, x: direction >= 0 ? -28 : 28 }),
};

export function SlideViewer({
  bookId,
  bookTitle,
  noteId,
  conceptId,
  initialDraft,
  savedDraft,
  startInEdit = false,
  onClose,
  onSaved,
}: SlideViewerProps) {
  const [draft, setDraft] = React.useState<ConceptDraft>(initialDraft);
  // JSON of the last persisted version. Anything different means "unsaved changes".
  const [savedJson, setSavedJson] = React.useState<string>(() =>
    JSON.stringify(savedDraft ?? initialDraft),
  );
  const [activeConceptId, setActiveConceptId] = React.useState<string | null>(conceptId);

  const [slideIndex, setSlideIndex] = React.useState(0);
  const [direction, setDirection] = React.useState(1);
  const [mode, setMode] = React.useState<'view' | 'edit'>(startInEdit ? 'edit' : 'view');

  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const [regenError, setRegenError] = React.useState<{
    message: string;
    tone: 'warning' | 'danger';
  } | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [regenerating, setRegenerating] = React.useState(false);
  const [confirm, setConfirm] = React.useState<ConfirmKind | null>(null);

  const saveLock = React.useRef(false);
  const regenLock = React.useRef(false);
  const confirmCancelRef = React.useRef<HTMLButtonElement>(null);
  const confirmActionRef = React.useRef<HTMLButtonElement>(null);

  const draftJson = JSON.stringify(draft);
  const dirty = draftJson !== savedJson;
  const isSaved = activeConceptId !== null;
  const busy = saving || regenerating;
  const canRegenerate = noteId !== null;
  const slide = SLIDES[slideIndex] ?? SLIDES[0];

  // ---- navigation ---------------------------------------------------------

  const goToSlide = React.useCallback(
    (next: number) => {
      const clamped = Math.max(0, Math.min(TOTAL_SLIDES - 1, next));
      setSlideIndex((current) => {
        if (clamped === current) return current;
        setDirection(clamped > current ? 1 : -1);
        return clamped;
      });
    },
    [],
  );

  const goNext = React.useCallback(() => goToSlide(slideIndex + 1), [goToSlide, slideIndex]);
  const goPrev = React.useCallback(() => goToSlide(slideIndex - 1), [goToSlide, slideIndex]);

  // Arrow keys move between slides unless the user is typing in a field.
  React.useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (confirm) return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target.isContentEditable ||
          target.closest('[contenteditable="true"], [role="textbox"], [role="combobox"]')
        ) {
          return;
        }
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        goNext();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        goPrev();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [confirm, goNext, goPrev]);

  // ---- closing / confirming ----------------------------------------------

  function handleOpenChange(next: boolean) {
    if (next) return;
    if (confirm) {
      setConfirm(null);
      return;
    }
    requestClose();
  }

  function requestClose() {
    if (busy) return;
    if (dirty) {
      setConfirm('close-dirty');
      return;
    }
    onClose();
  }

  function handleDiscard() {
    if (busy) return;
    if (isSaved) {
      // Saved lesson: revert unsaved edits and stay in the viewer.
      if (!dirty) {
        setMode('view');
        setErrors({});
        return;
      }
      setConfirm('discard-changes');
      return;
    }
    // Unsaved draft: discarding closes the viewer.
    if (!dirty) {
      toast('Draft discarded.');
      onClose();
      return;
    }
    setConfirm('discard-draft');
  }

  function handleRegenerateClick() {
    if (busy || !canRegenerate) return;
    if (dirty) {
      setConfirm('regenerate');
      return;
    }
    void runRegenerate();
  }

  function handleConfirmAction() {
    const action = confirm;
    setConfirm(null);
    if (!action) return;
    if (action === 'discard-draft') {
      toast('Draft discarded.');
      onClose();
      return;
    }
    if (action === 'close-dirty') {
      onClose();
      return;
    }
    if (action === 'discard-changes') {
      const restored = JSON.parse(savedJson) as ConceptDraft;
      setDraft(restored);
      setMode('view');
      setErrors({});
      setSaveError(null);
      setRegenError(null);
      toast('Changes discarded.');
      return;
    }
    if (action === 'regenerate') {
      void runRegenerate();
    }
  }

  // ---- draft editing ------------------------------------------------------

  function updateField(field: TextSlideKey | 'conceptTitle', value: string) {
    setDraft((current) => ({ ...current, [field]: value }));
    setErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  function updateQuiz(patch: Partial<ConceptDraft['quiz']>) {
    setDraft((current) => ({ ...current, quiz: { ...current.quiz, ...patch } }));
  }

  function clearQuizError(key: string) {
    setErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  // ---- save ---------------------------------------------------------------

  function applyServerError(error: ApiErrorInfo) {
    if (error.fieldErrors) {
      const nextErrors: Record<string, string> = {};
      for (const [key, messages] of Object.entries(error.fieldErrors)) {
        const first = messages[0];
        if (first) nextErrors[key === '_form' ? '_form' : key] = first;
      }
      if (Object.keys(nextErrors).length > 0) {
        setErrors(nextErrors);
        const target = firstErrorSlide(nextErrors);
        setDirection(target > slideIndex ? 1 : -1);
        setSlideIndex(target);
      }
    }
    setSaveError(error.message);
    toast.error('Could not save the lesson', { description: error.message });
  }

  async function handleSave() {
    if (saveLock.current || saving || regenerating) return;
    setSaveError(null);

    const parsed = conceptDraftSchema.safeParse(draft);
    if (!parsed.success) {
      const nextErrors = validationErrorsFrom(parsed.error);
      setErrors(nextErrors);
      const target = firstErrorSlide(nextErrors);
      setDirection(target > slideIndex ? 1 : -1);
      setSlideIndex(target);
      toast.error('Please fix the highlighted fields before saving.');
      return;
    }

    setErrors({});
    saveLock.current = true;
    setSaving(true);
    try {
      if (activeConceptId) {
        const response = await apiFetch<unknown>(`/api/concepts/${activeConceptId}`, {
          method: 'PATCH',
          body: parsed.data,
        });
        if (!response.ok) {
          applyServerError(response.error);
          return;
        }
        toast.success('Lesson updated.', {
          description: 'Your review schedule and past results stay the same.',
        });
        onSaved(activeConceptId);
        return;
      }

      const response = await apiFetch<unknown>('/api/concepts', {
        method: 'POST',
        body: { ...parsed.data, bookId, noteId },
      });
      if (!response.ok) {
        applyServerError(response.error);
        return;
      }
      const saved = saveConceptResponseSchema.safeParse(response.data);
      if (!saved.success) {
        setSaveError(
          'The lesson was saved, but the server sent an unexpected response. Refresh the page to see it.',
        );
        return;
      }
      toast.success('Lesson saved.', {
        description: 'Reviews are scheduled for Day 1, Day 7 and Day 30.',
      });
      onSaved(saved.data.conceptId);
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }

  // ---- regenerate ---------------------------------------------------------

  async function runRegenerate() {
    if (!noteId || regenLock.current || regenerating || saving) return;
    regenLock.current = true;
    setRegenerating(true);
    setRegenError(null);
    setSaveError(null);
    try {
      const response = await apiFetch<unknown>('/api/concepts/generate', {
        method: 'POST',
        body: { noteId },
      });
      if (!response.ok) {
        const tone = response.error.code === 'notes_too_vague' ? 'warning' : 'danger';
        setRegenError({ message: response.error.message, tone });
        toast.error(
          response.error.code === 'rate_limited'
            ? 'Generation limit reached'
            : 'Could not regenerate the lesson',
          { description: response.error.message },
        );
        return;
      }
      const parsed = generateLessonResponseSchema.safeParse(response.data);
      if (!parsed.success) {
        setRegenError({
          message: 'The AI returned an unexpected draft. Please try again.',
          tone: 'danger',
        });
        toast.error('Could not regenerate the lesson');
        return;
      }
      setDraft(parsed.data.draft);
      setErrors({});
      setMode('view');
      setDirection(1);
      setSlideIndex(0);
      toast.success('New draft ready.', {
        description: isSaved
          ? 'Read it through, then choose Save changes to replace the lesson.'
          : 'Read it through, then save it to keep it.',
      });
    } finally {
      regenLock.current = false;
      setRegenerating(false);
    }
  }

  // ---- confirm dialog content --------------------------------------------

  const confirmContent: Record<
    ConfirmKind,
    { title: string; description: string; confirmLabel: string; danger?: boolean }
  > = {
    'discard-draft': {
      title: 'Discard this draft?',
      description: 'This lesson has not been saved. You will need to generate it again.',
      confirmLabel: 'Discard draft',
      danger: true,
    },
    'discard-changes': {
      title: 'Discard your changes?',
      description: 'Your edits since the last save will be lost. The saved lesson stays as it was.',
      confirmLabel: 'Discard changes',
      danger: true,
    },
    'close-dirty': {
      title: 'Close without saving?',
      description: 'Your unsaved changes will be lost. The saved lesson stays as it was.',
      confirmLabel: 'Close without saving',
      danger: true,
    },
    regenerate: {
      title: 'Replace this draft with a new AI version?',
      description: 'Your current edits will be replaced by a fresh draft from the same note.',
      confirmLabel: 'Regenerate',
    },
  };

  // ---- slide rendering ----------------------------------------------------

  function renderReadSlide() {
    const Icon = slide.icon;

    if (slide.id !== 'quiz') {
      const key: TextSlideKey = slide.id;
      const config = TEXT_FIELD_CONFIG[key];
      return (
        <article className="rounded-2xl border border-border bg-surface p-5 sm:p-8">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/25 bg-accent/10 text-accent">
              <Icon className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Slide {slideIndex + 1} of {TOTAL_SLIDES}
              </p>
              <p className="text-sm font-medium text-foreground">{slide.label}</p>
            </div>
            <ListenButton
              className="ml-auto shrink-0"
              text={`${key === 'mainIdea' ? `${draft.conceptTitle}. ` : ''}${draft[key]}`}
              label={`slide ${slideIndex + 1}, ${slide.label}`}
            />
          </div>
          <div className="mt-5 sm:mt-6">
            {key === 'mainIdea' ? (
              <h2 className="mb-4 break-words text-2xl font-semibold leading-tight tracking-tight text-foreground sm:text-3xl">
                {draft.conceptTitle}
              </h2>
            ) : null}
            <p className="whitespace-pre-wrap break-words text-lg leading-relaxed text-[#DDDDE2] sm:text-xl sm:leading-relaxed">
              {draft[key]}
            </p>
          </div>
        </article>
      );
    }

    const { quiz } = draft;
    return (
      <article className="rounded-2xl border border-border bg-surface p-5 sm:p-8">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/25 bg-accent/10 text-accent">
            <Icon className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Slide {slideIndex + 1} of {TOTAL_SLIDES}
            </p>
            <p className="text-sm font-medium text-foreground">{slide.label}</p>
          </div>
          <ListenButton
            className="ml-auto shrink-0"
            text={`${quiz.question} ${quiz.options.join('. ')} ${quiz.explanation}`}
            label={`slide ${slideIndex + 1}, ${slide.label}`}
          />
        </div>

        <h2 className="mt-5 break-words text-xl font-semibold leading-snug tracking-tight text-foreground sm:text-2xl">
          {quiz.question}
        </h2>

        <ol className="mt-5 space-y-2.5">
          {quiz.options.map((option, index) => {
            const isCorrect = index === quiz.correctIndex;
            return (
              <li
                key={index}
                className={cn(
                  'flex items-start gap-3 rounded-xl border px-3.5 py-3 text-[15px] leading-relaxed sm:text-base',
                  isCorrect
                    ? 'border-success/40 bg-success/10 text-foreground'
                    : 'border-border bg-surface-elevated/40 text-[#C9C9CF]',
                )}
              >
                <span
                  className={cn(
                    'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-xs font-semibold',
                    isCorrect
                      ? 'bg-success/20 text-success'
                      : 'bg-white/[0.06] text-muted-foreground',
                  )}
                  aria-hidden="true"
                >
                  {OPTION_LETTERS[index]}
                </span>
                <span className="min-w-0 flex-1 break-words">{option}</span>
                {isCorrect ? (
                  <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-success">
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    Correct
                  </span>
                ) : null}
              </li>
            );
          })}
        </ol>

        <div className="mt-4 rounded-xl border border-border bg-surface-elevated/50 p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Why
          </p>
          <p className="mt-1.5 whitespace-pre-wrap break-words text-[15px] leading-relaxed text-[#DDDDE2]">
            {quiz.explanation}
          </p>
        </div>
      </article>
    );
  }

  function renderEditSlide() {
    const Icon = slide.icon;

    if (slide.id !== 'quiz') {
      const key: TextSlideKey = slide.id;
      const config = TEXT_FIELD_CONFIG[key];
      const fieldError = errors[key];
      return (
        <div className="rounded-2xl border border-border bg-surface p-5 sm:p-8">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/25 bg-accent/10 text-accent">
              <Icon className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Editing slide {slideIndex + 1} of {TOTAL_SLIDES}
              </p>
              <p className="text-sm font-medium text-foreground">{slide.label}</p>
            </div>
          </div>

          <div className="mt-5 space-y-5">
            {key === 'mainIdea' ? (
              <div className="space-y-1.5">
                <Label htmlFor="edit-concept-title">Lesson title</Label>
                <Input
                  id="edit-concept-title"
                  value={draft.conceptTitle}
                  onChange={(event) => updateField('conceptTitle', event.target.value)}
                  maxLength={200}
                  placeholder="A short, memorable title"
                  autoComplete="off"
                  aria-invalid={errors.conceptTitle ? true : undefined}
                  aria-describedby={errors.conceptTitle ? 'edit-concept-title-error' : undefined}
                />
                {errors.conceptTitle ? (
                  <p id="edit-concept-title-error" role="alert" className="text-[13px] text-danger">
                    {errors.conceptTitle}
                  </p>
                ) : null}
              </div>
            ) : null}

            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-3">
                <Label htmlFor={`edit-${key}`}>{config.prompt}</Label>
                <span className="text-xs tabular-nums text-muted-foreground" aria-hidden="true">
                  {draft[key].length}/4000
                </span>
              </div>
              <Textarea
                id={`edit-${key}`}
                value={draft[key]}
                onChange={(event) => updateField(key, event.target.value)}
                maxLength={4000}
                rows={6}
                placeholder={config.placeholder}
                className="min-h-[150px] text-base leading-relaxed"
                aria-invalid={fieldError ? true : undefined}
                aria-describedby={fieldError ? `edit-${key}-error` : undefined}
              />
              {fieldError ? (
                <p id={`edit-${key}-error`} role="alert" className="text-[13px] text-danger">
                  {fieldError}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      );
    }

    const quizError =
      errors['quiz.question'] ??
      errors.quiz ??
      errors['quiz.options'] ??
      errors['quiz.correctIndex'] ??
      errors['quiz.explanation'];
    return (
      <div className="rounded-2xl border border-border bg-surface p-5 sm:p-8">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/25 bg-accent/10 text-accent">
            <Icon className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Editing slide {slideIndex + 1} of {TOTAL_SLIDES}
            </p>
            <p className="text-sm font-medium text-foreground">{slide.label}</p>
          </div>
        </div>

        <div className="mt-5 space-y-5">
          <div className="space-y-1.5">
            <Label htmlFor="edit-quiz-question">Question</Label>
            <Textarea
              id="edit-quiz-question"
              value={draft.quiz.question}
              onChange={(event) => {
                updateQuiz({ question: event.target.value });
                clearQuizError('quiz.question');
                clearQuizError('quiz');
              }}
              maxLength={1000}
              rows={2}
              placeholder="Ask a question that checks understanding, not memory"
              className="min-h-[72px] text-base leading-relaxed"
              aria-invalid={errors['quiz.question'] ? true : undefined}
              aria-describedby={errors['quiz.question'] ? 'edit-quiz-question-error' : undefined}
            />
            {errors['quiz.question'] ? (
              <p id="edit-quiz-question-error" role="alert" className="text-[13px] text-danger">
                {errors['quiz.question']}
              </p>
            ) : null}
          </div>

          <fieldset className="space-y-2" aria-describedby={quizError ? 'edit-quiz-error' : undefined}>
            <legend className="text-sm font-medium text-foreground">
              Answers{' '}
              <span className="font-normal text-muted-foreground">
                (select the radio button next to the correct one)
              </span>
            </legend>
            <div className="space-y-2">
              {draft.quiz.options.map((option, index) => {
                const letter = OPTION_LETTERS[index];
                const isCorrect = draft.quiz.correctIndex === index;
                return (
                  <div
                    key={index}
                    className={cn(
                      'flex items-center gap-2.5 rounded-lg border px-2.5 py-1.5 transition-colors',
                      isCorrect
                        ? 'border-success/40 bg-success/[0.06]'
                        : 'border-border bg-surface-elevated/30',
                    )}
                  >
                    <input
                      type="radio"
                      name="quiz-correct-option"
                      id={`quiz-correct-${index}`}
                      checked={isCorrect}
                      onChange={() => {
                        updateQuiz({ correctIndex: index });
                        clearQuizError('quiz.correctIndex');
                        clearQuizError('quiz');
                      }}
                      className="h-4 w-4 shrink-0 cursor-pointer accent-[#20B8CD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                    />
                    <label
                      htmlFor={`quiz-correct-${index}`}
                      className="w-5 shrink-0 cursor-pointer text-xs font-semibold text-muted-foreground"
                      title={`Mark option ${letter} as the correct answer`}
                    >
                      {letter}
                      <span className="sr-only"> is the correct answer</span>
                    </label>
                    <Input
                      value={option}
                      onChange={(event) => {
                        const next = [...draft.quiz.options] as [
                          string,
                          string,
                          string,
                          string,
                        ];
                        next[index] = event.target.value;
                        updateQuiz({ options: next });
                        clearQuizError('quiz.options');
                        clearQuizError('quiz');
                      }}
                      maxLength={300}
                      placeholder={`Option ${letter}`}
                      aria-label={`Option ${letter} text`}
                      aria-invalid={errors['quiz.options'] || errors.quiz ? true : undefined}
                      className="h-9 flex-1 border-transparent bg-transparent px-2 focus-visible:border-primary/60"
                    />
                  </div>
                );
              })}
            </div>
            {errors['quiz.options'] || errors.quiz ? (
              <p id="edit-quiz-error" role="alert" className="text-[13px] text-danger">
                {errors['quiz.options'] ?? errors.quiz}
              </p>
            ) : null}
            {errors['quiz.correctIndex'] ? (
              <p role="alert" className="text-[13px] text-danger">
                {errors['quiz.correctIndex']}
              </p>
            ) : null}
          </fieldset>

          <div className="space-y-1.5">
            <Label htmlFor="edit-quiz-explanation">Explanation</Label>
            <Textarea
              id="edit-quiz-explanation"
              value={draft.quiz.explanation}
              onChange={(event) => {
                updateQuiz({ explanation: event.target.value });
                clearQuizError('quiz.explanation');
                clearQuizError('quiz');
              }}
              maxLength={2000}
              rows={3}
              placeholder="Explain why the correct answer is right"
              className="min-h-[96px] text-base leading-relaxed"
              aria-invalid={errors['quiz.explanation'] ? true : undefined}
              aria-describedby={
                errors['quiz.explanation'] ? 'edit-quiz-explanation-error' : undefined
              }
            />
            {errors['quiz.explanation'] ? (
              <p
                id="edit-quiz-explanation-error"
                role="alert"
                className="text-[13px] text-danger"
              >
                {errors['quiz.explanation']}
              </p>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  const confirmInfo = confirm ? confirmContent[confirm] : null;
  const showSaveForSaved = dirty || mode === 'edit';

  return (
    <DialogPrimitive.Root open onOpenChange={handleOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-50 flex h-[100dvh] w-screen flex-col overflow-hidden bg-background focus:outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0"
        >
          <DialogPrimitive.Title className="sr-only">
            {isSaved ? 'Lesson:' : 'Lesson draft:'} {draft.conceptTitle || 'Untitled lesson'}
          </DialogPrimitive.Title>

          {/* Header */}
          <header className="flex shrink-0 items-center gap-3 border-b border-border bg-surface/60 px-4 py-3 sm:px-6">
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <span className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-surface-elevated text-accent sm:flex">
                {isSaved ? (
                  <Check className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Pencil className="h-4 w-4" aria-hidden="true" />
                )}
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  {isSaved ? 'Saved lesson' : 'New draft'}
                  {dirty ? ' · Unsaved changes' : ''}
                </p>
                <p className="truncate text-sm font-medium text-foreground">{bookTitle}</p>
              </div>
            </div>

            {/* Progress dots */}
            <div
              role="group"
              aria-label="Lesson progress"
              className="flex shrink-0 items-center gap-0.5 sm:gap-1"
            >
              {SLIDES.map((item, index) => {
                const active = index === slideIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => goToSlide(index)}
                    aria-label={`Go to slide ${index + 1}: ${item.label}`}
                    aria-current={active ? 'step' : undefined}
                    className="group flex h-8 items-center justify-center rounded-full px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'h-2.5 rounded-full transition-all duration-200',
                        active
                          ? 'w-7 bg-primary'
                          : index < slideIndex
                            ? 'w-2.5 bg-primary/50 group-hover:bg-primary/70'
                            : 'w-2.5 bg-white/15 group-hover:bg-white/30',
                      )}
                    />
                  </button>
                );
              })}
            </div>

            <div className="flex flex-1 justify-end">
              <button
                type="button"
                onClick={requestClose}
                aria-label="Close lesson viewer"
                disabled={busy}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-50"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          </header>

          {/* Slide area */}
          <div className="scrollbar-thin relative min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col justify-center px-4 py-6 sm:px-6 sm:py-10">
              {!isSaved && !dirty && mode === 'view' ? (
                <p className="mb-4 flex items-start gap-2 rounded-lg border border-accent/20 bg-accent/[0.06] px-3.5 py-2.5 text-[13px] leading-relaxed text-[#BFEAF1]">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                  <span>
                    This is a draft. Edit any slide, then save it to schedule reviews on Day 1,
                    Day 7 and Day 30.
                  </span>
                </p>
              ) : null}
              {isSaved && dirty && mode === 'view' ? (
                <p className="mb-4 flex items-start gap-2 rounded-lg border border-warning/25 bg-warning/[0.07] px-3.5 py-2.5 text-[13px] leading-relaxed text-warning">
                  <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    This is a new AI draft for a saved lesson. Choose Save changes to replace the
                    lesson, or Discard changes to go back to the saved version.
                  </span>
                </p>
              ) : null}

              <AnimatePresence mode="wait" custom={direction} initial={false}>
                <motion.div
                  key={slideIndex}
                  custom={direction}
                  variants={slideVariants}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  transition={{ duration: 0.16, ease: 'easeOut' }}
                >
                  {mode === 'edit' ? renderEditSlide() : renderReadSlide()}
                </motion.div>
              </AnimatePresence>

              <p className="mt-4 text-center text-xs text-muted-foreground/80">
                Tip: use the left and right arrow keys to move between slides.
              </p>
            </div>
          </div>

          {/* Footer */}
          <footer className="shrink-0 border-t border-border bg-surface/80 px-4 py-3 pb-safe sm:px-6 sm:py-4">
            <div className="mx-auto w-full max-w-3xl">
              {regenError ? (
                <div
                  role="alert"
                  className={cn(
                    'mb-3 flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm leading-relaxed',
                    regenError.tone === 'warning'
                      ? 'border-warning/30 bg-warning/10 text-warning'
                      : 'border-danger/30 bg-danger/10 text-danger',
                  )}
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{regenError.message}</span>
                  <button
                    type="button"
                    onClick={() => setRegenError(null)}
                    aria-label="Dismiss message"
                    className="ml-auto shrink-0 rounded p-0.5 opacity-80 transition-opacity hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              ) : null}
              {saveError ? (
                <div
                  role="alert"
                  className="mb-3 flex items-start gap-2.5 rounded-lg border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-sm leading-relaxed text-danger"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{saveError}</span>
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={goPrev}
                    disabled={slideIndex === 0}
                    aria-label="Previous slide"
                  >
                    <ArrowLeft aria-hidden="true" />
                    <span className="hidden sm:inline">Back</span>
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={goNext}
                    disabled={slideIndex === TOTAL_SLIDES - 1}
                    aria-label="Next slide"
                  >
                    <span className="hidden sm:inline">Next</span>
                    <ArrowRight aria-hidden="true" />
                  </Button>
                  <span className="ml-1 text-xs tabular-nums text-muted-foreground" aria-hidden="true">
                    {slideIndex + 1} / {TOTAL_SLIDES}
                  </span>
                </div>

                <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                  {!isSaved ? (
                    <>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={handleDiscard}
                        disabled={busy}
                        className="text-muted-foreground hover:text-foreground"
                      >
                        Discard
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={handleRegenerateClick}
                        disabled={busy || !canRegenerate}
                      >
                        {regenerating ? (
                          <Loader2 className="animate-spin" aria-hidden="true" />
                        ) : (
                          <RefreshCw aria-hidden="true" />
                        )}
                        <span>{regenerating ? 'Regenerating...' : 'Regenerate'}</span>
                      </Button>
                      {mode === 'view' ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setMode('edit')}
                          disabled={busy}
                        >
                          <Pencil aria-hidden="true" />
                          Edit
                        </Button>
                      ) : (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setMode('view')}
                          disabled={busy}
                        >
                          <Eye aria-hidden="true" />
                          Preview
                        </Button>
                      )}
                      <Button size="sm" onClick={handleSave} disabled={busy}>
                        {saving ? (
                          <Loader2 className="animate-spin" aria-hidden="true" />
                        ) : (
                          <Save aria-hidden="true" />
                        )}
                        {saving ? 'Saving...' : 'Save lesson'}
                      </Button>
                    </>
                  ) : showSaveForSaved ? (
                    <>
                      {dirty ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={handleDiscard}
                          disabled={busy}
                          className="text-muted-foreground hover:text-foreground"
                        >
                          Discard changes
                        </Button>
                      ) : null}
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={handleRegenerateClick}
                        disabled={busy || !canRegenerate}
                        title={
                          !canRegenerate
                            ? 'The note this lesson came from was deleted, so it cannot be regenerated.'
                            : undefined
                        }
                      >
                        {regenerating ? (
                          <Loader2 className="animate-spin" aria-hidden="true" />
                        ) : (
                          <RefreshCw aria-hidden="true" />
                        )}
                        <span>{regenerating ? 'Regenerating...' : 'Regenerate'}</span>
                      </Button>
                      {mode === 'view' ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setMode('edit')}
                          disabled={busy}
                        >
                          <Pencil aria-hidden="true" />
                          Edit
                        </Button>
                      ) : (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setMode('view')}
                          disabled={busy}
                        >
                          <Eye aria-hidden="true" />
                          Preview
                        </Button>
                      )}
                      <Button size="sm" onClick={handleSave} disabled={busy}>
                        {saving ? (
                          <Loader2 className="animate-spin" aria-hidden="true" />
                        ) : (
                          <Save aria-hidden="true" />
                        )}
                        {saving ? 'Saving...' : 'Save changes'}
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={handleRegenerateClick}
                        disabled={busy || !canRegenerate}
                        title={
                          !canRegenerate
                            ? 'The note this lesson came from was deleted, so it cannot be regenerated.'
                            : undefined
                        }
                      >
                        {regenerating ? (
                          <Loader2 className="animate-spin" aria-hidden="true" />
                        ) : (
                          <RefreshCw aria-hidden="true" />
                        )}
                        <span>{regenerating ? 'Regenerating...' : 'Regenerate'}</span>
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setMode('edit')}
                        disabled={busy}
                      >
                        <Pencil aria-hidden="true" />
                        Edit
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={requestClose}
                        disabled={busy}
                        className="text-muted-foreground hover:text-foreground"
                      >
                        Close
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </footer>

          {/* Confirm overlay (kept inside the dialog so focus stays trapped) */}
          {confirm && confirmInfo ? (
            <div
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="viewer-confirm-title"
              aria-describedby="viewer-confirm-description"
              className="absolute inset-0 z-10 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
              onKeyDown={(event) => {
                // Keep Tab cycling between the two buttons while the confirmation is open.
                if (event.key !== 'Tab') return;
                event.preventDefault();
                const cancelButton = confirmCancelRef.current;
                const actionButton = confirmActionRef.current;
                if (event.shiftKey) {
                  const current =
                    document.activeElement === cancelButton ? actionButton : cancelButton;
                  current?.focus();
                } else {
                  const current =
                    document.activeElement === actionButton ? cancelButton : actionButton;
                  current?.focus();
                }
              }}
            >
              <div className="w-full max-w-sm rounded-xl border border-border bg-surface p-5 shadow-2xl sm:p-6">
                <h2
                  id="viewer-confirm-title"
                  className="text-lg font-semibold tracking-tight text-foreground"
                >
                  {confirmInfo.title}
                </h2>
                <p
                  id="viewer-confirm-description"
                  className="mt-2 text-sm leading-relaxed text-muted-foreground"
                >
                  {confirmInfo.description}
                </p>
                <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <Button
                    ref={confirmCancelRef}
                    variant="secondary"
                    size="sm"
                    autoFocus
                    onClick={() => setConfirm(null)}
                  >
                    Keep editing
                  </Button>
                  <Button
                    ref={confirmActionRef}
                    variant={confirmInfo.danger ? 'destructive' : 'default'}
                    size="sm"
                    onClick={handleConfirmAction}
                  >
                    {confirmInfo.confirmLabel}
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
