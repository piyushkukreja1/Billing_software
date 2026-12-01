'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Calendar,
  Copy,
  Download,
  Eye,
  FileEdit,
  FileText,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { Estimate } from '@/lib/types';
import { formatINR } from '@/lib/money';
import { formatDateDDMMYYYY } from '@/lib/date';
import { useAppState } from '@/components/layout/AppStateProvider';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Modal } from '@/components/ui/Modal';
import { downloadEstimatePdf } from '@/lib/pdf-generator';

const PAGE_SIZE = 25;

export function EstimatesList() {
  const router = useRouter();
  const { estimatesSearchQuery, setEstimatesSearchQuery, settings } = useAppState();

  const [estimates, setEstimates] = useState<Estimate[]>([]);
  const [drafts, setDrafts] = useState<Estimate[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [showDateFilters, setShowDateFilters] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [pdfBusyId, setPdfBusyId] = useState<string | null>(null);
  const [deletingEstimate, setDeletingEstimate] = useState<Estimate | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [duplicatingEstimate, setDuplicatingEstimate] = useState<Estimate | null>(null);

  const fetchEstimates = useCallback(
    async (offset: number, append: boolean) => {
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);

      try {
        const params = new URLSearchParams({
          status: 'saved',
          q: estimatesSearchQuery.trim(),
          offset: String(offset),
          limit: String(PAGE_SIZE),
        });
        if (fromDate) params.set('from', fromDate);
        if (toDate) params.set('to', toDate);

        const requests: Promise<Response>[] = [
          fetch(`/api/estimates?${params.toString()}`, { cache: 'no-store' }),
        ];
        if (!append) {
          requests.push(fetch('/api/estimates?status=draft&limit=5', { cache: 'no-store' }));
        }

        const responses = await Promise.all(requests);
        if (!responses[0].ok) {
          throw new Error('Could not load saved estimates.');
        }

        const savedData = await responses[0].json();
        setEstimates((prev) =>
          append ? [...prev, ...(savedData.estimates ?? [])] : savedData.estimates ?? []
        );
        setTotalCount(savedData.totalCount ?? 0);
        setHasMore(Boolean(savedData.hasMore));

        if (!append && responses[1]?.ok) {
          const draftData = await responses[1].json();
          setDrafts(draftData.estimates ?? []);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load estimates.');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [estimatesSearchQuery, fromDate, toDate]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchEstimates(0, false);
    }, 220);
    return () => clearTimeout(timer);
  }, [fetchEstimates]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const handleDirectDownloadPdf = async (est: Estimate) => {
    if (pdfBusyId) return;
    setPdfBusyId(est.id);
    setError(null);
    try {
      const res = await fetch(`/api/estimates/${est.id}`, { cache: 'no-store' });
      if (!res.ok) throw new Error('Could not load estimate details for PDF.');
      const data = await res.json();
      const filename = await downloadEstimatePdf(data.estimate, settings);
      showToast(`Downloaded ${filename}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate A5 PDF.');
    } finally {
      setPdfBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingEstimate || deleteLoading) return;
    setDeleteLoading(true);
    try {
      const res = await fetch(`/api/estimates/${deletingEstimate.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Could not delete estimate.');
      setDeletingEstimate(null);
      showToast('Estimate deleted.');
      fetchEstimates(0, false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setDeleteLoading(false);
    }
  };

  const latestDraft = drafts[0] ?? null;

  return (
    <div className="px-4 pt-4">
      {/* Header */}
      <header className="mb-3 flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Estimates
          </h1>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {totalCount.toLocaleString()} saved {totalCount === 1 ? 'estimate' : 'estimates'}
          </p>
        </div>

        <Link
          href="/estimates/new"
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" />
          New Estimate
        </Link>
      </header>

      {/* Continue Draft Banner */}
      {latestDraft && (
        <div className="mb-3 flex items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-3.5 py-3 dark:border-amber-800/70 dark:bg-amber-950/40">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">
              <FileEdit className="h-3.5 w-3.5" /> Unfinished Draft
            </div>
            <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
              {latestDraft.party_name || 'Untitled Estimate'} · {latestDraft.item_count ?? 0} items
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Link
              href={`/estimates/${latestDraft.id}`}
              className="inline-flex min-h-[40px] items-center rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700"
            >
              Continue Draft
            </Link>
            <button
              type="button"
              onClick={() => setDeletingEstimate(latestDraft)}
              aria-label="Discard draft"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-amber-800 hover:bg-amber-100 dark:text-amber-300 dark:hover:bg-amber-900/50"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Search & Date Filter */}
      <div className="mb-3 space-y-2">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={estimatesSearchQuery}
              onChange={(e) => setEstimatesSearchQuery(e.target.value)}
              placeholder="Search party name or estimate no…"
              aria-label="Search estimates"
              className="w-full rounded-xl border border-slate-300 bg-white py-3 pl-10 pr-10 text-slate-900 placeholder:text-slate-400 shadow-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            {estimatesSearchQuery && (
              <button
                type="button"
                onClick={() => setEstimatesSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowDateFilters((p) => !p)}
            aria-label="Filter by date"
            className={`flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-xl border ${
              fromDate || toDate || showDateFilters
                ? 'border-blue-600 bg-blue-50 text-blue-600 dark:bg-sky-950/60 dark:text-sky-400'
                : 'border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
            }`}
          >
            <Calendar className="h-5 w-5" />
          </button>
        </div>

        {showDateFilters && (
          <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-500">From Date</label>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-500">To Date</label>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            {(fromDate || toDate) && (
              <button
                type="button"
                onClick={() => {
                  setFromDate('');
                  setToDate('');
                }}
                className="col-span-2 text-xs font-semibold text-blue-600 underline dark:text-sky-400"
              >
                Clear Date Filter
              </button>
            )}
          </div>
        )}
      </div>

      {toast && (
        <div className="mb-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm font-medium text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300">
          {toast}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
        >
          {error}
        </div>
      )}

      {/* Saved Estimates History */}
      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-28 animate-pulse rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
            />
          ))}
        </div>
      ) : estimates.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
          <FileText className="mx-auto mb-2.5 h-9 w-9 text-slate-400" />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            No saved estimates found
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {estimatesSearchQuery || fromDate || toDate
              ? 'Try clearing your search or date filters.'
              : 'Tap "New Estimate" to create your first printable A5 quotation.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {estimates.map((est) => (
            <article
              key={est.id}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="break-words text-base font-bold text-slate-900 dark:text-slate-100">
                    {est.party_name}
                  </h2>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                    <span>{formatDateDDMMYYYY(est.estimate_date)}</span>
                    <span>·</span>
                    <span>{est.estimate_number}</span>
                    <span>·</span>
                    <span>
                      {est.item_count ?? 0} {(est.item_count ?? 0) === 1 ? 'item' : 'items'}
                    </span>
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="text-lg font-bold tabular-nums text-blue-700 dark:text-sky-400">
                    {formatINR(est.total)}
                  </div>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-5 gap-1.5 border-t border-slate-100 pt-3 dark:border-slate-800">
                <Link
                  href={`/estimates/${est.id}/preview`}
                  className="flex min-h-[40px] flex-col items-center justify-center rounded-xl bg-slate-50 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:bg-slate-800/70 dark:text-slate-200"
                >
                  <Eye className="mb-0.5 h-4 w-4" />
                  View
                </Link>
                <Link
                  href={`/estimates/${est.id}`}
                  className="flex min-h-[40px] flex-col items-center justify-center rounded-xl bg-slate-50 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:bg-slate-800/70 dark:text-slate-200"
                >
                  <Pencil className="mb-0.5 h-4 w-4" />
                  Edit
                </Link>
                <button
                  type="button"
                  disabled={pdfBusyId === est.id}
                  onClick={() => handleDirectDownloadPdf(est)}
                  className="flex min-h-[40px] flex-col items-center justify-center rounded-xl bg-blue-50 py-1.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50 dark:bg-sky-950/60 dark:text-sky-300"
                >
                  <Download className="mb-0.5 h-4 w-4" />
                  {pdfBusyId === est.id ? '…' : 'PDF'}
                </button>
                <button
                  type="button"
                  onClick={() => setDuplicatingEstimate(est)}
                  className="flex min-h-[40px] flex-col items-center justify-center rounded-xl bg-slate-50 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:bg-slate-800/70 dark:text-slate-200"
                >
                  <Copy className="mb-0.5 h-4 w-4" />
                  Copy
                </button>
                <button
                  type="button"
                  onClick={() => setDeletingEstimate(est)}
                  className="flex min-h-[40px] flex-col items-center justify-center rounded-xl bg-red-50/70 py-1.5 text-[11px] font-semibold text-red-600 hover:bg-red-100 dark:bg-red-950/40 dark:text-red-400"
                >
                  <Trash2 className="mb-0.5 h-4 w-4" />
                  Delete
                </button>
              </div>
            </article>
          ))}

          {hasMore && (
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => fetchEstimates(estimates.length, true)}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              {loadingMore
                ? 'Loading more…'
                : `Load More (${estimates.length} of ${totalCount})`}
            </button>
          )}
        </div>
      )}

      {/* Duplicate Options Modal */}
      <Modal
        open={Boolean(duplicatingEstimate)}
        onClose={() => setDuplicatingEstimate(null)}
        title="Duplicate Estimate"
        maxWidthClass="max-w-sm"
      >
        {duplicatingEstimate && (
          <div className="space-y-3">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Create a new estimate copied from <strong>{duplicatingEstimate.party_name}</strong> (
              {duplicatingEstimate.estimate_number}) with today&apos;s date and time.
            </p>
            <button
              type="button"
              onClick={() => {
                const id = duplicatingEstimate.id;
                setDuplicatingEstimate(null);
                router.push(`/estimates/new?duplicateFrom=${id}&refreshRates=false`);
              }}
              className="min-h-[46px] w-full rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Keep Original Copied Rates
            </button>
            <button
              type="button"
              onClick={() => {
                const id = duplicatingEstimate.id;
                setDuplicatingEstimate(null);
                router.push(`/estimates/new?duplicateFrom=${id}&refreshRates=true`);
              }}
              className="min-h-[46px] w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800"
            >
              Refresh Rates from Current Inventory
            </button>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deletingEstimate)}
        onClose={() => setDeletingEstimate(null)}
        onConfirm={handleConfirmDelete}
        title={deletingEstimate?.status === 'draft' ? 'Discard Draft?' : 'Delete Saved Estimate?'}
        description={
          deletingEstimate
            ? `Permanently delete ${deletingEstimate.estimate_number} for "${deletingEstimate.party_name || 'Untitled'}"? This cannot be undone.`
            : ''
        }
        confirmLabel="Delete"
        destructive
        loading={deleteLoading}
      />
    </div>
  );
}
