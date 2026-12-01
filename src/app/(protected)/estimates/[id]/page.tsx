import React from 'react';
import { notFound } from 'next/navigation';
import { requireAdminPage } from '@/lib/supabase/server';
import { EstimateEditor } from '@/components/estimates/EstimateEditor';
import { Estimate } from '@/lib/types';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function EditEstimatePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();

  const { supabase } = await requireAdminPage();

  const [{ data: estimate }, { data: items }] = await Promise.all([
    supabase
      .from('estimates')
      .select('id, estimate_number, party_name, estimate_date, estimate_time, status, subtotal, total, created_at, updated_at')
      .eq('id', id)
      .maybeSingle(),
    supabase
      .from('estimate_items')
      .select('id, inventory_item_id, item_name, quantity, unit, rate, amount, is_amount_overridden, is_custom_item, display_order')
      .eq('estimate_id', id)
      .order('display_order', { ascending: true }),
  ]);

  if (!estimate) notFound();

  const fullEstimate: Estimate = {
    ...estimate,
    subtotal: Number(estimate.subtotal),
    total: Number(estimate.total),
    items: (items ?? []).map((it) => ({
      id: it.id,
      inventory_item_id: it.inventory_item_id,
      item_name: it.item_name,
      quantity: Number(it.quantity),
      unit: it.unit,
      rate: Number(it.rate),
      amount: Number(it.amount),
      is_amount_overridden: Boolean(it.is_amount_overridden),
      is_custom_item: Boolean(it.is_custom_item),
      display_order: Number(it.display_order),
    })),
  };

  return <EstimateEditor initialEstimate={fullEstimate} />;
}
