'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { BookForm } from '@/components/books/book-form';
import { Card } from '@/components/ui/card';
import type { BookRow } from '@/types/database';

/** Full-page version of the add-book form (linked from the mobile + nav tab). */
export function NewBookClient() {
  const router = useRouter();

  function handleSuccess(book: BookRow) {
    router.push(`/books/${book.id}`);
    router.refresh();
  }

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
        <h1 className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl">Add a book</h1>
        <p className="mt-1.5 max-w-xl text-[15px] leading-relaxed text-muted-foreground">
          Search Open Library or type the details yourself. Next you will add a note and turn it
          into your first five-slide lesson.
        </p>
      </div>

      <Card className="max-w-2xl p-5 sm:p-6">
        <BookForm onSuccess={handleSuccess} />
      </Card>
    </div>
  );
}
