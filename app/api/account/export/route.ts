import { NextResponse } from 'next/server';
import { getExportRows, type ExportRow } from '@/lib/data';
import { buildCsv, EXPORT_COLUMNS } from '@/lib/csv';
import { jsonError, UNAUTHORIZED_MESSAGE } from '@/lib/http';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/**
 * GET /api/account/export - CSV of the signed-in user's answered reviews.
 * Columns: book, concept, interval_days, due_at, answered_at, is_correct.
 * Timestamps are ISO 8601 in UTC.
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return jsonError(401, 'unauthorized', UNAUTHORIZED_MESSAGE);

  let rows: ExportRow[];
  try {
    rows = await getExportRows(user.id);
  } catch {
    return jsonError(500, 'server_error', 'Could not build your export right now. Please try again.');
  }

  const csv = buildCsv([
    [...EXPORT_COLUMNS],
    ...rows.map((row) => [
      row.book,
      row.concept,
      row.interval_days,
      row.due_at,
      row.answered_at,
      row.is_correct ? 'true' : 'false',
    ]),
  ]);

  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="readloop-results.csv"',
      'Cache-Control': 'no-store',
    },
  });
}
