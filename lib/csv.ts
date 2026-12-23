export const EXPORT_COLUMNS = [
  'book',
  'concept',
  'interval_days',
  'due_at',
  'answered_at',
  'is_correct',
] as const;

export type ExportCell = string | number | boolean | null;

/**
 * Escapes one CSV cell (RFC 4180) and neutralises spreadsheet formula prefixes.
 */
export function csvCell(value: ExportCell): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  // Guard against CSV injection in spreadsheet apps (=, +, -, @, tab, CR).
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/** Builds a CSV document (with UTF-8 BOM so Excel shows accents correctly). */
export function buildCsv(rows: ExportCell[][]): string {
  const lines = rows.map((row) => row.map(csvCell).join(','));
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
