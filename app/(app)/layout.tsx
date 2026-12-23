import { AppShell } from '@/components/app-shell';
import { requirePageUser } from '@/lib/auth';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Defence in depth: the middleware already redirects signed-out visitors.
  await requirePageUser();
  return <AppShell>{children}</AppShell>;
}
