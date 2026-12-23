import { Skeleton } from '@/components/ui/skeleton';

export default function TodayLoading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading today&apos;s reviews...</span>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2.5">
          <Skeleton className="h-3 w-40" />
          <Skeleton className="h-8 w-28" />
          <Skeleton className="h-4 w-72 max-w-full" />
        </div>
        <div className="grid grid-cols-3 gap-2 sm:flex">
          {[0, 1, 2].map((item) => (
            <div
              key={item}
              className="rounded-xl border border-border bg-surface px-3 py-2.5 sm:px-4 sm:py-3"
            >
              <Skeleton className="h-3 w-16" />
              <Skeleton className="mt-1.5 h-7 w-8" />
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-border bg-surface p-5 sm:p-7">
        <Skeleton className="h-1 w-full rounded-full" />
        <div className="mt-4 flex items-center justify-between gap-2">
          <Skeleton className="h-5 w-28 rounded-full" />
          <Skeleton className="h-3 w-24" />
        </div>
        <Skeleton className="mt-5 h-3 w-52" />
        <Skeleton className="mt-3 h-7 w-full sm:w-4/5" />
        <Skeleton className="mt-2 h-7 w-2/3" />
        <div className="mt-5 space-y-2.5">
          {[0, 1, 2, 3].map((item) => (
            <div
              key={item}
              className="flex items-center gap-3 rounded-xl border border-border bg-surface-elevated/30 px-3.5 py-4"
            >
              <Skeleton className="h-6 w-6 shrink-0 rounded-md" />
              <Skeleton className="h-4 flex-1" />
            </div>
          ))}
        </div>
        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <Skeleton className="h-3 w-64 max-w-full" />
          <Skeleton className="h-11 w-full sm:w-40" />
        </div>
      </div>
    </div>
  );
}
