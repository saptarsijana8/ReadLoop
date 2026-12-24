'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  Check,
  Library,
  Loader2,
  MoreHorizontal,
  Plus,
  Search,
  SearchX,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { BookCover } from '@/components/book-cover';
import { BookForm } from '@/components/books/book-form';
import { EmptyState } from '@/components/empty-state';
import { RetentionBadge } from '@/components/retention-ring';
import { StatusBadge } from '@/components/status-badge';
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { apiFetch } from '@/lib/api-client';
import type { ShelfBook } from '@/lib/data';
import { cn } from '@/lib/utils';
import { BOOK_STATUSES, STATUS_LABELS } from '@/lib/validation';
import type { BookStatus } from '@/types/database';

interface ShelfClientProps {
  initialBooks: ShelfBook[];
}

type FilterValue = 'all' | BookStatus;
type SortValue = 'recent' | 'title';

const FILTER_OPTIONS: Array<{ value: FilterValue; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'want_to_read', label: 'Want to read' },
  { value: 'reading', label: 'Reading' },
  { value: 'finished', label: 'Finished' },
];

export function ShelfClient({ initialBooks }: ShelfClientProps) {
  const router = useRouter();
  const [books, setBooks] = React.useState<ShelfBook[]>(initialBooks);
  const [filter, setFilter] = React.useState<FilterValue>('all');
  const [query, setQuery] = React.useState('');
  const [sort, setSort] = React.useState<SortValue>('recent');

  const [addOpen, setAddOpen] = React.useState(false);
  const [deleteTarget, setDeleteTarget] = React.useState<ShelfBook | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const [busyBookId, setBusyBookId] = React.useState<string | null>(null);

  // Keep local state in sync after router.refresh() delivers new server data.
  React.useEffect(() => {
    React.startTransition(() => setBooks(initialBooks));
  }, [initialBooks]);

  const counts = React.useMemo(() => {
    const base: Record<FilterValue, number> = {
      all: books.length,
      want_to_read: 0,
      reading: 0,
      finished: 0,
    };
    for (const book of books) base[book.status] += 1;
    return base;
  }, [books]);

  const visibleBooks = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = books.filter((book) => {
      if (filter !== 'all' && book.status !== filter) return false;
      if (!q) return true;
      return (
        book.title.toLowerCase().includes(q) || book.author.toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      if (sort === 'title') {
        return a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
      }
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [books, filter, query, sort]);

  async function handleStatusChange(book: ShelfBook, nextStatus: BookStatus) {
    if (nextStatus === book.status || busyBookId) return;
    const previous = book.status;
    setBusyBookId(book.id);
    setBooks((current) =>
      current.map((item) => (item.id === book.id ? { ...item, status: nextStatus } : item)),
    );

    const response = await apiFetch(`/api/books/${book.id}`, {
      method: 'PATCH',
      body: { status: nextStatus },
    });

    setBusyBookId(null);
    if (!response.ok) {
      setBooks((current) =>
        current.map((item) => (item.id === book.id ? { ...item, status: previous } : item)),
      );
      toast.error('Could not update the status', { description: response.error.message });
      return;
    }

    toast.success(`Moved "${book.title}" to ${STATUS_LABELS[nextStatus]}.`);
    router.refresh();
  }

  async function handleDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    const response = await apiFetch(`/api/books/${deleteTarget.id}`, { method: 'DELETE' });
    setDeleting(false);

    if (!response.ok) {
      toast.error('Could not delete the book', { description: response.error.message });
      return;
    }

    const removed = deleteTarget;
    setBooks((current) => current.filter((item) => item.id !== removed.id));
    setDeleteTarget(null);
    toast.success(`"${removed.title}" was deleted.`);
    router.refresh();
  }

  function clearFilters() {
    setFilter('all');
    setQuery('');
    setSort('recent');
  }

  return (
    <div className="space-y-6">
      {/* Page header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Shelf</h1>
          <p className="mt-1.5 max-w-xl text-[15px] leading-relaxed text-muted-foreground">
            Every book you are reading, plus the lessons you have kept from it.
          </p>
        </div>
        <Button onClick={() => setAddOpen(true)} className="hidden sm:inline-flex sm:w-auto">
          <Plus aria-hidden="true" />
          Add book
        </Button>
      </div>

      {books.length === 0 ? (
        <EmptyState
          icon={Library}
          title="Your shelf is empty"
          description="Add the first book you want to read or finish. Then save notes and turn them into five-slide lessons you will remember."
          action={
            <Button onClick={() => setAddOpen(true)}>
              <Plus aria-hidden="true" />
              Add your first book
            </Button>
          }
        />
      ) : (
        <>
          {/* Filters, search and sort */}
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div
              role="group"
              aria-label="Filter books by reading status"
              className="flex flex-wrap gap-1.5"
            >
              {FILTER_OPTIONS.map((option) => {
                const active = filter === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFilter(option.value)}
                    className={cn(
                      'inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                      active
                        ? 'border-accent/40 bg-accent/10 text-accent'
                        : 'border-border bg-surface text-muted-foreground hover:bg-white/[0.04] hover:text-foreground',
                    )}
                  >
                    {option.label}
                    <span className="text-xs tabular-nums opacity-80">{counts[option.value]}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative sm:w-64">
                <label htmlFor="shelf-search" className="sr-only">
                  Search your shelf by title or author
                </label>
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  id="shelf-search"
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search title or author"
                  className="pl-9"
                  autoComplete="off"
                />
              </div>
              <div className="sm:w-44">
                <label htmlFor="shelf-sort" className="sr-only">
                  Sort books
                </label>
                <Select value={sort} onValueChange={(value) => setSort(value as SortValue)}>
                  <SelectTrigger id="shelf-sort" aria-label="Sort books">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="recent">Recently added</SelectItem>
                    <SelectItem value="title">Title (A-Z)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          {visibleBooks.length === 0 ? (
            <EmptyState
              icon={SearchX}
              title="No books match"
              description="Try a different search or clear the filters to see your whole shelf again."
              action={
                <Button variant="secondary" onClick={clearFilters}>
                  Clear search and filters
                </Button>
              }
            />
          ) : (
            <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {visibleBooks.map((book) => {
                const busy = busyBookId === book.id;
                return (
                  <motion.li
                    key={book.id}
                    layout="position"
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.18, ease: 'easeOut' }}
                  >
                    <Card className="group relative flex h-full gap-3.5 p-3.5 transition-colors hover:border-white/[0.14] hover:bg-surface-elevated/40">
                      <Link
                        href={`/books/${book.id}`}
                        aria-label={`Open ${book.title}`}
                        className="relative h-[108px] w-[72px] shrink-0 overflow-hidden rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                      >
                        <BookCover
                          title={book.title}
                          coverUrl={book.cover_url}
                          className="h-full w-full"
                          sizes="72px"
                        />
                      </Link>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-1.5">
                          <div className="min-w-0 flex-1">
                            <Link
                              href={`/books/${book.id}`}
                              className="rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                            >
                              <h2 className="line-clamp-2 text-[15px] font-semibold leading-snug tracking-tight text-foreground">
                                {book.title}
                              </h2>
                            </Link>
                            <p className="mt-0.5 truncate text-[13px] text-muted-foreground">
                              {book.author}
                            </p>
                          </div>

                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                className="-mr-1 -mt-1 shrink-0 text-muted-foreground"
                                aria-label={`Actions for ${book.title}`}
                                disabled={busy}
                              >
                                {busy ? (
                                  <Loader2 className="animate-spin" aria-hidden="true" />
                                ) : (
                                  <MoreHorizontal aria-hidden="true" />
                                )}
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuLabel>Change status</DropdownMenuLabel>
                              {BOOK_STATUSES.map((status) => (
                                <DropdownMenuItem
                                  key={status}
                                  onSelect={() => handleStatusChange(book, status)}
                                  className={book.status === status ? 'text-accent' : undefined}
                                >
                                  <span className="flex h-4 w-4 items-center justify-center">
                                    {book.status === status ? (
                                      <Check aria-hidden="true" />
                                    ) : null}
                                  </span>
                                  {STATUS_LABELS[status]}
                                </DropdownMenuItem>
                              ))}
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                className="text-danger focus:bg-danger/10 focus:text-danger"
                                onSelect={() => setDeleteTarget(book)}
                              >
                                <Trash2 aria-hidden="true" />
                                Delete book
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>

                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                          <StatusBadge status={book.status} />
                          <RetentionBadge percent={book.retention.retentionPercent} />
                        </div>

                        <p
                          className="mt-2 truncate text-[13px] leading-relaxed text-muted-foreground"
                          title={book.reason}
                        >
                          {book.reason}
                        </p>
                      </div>
                    </Card>
                  </motion.li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {/* Floating add button (mobile) */}
      <Button
        onClick={() => setAddOpen(true)}
        aria-label="Add book"
        className="fixed bottom-24 right-4 z-40 h-14 w-14 rounded-full p-0 shadow-lg lg:hidden"
      >
        <Plus className="h-6 w-6" aria-hidden="true" />
      </Button>

      {/* Add book modal */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-xl p-5 sm:p-6">
          <DialogHeader>
            <DialogTitle>Add a book</DialogTitle>
            <DialogDescription>
              Search Open Library or type the details yourself. It takes about 20 seconds.
            </DialogDescription>
          </DialogHeader>
          <BookForm
            onSuccess={() => {
              setAddOpen(false);
              router.refresh();
            }}
            onCancel={() => setAddOpen(false)}
          />
        </DialogContent>
      </Dialog>

      {/* Delete confirmation */}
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
              This permanently deletes the book and everything saved with it:{' '}
              <span className="font-medium text-foreground">
                all notes, lessons and their 1, 7 and 30-day reviews
              </span>
              . This cannot be undone.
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
                  Delete book
                </>
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
