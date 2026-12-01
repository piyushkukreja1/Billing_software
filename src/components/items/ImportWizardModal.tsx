'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
} from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import {
  detectColumns,
  exportInventoryToXlsx,
  parseSpreadsheetFile,
  validateWorksheetRows,
  WorksheetData,
} from '@/lib/spreadsheet';
import {
  DuplicateImportRow,
  ImportSummaryReport,
  InventoryItem,
} from '@/lib/types';
import { formatINR } from '@/lib/money';
import { getCurrentDateISO } from '@/lib/date';

interface ImportWizardModalProps {
  open: boolean;
  onClose: () => void;
  onImportComplete: () => void;
}

type Step = 'upload' | 'map' | 'preview' | 'importing' | 'report';
type PreviewTab = 'valid' | 'invalid' | 'duplicates';

const DB_CHECK_BATCH = 1500;
const ADD_IMPORT_BATCH = 1000;

export function ImportWizardModal({
  open,
  onClose,
  onImportComplete,
}: ImportWizardModalProps) {
  const [step, setStep] = useState<Step>('upload');
  const [fileName, setFileName] = useState('');
  const [sheets, setSheets] = useState<WorksheetData[]>([]);
  const [selectedSheetIdx, setSelectedSheetIdx] = useState(0);
  const [headerRowIndex, setHeaderRowIndex] = useState(0);
  const [nameCol, setNameCol] = useState(0);
  const [salePriceCol, setSalePriceCol] = useState(1);
  const [purchasePriceCol, setPurchasePriceCol] = useState<number | null>(null);

  const [dbDuplicateRowNums, setDbDuplicateRowNums] = useState<Set<number>>(new Set());
  const [checkingDb, setCheckingDb] = useState(false);
  const [previewTab, setPreviewTab] = useState<PreviewTab>('valid');
  const [importMode, setImportMode] = useState<'add' | 'replace'>('add');
  const [replaceConfirmText, setReplaceConfirmText] = useState('');
  const [progressText, setProgressText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ImportSummaryReport | null>(null);
  const [backingUp, setBackingUp] = useState(false);

  const resetAll = () => {
    setStep('upload');
    setFileName('');
    setSheets([]);
    setSelectedSheetIdx(0);
    setHeaderRowIndex(0);
    setNameCol(0);
    setSalePriceCol(1);
    setPurchasePriceCol(null);
    setDbDuplicateRowNums(new Set());
    setCheckingDb(false);
    setPreviewTab('valid');
    setImportMode('add');
    setReplaceConfirmText('');
    setProgressText('');
    setError(null);
    setReport(null);
  };

  const handleClose = () => {
    if (step === 'importing') return;
    resetAll();
    onClose();
  };

  const currentSheet = sheets[selectedSheetIdx] ?? null;

  const headers = useMemo(() => {
    if (!currentSheet) return [];
    const hRow = currentSheet.rows[headerRowIndex] ?? [];
    const maxCols = Math.max(
      hRow.length,
      ...currentSheet.rows
        .slice(headerRowIndex + 1, headerRowIndex + 10)
        .map((r) => (r ? r.length : 0)),
      2
    );
    return Array.from({ length: maxCols }, (_, i) => {
      const val = hRow[i];
      const str = val !== null && val !== undefined ? String(val).trim() : '';
      return str || `Column ${i + 1}`;
    });
  }, [currentSheet, headerRowIndex]);

  const analysis = useMemo(() => {
    if (!currentSheet) {
      return { validRows: [], invalidRows: [], inFileDuplicates: [], totalDataRows: 0 };
    }
    return validateWorksheetRows(currentSheet.rows, {
      headerRowIndex,
      nameCol,
      salePriceCol,
      purchasePriceCol,
    });
  }, [currentSheet, headerRowIndex, nameCol, salePriceCol, purchasePriceCol]);

  const allDuplicates: DuplicateImportRow[] = useMemo(() => {
    const dbDupes: DuplicateImportRow[] = analysis.validRows
      .filter((r) => dbDuplicateRowNums.has(r.rowNumber))
      .map((r) => ({
        rowNumber: r.rowNumber,
        name: r.name,
        sale_price: r.sale_price,
        source: 'database',
      }));
    return [...analysis.inFileDuplicates, ...dbDupes];
  }, [analysis.validRows, analysis.inFileDuplicates, dbDuplicateRowNums]);

  const netNewRowsForAdd = useMemo(
    () => analysis.validRows.filter((r) => !dbDuplicateRowNums.has(r.rowNumber)),
    [analysis.validRows, dbDuplicateRowNums]
  );

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);

    try {
      const parsedSheets = await parseSpreadsheetFile(file);
      setFileName(file.name);
      setSheets(parsedSheets);
      setSelectedSheetIdx(0);

      const detected = detectColumns(parsedSheets[0].rows);
      setHeaderRowIndex(detected.headerRowIndex);
      setNameCol(detected.nameCol);
      setSalePriceCol(detected.salePriceCol);
      setPurchasePriceCol(detected.purchasePriceCol);
      setStep('map');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to read spreadsheet file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleSheetChange = (idx: number) => {
    setSelectedSheetIdx(idx);
    const sheet = sheets[idx];
    if (sheet) {
      const detected = detectColumns(sheet.rows);
      setHeaderRowIndex(detected.headerRowIndex);
      setNameCol(detected.nameCol);
      setSalePriceCol(detected.salePriceCol);
      setPurchasePriceCol(detected.purchasePriceCol);
    }
  };

  const handleProceedToPreview = async () => {
    setError(null);
    if (nameCol === salePriceCol) {
      setError('Item Name and Sale Price must be mapped to different columns.');
      return;
    }
    if (purchasePriceCol !== null && (purchasePriceCol === nameCol || purchasePriceCol === salePriceCol)) {
      setError('Purchase Price must be mapped to a different column or set to None.');
      return;
    }

    setCheckingDb(true);
    const dbDupSet = new Set<number>();

    try {
      // Check database duplicates in safe chunks of 1,500 names (works for >10,000 items)
      for (let i = 0; i < analysis.validRows.length; i += DB_CHECK_BATCH) {
        const chunk = analysis.validRows.slice(i, i + DB_CHECK_BATCH);
        const res = await fetch('/api/items/check-duplicates', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ names: chunk.map((r) => r.name) }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error || 'Could not check duplicates against the database.');
        }
        const data = await res.json();
        const indexes: number[] = Array.isArray(data.existingIndexes) ? data.existingIndexes : [];
        for (const idx of indexes) {
          const matchedRow = chunk[idx];
          if (matchedRow) dbDupSet.add(matchedRow.rowNumber);
        }
      }

      setDbDuplicateRowNums(dbDupSet);
      setPreviewTab('valid');
      setStep('preview');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to validate against database.');
    } finally {
      setCheckingDb(false);
    }
  };

  const handleBackupBeforeReplace = async () => {
    setBackingUp(true);
    try {
      const res = await fetch('/api/items/export');
      if (!res.ok) throw new Error('Backup export failed.');
      const data = await res.json();
      const items: InventoryItem[] = data.items ?? [];
      await exportInventoryToXlsx(
        items,
        `Deepak_Electronics_Inventory_Backup_${getCurrentDateISO()}.xlsx`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not download backup.');
    } finally {
      setBackingUp(false);
    }
  };

  const handleExecuteImport = async () => {
    setError(null);

    if (importMode === 'replace') {
      if (replaceConfirmText !== 'REPLACE') {
        setError('Please type REPLACE in capital letters to confirm.');
        return;
      }
      if (analysis.validRows.length === 0) {
        setError('Cannot replace inventory with zero valid rows.');
        return;
      }

      setStep('importing');
      setProgressText(
        `Replacing inventory atomically with ${analysis.validRows.length.toLocaleString()} items…`
      );

      try {
        const res = await fetch('/api/items/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'replace',
            confirmText: 'REPLACE',
            rows: analysis.validRows.map((r) => ({
              name: r.name,
              sale_price: r.sale_price,
              purchase_price: r.purchase_price,
            })),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(
            data.error || 'Replacement failed. Your previous inventory remains unchanged.'
          );
        }

        const r = data.result;
        setReport({
          mode: 'replace',
          totalRowsProcessed: analysis.totalDataRows,
          itemsAdded: Number(r.inserted ?? 0),
          itemsDeleted: Number(r.deleted ?? 0),
          duplicatesSkipped: analysis.inFileDuplicates.length + Number(r.duplicates_skipped ?? 0),
          invalidRowsSkipped: analysis.invalidRows.length,
          failedRows: 0,
        });
        setStep('report');
        onImportComplete();
      } catch (err) {
        setReport({
          mode: 'replace',
          totalRowsProcessed: analysis.totalDataRows,
          itemsAdded: 0,
          duplicatesSkipped: analysis.inFileDuplicates.length,
          invalidRowsSkipped: analysis.invalidRows.length,
          failedRows: analysis.validRows.length,
          errorMessage:
            err instanceof Error
              ? err.message
              : 'Replacement failed. Previous inventory was rolled back.',
        });
        setStep('report');
      }
      return;
    }

    // ADD NEW ITEMS MODE (batched, preserves existing items)
    setStep('importing');
    let totalAdded = 0;
    let totalDbDupes = 0;
    let failedRows = 0;
    let lastError: string | undefined;

    const rowsToSend = analysis.validRows;
    const totalBatches = Math.max(1, Math.ceil(rowsToSend.length / ADD_IMPORT_BATCH));

    for (let i = 0; i < rowsToSend.length; i += ADD_IMPORT_BATCH) {
      const batchNum = Math.floor(i / ADD_IMPORT_BATCH) + 1;
      const chunk = rowsToSend.slice(i, i + ADD_IMPORT_BATCH);
      setProgressText(
        `Importing batch ${batchNum} of ${totalBatches} (${Math.min(i + chunk.length, rowsToSend.length).toLocaleString()} / ${rowsToSend.length.toLocaleString()} items)…`
      );

      try {
        const res = await fetch('/api/items/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'add',
            rows: chunk.map((r) => ({
              name: r.name,
              sale_price: r.sale_price,
              purchase_price: r.purchase_price,
            })),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          failedRows += chunk.length;
          lastError = data.error || 'One batch failed during import.';
        } else {
          totalAdded += Number(data.result?.added ?? 0);
          totalDbDupes += Number(data.result?.duplicates_skipped ?? 0);
        }
      } catch {
        failedRows += chunk.length;
        lastError = 'Network interruption while importing a batch.';
      }
    }

    setReport({
      mode: 'add',
      totalRowsProcessed: analysis.totalDataRows,
      itemsAdded: totalAdded,
      duplicatesSkipped: analysis.inFileDuplicates.length + totalDbDupes,
      invalidRowsSkipped: analysis.invalidRows.length,
      failedRows,
      errorMessage: lastError,
    });
    setStep('report');
    if (totalAdded > 0) onImportComplete();
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Import Inventory Spreadsheet"
      maxWidthClass="max-w-2xl"
    >
      {error && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
        >
          {error}
        </div>
      )}

      {step === 'upload' && (
        <div className="space-y-4">
          <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-6 text-center dark:border-slate-700 dark:bg-slate-800/40">
            <FileSpreadsheet className="mx-auto mb-3 h-10 w-10 text-blue-600 dark:text-sky-400" />
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              Select an Excel (.xlsx) or CSV (.csv) file
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Up to 15 MB and 50,000 rows. Works directly with the iPhone Files picker.
            </p>
            <label className="mt-4 inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700">
              <Upload className="h-4 w-4" />
              Choose Spreadsheet
              <input
                type="file"
                accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                onChange={handleFileSelected}
                className="sr-only"
              />
            </label>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Tip: Columns like <strong>Item Name</strong>, <strong>Sale Price</strong>, and optional{' '}
            <strong>Purchase Price</strong> are auto-detected, and you can adjust the mapping before importing.
          </p>
        </div>
      )}

      {step === 'map' && currentSheet && (
        <div className="space-y-4">
          <div className="rounded-xl bg-slate-100 px-3.5 py-2.5 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
            File: <strong>{fileName}</strong> ({currentSheet.rows.length.toLocaleString()} raw rows)
          </div>

          {sheets.length > 1 && (
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-200">
                Worksheet
              </label>
              <select
                value={selectedSheetIdx}
                onChange={(e) => handleSheetChange(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800"
              >
                {sheets.map((s, idx) => (
                  <option key={s.name + idx} value={idx}>
                    {s.name} ({s.rows.length.toLocaleString()} rows)
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-200">
                Header Row Number
              </label>
              <select
                value={headerRowIndex}
                onChange={(e) => setHeaderRowIndex(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800"
              >
                {Array.from({ length: Math.min(10, currentSheet.rows.length) }, (_, idx) => (
                  <option key={idx} value={idx}>
                    Row {idx + 1}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-200">
                Item Name Column <span className="text-red-500">*</span>
              </label>
              <select
                value={nameCol}
                onChange={(e) => setNameCol(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800"
              >
                {headers.map((h, idx) => (
                  <option key={idx} value={idx}>
                    {h} (Col {idx + 1})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-200">
                Sale Price Column <span className="text-red-500">*</span>
              </label>
              <select
                value={salePriceCol}
                onChange={(e) => setSalePriceCol(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800"
              >
                {headers.map((h, idx) => (
                  <option key={idx} value={idx}>
                    {h} (Col {idx + 1})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-200">
                Purchase Price Column (optional)
              </label>
              <select
                value={purchasePriceCol === null ? '' : String(purchasePriceCol)}
                onChange={(e) =>
                  setPurchasePriceCol(e.target.value === '' ? null : Number(e.target.value))
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">None (Skip Purchase Price)</option>
                {headers.map((h, idx) => (
                  <option key={idx} value={idx}>
                    {h} (Col {idx + 1})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Quick Sample (First 3 Valid Rows)
            </p>
            {analysis.validRows.length === 0 ? (
              <p className="text-xs text-amber-600 dark:text-amber-400">
                No valid rows matched this column mapping. Adjust the header row or columns above.
              </p>
            ) : (
              <div className="space-y-1.5 text-xs">
                {analysis.validRows.slice(0, 3).map((r) => (
                  <div
                    key={r.rowNumber}
                    className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 dark:bg-slate-800/60"
                  >
                    <span className="truncate font-medium">{r.name}</span>
                    <span className="shrink-0 font-semibold text-blue-600 dark:text-sky-400">
                      {formatINR(r.sale_price)}
                      {r.purchase_price !== null ? ` (Buy: ${formatINR(r.purchase_price)})` : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-between">
            <button
              type="button"
              onClick={() => setStep('upload')}
              className="min-h-[44px] rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium dark:border-slate-700"
            >
              Change File
            </button>
            <button
              type="button"
              onClick={handleProceedToPreview}
              disabled={checkingDb || analysis.totalDataRows === 0}
              className="min-h-[44px] rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {checkingDb ? 'Checking Database Duplicates…' : 'Preview & Validate'}
            </button>
          </div>
        </div>
      )}

      {step === 'preview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2 text-center">
            <button
              type="button"
              onClick={() => setPreviewTab('valid')}
              className={`rounded-xl border p-2.5 ${
                previewTab === 'valid'
                  ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="text-lg font-bold text-emerald-600 dark:text-emerald-400">
                {importMode === 'add'
                  ? netNewRowsForAdd.length.toLocaleString()
                  : analysis.validRows.length.toLocaleString()}
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-400">
                {importMode === 'add' ? 'New Valid' : 'Valid'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setPreviewTab('duplicates')}
              className={`rounded-xl border p-2.5 ${
                previewTab === 'duplicates'
                  ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="text-lg font-bold text-amber-600 dark:text-amber-400">
                {(importMode === 'add'
                  ? allDuplicates.length
                  : analysis.inFileDuplicates.length
                ).toLocaleString()}
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-400">Duplicates</div>
            </button>

            <button
              type="button"
              onClick={() => setPreviewTab('invalid')}
              className={`rounded-xl border p-2.5 ${
                previewTab === 'invalid'
                  ? 'border-red-500 bg-red-50 dark:bg-red-950/40'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="text-lg font-bold text-red-600 dark:text-red-400">
                {analysis.invalidRows.length.toLocaleString()}
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-400">Invalid</div>
            </button>
          </div>

          <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 p-2.5 text-xs dark:border-slate-800">
            {previewTab === 'valid' && (
              <div className="space-y-1.5">
                {(importMode === 'add' ? netNewRowsForAdd : analysis.validRows)
                  .slice(0, 50)
                  .map((r) => (
                    <div
                      key={r.rowNumber}
                      className="flex items-center justify-between gap-2 border-b border-slate-100 pb-1 last:border-0 dark:border-slate-800"
                    >
                      <span className="truncate">
                        <span className="text-slate-400">#{r.rowNumber}</span> {r.name}
                      </span>
                      <span className="shrink-0 font-semibold">{formatINR(r.sale_price)}</span>
                    </div>
                  ))}
                {(importMode === 'add' ? netNewRowsForAdd : analysis.validRows).length === 0 && (
                  <p className="py-4 text-center text-slate-500">No items to import in this mode.</p>
                )}
                {(importMode === 'add' ? netNewRowsForAdd : analysis.validRows).length > 50 && (
                  <p className="pt-1 text-center text-slate-400">
                    Showing first 50 of{' '}
                    {(importMode === 'add' ? netNewRowsForAdd : analysis.validRows).length.toLocaleString()} rows.
                  </p>
                )}
              </div>
            )}

            {previewTab === 'duplicates' && (
              <div className="space-y-1.5">
                {(importMode === 'add' ? allDuplicates : analysis.inFileDuplicates)
                  .slice(0, 50)
                  .map((d, idx) => (
                    <div
                      key={`${d.rowNumber}-${idx}`}
                      className="flex items-center justify-between gap-2 border-b border-slate-100 pb-1 last:border-0 dark:border-slate-800"
                    >
                      <span className="truncate">
                        Row {d.rowNumber}: {d.name}
                      </span>
                      <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">
                        {d.source === 'database' ? 'Already in DB' : 'Duplicate in file'}
                      </span>
                    </div>
                  ))}
                {(importMode === 'add' ? allDuplicates : analysis.inFileDuplicates).length === 0 && (
                  <p className="py-4 text-center text-slate-500">No duplicate rows found.</p>
                )}
              </div>
            )}

            {previewTab === 'invalid' && (
              <div className="space-y-1.5">
                {analysis.invalidRows.slice(0, 50).map((inv) => (
                  <div
                    key={inv.rowNumber}
                    className="border-b border-slate-100 pb-1.5 last:border-0 dark:border-slate-800"
                  >
                    <div className="font-medium text-red-600 dark:text-red-400">
                      Row {inv.rowNumber}: {inv.reason}
                    </div>
                    <div className="truncate text-slate-500">
                      Name: &quot;{inv.rawName || '—'}&quot; | Sale: &quot;{inv.rawSalePrice || '—'}&quot;
                    </div>
                  </div>
                ))}
                {analysis.invalidRows.length === 0 && (
                  <p className="py-4 text-center text-slate-500">No invalid rows detected.</p>
                )}
              </div>
            )}
          </div>

          <div className="space-y-2.5">
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              Select Import Mode
            </p>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => {
                  setImportMode('add');
                  setReplaceConfirmText('');
                }}
                className={`rounded-xl border p-3 text-left ${
                  importMode === 'add'
                    ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-600 dark:bg-blue-950/40'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="text-sm font-semibold">Add New Items</div>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                  Keeps all existing items and prices. Adds only new items and skips duplicates.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setImportMode('replace')}
                className={`rounded-xl border p-3 text-left ${
                  importMode === 'replace'
                    ? 'border-red-600 bg-red-50/70 ring-1 ring-red-600 dark:bg-red-950/40'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="text-sm font-semibold text-red-700 dark:text-red-400">
                  Replace Existing Inventory
                </div>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                  Atomically replaces all inventory items in one transaction. Saved estimates stay safe.
                </p>
              </button>
            </div>
          </div>

          {importMode === 'replace' && (
            <div className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-3.5 dark:border-red-900/60 dark:bg-red-950/40">
              <div className="flex items-start gap-2.5 text-xs text-red-800 dark:text-red-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <strong>Warning:</strong> All current inventory items will be permanently replaced with
                  the {analysis.validRows.length.toLocaleString()} valid items from this file. Existing
                  saved estimates and settings will not be affected. We recommend exporting a backup first.
                </div>
              </div>
              <button
                type="button"
                onClick={handleBackupBeforeReplace}
                disabled={backingUp}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 dark:border-red-800 dark:bg-slate-900 dark:text-red-300"
              >
                <Download className="h-3.5 w-3.5" />
                {backingUp ? 'Exporting Backup…' : 'Export Current Inventory Backup (.xlsx)'}
              </button>
              <div>
                <label
                  htmlFor="replace-confirm"
                  className="mb-1 block text-xs font-semibold text-red-800 dark:text-red-200"
                >
                  Type <code className="rounded bg-red-100 px-1 dark:bg-red-900">REPLACE</code> to confirm:
                </label>
                <input
                  id="replace-confirm"
                  type="text"
                  value={replaceConfirmText}
                  onChange={(e) => setReplaceConfirmText(e.target.value)}
                  placeholder="REPLACE"
                  autoCapitalize="characters"
                  className="w-full rounded-xl border border-red-300 bg-white px-3 py-2.5 text-slate-900 focus:border-red-600 focus:outline-none dark:border-red-800 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          )}

          <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-between">
            <button
              type="button"
              onClick={() => setStep('map')}
              className="min-h-[44px] rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium dark:border-slate-700"
            >
              Back to Mapping
            </button>
            <button
              type="button"
              onClick={handleExecuteImport}
              disabled={
                (importMode === 'add' && netNewRowsForAdd.length === 0) ||
                (importMode === 'replace' &&
                  (replaceConfirmText !== 'REPLACE' || analysis.validRows.length === 0))
              }
              className={`min-h-[44px] rounded-xl px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50 ${
                importMode === 'replace'
                  ? 'bg-red-600 hover:bg-red-700'
                  : 'bg-blue-600 hover:bg-blue-700'
              }`}
            >
              {importMode === 'replace'
                ? `Replace with ${analysis.validRows.length.toLocaleString()} Items`
                : `Add ${netNewRowsForAdd.length.toLocaleString()} New Items`}
            </button>
          </div>
        </div>
      )}

      {step === 'importing' && (
        <div className="py-10 text-center">
          <div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
          <p className="text-sm font-medium text-slate-800 dark:text-slate-100">{progressText}</p>
          <p className="mt-1 text-xs text-slate-500">Please keep this window open until finished.</p>
        </div>
      )}

      {step === 'report' && report && (
        <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-xl bg-slate-100 p-4 dark:bg-slate-800">
            {report.errorMessage ? (
              <AlertTriangle className="h-8 w-8 shrink-0 text-amber-500" />
            ) : (
              <CheckCircle2 className="h-8 w-8 shrink-0 text-emerald-600" />
            )}
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {report.errorMessage ? 'Import Finished with Issues' : 'Import Completed Successfully'}
              </h3>
              {report.errorMessage && (
                <p className="mt-0.5 text-xs text-red-600 dark:text-red-400">{report.errorMessage}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-sm">
            <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              <div className="text-xs text-slate-500">Total Rows Processed</div>
              <div className="text-lg font-bold">{report.totalRowsProcessed.toLocaleString()}</div>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 dark:border-emerald-900/40 dark:bg-emerald-950/30">
              <div className="text-xs text-emerald-700 dark:text-emerald-300">
                {report.mode === 'replace' ? 'Items Inserted' : 'Items Added'}
              </div>
              <div className="text-lg font-bold text-emerald-700 dark:text-emerald-400">
                {report.itemsAdded.toLocaleString()}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              <div className="text-xs text-slate-500">Duplicates Skipped</div>
              <div className="text-lg font-bold">{report.duplicatesSkipped.toLocaleString()}</div>
            </div>
            <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              <div className="text-xs text-slate-500">Invalid Rows Skipped</div>
              <div className="text-lg font-bold">{report.invalidRowsSkipped.toLocaleString()}</div>
            </div>
            {report.failedRows > 0 && (
              <div className="col-span-2 rounded-xl border border-red-200 bg-red-50 p-3 dark:border-red-900/50 dark:bg-red-950/40">
                <div className="text-xs text-red-600 dark:text-red-300">Failed Rows</div>
                <div className="text-lg font-bold text-red-700 dark:text-red-400">
                  {report.failedRows.toLocaleString()}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="min-h-[44px] w-full rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Done
          </button>
        </div>
      )}
    </Modal>
  );
}
