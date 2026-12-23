import type { Metadata } from 'next';
import { TodayClient } from '@/components/today/today-client';
import { getUserTimeZone, requirePageUser } from '@/lib/auth';
import { getTodayData } from '@/lib/data';

export const metadata: Metadata = {
  title: 'Today',
  description: 'Your due Day 1, 7 and 30-day reviews for today.',
};

export const dynamic = 'force-dynamic';

export default async function TodayPage() {
  const user = await requirePageUser();
  const data = await getTodayData(user.id, await getUserTimeZone());

  return <TodayClient data={data} />;
}
