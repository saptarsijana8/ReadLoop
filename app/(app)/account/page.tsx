import type { Metadata } from 'next';
import { AccountClient } from '@/components/account/account-client';
import { getUserTimeZone, requirePageUser } from '@/lib/auth';
import { getAccountData } from '@/lib/data';
import { getDisplayName } from '@/lib/utils';

export const metadata: Metadata = {
  title: 'Account',
  description: 'Your retention scores, review accuracy by interval and CSV export.',
};

export const dynamic = 'force-dynamic';

export default async function AccountPage() {
  const user = await requirePageUser();
  const data = await getAccountData(user.id);
  const email = user.email ?? '';
  const displayName = getDisplayName(data.profile?.display_name, email);

  return (
    <AccountClient
      data={data}
      displayName={displayName}
      email={email}
      timeZone={await getUserTimeZone()}
    />
  );
}
