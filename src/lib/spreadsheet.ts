import Papa from 'papaparse';
import {
  DuplicateImportRow,
  InvalidImportRow,
  InventoryItem,
  ParsedImportRow,
} from './types';
import { neutralizeSpreadsheetFormula, normalizeItemName } from './sanitize';
import { roundMoney } from './money';

export const MAX_IMPORT_FILE_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_IMPORT_ROWS = 50_000;

export interface WorksheetData {
  name: string;
  rows: (string | number | boolean | Date | null | undefined)[][];
}

export interface DetectedColumns {
  headerRowIndex: number;
  headers: string[];
  nameCol: number;
  salePriceCol: number;
  purchasePriceCol: number | null;
}

export interface ValidationAnalysis {
  validRows: ParsedImportRow[];
  invalidRows: InvalidImportRow[];
  inFileDuplicates: DuplicateImportRow[];
  totalDataRows: number;
}

const NAME_PATTERNS = [
  /^item\s*name$/i,
  /^product\s*name$/i,
  /^item$/i,
  /^product$/i,
  /^description$/i,
  /^particulars?$/i,
  /^name$/i,
  /item\s*name/i,
  /product\s*name/i,
];

const SALE_PRICE_PATTERNS = [
  /^sale\s*price$/i,
  /^selling\s*price$/i,
  /^sale\s*rate$/i,
  /^rate$/i,
  /^price$/i,
  /^mrp$/i,
  /sale\s*price/i,
  /selling\s*price/i,
];

const PURCHASE_PRICE_PATTERNS = [
  /^purchase\s*price$/i,
  /^cost\s*price$/i,
  /^buy\s*price$/i,
  /^purchase\s*rate$/i,
  /^cost$/i,
  /purchase\s*price/i,
  /cost\s*price/i,
];

function cellToString(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) return val.toISOString();
  return String(val).trim();
}

/**
 * Parses a numeric price cell strictly.
 * Rejects text garbage, NaN, Infinity, and negative values (never converts invalid text to 0).
 */
export function parseStrictPrice(raw: unknown): { ok: true; value: number | null } | { ok: false; reason: string } {
  if (raw === null || raw === undefined) {
    return { ok: true, value: null };
  }

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      return { ok: false, reason: 'Price is not a finite number.' };
    }
    if (raw < 0) {
      return { ok: false, reason: 'Price cannot be negative.' };
    }
    return { ok: true, value: roundMoney(raw) };
  }

  const text = String(raw).trim();
  if (text === '') {
    return { ok: true, value: null };
  }

  // Strip currency symbol (₹, Rs., INR) and thousand commas, but reject anything else
  const cleaned = text
    .replace(/^(?:₹|rs\.?|inr)\s*/i, '')
    .replace(/,/g, '')
    .trim();

  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) {
    return { ok: false, reason: `Invalid price "${text}" (must be numeric).` };
  }

  const num = Number(cleaned);
  if (!Number.isFinite(num)) {
    return { ok: false, reason: `Invalid price "${text}".` };
  }
  if (num < 0) {
    return { ok: false, reason: `Negative price "${text}" is not allowed.` };
  }
  if (num > 999_999_999.99) {
    return { ok: false, reason: `Price "${text}" exceeds maximum allowed limit.` };
  }

  return { ok: true, value: roundMoney(num) };
}

/**
 * Validates file type, signature, and size, then reads all worksheets lazily.
 */
