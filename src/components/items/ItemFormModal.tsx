'use client';

import React, { useEffect, useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { InventoryItem } from '@/lib/types';

interface ItemFormModalProps {
  open: boolean;
  onClose: () => void;
  editingItem: InventoryItem | null;
  onSaved: (item: InventoryItem, isEdit: boolean) => void;
}

export function ItemFormModal({
  open,
  onClose,
  editingItem,
  onSaved,
}: ItemFormModalProps) {
  const [name, setName] = useState('');
  const [salePrice, setSalePrice] = useState('');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingItem) {
      setName(editingItem.name);
      setSalePrice(String(editingItem.sale_price));
      setPurchasePrice(
        editingItem.purchase_price !== null && editingItem.purchase_price !== undefined
          ? String(editingItem.purchase_price)
          : ''
      );
    } else {
      setName('');
      setSalePrice('');
      setPurchasePrice('');
    }
    setError(null);
  }, [open, editingItem]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Item name is required.');
      return;
    }

    const parsedSale = Number(salePrice.trim());
    if (salePrice.trim() === '' || !Number.isFinite(parsedSale) || parsedSale < 0) {
      setError('Sale price must be a valid non-negative number.');
      return;
    }

    let parsedPurchase: number | null = null;
    if (purchasePrice.trim() !== '') {
      const p = Number(purchasePrice.trim());
      if (!Number.isFinite(p) || p < 0) {
        setError('Purchase price must be a valid non-negative number, or leave it blank.');
        return;
      }
      parsedPurchase = p;
    }

    setSaving(true);
    setError(null);

    try {
      const url = editingItem ? `/api/items/${editingItem.id}` : '/api/items';
      const method = editingItem ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmedName,
          sale_price: parsedSale,
          purchase_price: parsedPurchase,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not save item. Please try again.');
        setSaving(false);
        return;
      }

      onSaved(data.item, Boolean(editingItem));
      onClose();
    } catch {
      setError('Network error. Please check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingItem ? 'Edit Item' : 'Add New Item'}
      maxWidthClass="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
          >
            {error}
          </div>
        )}

        <div>
          <label
            htmlFor="item-name-input"
            className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200"
          >
            Item Name <span className="text-red-500">*</span>
          </label>
          <input
            id="item-name-input"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. LED Bulb 9W"
            maxLength={300}
            required
            autoFocus
            className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-3 text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>

        <div>
          <label
            htmlFor="sale-price-input"
            className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200"
          >
            Sale Price (₹) <span className="text-red-500">*</span>
          </label>
          <input
            id="sale-price-input"
            type="text"
            inputMode="decimal"
            enterKeyHint="next"
            value={salePrice}
            onChange={(e) => setSalePrice(e.target.value)}
            placeholder="e.g. 140"
            required
            className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-3 text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>

        <div>
          <label
            htmlFor="purchase-price-input"
            className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200"
          >
            Purchase Price (₹){' '}
            <span className="font-normal text-slate-400">(optional)</span>
          </label>
          <input
            id="purchase-price-input"
            type="text"
            inputMode="decimal"
            enterKeyHint="done"
            value={purchasePrice}
            onChange={(e) => setPurchasePrice(e.target.value)}
            placeholder="Leave blank if not needed"
            className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-3 text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          {editingItem && (
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Clear this field to remove the purchase price. Editing prices never changes saved estimates.
            </p>
          )}
        </div>

        <div className="flex flex-col-reverse gap-2.5 pt-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="min-h-[44px] rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {saving ? 'Saving…' : editingItem ? 'Save Changes' : 'Add Item'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
