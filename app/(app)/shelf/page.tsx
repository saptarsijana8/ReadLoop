import type { Metadata } from 'next';
import { ShelfClient } from '@/components/shelf/shelf-client';
import { requirePageUser } from '@/lib/auth';
import { getShelfBooks } from '@/lib/data';

export const metadata: Metadata = {
  title: 'Shelf',
  description: 'Your ReadLoop shelf: status, retention score and notes for every book.',
};

export const dynamic = 'force-dynamic';

export default async function ShelfPage() {
  const user = await requirePageUser();
  const books = await getShelfBooks(user.id);

  return <ShelfClient initialBooks={books} />;
}
