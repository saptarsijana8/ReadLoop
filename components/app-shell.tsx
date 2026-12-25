'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CalendarCheck, Compass, Library, Plus, User } from 'lucide-react';
import { Logo } from '@/components/logo';
import { cn } from '@/lib/utils';

const NAV_ITEMS = [
  { href: '/discover', label: 'Discover', icon: Compass },
  { href: '/shelf', label: 'Shelf', icon: Library },
  { href: '/today', label: 'Today', icon: CalendarCheck },
  { href: '/books/new', label: 'Add book', icon: Plus },
  { href: '/account', label: 'Account', icon: User },
] as const;

const MOBILE_NAV_ITEMS = NAV_ITEMS.filter((item) => item.href !== '/books/new');

function isActive(pathname: string, href: string): boolean {
  if (href === '/shelf') {
    return (
      pathname === '/shelf' ||
      (pathname.startsWith('/books/') && pathname !== '/books/new')
    );
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Desktop sidebar + mobile bottom tab bar around the protected app pages. */
export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? '';

  return (
    <div className="min-h-screen bg-background">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 flex-col border-r border-border bg-[#0E0E10] px-4 py-6 lg:flex">
        <div className="px-2">
          <Logo />
        </div>
        <nav aria-label="Primary" className="mt-8 flex flex-col gap-1">
          {NAV_ITEMS.map((item) => {
            const active = isActive(pathname, item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex items-center gap-3 rounded-lg px-3 py-2.5 text-[15px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-[#0E0E10]',
                  active
                    ? 'bg-accent/10 text-accent'
                    : 'text-muted-foreground hover:bg-white/[0.04] hover:text-foreground',
                )}
              >
                <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <p className="mt-auto px-3 text-xs leading-relaxed text-muted-foreground/80">
          Read more.
          <br />
          Remember more.
        </p>
      </aside>

      <div className="lg:pl-60">
        {/* Mobile top bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center border-b border-border bg-background/90 px-4 backdrop-blur lg:hidden">
          <Logo />
        </header>

        <main
          id="main-content"
          className="mx-auto w-full max-w-content px-4 pb-28 pt-6 sm:px-6 lg:px-10 lg:pb-16 lg:pt-10"
        >
          {children}
        </main>
      </div>

      {/* Mobile bottom tab bar */}
      <nav
        aria-label="Primary"
        className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-border bg-[#0E0E10]/95 backdrop-blur lg:hidden"
      >
        <ul className="grid grid-cols-4">
          {MOBILE_NAV_ITEMS.map((item) => {
            const active = isActive(pathname, item.href);
            const Icon = item.icon;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex flex-col items-center justify-center gap-1 px-1 py-2.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                    active ? 'text-accent' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Icon className="h-5 w-5" aria-hidden="true" />
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
