import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/supabase/server';
import { saveEstimateSchema } from '@/lib/validation';
import { calculateLineAmount, roundMoney, roundQuantity } from '@/lib/money';
import { normalizeItemName } from '@/lib/sanitize';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { supabase, errorResponse } = await requireAdminApi();
  if (errorResponse || !supabase) return errorResponse!;

  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: 'Invalid estimate ID.' }, { status: 400 });
  }

  const refreshRates = new URL(request.url).searchParams.get('refreshRates') === 'true';

  const [{ data: estimate, error: estErr }, { data: items, error: itemsErr }] = await Promise.all([
    supabase
      .from('estimates')
      .select('id, estimate_number, party_name, estimate_date, estimate_time, status, subtotal, total, created_at, updated_at')
      .eq('id', id)
      .single(),
    supabase
      .from('estimate_items')
      .select('id, inventory_item_id, item_name, quantity, unit, rate, amount, is_amount_overridden, is_custom_item, display_order')
      .eq('estimate_id', id)
      .order('display_order', { ascending: true }),
  ]);

  if (estErr || !estimate) {
    return NextResponse.json({ error: 'Estimate not found.' }, { status: 404 });
  }
  if (itemsErr) {
    return NextResponse.json({ error: 'Failed to load estimate items.' }, { status: 500 });
  }

  let mappedItems = (items ?? []).map((it) => ({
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
  }));

  // Optional explicit refresh of rates from current inventory (used during Duplicate Estimate)
  if (refreshRates && mappedItems.length > 0) {
    const ids = mappedItems
      .map((i) => i.inventory_item_id)
      .filter((v): v is string => Boolean(v));
    const normNames = mappedItems.map((i) => normalizeItemName(i.item_name));

    const [{ data: byId }, { data: byName }] = await Promise.all([
      ids.length > 0
        ? supabase.from('items').select('id, name, sale_price').in('id', ids)
        : Promise.resolve({ data: [] as { id: string; name: string; sale_price: number }[] }),
      supabase.from('items').select('id, name, name_norm, sale_price').in('name_norm', normNames),
    ]);

    const priceById = new Map<string, number>();
    for (const row of byId ?? []) {
      priceById.set(row.id, Number(row.sale_price));
    }
    const priceByNorm = new Map<string, { id: string; price: number }>();
    for (const row of byName ?? []) {
      priceByNorm.set(row.name_norm, { id: row.id, price: Number(row.sale_price) });
    }

    mappedItems = mappedItems.map((it) => {
      let currentPrice: number | undefined;
      let matchedId = it.inventory_item_id;
      if (it.inventory_item_id && priceById.has(it.inventory_item_id)) {
        currentPrice = priceById.get(it.inventory_item_id);
      } else {
        const hit = priceByNorm.get(normalizeItemName(it.item_name));
        if (hit) {
          currentPrice = hit.price;
          matchedId = hit.id;
        }
      }
      if (currentPrice !== undefined) {
        return {
          ...it,
          inventory_item_id: matchedId,
          rate: roundMoney(currentPrice),
          amount: calculateLineAmount(it.quantity, currentPrice),
          is_amount_overridden: false,
        };
      }
      return it;
    });
  }

  return NextResponse.json(
    {
      estimate: {
        ...estimate,
        subtotal: Number(estimate.subtotal),
        total: Number(estimate.total),
        items: mappedItems,
      },
    },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
}

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { supabase, errorResponse } = await requireAdminApi();
  if (errorResponse || !supabase) return errorResponse!;

  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: 'Invalid estimate ID.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = saveEstimateSchema.safeParse({ ...(body as object), id });
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid estimate data.' },
      { status: 400 }
    );
  }

  const payload = parsed.data;
  const normalizedItems = payload.items.map((item, idx) => {
    const qty = roundQuantity(item.quantity);
    const rate = roundMoney(item.rate);
    const amount = item.is_amount_overridden
      ? roundMoney(item.amount)
      : calculateLineAmount(qty, rate);
    return {
      inventory_item_id: item.inventory_item_id ?? null,
      item_name: item.item_name,
      quantity: qty,
      unit: item.unit,
      rate,
      amount,
      is_amount_overridden: item.is_amount_overridden,
      is_custom_item: item.is_custom_item,
      display_order: idx,
    };
  });

  const { data, error } = await supabase.rpc('save_estimate_atomic', {
    p_estimate: {
      id,
      party_name: payload.party_name,
      estimate_date: payload.estimate_date,
      estimate_time: payload.estimate_time,
      status: payload.status,
    },
    p_items: normalizedItems,
  });

  if (error) {
    return NextResponse.json(
      { error: error.message || 'Could not update estimate.' },
      { status: 500 }
    );
  }

  return NextResponse.json(
    { estimate: data },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { supabase, errorResponse } = await requireAdminApi();
  if (errorResponse || !supabase) return errorResponse!;

  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: 'Invalid estimate ID.' }, { status: 400 });
  }

  const { error } = await supabase.from('estimates').delete().eq('id', id);
  if (error) {
    return NextResponse.json(
      { error: 'Could not delete estimate. Please try again.' },
      { status: 500 }
    );
  }

  return NextResponse.json(
    { deleted: true },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
}
