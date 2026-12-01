'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  Cloud,
  CloudOff,
  Eye,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import {
  AVAILABLE_UNITS,
  Estimate,
  EstimateLineItem,
  InventoryItem,
} from '@/lib/types';
import {
  amountToIndianWords,
  calculateLineAmount,
  formatINR,
  roundMoney,
  roundQuantity,
  sumAmounts,
} from '@/lib/money';
import {
  formatDateDDMMYYYY,
  getCurrentDateISO,
  getCurrentTime12h,
  getDayOfWeekFromISO,
  time12To24,
  time24To12,
} from '@/lib/date';
import { useAppState } from '@/components/layout/AppStateProvider';

interface EstimateEditorProps {
  initialEstimate?: Estimate | null;
  isDuplicateMode?: boolean;
}

type DraftSaveStatus = 'idle' | 'saving' | 'saved' | 'offline' | 'failed';

const LOCAL_RECOVERY_KEY = 'de_active_estimate_draft_v1';

export function EstimateEditor({
  initialEstimate = null,
  isDuplicateMode = false,
}: EstimateEditorProps) {
  const router = useRouter();
  const { settings, setActiveDraftId } = useAppState();

  const defaultUnit = settings.default_unit || 'Nos';

  const [estimateId, setEstimateId] = useState<string | null>(
    isDuplicateMode ? null : initialEstimate?.id ?? null
  );
  const [estimateNumber, setEstimateNumber] = useState<string | null>(
    isDuplicateMode ? null : initialEstimate?.estimate_number ?? null
  );
  const [estimateStatus, setEstimateStatus] = useState<'draft' | 'saved'>(
    isDuplicateMode ? 'draft' : initialEstimate?.status ?? 'draft'
  );

  // Header fields
  const [partyName, setPartyName] = useState(initialEstimate?.party_name ?? '');
  const [partySuggestions, setPartySuggestions] = useState<string[]>([]);
  const [showPartyDropdown, setShowPartyDropdown] = useState(false);

  const [estimateDate, setEstimateDate] = useState(
    isDuplicateMode
      ? getCurrentDateISO(settings.timezone)
      : initialEstimate?.estimate_date ?? getCurrentDateISO(settings.timezone)
  );
  const [estimateTime, setEstimateTime] = useState(
    isDuplicateMode
      ? getCurrentTime12h(settings.timezone)
      : initialEstimate?.estimate_time ?? getCurrentTime12h(settings.timezone)
  );

  // Line items
  const [items, setItems] = useState<EstimateLineItem[]>(
    (initialEstimate?.items ?? []).map((it, idx) => ({
      ...it,
      id: isDuplicateMode ? undefined : it.id,
      display_order: idx,
    }))
  );

  // Fast product entry state
  const [itemSearch, setItemSearch] = useState('');
  const [productSuggestions, setProductSuggestions] = useState<InventoryItem[]>([]);
  const [showProductDropdown, setShowProductDropdown] = useState(false);
  const [searchingProducts, setSearchingProducts] = useState(false);

  const [selectedInventoryId, setSelectedInventoryId] = useState<string | null>(null);
  const [isCustomMode, setIsCustomMode] = useState(false);
  const [entryQty, setEntryQty] = useState('');
  const [entryUnit, setEntryUnit] = useState(defaultUnit);
  const [entryRate, setEntryRate] = useState('');
  const [entryAmount, setEntryAmount] = useState('');
  const [entryAmountOverridden, setEntryAmountOverridden] = useState(false);
  const [entryError, setEntryError] = useState<string | null>(null);

  // Refs for automatic field-to-field focus navigation
  const itemSearchRef = useRef<HTMLInputElement>(null);
  const qtyRef = useRef<HTMLInputElement>(null);
  const rateRef = useRef<HTMLInputElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);

  // Saving & recovery state
  const [draftStatus, setDraftStatus] = useState<DraftSaveStatus>('idle');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [editingLineIdx, setEditingLineIdx] = useState<number | null>(null);

  const saveSeqRef = useRef(0);
  const hasHydratedRef = useRef(false);
  const productAbortRef = useRef<AbortController | null>(null);

  const derivedDay = useMemo(() => getDayOfWeekFromISO(estimateDate), [estimateDate]);

  const subtotal = useMemo(
    () => sumAmounts(items.map((it) => it.amount)),
    [items]
  );
  const total = subtotal;
  const amountWords = useMemo(() => amountToIndianWords(total), [total]);

  // Recover unsaved local draft when creating a brand-new estimate if available
  useEffect(() => {
    if (initialEstimate || isDuplicateMode) {
      hasHydratedRef.current = true;
      return;
    }
    try {
      const raw = sessionStorage.getItem(LOCAL_RECOVERY_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && (parsed.partyName || (Array.isArray(parsed.items) && parsed.items.length > 0))) {
          setEstimateId(parsed.estimateId ?? null);
          setPartyName(parsed.partyName ?? '');
          if (parsed.estimateDate) setEstimateDate(parsed.estimateDate);
          if (parsed.estimateTime) setEstimateTime(parsed.estimateTime);
          if (Array.isArray(parsed.items)) setItems(parsed.items);
        }
      }
    } catch {
      // Ignore storage errors
    }
    hasHydratedRef.current = true;
  }, [initialEstimate, isDuplicateMode]);

  // Keep session-scoped local fallback in sync for instant crash/offline recovery
  useEffect(() => {
    if (!hasHydratedRef.current) return;
    if (estimateStatus === 'saved') return;
    try {
      sessionStorage.setItem(
        LOCAL_RECOVERY_KEY,
        JSON.stringify({
          estimateId,
          partyName,
          estimateDate,
          estimateTime,
          items,
          updatedAt: Date.now(),
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [estimateId, partyName, estimateDate, estimateTime, items, estimateStatus]);

  // Debounced DB-backed draft auto-save
  const saveDraftToServer = useCallback(async () => {
    if (!partyName.trim() && items.length === 0) return;

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setDraftStatus('offline');
      return;
    }

    const seq = ++saveSeqRef.current;
    setDraftStatus('saving');

    try {
      const endpoint = estimateId ? `/api/estimates/${estimateId}` : '/api/estimates';
      const method = estimateId ? 'PUT' : 'POST';

      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: estimateId,
          party_name: partyName.trim(),
          estimate_date: estimateDate,
          estimate_time: estimateTime,
          status: estimateStatus === 'saved' ? 'saved' : 'draft',
          items: items.map((it, idx) => ({ ...it, display_order: idx })),
        }),
      });

      if (seq !== saveSeqRef.current) return;

      if (!res.ok) {
        setDraftStatus('failed');
        return;
      }

      const data = await res.json();
      if (seq !== saveSeqRef.current) return;

      if (data.estimate?.id) {
        setEstimateId(data.estimate.id);
        setActiveDraftId(estimateStatus === 'draft' ? data.estimate.id : null);
      }
      if (data.estimate?.estimate_number) {
        setEstimateNumber(data.estimate.estimate_number);
      }
      setDraftStatus('saved');
    } catch {
      if (seq !== saveSeqRef.current) return;
      setDraftStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'failed');
    }
  }, [estimateId, partyName, estimateDate, estimateTime, estimateStatus, items, setActiveDraftId]);

  useEffect(() => {
    if (!hasHydratedRef.current) return;
    if (estimateStatus === 'saved') return; // Only auto-save drafts; saved estimates save explicitly
    if (!partyName.trim() && items.length === 0) return;

    const timer = setTimeout(() => {
      saveDraftToServer();
    }, 1200);
    return () => clearTimeout(timer);
  }, [partyName, estimateDate, estimateTime, items, estimateStatus, saveDraftToServer]);

  // Debounced party name suggestions
  useEffect(() => {
    if (!showPartyDropdown) return;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/estimates/parties?q=${encodeURIComponent(partyName.trim())}`,
          { cache: 'no-store' }
        );
        if (res.ok) {
          const data = await res.json();
          setPartySuggestions(data.parties ?? []);
        }
      } catch {
        // Ignore transient suggestion error
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [partyName, showPartyDropdown]);

  // Debounced inventory product search (strictly excludes purchase prices)
  useEffect(() => {
    if (isCustomMode) {
      setProductSuggestions([]);
      setShowProductDropdown(false);
      return;
    }

    const q = itemSearch.trim();
    if (!q || selectedInventoryId) {
      setProductSuggestions([]);
      return;
    }

    const timer = setTimeout(async () => {
      productAbortRef.current?.abort();
      const ctrl = new AbortController();
      productAbortRef.current = ctrl;
      setSearchingProducts(true);

      try {
        const res = await fetch(
          `/api/items?q=${encodeURIComponent(q)}&limit=12&includePurchase=false`,
          { signal: ctrl.signal, cache: 'no-store' }
        );
        if (res.ok) {
          const data = await res.json();
          setProductSuggestions(data.items ?? []);
          setShowProductDropdown(true);
        }
      } catch {
        // Aborted or offline
      } finally {
        setSearchingProducts(false);
      }
    }, 180);

    return () => clearTimeout(timer);
  }, [itemSearch, selectedInventoryId, isCustomMode]);

  // Auto-calculate entry line amount when qty or rate changes (unless user overrode amount)
  const syncAutoAmount = (qtyStr: string, rateStr: string, forceAuto = false) => {
    if (entryAmountOverridden && !forceAuto) return;
    const q = Number(qtyStr);
    const r = Number(rateStr);
    if (qtyStr.trim() !== '' && rateStr.trim() !== '' && Number.isFinite(q) && Number.isFinite(r) && q > 0 && r >= 0) {
      setEntryAmount(String(calculateLineAmount(q, r)));
    } else {
      setEntryAmount('');
    }
  };

  const focusAndSelect = (ref: React.RefObject<HTMLInputElement | null>) => {
    requestAnimationFrame(() => {
      const el = ref.current;
      if (el) {
        el.focus();
        try {
          el.select();
        } catch {
          // Safari may ignore select() on some input types
        }
      }
    });
  };

  // Step 2: Tap product suggestion -> fill name & sale price, default unit, focus Quantity
  const handleSelectProduct = (product: InventoryItem) => {
    setSelectedInventoryId(product.id);
    setItemSearch(product.name);
    setEntryRate(String(product.sale_price));
    setEntryUnit(defaultUnit);
    setEntryQty('');
    setEntryAmount('');
    setEntryAmountOverridden(false);
    setEntryError(null);
    setShowProductDropdown(false);
    setProductSuggestions([]);
    focusAndSelect(qtyRef);
  };

  // Step 6: Add item to estimate, clear entry inputs, return focus to Item Search
  const handleAddItem = () => {
    setEntryError(null);

    const trimmedName = itemSearch.trim();
    if (!trimmedName) {
      setEntryError('Select a product or enter an item name.');
      focusAndSelect(itemSearchRef);
      return;
    }

    const qty = Number(entryQty.trim());
    if (entryQty.trim() === '' || !Number.isFinite(qty) || qty <= 0) {
      setEntryError('Enter a valid quantity greater than 0.');
      focusAndSelect(qtyRef);
      return;
    }

    const rate = Number(entryRate.trim());
    if (entryRate.trim() === '' || !Number.isFinite(rate) || rate < 0) {
      setEntryError('Enter a valid rate (0 or higher).');
      focusAndSelect(rateRef);
      return;
    }

    const autoAmount = calculateLineAmount(qty, rate);
    const parsedAmt = entryAmount.trim() === '' ? autoAmount : Number(entryAmount.trim());
    if (!Number.isFinite(parsedAmt) || parsedAmt < 0) {
      setEntryError('Enter a valid non-negative amount.');
      focusAndSelect(amountRef);
      return;
    }

    const finalAmount = entryAmountOverridden ? roundMoney(parsedAmt) : autoAmount;

    const newLine: EstimateLineItem = {
      inventory_item_id: isCustomMode ? null : selectedInventoryId,
      item_name: trimmedName,
      quantity: roundQuantity(qty),
      unit: entryUnit || defaultUnit,
      rate: roundMoney(rate),
      amount: finalAmount,
      is_amount_overridden: entryAmountOverridden,
      is_custom_item: isCustomMode || !selectedInventoryId,
      display_order: items.length,
    };

    setItems((prev) => [...prev, newLine]);

    // Clear entry fields and return focus straight back to Item Search
    setItemSearch('');
    setSelectedInventoryId(null);
    setEntryQty('');
    setEntryRate('');
    setEntryAmount('');
    setEntryUnit(defaultUnit);
    setEntryAmountOverridden(false);
    setProductSuggestions([]);
    setShowProductDropdown(false);
    focusAndSelect(itemSearchRef);
  };

  // Inline line item edits
  const updateLineItem = (idx: number, patch: Partial<EstimateLineItem>) => {
    setItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const next = { ...item, ...patch };
        if (!next.is_amount_overridden) {
          next.amount = calculateLineAmount(next.quantity, next.rate);
        }
        return next;
      })
    );
  };

  const moveLineItem = (idx: number, direction: -1 | 1) => {
    setItems((prev) => {
      const target = idx + direction;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const temp = copy[idx];
      copy[idx] = copy[target];
      copy[target] = temp;
      return copy.map((it, i) => ({ ...it, display_order: i }));
    });
    setEditingLineIdx(null);
  };

  const removeLineItem = (idx: number) => {
    setItems((prev) =>
      prev.filter((_, i) => i !== idx).map((it, i) => ({ ...it, display_order: i }))
    );
    if (editingLineIdx === idx) setEditingLineIdx(null);
  };

  // Save final estimate atomically
  const handleSaveEstimate = async (openPreviewAfter: boolean) => {
    if (submitting) return;
    setFormError(null);

    if (!partyName.trim()) {
      setFormError('Please enter the Party Name before saving.');
      return;
    }
    if (items.length === 0) {
      setFormError('Please add at least one product before saving.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = estimateId ? `/api/estimates/${estimateId}` : '/api/estimates';
      const method = estimateId ? 'PUT' : 'POST';

      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: estimateId,
          party_name: partyName.trim(),
          estimate_date: estimateDate,
          estimate_time: estimateTime,
          status: 'saved',
          items: items.map((it, idx) => ({ ...it, display_order: idx })),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not save estimate. Please try again.');
      }

      const savedId = data.estimate?.id ?? estimateId;
      setEstimateId(savedId);
      setEstimateNumber(data.estimate?.estimate_number ?? estimateNumber);
      setEstimateStatus('saved');
      setActiveDraftId(null);
      setDraftStatus('saved');

      try {
        sessionStorage.removeItem(LOCAL_RECOVERY_KEY);
      } catch {
        // Ignore
      }

      if (openPreviewAfter && savedId) {
        router.push(`/estimates/${savedId}/preview`);
      } else {
        router.push('/estimates');
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save estimate.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="px-4 pt-3 pb-8">
      {/* Top Bar */}
      <header className="mb-3 flex items-center justify-between gap-2">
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
            <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {isDuplicateMode
                ? 'Duplicate Estimate'
                : estimateId && estimateStatus === 'saved'
                ? 'Edit Estimate'
                : 'New Estimate'}
            </h1>
            {estimateNumber && (
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {estimateNumber}
              </p>
            )}
          </div>
        </div>

        {/* Live Draft Auto-Save Indicator */}
        <div className="flex items-center gap-1.5 text-xs font-medium">
          {draftStatus === 'saving' && (
            <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-1 text-blue-700 dark:bg-blue-950/60 dark:text-sky-300">
              <RefreshCw className="h-3 w-3 animate-spin" /> Saving…
            </span>
          )}
          {draftStatus === 'saved' && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
              <Cloud className="h-3 w-3" /> Saved
            </span>
          )}
          {draftStatus === 'offline' && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
              <CloudOff className="h-3 w-3" /> Offline
            </span>
          )}
          {draftStatus === 'failed' && (
            <button
              type="button"
              onClick={saveDraftToServer}
              className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-1 text-red-700 underline dark:bg-red-950/60 dark:text-red-300"
            >
              Save failed — retry
            </button>
          )}
        </div>
      </header>

      {formError && (
        <div
          role="alert"
          className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
        >
          {formError}
        </div>
      )}

      {/* Estimate Header Card: Party Name, Date, Day, Time */}
      <section className="mb-4 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="relative mb-3">
          <label
            htmlFor="party-name-input"
            className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
          >
            Party Name <span className="text-red-500">*</span>
          </label>
          <input
            id="party-name-input"
            type="text"
            value={partyName}
            onChange={(e) => {
              setPartyName(e.target.value);
              setShowPartyDropdown(true);
            }}
            onFocus={() => setShowPartyDropdown(true)}
            onBlur={() => setTimeout(() => setShowPartyDropdown(false), 180)}
            placeholder="e.g. GURUKRUPA KHARDA"
            maxLength={200}
            autoComplete="off"
            className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />

          {showPartyDropdown && partySuggestions.length > 0 && (
            <ul className="absolute left-0 right-0 top-full z-30 mt-1 max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900">
              {partySuggestions.map((p) => (
                <li key={p}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setPartyName(p);
                      setShowPartyDropdown(false);
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-sm font-medium text-slate-800 hover:bg-blue-50 dark:text-slate-100 dark:hover:bg-slate-800"
                  >
                    {p}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div>
            <label
              htmlFor="estimate-date-input"
              className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
            >
              Date ({formatDateDDMMYYYY(estimateDate)})
            </label>
            <input
              id="estimate-date-input"
              type="date"
              value={estimateDate}
              onChange={(e) => setEstimateDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Day
            </label>
            <div className="flex min-h-[42px] items-center rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-sm font-medium text-slate-700 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-200">
              {derivedDay || '—'}
            </div>
          </div>

          <div>
            <label
              htmlFor="estimate-time-input"
              className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
            >
              Time ({estimateTime})
            </label>
            <input
              id="estimate-time-input"
              type="time"
              value={time12To24(estimateTime)}
              onChange={(e) => setEstimateTime(time24To12(e.target.value))}
              className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
        </div>
      </section>

      {/* FAST PRODUCT ENTRY WORKFLOW CARD */}
      <section className="mb-4 rounded-2xl border-2 border-blue-200 bg-white p-3.5 shadow-sm dark:border-sky-900/70 dark:bg-slate-900">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wide text-blue-700 dark:text-sky-400">
            Quick Add Product
          </h2>
          <button
            type="button"
            onClick={() => {
              setIsCustomMode((prev) => !prev);
              setSelectedInventoryId(null);
              setShowProductDropdown(false);
              setProductSuggestions([]);
              focusAndSelect(itemSearchRef);
            }}
            className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
              isCustomMode
                ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200'
                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            {isCustomMode ? 'Custom Item: ON' : '+ Custom Item'}
          </button>
        </div>

        {/* Step 1: Item Search */}
        <div className="relative mb-2.5">
          <label htmlFor="fast-item-search" className="sr-only">
            Search inventory item
          </label>
          <input
            ref={itemSearchRef}
            id="fast-item-search"
            type="text"
            value={itemSearch}
            onChange={(e) => {
              setItemSearch(e.target.value);
              setSelectedInventoryId(null);
              setEntryError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (!isCustomMode && productSuggestions.length > 0 && !selectedInventoryId) {
                  handleSelectProduct(productSuggestions[0]);
                } else if (itemSearch.trim()) {
                  focusAndSelect(qtyRef);
                }
              }
            }}
            placeholder={
              isCustomMode
                ? 'Type custom product name (not added to inventory)…'
                : 'Type product name (e.g. PAYAL, WOOFER)…'
            }
            enterKeyHint="next"
            autoComplete="off"
            className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-3 text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />

          {/* Autocomplete Product Suggestions (Sale Price ONLY — never Purchase Price) */}
          {showProductDropdown && !isCustomMode && (
            <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900">
              {searchingProducts ? (
                <div className="px-3.5 py-3 text-xs text-slate-500">Searching inventory…</div>
              ) : productSuggestions.length === 0 ? (
                <div className="px-3.5 py-3 text-xs text-slate-500">
                  No matching inventory item. Tap <strong>+ Custom Item</strong> to enter manually.
                </div>
              ) : (
                productSuggestions.map((prod) => (
                  <button
                    key={prod.id}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleSelectProduct(prod)}
                    className="flex w-full items-center justify-between gap-3 border-b border-slate-100 px-3.5 py-3 text-left last:border-0 hover:bg-blue-50 active:bg-blue-100 dark:border-slate-800 dark:hover:bg-slate-800"
                  >
                    <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {prod.name}
                    </span>
                    <span className="shrink-0 text-sm font-bold text-blue-700 dark:text-sky-400">
                      {formatINR(prod.sale_price)}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {/* Steps 3, 4, 5: Qty -> Unit -> Rate -> Amount */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {/* Quantity */}
          <div>
            <label
              htmlFor="fast-qty"
              className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400"
            >
              Quantity
            </label>
            <input
              ref={qtyRef}
              id="fast-qty"
              type="text"
              inputMode="decimal"
              enterKeyHint="next"
              value={entryQty}
              onChange={(e) => {
                setEntryQty(e.target.value);
                syncAutoAmount(e.target.value, entryRate);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  focusAndSelect(rateRef);
                }
              }}
              placeholder="0"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 font-semibold text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          {/* Unit */}
          <div>
            <label
              htmlFor="fast-unit"
              className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400"
            >
              Unit
            </label>
            <select
              id="fast-unit"
              value={entryUnit}
              onChange={(e) => setEntryUnit(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2.5 text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {AVAILABLE_UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>

          {/* Rate / Unit */}
          <div>
            <label
              htmlFor="fast-rate"
              className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400"
            >
              Rate (₹)
            </label>
            <input
              ref={rateRef}
              id="fast-rate"
              type="text"
              inputMode="decimal"
              enterKeyHint="next"
              value={entryRate}
              onChange={(e) => {
                setEntryRate(e.target.value);
                syncAutoAmount(entryQty, e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  focusAndSelect(amountRef);
                }
              }}
              placeholder="0"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 font-semibold text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          {/* Amount (auto or manual override) */}
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label
                htmlFor="fast-amount"
                className="text-[11px] font-semibold text-slate-600 dark:text-slate-400"
              >
                Amount (₹)
              </label>
              {entryAmountOverridden && (
                <button
                  type="button"
                  onClick={() => {
                    setEntryAmountOverridden(false);
                    syncAutoAmount(entryQty, entryRate, true);
                  }}
                  title="Reset to Quantity × Rate"
                  className="inline-flex items-center gap-0.5 text-[10px] font-bold text-amber-700 underline dark:text-amber-400"
                >
                  <RotateCcw className="h-2.5 w-2.5" /> Auto
                </button>
              )}
            </div>
            <input
              ref={amountRef}
              id="fast-amount"
              type="text"
              inputMode="decimal"
              enterKeyHint="done"
              value={entryAmount}
              onChange={(e) => {
                setEntryAmount(e.target.value);
                setEntryAmountOverridden(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddItem();
                }
              }}
              placeholder="Auto"
              className={`w-full rounded-xl border px-3 py-2.5 font-semibold focus:outline-none focus:ring-2 ${
                entryAmountOverridden
                  ? 'border-amber-400 bg-amber-50/70 text-amber-900 focus:border-amber-500 focus:ring-amber-500/20 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-200'
                  : 'border-slate-300 bg-white text-slate-900 focus:border-blue-600 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
              }`}
            />
          </div>
        </div>

        {entryAmountOverridden && (
          <p className="mt-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
            Manual amount override active. Tap <strong>Auto</strong> above to recalculate from Qty × Rate.
          </p>
        )}

        {entryError && (
          <p className="mt-2 text-xs font-medium text-red-600 dark:text-red-400">{entryError}</p>
        )}

        {/* Visible iPhone-friendly fallback navigation & Add Item controls */}
        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const active = document.activeElement;
              if (active === qtyRef.current) focusAndSelect(rateRef);
              else if (active === rateRef.current) focusAndSelect(amountRef);
              else focusAndSelect(qtyRef);
            }}
            className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            Next <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleAddItem}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 active:bg-blue-800"
          >
            <Plus className="h-4 w-4" />
            Add Item
          </button>
        </div>
      </section>

      {/* ADDED LINE ITEMS LIST */}
      <section className="mb-4 rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Items ({items.length})
          </h2>
          <span className="text-sm font-bold text-blue-700 dark:text-sky-400">
            {formatINR(total)}
          </span>
        </div>

        {items.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
            Search and tap products above to add them to this estimate.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {items.map((item, idx) => {
              const isEditing = editingLineIdx === idx;
              return (
                <div key={`${idx}-${item.item_name}`} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingLineIdx(isEditing ? null : idx)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-xs font-bold text-slate-400">{idx + 1}.</span>
                        <span className="break-words text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {item.item_name}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 dark:text-slate-400">
                        <span>
                          {item.quantity} {item.unit} × {formatINR(item.rate)}
                        </span>
                        {item.is_amount_overridden && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">
                            Manual Amount
                          </span>
                        )}
                        {item.is_custom_item && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            Custom
                          </span>
                        )}
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-1">
                      <span className="mr-1 text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatINR(item.amount)}
                      </span>
                      <button
                        type="button"
                        onClick={() => moveLineItem(idx, -1)}
                        disabled={idx === 0}
                        aria-label="Move item up"
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveLineItem(idx, 1)}
                        disabled={idx === items.length - 1}
                        aria-label="Move item down"
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeLineItem(idx)}
                        aria-label={`Remove ${item.item_name}`}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Inline Editor for Existing Line Item */}
                  {isEditing && (
                    <div className="mt-3 space-y-2 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                      <input
                        type="text"
                        value={item.item_name}
                        onChange={(e) => updateLineItem(idx, { item_name: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                      />
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <div>
                          <label className="text-[10px] font-semibold text-slate-500">Qty</label>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={String(item.quantity)}
                            onChange={(e) => {
                              const q = Number(e.target.value);
                              if (Number.isFinite(q) && q > 0) {
                                updateLineItem(idx, { quantity: roundQuantity(q) });
                              }
                            }}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-semibold text-slate-500">Unit</label>
                          <select
                            value={item.unit}
                            onChange={(e) => updateLineItem(idx, { unit: e.target.value })}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900"
                          >
                            {AVAILABLE_UNITS.map((u) => (
                              <option key={u} value={u}>
                                {u}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="text-[10px] font-semibold text-slate-500">Rate (₹)</label>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={String(item.rate)}
                            onChange={(e) => {
                              const r = Number(e.target.value);
                              if (Number.isFinite(r) && r >= 0) {
                                updateLineItem(idx, { rate: roundMoney(r) });
                              }
                            }}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900"
                          />
                        </div>
                        <div>
                          <div className="flex items-center justify-between">
                            <label className="text-[10px] font-semibold text-slate-500">
                              Amount (₹)
                            </label>
                            {item.is_amount_overridden && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateLineItem(idx, {
                                    is_amount_overridden: false,
                                    amount: calculateLineAmount(item.quantity, item.rate),
                                  })
                                }
                                className="text-[10px] font-bold text-amber-700 underline"
                              >
                                Reset
                              </button>
                            )}
                          </div>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={String(item.amount)}
                            onChange={(e) => {
                              const a = Number(e.target.value);
                              if (Number.isFinite(a) && a >= 0) {
                                updateLineItem(idx, {
                                  amount: roundMoney(a),
                                  is_amount_overridden: true,
                                });
                              }
                            }}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900"
                          />
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setEditingLineIdx(null)}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white dark:bg-slate-700"
                      >
                        <Check className="h-3.5 w-3.5" /> Done Editing Line
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* TOTALS SUMMARY CARD */}
      <section className="mb-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between text-sm text-slate-600 dark:text-slate-400">
          <span>Sub Total</span>
          <span className="font-semibold tabular-nums">{formatINR(subtotal)}</span>
        </div>
        <div className="mt-1.5 flex items-center justify-between border-t border-slate-100 pt-2 text-lg font-bold text-slate-900 dark:border-slate-800 dark:text-slate-100">
          <span>Final Total</span>
          <span className="tabular-nums text-blue-700 dark:text-sky-400">{formatINR(total)}</span>
        </div>
        <p className="mt-2 rounded-xl bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 dark:bg-slate-800/70 dark:text-slate-300">
          {amountWords}
        </p>
      </section>

      {/* FINAL ACTION BUTTONS */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          disabled={submitting}
          onClick={() => handleSaveEstimate(false)}
          className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        >
          <Save className="h-4 w-4" />
          {submitting ? 'Saving…' : 'Save Estimate'}
        </button>
        <button
          type="button"
          disabled={submitting}
          onClick={() => handleSaveEstimate(true)}
          className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
        >
          <Eye className="h-4 w-4" />
          Save &amp; Preview PDF
        </button>
      </div>
    </div>
  );
}
