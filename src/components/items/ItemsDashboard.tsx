'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { InventoryItem } from '@/lib/types';
import { formatINR } from '@/lib/money';
import { useAppState } from '@/components/layout/AppStateProvider';
import { ItemFormModal } from './ItemFormModal';
import { ImportWizardModal } from './ImportWizardModal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { exportInventoryToCsv, exportInventoryToXlsx } from '@/lib/spreadsheet';
import { getCurrentDateISO } from '@/lib/date';
import { Modal } from '@/components/ui/Modal';

const PAGE_SIZE = 40;

export function ItemsDashboard() {
  const { itemsSearchQuery, setItemsSearchQuery } = useAppState();

  const [items, setItems] = useState<InventoryItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [matchedCount, setMatchedCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Modals
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [deletingItem, setDeletingItem] = useState<InventoryItem | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);

  const fetchItems = useCallback(
    async (query: string, offset: number, append: boolean) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const reqId = ++requestSeqRef.current;

      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const params = new URLSearchParams({
          q: query,
          offset: String(offset),
          limit: String(PAGE_SIZE),
        });
        const res = await fetch(`/api/items?${params.toString()}`, {
          signal: controller.signal,
          cache: 'no-store',
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error || 'Could not load inventory.');
        }
        const data = await res.json();

        // Protect against stale out-of-order responses
        if (reqId !== requestSeqRef.current) return;

        setItems((prev) => (append ? [...prev, ...data.items] : data.items));
        setMatchedCount(data.matchedCount ?? 0);
        setTotalCount(data.totalCount ?? 0);
        setHasMore(Boolean(data.hasMore));
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        if (reqId !== requestSeqRef.current) return;
        setError(err instanceof Error ? err.message : 'Network error while loading inventory.');
      } finally {
        if (reqId === requestSeqRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    []
  );

  // Debounced instant search (220ms)
  useEffect(() => {
    const timer = setTimeout(() => {
      fetchItems(itemsSearchQuery.trim(), 0, false);
    }, 220);
    return () => clearTimeout(timer);
  }, [itemsSearchQuery, fetchItems]);

  const showToast = (msg: string) => {
    setStatusMessage(msg);
    setTimeout(() => setStatusMessage(null), 3500);
  };

  const handleSavedItem = (_item: InventoryItem, isEdit: boolean) => {
    showToast(isEdit ? 'Item updated.' : 'Item added to inventory.');
    fetchItems(itemsSearchQuery.trim(), 0, false);
  };

  const handleConfirmDelete = async () => {
    if (!deletingItem || deleteLoading) return;
    setDeleteLoading(true);
    try {
      const res = await fetch(`/api/items/${deletingItem.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Could not delete item.');
      }
      setDeletingItem(null);
      showToast(`Deleted "${deletingItem.name}".`);
      fetchItems(itemsSearchQuery.trim(), 0, false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete item.');
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleExport = async (format: 'xlsx' | 'csv') => {
    setExporting(true);
    setError(null);
    try {
      const res = await fetch('/api/items/export', { cache: 'no-store' });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Export failed.');
      }
      const data = await res.json();
      const allItems: InventoryItem[] = data.items ?? [];
      const dateStr = getCurrentDateISO();
      if (format === 'xlsx') {
        await exportInventoryToXlsx(allItems, `Deepak_Electronics_Inventory_${dateStr}.xlsx`);
      } else {
        exportInventoryToCsv(allItems, `Deepak_Electronics_Inventory_${dateStr}.csv`);
      }
      setExportModalOpen(false);
      showToast(`Exported ${allItems.length.toLocaleString()} items as .${format}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not export inventory.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="px-4 pt-4">
      {/* Top Header */}
      <header className="mb-3 flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Inventory
          </h1>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {totalCount.toLocaleString()} total {totalCount === 1 ? 'item' : 'items'}
            {itemsSearchQuery.trim()
              ? ` · ${matchedCount.toLocaleString()} matching`
              : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setEditingItem(null);
            setFormModalOpen(true);
          }}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 active:bg-blue-800"
        >
          <Plus className="h-4 w-4" />
          Add Item
        </button>
      </header>

      {/* Search Bar */}
      <div className="sticky top-0 z-20 -mx-4 bg-slate-50/95 px-4 pb-3 pt-1 backdrop-blur dark:bg-slate-950/95">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={itemsSearchQuery}
            onChange={(e) => setItemsSearchQuery(e.target.value)}
            placeholder="Search items (e.g. PARAS, LED Bulb)…"
            aria-label="Search inventory items"
            autoComplete="off"
            className="w-full rounded-xl border border-slate-300 bg-white py-3 pl-10 pr-11 text-slate-900 placeholder:text-slate-400 shadow-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          {itemsSearchQuery && (
            <button
              type="button"
              onClick={() => setItemsSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Action Row: Import & Export */}
        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            Import Excel
          </button>
          <button
            type="button"
            onClick={() => setExportModalOpen(true)}
            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Download className="h-4 w-4 text-blue-600 dark:text-sky-400" />
            Export Inventory
          </button>
        </div>
      </div>

      {/* Feedback Banners */}
      {statusMessage && (
        <div className="mb-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm font-medium text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300">
          {statusMessage}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => fetchItems(itemsSearchQuery.trim(), 0, false)}
            className="shrink-0 font-semibold underline"
          >
            Retry
          </button>
        </div>
      )}

      {/* Inventory Cards List */}
      {loading ? (
        <div className="space-y-2.5 pt-1">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-[78px] animate-pulse rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            {itemsSearchQuery.trim()
              ? `No items found for "${itemsSearchQuery.trim()}"`
              : 'Your inventory is empty'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {itemsSearchQuery.trim()
              ? 'Try a shorter keyword or clear the search filter.'
              : 'Add your first product or import an Excel spreadsheet to get started.'}
          </p>
          {itemsSearchQuery.trim() && (
            <button
              type="button"
              onClick={() => setItemsSearchQuery('')}
              className="mt-4 min-h-[42px] rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
            >
              Clear Search
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => (
            <article
              key={item.id}
              className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="min-w-0 flex-1">
                <h2 className="break-words text-sm font-semibold leading-snug text-slate-900 dark:text-slate-100">
                  {item.name}
                </h2>
                <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                  <span className="text-lg font-bold tracking-tight text-blue-700 dark:text-sky-400">
                    {formatINR(item.sale_price)}
                  </span>
                  {item.purchase_price !== null && (
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Purchase: {formatINR(item.purchase_price)}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setEditingItem(item);
                    setFormModalOpen(true);
                  }}
                  aria-label={`Edit ${item.name}`}
                  className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 hover:text-blue-600 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-sky-400"
                >
                  <Pencil className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setDeletingItem(item)}
                  aria-label={`Delete ${item.name}`}
                  className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-red-50 hover:text-red-600 dark:text-slate-400 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </article>
          ))}

          {hasMore && (
            <div className="pt-2 text-center">
              <button
                type="button"
                onClick={() => fetchItems(itemsSearchQuery.trim(), items.length, true)}
                disabled={loadingMore}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {loadingMore
                  ? 'Loading more…'
                  : `Load More (${items.length.toLocaleString()} of ${matchedCount.toLocaleString()})`}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Modals */}
      <ItemFormModal
        open={formModalOpen}
        onClose={() => setFormModalOpen(false)}
        editingItem={editingItem}
        onSaved={handleSavedItem}
      />

      <ImportWizardModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onImportComplete={() => fetchItems(itemsSearchQuery.trim(), 0, false)}
      />

      <Modal
        open={exportModalOpen}
        onClose={() => !exporting && setExportModalOpen(false)}
        title="Export Complete Inventory"
        maxWidthClass="max-w-sm"
      >
        <p className="mb-4 text-sm text-slate-600 dark:text-slate-300">
          Downloads all <strong>{totalCount.toLocaleString()}</strong> inventory items (Item Name,
          Sale Price, and Purchase Price) directly to your device.
        </p>
        <div className="space-y-2.5">
          <button
            type="button"
            disabled={exporting}
            onClick={() => handleExport('xlsx')}
            className="min-h-[46px] w-full rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {exporting ? 'Preparing File…' : 'Download Excel (.xlsx)'}
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => handleExport('csv')}
            className="min-h-[46px] w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Download CSV (.csv)
          </button>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deletingItem)}
        onClose={() => setDeletingItem(null)}
        onConfirm={handleConfirmDelete}
        title="Delete Inventory Item?"
        description={
          deletingItem
            ? `Delete "${deletingItem.name}" from your inventory? Previously saved estimates containing this item will remain completely unchanged.`
            : ''
        }
        confirmLabel="Delete Item"
        destructive
        loading={deleteLoading}
      />
    </div>
  );
}