export async function parseSpreadsheetFile(file: File): Promise<WorksheetData[]> {
  if (!file) {
    throw new Error('No file selected.');
  }

  if (file.size === 0) {
    throw new Error('The selected file is empty.');
  }

  if (file.size > MAX_IMPORT_FILE_BYTES) {
    throw new Error(
      `File is too large (${(file.size / (1024 * 1024)).toFixed(1)} MB). Maximum allowed size is 15 MB.`
    );
  }

  const lowerName = file.name.toLowerCase();

  if (lowerName.endsWith('.xls')) {
    throw new Error(
      'Legacy .xls files are not supported for security reasons. Please save the file as .xlsx or .csv and upload again.'
    );
  }

  if (lowerName.endsWith('.csv') || file.type === 'text/csv') {
    const text = await file.text();
    return new Promise<WorksheetData[]>((resolve, reject) => {
      Papa.parse<string[]>(text, {
        skipEmptyLines: false,
        complete(results) {
          if (results.errors.length > 0 && results.data.length === 0) {
            reject(new Error(`Could not parse CSV file: ${results.errors[0].message}`));
            return;
          }
          if (results.data.length > MAX_IMPORT_ROWS + 1) {
            reject(
              new Error(
                `CSV contains ${results.data.length.toLocaleString()} rows, exceeding the ${MAX_IMPORT_ROWS.toLocaleString()}-row safety limit.`
              )
            );
            return;
          }
          resolve([{ name: 'CSV Data', rows: results.data }]);
        },
        error(err: Error) {
          reject(new Error(`CSV parsing failed: ${err.message}`));
        },
      });
    });
  }

  if (
    lowerName.endsWith('.xlsx') ||
    file.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ) {
    // Verify ZIP magic bytes (PK\x03\x04) before handing untrusted bytes to the XLSX parser
    const headerBuf = await file.slice(0, 4).arrayBuffer();
    const sig = new Uint8Array(headerBuf);
    const isZip = sig[0] === 0x50 && sig[1] === 0x4b && (sig[2] === 0x03 || sig[2] === 0x05);
    if (!isZip) {
      throw new Error(
        'Invalid .xlsx file signature. Please make sure the file is a valid Excel (.xlsx) workbook.'
      );
    }

    // Lazy-load read-excel-file/browser so heavy parsing code is only loaded when importing
    const readExcelMod = await import('read-excel-file/browser');
    const readAllSheets = readExcelMod.default;
    const sheets = await readAllSheets(file);

    if (!Array.isArray(sheets) || sheets.length === 0) {
      throw new Error('The Excel workbook contains no readable worksheets.');
    }

    const result: WorksheetData[] = [];
    for (const sheet of sheets) {
      const sheetRows = Array.isArray(sheet.data) ? sheet.data : [];
      if (sheetRows.length > MAX_IMPORT_ROWS + 1) {
        throw new Error(
          `Worksheet "${sheet.sheet}" has ${sheetRows.length.toLocaleString()} rows, exceeding the ${MAX_IMPORT_ROWS.toLocaleString()}-row safety limit.`
        );
      }
      result.push({
        name: sheet.sheet || `Sheet ${result.length + 1}`,
        rows: sheetRows as (string | number | boolean | Date | null | undefined)[][],
      });
    }
    return result;
  }

  throw new Error('Unsupported file type. Please upload an Excel (.xlsx) or CSV (.csv) file.');
}

/**
 * Detects header row and maps Item Name, Sale Price, and optional Purchase Price columns.
 */
export function detectColumns(rows: WorksheetData['rows']): DetectedColumns {
  let headerRowIndex = 0;
  let bestScore = -1;

  const scanLimit = Math.min(rows.length, 15);
  for (let r = 0; r < scanLimit; r++) {
    const row = rows[r] || [];
    let score = 0;
    for (const cell of row) {
      const text = cellToString(cell);
      if (!text) continue;
      if (NAME_PATTERNS.some((p) => p.test(text))) score += 3;
      if (SALE_PRICE_PATTERNS.some((p) => p.test(text))) score += 3;
      if (PURCHASE_PRICE_PATTERNS.some((p) => p.test(text))) score += 2;
    }
    if (score > bestScore) {
      bestScore = score;
      headerRowIndex = r;
    }
  }

  const headerRow = rows[headerRowIndex] || [];
  const maxCols = Math.max(
    headerRow.length,
    ...rows.slice(headerRowIndex + 1, headerRowIndex + 10).map((r) => (r ? r.length : 0)),
    2
  );

  const headers: string[] = [];
  for (let c = 0; c < maxCols; c++) {
    const label = cellToString(headerRow[c]);
    headers.push(label || `Column ${c + 1}`);
  }

  let nameCol = -1;
  let salePriceCol = -1;
  let purchasePriceCol: number | null = null;

  for (let c = 0; c < headers.length; c++) {
    const h = headers[c];
    if (nameCol === -1 && NAME_PATTERNS.some((p) => p.test(h))) {
      nameCol = c;
    } else if (purchasePriceCol === null && PURCHASE_PRICE_PATTERNS.some((p) => p.test(h))) {
      purchasePriceCol = c;
    } else if (salePriceCol === -1 && SALE_PRICE_PATTERNS.some((p) => p.test(h))) {
      salePriceCol = c;
    }
  }

  // Fallback only if headers were not matched
  if (nameCol === -1) nameCol = 0;
  if (salePriceCol === -1) salePriceCol = nameCol === 0 ? 1 : 0;

  return {
    headerRowIndex,
    headers,
    nameCol,
    salePriceCol,
    purchasePriceCol,
  };
}

/**
 * Validates every row beneath the header row, capturing original 1-based spreadsheet row numbers,
 * exact skip reasons, and in-file duplicate normalized names.
 */
