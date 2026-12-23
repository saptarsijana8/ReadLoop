'use client';

import Link from 'next/link';
import {
  BookOpen,
  CalendarCheck,
  Download,
  GraduationCap,
  Library,
  LogOut,
  Mail,
  StickyNote,
  Target,
} from 'lucide-react';
import { RetentionRing } from '@/components/retention-ring';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import type { AccountData } from '@/lib/data';
import { cn, formatShortDate, getInitial, pluralize, retentionColor } from '@/lib/utils';

interface AccountClientProps {
  data: AccountData;
  displayName: string;
  email: string;
  timeZone: string;
}

const INTERVAL_META: Record<number, { label: string; hint: string }> = {
  1: { label: 'Day 1', hint: 'Recall one day after learning' },
  7: { label: 'Day 7', hint: 'Recall one week later' },
  30: { label: 'Day 30', hint: 'Recall one month later' },
};

export function AccountClient({ data, displayName, email, timeZone }: AccountClientProps) {
  const { overall, intervals, profile } = data;
  const initial = getInitial(displayName);
  const memberSince = profile?.created_at
    ? formatShortDate(profile.created_at, timeZone)
    : null;

  const stats = [
    { label: 'Books', value: data.bookCount, icon: Library },
    { label: 'Notes', value: data.noteCount, icon: StickyNote },
    { label: 'Lessons', value: data.conceptCount, icon: GraduationCap },
    { label: 'Reviews answered', value: data.answeredCount, icon: CalendarCheck },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Account</h1>
        <p className="mt-1.5 max-w-xl text-[15px] leading-relaxed text-muted-foreground">
          Your profile, retention scores and review history.
        </p>
      </div>

      {/* Profile */}
      <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex min-w-0 items-center gap-4">
          <span
            aria-hidden="true"
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-primary text-xl font-semibold text-primary-foreground"
          >
            {initial}
          </span>
          <div className="min-w-0">
            <p className="truncate text-lg font-semibold tracking-tight text-foreground">
              {displayName}
            </p>
            <p className="mt-0.5 flex items-center gap-1.5 truncate text-sm text-muted-foreground">
              <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{email}</span>
            </p>
            {memberSince ? (
              <p className="mt-0.5 text-xs text-muted-foreground">Reading with ReadLoop since {memberSince}</p>
            ) : null}
          </div>
        </div>
        {/* Sign out (POST so prefetching or an image cannot trigger it) */}
        <form action="/auth/signout" method="post" className="shrink-0">
          <Button type="submit" variant="destructive-outline" className="w-full sm:w-auto">
            <LogOut aria-hidden="true" />
            Sign out
          </Button>
        </form>
      </Card>

      {/* Overall retention + stats */}
      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="p-5 sm:p-6 lg:col-span-2">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold tracking-tight">Overall retention</h2>
              <p className="mt-0.5 text-sm text-muted-foreground">
                Correct answers across all reviews
              </p>
            </div>
            <Target className="h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
          </div>

          <div className="mt-5 flex flex-col items-center gap-4 text-center">
            <RetentionRing
              percent={overall.retentionPercent}
              size="lg"
              label={
                overall.retentionPercent === null
                  ? 'Overall retention: no quizzes yet'
                  : `Overall retention ${overall.retentionPercent} percent`
              }
            />
            {overall.retentionPercent === null ? (
              <>
                <p className="text-sm font-medium text-foreground">No quizzes yet</p>
                <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
                  Answer your first due review on the Today page and your retention score will
                  appear here.
                </p>
                <Button asChild variant="secondary" size="sm">
                  <Link href="/today">
                    <CalendarCheck aria-hidden="true" />
                    Go to Today
                  </Link>
                </Button>
              </>
            ) : (
              <>
                <p className="text-2xl font-semibold tabular-nums tracking-tight text-foreground">
                  {overall.correctCount} of {overall.answeredCount} correct
                </p>
                <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
                  Retention is correct answers divided by answered reviews, rounded to the nearest
                  whole number.
                </p>
              </>
            )}
          </div>
        </Card>

        <Card className="p-5 sm:p-6 lg:col-span-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold tracking-tight">Accuracy by review interval</h2>
              <p className="mt-0.5 text-sm text-muted-foreground">
                How well ideas stick after 1, 7 and 30 days
              </p>
            </div>
            <BookOpen className="h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
          </div>

          <ul className="mt-5 space-y-5">
            {intervals.map((interval) => {
              const meta = INTERVAL_META[interval.intervalDays] ?? {
                label: `Day ${interval.intervalDays}`,
                hint: '',
              };
              const percent = interval.retentionPercent;
              const color = retentionColor(percent);
              return (
                <li key={interval.intervalDays}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <div className="flex items-baseline gap-2">
                      <span className="text-sm font-semibold text-foreground">{meta.label}</span>
                      <span className="text-xs text-muted-foreground">{meta.hint}</span>
                    </div>
                    <span
                      className={cn(
                        'text-sm font-semibold tabular-nums',
                        percent === null ? 'text-muted-foreground' : color.textClass,
                      )}
                    >
                      {percent === null ? 'No quizzes yet' : `${percent}%`}
                    </span>
                  </div>
                  <div
                    className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white/[0.06]"
                    aria-hidden="true"
                  >
                    <div
                      className="h-full rounded-full transition-[width] duration-700 ease-out"
                      style={{
                        width: `${percent === null ? 0 : Math.max(0, Math.min(100, percent))}%`,
                        backgroundColor: percent === null ? 'transparent' : color.hex,
                      }}
                    />
                  </div>
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    {percent === null
                      ? 'No answered reviews at this interval yet'
                      : `${interval.correctCount} of ${interval.answeredCount} correct`}
                  </p>
                </li>
              );
            })}
          </ul>

          <p className="mt-5 border-t border-border pt-4 text-xs leading-relaxed text-muted-foreground">
            These scores are calculated by the database from your own review history.
          </p>
        </Card>
      </div>

      {/* Library stats */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <Card key={stat.label} className="p-4">
              <div className="flex items-center gap-2 text-muted-foreground">
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <p className="text-[11px] font-medium uppercase tracking-wider">{stat.label}</p>
              </div>
              <p className="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-foreground">
                {stat.value}
              </p>
            </Card>
          );
        })}
      </div>

      {/* Export */}
      <Card className="p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-base font-semibold tracking-tight">Export your results</h2>
            <p className="mt-1 max-w-xl text-sm leading-relaxed text-muted-foreground">
              Download a CSV of every answered review: book, lesson, interval, due date, answered
              date and result (UTC timestamps).{' '}
              {data.exportRowCount === 0
                ? 'You will be able to export once you have answered your first review.'
                : `Includes ${data.exportRowCount} answered ${pluralize(data.exportRowCount, 'review')}.`}
            </p>
          </div>
          <div className="shrink-0">
            {data.exportRowCount === 0 ? (
              <Button variant="secondary" disabled className="w-full sm:w-auto">
                <Download aria-hidden="true" />
                Nothing to export yet
              </Button>
            ) : (
              <Button asChild variant="secondary" className="w-full sm:w-auto">
                <a href="/api/account/export" download="readloop-results.csv">
                  <Download aria-hidden="true" />
                  Export CSV
                </a>
              </Button>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
