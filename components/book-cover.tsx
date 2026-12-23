'use client';

import * as React from 'react';
import Image from 'next/image';
import { BookOpen } from 'lucide-react';
import { cn, getCoverGradient } from '@/lib/utils';

interface BookCoverProps {
  title: string;
  coverUrl: string | null;
  className?: string;
  sizes?: string;
  priority?: boolean;
}

/**
 * Book cover with a generated gradient fallback tile. If there is no cover URL
 * or the remote image fails to load, a deterministic gradient with the title
 * is shown instead. The parent element controls the dimensions.
 */
export function BookCover({
  title,
  coverUrl,
  className,
  sizes = '(max-width: 640px) 80px, 160px',
  priority = false,
}: BookCoverProps) {
  const [failed, setFailed] = React.useState(false);
  const showImage = Boolean(coverUrl) && !failed;

  return (
    <div
      className={cn(
        'relative isolate overflow-hidden rounded-lg border border-white/10 bg-surface-elevated',
        className,
      )}
    >
      {showImage && coverUrl ? (
        <Image
          src={coverUrl}
          alt={`Cover of ${title}`}
          fill
          sizes={sizes}
          priority={priority}
          className="object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <div
          role="img"
          aria-label={`${title} (generated cover)`}
          className="absolute inset-0 flex flex-col justify-between p-2 sm:p-2.5"
          style={{ backgroundImage: getCoverGradient(title) }}
        >
          <div className="flex items-center justify-between">
            <BookOpen className="h-3 w-3 text-white/70 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
            <span className="h-1 w-4 rounded-full bg-white/30" aria-hidden="true" />
          </div>
          <p className="line-clamp-4 text-[11px] font-semibold leading-tight tracking-tight text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)] sm:text-[13px]">
            {title}
          </p>
          <span className="h-px w-6 bg-white/40" aria-hidden="true" />
        </div>
      )}
    </div>
  );
}
