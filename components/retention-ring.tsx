import { cn, retentionColor } from '@/lib/utils';

interface RetentionRingProps {
  percent: number | null;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  /** Optional context for screen readers, e.g. "Atomic Habits retention". */
  label?: string;
}

const SIZES = {
  sm: { box: 40, stroke: 4, text: 'text-[11px]' },
  md: { box: 64, stroke: 6, text: 'text-base' },
  lg: { box: 92, stroke: 7, text: 'text-2xl' },
} as const;

/**
 * Circular retention indicator. Colour: 80%+ green, 50-79% amber, below 50% red.
 * Shows an empty track with "–" when no review has been answered yet.
 */
export function RetentionRing({ percent, size = 'md', className, label }: RetentionRingProps) {
  const { box, stroke, text } = SIZES[size];
  const radius = (box - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = percent === null ? 0 : Math.max(0, Math.min(100, percent));
  const offset = circumference - (clamped / 100) * circumference;
  const color = retentionColor(percent);
  const ariaLabel =
    label ??
    (percent === null ? 'No quizzes yet' : `Retention ${percent} percent`);

  return (
    <div
      role="img"
      aria-label={ariaLabel}
      className={cn('relative inline-flex shrink-0 items-center justify-center', className)}
      style={{ width: box, height: box }}
    >
      <svg width={box} height={box} viewBox={`0 0 ${box} ${box}`} aria-hidden="true" className="-rotate-90">
        <circle
          cx={box / 2}
          cy={box / 2}
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth={stroke}
        />
        {percent !== null ? (
          <circle
            cx={box / 2}
            cy={box / 2}
            r={radius}
            fill="none"
            stroke={color.hex}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            className="transition-[stroke-dashoffset] duration-700 ease-out"
          />
        ) : null}
      </svg>
      <span
        aria-hidden="true"
        className={cn(
          'absolute inset-0 flex items-center justify-center font-semibold tabular-nums tracking-tight',
          percent === null ? 'text-muted-foreground' : 'text-foreground',
          text,
        )}
      >
        {percent === null ? '–' : `${percent}%`}
      </span>
    </div>
  );
}

interface RetentionBadgeProps {
  percent: number | null;
  className?: string;
}

/** Compact retention pill for shelf cards. Shows "No quizzes yet" until answered. */
export function RetentionBadge({ percent, className }: RetentionBadgeProps) {
  const color = retentionColor(percent);
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium leading-5',
        color.bgClass,
        color.borderClass,
        color.textClass,
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="h-1.5 w-1.5 rounded-full"
        style={{ backgroundColor: color.hex }}
      />
      {percent === null ? 'No quizzes yet' : `${percent}% retained`}
    </span>
  );
}
