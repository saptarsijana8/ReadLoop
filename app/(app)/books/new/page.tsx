import type { Metadata } from 'next';
import { NewBookClient } from '@/components/books/new-book-client';

export const metadata: Metadata = {
  title: 'Add a book',
  description: 'Search Open Library or add a book manually to your ReadLoop shelf.',
};

export default function NewBookPage() {
  return <NewBookClient />;
}
