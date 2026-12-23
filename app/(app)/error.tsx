'use client';

import { ErrorState } from '@/components/error-state';

export default function AppError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="py-6">
      <ErrorState
        title="Something went wrong"
        message="We could not load this page. This is usually temporary - please try again."
        onRetry={reset}
      />
    </div>
  );
}