export function validateWorksheetRows(
  rows: WorksheetData['rows'],
  mapping: {
    headerRowIndex: number;
    nameCol: number;
    salePriceCol: number;
    purchasePriceCol: number | null;
  }
): ValidationAnalysis {
  const validRows: ParsedImportRow[] = [];
  const invalidRows: InvalidImportRow[] = [];
  const inFileDuplicates: DuplicateImportRow[] = [];
  const seenNormalized = new Set<string>();
  let totalDataRows = 0;

  for (let r = mapping.headerRowIndex + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const rawName = cellToString(row[mapping.nameCol]);
    const rawSale = row[mapping.salePriceCol];
    const rawPurchase =
      mapping.purchasePriceCol !== null ? row[mapping.purchasePriceCol] : null;

    const rawSaleStr = cellToString(rawSale);
    const rawPurchaseStr = cellToString(rawPurchase);

    // Skip completely empty rows silently
    if (!rawName && !rawSaleStr && !rawPurchaseStr) {
      continue;
    }

    totalDataRows++;
    const excelRowNum = r + 1; // 1-based row number matching Excel

    if (!rawName) {
      invalidRows.push({
        rowNumber: excelRowNum,
        rawName: '',
        rawSalePrice: rawSaleStr,
        rawPurchasePrice: rawPurchaseStr,
        reason: 'Item name is empty.',
      });
      continue;
    }

    if (rawName.length > 300) {
      invalidRows.push({
        rowNumber: excelRowNum,
        rawName: rawName.slice(0, 60) + '...',
        rawSalePrice: rawSaleStr,
        rawPurchasePrice: rawPurchaseStr,
        reason: 'Item name exceeds 300 characters.',
      });
      continue;
    }

    const parsedSale = parseStrictPrice(rawSale);
    if (!parsedSale.ok) {
      invalidRows.push({
        rowNumber: excelRowNum,
        rawName,
        rawSalePrice: rawSaleStr,
        rawPurchasePrice: rawPurchaseStr,
        reason: `Sale price error: ${parsedSale.reason}`,
      });
      continue;
    }
    if (parsedSale.value === null) {
      invalidRows.push({
        rowNumber: excelRowNum,
        rawName,
        rawSalePrice: '',
        rawPurchasePrice: rawPurchaseStr,
        reason: 'Sale price is missing.',
      });
      continue;
    }

    let purchaseValue: number | null = null;
    if (mapping.purchasePriceCol !== null) {
      const parsedPurchase = parseStrictPrice(rawPurchase);
      if (!parsedPurchase.ok) {
        invalidRows.push({
          rowNumber: excelRowNum,
          rawName,
          rawSalePrice: rawSaleStr,
          rawPurchasePrice: rawPurchaseStr,
          reason: `Purchase price error: ${parsedPurchase.reason}`,
        });
        continue;
      }
      purchaseValue = parsedPurchase.value;
    }

    const norm = normalizeItemName(rawName);
    if (seenNormalized.has(norm)) {
      inFileDuplicates.push({
        rowNumber: excelRowNum,
        name: rawName,
        sale_price: parsedSale.value,
        source: 'file',
      });
      continue;
    }

    seenNormalized.add(norm);
    validRows.push({
      rowNumber: excelRowNum,
      name: rawName,
      sale_price: parsedSale.value,
      purchase_price: purchaseValue,
    });
  }

  return {
    validRows,
    invalidRows,
    inFileDuplicates,
    totalDataRows,
  };
}

/**
 * Exports full inventory to an .xlsx workbook with formula-injection protection.
 */
export async function exportInventoryToXlsx(items: InventoryItem[], filename: string): Promise<void> {
  const writeExcelMod = await import('write-excel-file/browser');
  const writeExcelFile = writeExcelMod.default;

  const headerRow = [
    { value: 'Item Name', fontWeight: 'bold' as const },
    { value: 'Sale Price', fontWeight: 'bold' as const },
    { value: 'Purchase Price', fontWeight: 'bold' as const },
  ];

  const dataRows = items.map((item) => [
    { type: String, value: neutralizeSpreadsheetFormula(item.name) },
    { type: Number, value: Number(item.sale_price) },
    item.purchase_price !== null && item.purchase_price !== undefined
      ? { type: Number, value: Number(item.purchase_price) }
      : { value: null },
  ]);

  const blob = await writeExcelFile([headerRow, ...dataRows], {
    sheet: 'Inventory',
    columns: [{ width: 42 }, { width: 16 }, { width: 16 }],
  });

  triggerBrowserDownload(blob as unknown as Blob, filename);
}

/**
 * Exports full inventory to a UTF-8 CSV file with formula-injection protection.
 */
export function exportInventoryToCsv(items: InventoryItem[], filename: string): void {
  const rows = items.map((item) => ({
    'Item Name': neutralizeSpreadsheetFormula(item.name),
    'Sale Price': Number(item.sale_price),
    'Purchase Price':
      item.purchase_price !== null && item.purchase_price !== undefined
        ? Number(item.purchase_price)
        : '',
  }));

  const csv = Papa.unparse(rows, {
    columns: ['Item Name', 'Sale Price', 'Purchase Price'],
  });

  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  triggerBrowserDownload(blob, filename);
}

export function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 1500);
}
