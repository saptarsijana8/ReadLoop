import type { Metadata } from 'next';
import { DiscoverClient } from '@/components/discover/discover-client';

export const metadata: Metadata = {
  title: 'Discover',
  description: 'Find your next real book from your mood, interests and reading time.',
};

export const dynamic = 'force-dynamic';

export default function DiscoverPage() {
  return <DiscoverClient />;
}
