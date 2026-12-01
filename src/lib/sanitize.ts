import { formatDateDDMMYYYY } from './date';

/**
 * Matches PostgreSQL public.normalize_name(): trim, collapse whitespace, lowercase.
 */
export function normalizeItemName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Neutralizes spreadsheet formula injection (CSV / Excel DDE / formula execution)
 * by prefixing risky leading characters with a single quote when exporting untrusted text.
 */
export function neutralizeSpreadsheetFormula(value: string): string {
  const str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

/**
 * Sanitizes a string for safe inclusion in a downloadable filename.
 */
export function sanitizeFilenameSegment(input: string, fallback = 'Estimate'): string {
  const cleaned = input
    .trim()
    .replace(/[^a-zA-Z0-9\s_-]/g, '')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);

  return cleaned || fallback;
}

/**
 * Builds a clean PDF filename such as: Estimate_GURUKRUPA_KHARDA_01-12-2026.pdf
 */
export function buildEstimatePdfFilename(
  partyName: string,
  isoDate: string,
  estimateNumber?: string,
  pattern = 'Estimate_{PARTY}_{DATE}'
): string {
  const partySeg = sanitizeFilenameSegment(partyName, 'Party');
  const dateSeg = sanitizeFilenameSegment(formatDateDDMMYYYY(isoDate), 'Date');
  const numSeg = sanitizeFilenameSegment(estimateNumber || 'EST', 'EST');

  const base = pattern
    .replace(/\{PARTY\}/gi, partySeg)
    .replace(/\{DATE\}/gi, dateSeg)
    .replace(/\{NUMBER\}/gi, numSeg);

  const safeBase = sanitizeFilenameSegment(base, `Estimate_${partySeg}_${dateSeg}`);
  return `${safeBase}.pdf`;
}

/**
 * Escapes PostgreSQL ILIKE wildcard characters (% and _) when needed.
 */
export function escapeLikePattern(query: string): string {
  return query.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}
