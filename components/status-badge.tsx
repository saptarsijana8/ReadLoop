import { BookOpen, Bookmark, CheckCircle2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { STATUS_LABELS } from '@/lib/validation';
import type { BookStatus } from '@/types/database';

const STATUS_VARIANT: Record<BookStatus, 'secondary' | 'accent' | 'success'> = {
  want_to_read: 'secondary',
  reading: 'accent',
  finished: 'success',
};

const STATUS_ICON: Record<BookStatus, typeof Bookmark> = {
  want_to_read: Bookmark,
  reading: BookOpen,
  finished: CheckCircle2,
};

export function StatusBadge({ status, className }: { status: BookStatus; className?: string }) {
  const Icon = STATUS_ICON[status];
  return (
    <Badge variant={STATUS_VARIANT[status]} className={className}>
      <Icon className="h-3 w-3" aria-hidden="true" />
      {STATUS_LABELS[status]}
    </Badge>
  );
}
