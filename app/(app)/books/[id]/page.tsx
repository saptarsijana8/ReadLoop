import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { BookDetailClient } from '@/components/books/book-detail-client';
import { getUserTimeZone, requirePageUser } from '@/lib/auth';
import { getBookDetails } from '@/lib/data';
import { isUuid } from '@/lib/rpc-errors';

export const metadata: Metadata = {
  title: 'Book',
  description: 'Notes, AI lessons and retention for this book on your ReadLoop shelf.',
};

export const dynamic = 'force-dynamic';

interface BookPageProps {
  params: Promise<{ id: string }>;
}

export default async function BookPage({ params }: BookPageProps) {
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const user = await requirePageUser();
  const details = await getBookDetails(user.id, id);
  if (!details) notFound();

  return (
    <BookDetailClient
      book={details.book}
      notes={details.notes}
      concepts={details.concepts}
      retention={details.retention}
      nowIso={new Date().toISOString()}
      timeZone={await getUserTimeZone()}
    />
  );
}
