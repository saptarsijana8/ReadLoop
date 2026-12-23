import { Skeleton } from '@/components/ui/skeleton';

export default function BookLoading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading this book...</span>

      <Skeleton className="h-4 w-28" />

      <div className="rounded-xl border border-border bg-surface p-4 sm:p-6">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
          <Skeleton className="h-[150px] w-[100px] shrink-0 rounded-lg sm:h-[180px] sm:w-[120px]" />
          <div className="min-w-0 flex-1 space-y-3">
            <Skeleton className="h-8 w-3/4" />
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-32" />
            <div className="flex items-center gap-2 pt-1">
              <Skeleton className="h-3 w-12" />
              <Skeleton className="h-9 w-[156px]" />
            </div>
            <Skeleton className="h-3 w-44" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
          </div>
          <div className="flex items-center gap-3 rounded-xl border border-border bg-surface-elevated/50 p-3 sm:flex-col sm:px-4 sm:py-4">
            <Skeleton className="h-16 w-16 rounded-full" />
            <div className="space-y-2">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-3 w-32" />
            </div>
          </div>
        </div>
      </div>

      <Skeleton className="h-10 w-full rounded-lg sm:w-64" />

      <div className="space-y-3">
        <div className="space-y-3 rounded-xl border border-border bg-surface p-4 sm:p-5">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-28 w-full" />
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <Skeleton className="h-10 flex-1" />
            <Skeleton className="h-10 w-28" />
          </div>
        </div>
        {[0, 1, 2].map((item) => (
          <div key={item} className="space-y-3 rounded-xl border border-border bg-surface p-4 sm:p-5">
            <div className="flex items-center gap-2">
              <Skeleton className="h-5 w-24 rounded-full" />
              <Skeleton className="h-3 w-28" />
            </div>
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
            <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
              <Skeleton className="h-3 w-40" />
              <Skeleton className="h-8 w-36" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
