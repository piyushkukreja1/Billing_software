import React from 'react';
import { requireAdminPage } from '@/lib/supabase/server';
import { EstimateEditor } from '@/components/estimates/EstimateEditor';
import { Estimate, EstimateLineItem } from '@/lib/types';
import { calculateLineAmount, roundMoney } from '@/lib/money';
import { normalizeItemName } from '@/lib/sanitize';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function NewEstimatePage({
  searchParams,
}: {
  searchParams: Promise<{ duplicateFrom?: string; refreshRates?: string }>;
}) {
  const params = await searchParams;
  const duplicateFrom = params.duplicateFrom;
  const refreshRates = params.refreshRates === 'true';

  if (duplicateFrom && UUID_RE.test(duplicateFrom)) {
    const { supabase } = await requireAdminPage();
    const [{ data: est }, { data: lineItems }] = await Promise.all([
      supabase
        .from('estimates')
        .select('id, estimate_number, party_name, estimate_date, estimate_time, status, subtotal, total, created_at, updated_at')
        .eq('id', duplicateFrom)
        .maybeSingle(),
      supabase
        .from('estimate_items')
        .select('id, inventory_item_id, item_name, quantity, unit, rate, amount, is_amount_overridden, is_custom_item, display_order')
        .eq('estimate_id', duplicateFrom)
        .order('display_order', { ascending: true }),
    ]);

    if (est) {
      let mapped: EstimateLineItem[] = (lineItems ?? []).map((it) => ({
        inventory_item_id: it.inventory_item_id,
        item_name: it.item_name,
        quantity: Number(it.quantity),
        unit: it.unit,
        rate: Number(it.rate),
        amount: Number(it.amount),
        is_amount_overridden: Boolean(it.is_amount_overridden),
        is_custom_item: Boolean(it.is_custom_item),
        display_order: Number(it.display_order),
      }));

      if (refreshRates && mapped.length > 0) {
        const ids = mapped
          .map((m) => m.inventory_item_id)
          .filter((v): v is string => Boolean(v));
        const norms = mapped.map((m) => normalizeItemName(m.item_name));

        const [{ data: byId }, { data: byNorm }] = await Promise.all([
          ids.length > 0
            ? supabase.from('items').select('id, sale_price').in('id', ids)
            : Promise.resolve({ data: [] as { id: string; sale_price: number }[] }),
          supabase.from('items').select('id, name_norm, sale_price').in('name_norm', norms),
        ]);

        const mapId = new Map<string, number>();
        for (const r of byId ?? []) mapId.set(r.id, Number(r.sale_price));
        const mapNorm = new Map<string, { id: string; price: number }>();
        for (const r of byNorm ?? []) mapNorm.set(r.name_norm, { id: r.id, price: Number(r.sale_price) });

        mapped = mapped.map((m) => {
          let newRate: number | undefined;
          let matchedId = m.inventory_item_id;
          if (m.inventory_item_id && mapId.has(m.inventory_item_id)) {
            newRate = mapId.get(m.inventory_item_id);
          } else {
            const hit = mapNorm.get(normalizeItemName(m.item_name));
            if (hit) {
              newRate = hit.price;
              matchedId = hit.id;
            }
          }
          if (newRate !== undefined) {
            return {
              ...m,
              inventory_item_id: matchedId,
              rate: roundMoney(newRate),
              amount: calculateLineAmount(m.quantity, newRate),
              is_amount_overridden: false,
            };
          }
          return m;
        });
      }

      const duplicated: Estimate = {
        ...est,
        subtotal: Number(est.subtotal),
        total: Number(est.total),
        items: mapped,
      };
      return <EstimateEditor initialEstimate={duplicated} isDuplicateMode />;
    }
  }

  return <EstimateEditor />;
}
