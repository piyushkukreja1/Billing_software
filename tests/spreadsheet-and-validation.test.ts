import { describe, expect, it } from 'vitest';
import {
  detectColumns,
  parseStrictPrice,
  validateWorksheetRows,
} from '@/lib/spreadsheet';
import { importReplaceSchema, itemInputSchema, saveEstimateSchema } from '@/lib/validation';

describe('Spreadsheet column detection and row validation', () => {
  it('auto-detects columns even when not in the first two positions', () => {
    const rows = [
      ['SKU', 'Category', 'Product Name', 'Cost Price', 'Selling Price'],
      ['001', 'Lighting', 'LED Bulb 9W', 32, 45],
    ];
    const detected = detectColumns(rows);
    expect(detected.headerRowIndex).toBe(0);
    expect(detected.nameCol).toBe(2);
    expect(detected.purchasePriceCol).toBe(3);
    expect(detected.salePriceCol).toBe(4);
  });

  it('rejects invalid non-numeric or negative prices without converting them to 0', () => {
    expect(parseStrictPrice('abc').ok).toBe(false);
    expect(parseStrictPrice(-10).ok).toBe(false);
    expect(parseStrictPrice('₹ 1,250.50')).toEqual({ ok: true, value: 1250.5 });
    expect(parseStrictPrice('')).toEqual({ ok: true, value: null });
  });

  it('tracks original row numbers, skip reasons, and in-file duplicates', () => {
    const rows = [
      ['Item Name', 'Sale Price', 'Purchase Price'],
      ['LED Bulb 9W', 45, 30],
      ['led bulb 9w', 50, ''], // duplicate of row 2
      ['Bad Price Item', 'FREE', ''], // invalid sale price
      ['', 100, ''], // empty item name
      ['HDMI Cable 1.5M', 120, null], // valid, blank purchase price -> null
    ];

    const analysis = validateWorksheetRows(rows, {
      headerRowIndex: 0,
      nameCol: 0,
      salePriceCol: 1,
      purchasePriceCol: 2,
    });

    expect(analysis.validRows).toHaveLength(2);
    expect(analysis.validRows[0]).toMatchObject({ rowNumber: 2, name: 'LED Bulb 9W', sale_price: 45, purchase_price: 30 });
    expect(analysis.validRows[1]).toMatchObject({ rowNumber: 6, name: 'HDMI Cable 1.5M', sale_price: 120, purchase_price: null });
    expect(analysis.inFileDuplicates).toHaveLength(1);
    expect(analysis.inFileDuplicates[0].rowNumber).toBe(3);
    expect(analysis.invalidRows).toHaveLength(2);
    expect(analysis.invalidRows[0].rowNumber).toBe(4);
    expect(analysis.invalidRows[1].rowNumber).toBe(5);
  });
});

describe('Server validation schemas', () => {
  it('enforces REPLACE confirmation and non-empty rows for atomic replacement', () => {
    const badConfirm = importReplaceSchema.safeParse({
      mode: 'replace',
      confirmText: 'replace',
      rows: [{ name: 'LED Bulb', sale_price: 45 }],
    });
    expect(badConfirm.success).toBe(false);

    const emptyRows = importReplaceSchema.safeParse({
      mode: 'replace',
      confirmText: 'REPLACE',
      rows: [],
    });
    expect(emptyRows.success).toBe(false);

    const ok = importReplaceSchema.safeParse({
      mode: 'replace',
      confirmText: 'REPLACE',
      rows: [{ name: 'LED Bulb', sale_price: 45, purchase_price: null }],
    });
    expect(ok.success).toBe(true);
  });

  it('rejects negative item prices and saved estimates with empty party or zero items', () => {
    expect(itemInputSchema.safeParse({ name: 'Bulb', sale_price: -5 }).success).toBe(false);
    expect(
      saveEstimateSchema.safeParse({
        party_name: '',
        estimate_date: '2026-12-01',
        estimate_time: '01:37 PM',
        status: 'saved',
        items: [],
      }).success
    ).toBe(false);
  });
});
