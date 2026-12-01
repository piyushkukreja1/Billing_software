'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Download, Pencil, Printer, Share2 } from 'lucide-react';
import { Estimate } from '@/lib/types';
import { useAppState } from '@/components/layout/AppStateProvider';
import { A5EstimateSheet } from './A5EstimateSheet';
import {
  downloadEstimatePdf,
  shareOrDownloadEstimatePdf,
} from '@/lib/pdf-generator';

export function EstimatePreview({ estimate }: { estimate: Estimate }) {
  const router = useRouter();
  const { settings } = useAppState();
  const [busy, setBusy] = useState<'download' | 'share' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleDownloadPdf = async () => {
    if (busy) return;
    setBusy('download');
    setError(null);
    setMessage(null);
    try {
      const filename = await downloadEstimatePdf(estimate, settings);
      setMessage(`Downloaded ${filename}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF generation failed. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const handleSharePdf = async () => {
    if (busy) return;
    setBusy('share');
    setError(null);
    setMessage(null);
    try {
      const outcome = await shareOrDownloadEstimatePdf(estimate, settings);
      if (outcome === 'downloaded') {
        setMessage('Native share is unavailable in this browser; downloaded the A5 PDF instead.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not share PDF.');
    } finally {
      setBusy(null);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="px-3 pt-3 pb-8">
      {/* Toolbar (hidden when printing) */}
      <div className="no-print mb-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => router.push('/estimates')}
              aria-label="Back to estimates"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div>
              <h1 className="text-base font-bold text-slate-900 dark:text-slate-100">
                A5 Estimate Preview
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {estimate.estimate_number} · 148 mm × 210 mm Portrait
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => router.push(`/estimates/${estimate.id}`)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Pencil className="h-3.5 w-3.5" /> Edit
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            disabled={busy !== null}
            onClick={handleDownloadPdf}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            {busy === 'download' ? 'Building…' : 'A5 PDF'}
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={handleSharePdf}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <Share2 className="h-4 w-4" />
            {busy === 'share' ? 'Preparing…' : 'Share'}
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <Printer className="h-4 w-4" />
            Print
          </button>
        </div>

        {message && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300">
            {message}
          </div>
        )}
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
          >
            {error}
          </div>
        )}
      </div>

      {/* Responsive A5 Preview Container (scales cleanly without horizontal scroll) */}
      <div className="overflow-hidden rounded-xl">
        <A5EstimateSheet estimate={estimate} settings={settings} />
      </div>
    </div>
  );
}
