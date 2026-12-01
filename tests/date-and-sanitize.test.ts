import { describe, expect, it } from 'vitest';
import {
  formatDateDDMMYYYY,
  getDayOfWeekFromISO,
  time12To24,
  time24To12,
} from '@/lib/date';
import {
  buildEstimatePdfFilename,
  neutralizeSpreadsheetFormula,
  normalizeItemName,
} from '@/lib/sanitize';

describe('Date and time helpers', () => {
  it('formats ISO date as DD-MM-YYYY and derives exact weekday', () => {
    expect(formatDateDDMMYYYY('2026-12-01')).toBe('01-12-2026');
    expect(getDayOfWeekFromISO('2026-12-01')).toBe('Tuesday');
  });

  it('converts cleanly between 12-hour AM/PM and 24-hour time', () => {
    expect(time24To12('13:37')).toBe('01:37 PM');
    expect(time24To12('00:05')).toBe('12:05 AM');
    expect(time12To24('01:37 PM')).toBe('13:37');
    expect(time12To24('12:00 AM')).toBe('00:00');
  });
});

describe('Normalization and security sanitization', () => {
  it('normalizes item names identically regardless of case or extra whitespace', () => {
    expect(normalizeItemName('LED Bulb')).toBe('led bulb');
    expect(normalizeItemName('  led   bulb  ')).toBe('led bulb');
    expect(normalizeItemName('LED BULB')).toBe('led bulb');
  });

  it('neutralizes spreadsheet formula injection prefixes', () => {
    expect(neutralizeSpreadsheetFormula('=CMD|" /C calc"!A0')).toBe('\'=CMD|" /C calc"!A0');
    expect(neutralizeSpreadsheetFormula('+SUM(A1:A5)')).toBe("'+SUM(A1:A5)");
    expect(neutralizeSpreadsheetFormula('-2+3')).toBe("'-2+3");
    expect(neutralizeSpreadsheetFormula('@HYPERLINK("http://evil")')).toBe(
      '\'@HYPERLINK("http://evil")'
    );
    expect(neutralizeSpreadsheetFormula('LED Bulb 9W')).toBe('LED Bulb 9W');
  });

  it('builds safe sanitized PDF filenames matching specification', () => {
    expect(buildEstimatePdfFilename('GURUKRUPA KHARDA', '2026-12-01')).toBe(
      'Estimate_GURUKRUPA_KHARDA_01-12-2026.pdf'
    );
    expect(buildEstimatePdfFilename('A/B: ../Evil*Name?', '2026-12-01')).toBe(
      'Estimate_AB_EvilName_01-12-2026.pdf'
    );
  });
});
