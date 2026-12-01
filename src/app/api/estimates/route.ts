import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/supabase/server';
import { saveEstimateSchema } from '@/lib/validation';
import { escapeLikePattern } from '@/lib/sanitize';
import { calculateLineAmount, roundMoney, roundQuantity } from '@/lib/money';

export async function GET(request: NextRequest) {
  const { supabase, errorResponse } = await requireAdminApi();
  if (errorResponse || !supabase) return errorResponse!;

  const { searchParams } = new URL(request.url);
  const rawQuery = (searchParams.get('q') ?? '').trim();
  const status = searchParams.get('status') ?? 'all';
  const fromDate = (searchParams.get('from') ?? '').trim();
  const toDate = (searchParams.get('to') ?? '').trim();
  const offset = Math.max(0, Number.parseInt(searchParams.get('offset') ?? '0', 10) || 0);
  const limit = Math.min(100, Math.max(1, Number.parseInt(searchParams.get('limit') ?? '30', 10) || 30));

  let query = supabase
    .from('estimates')
    .select(
      'id, estimate_number, party_name, estimate_date, estimate_time, status, subtotal, total, created_at, updated_at, estimate_items(count)',
      { count: 'exact' }
    )
    .order('updated_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (status === 'draft' || status === 'saved') {
    query = query.eq('status', status);
  }

  if (rawQuery.length > 0) {
    const escaped = escapeLikePattern(rawQuery);
    query = query.or(`party_name.ilike.%${escaped}%,estimate_number.ilike.%${escaped}%`);
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(fromDate)) {
    query = query.gte('estimate_date', fromDate);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
    query = query.lte('estimate_date', toDate);
  }

  const { data, count, error } = await query;

  if (error) {
    return NextResponse.json(
      { error: 'Failed to load estimates.' },
      { status: 500 }
    );
  }

  const estimates = (data ?? []).map((row) => {
    const itemCountArr = row.estimate_items as unknown as { count: number }[] | null;
    return {
      id: row.id,
      estimate_number: row.estimate_number,
      party_name: row.party_name,
      estimate_date: row.estimate_date,
      estimate_time: row.estimate_time,
      status: row.status,
      subtotal: Number(row.subtotal),
      total: Number(row.total),
      created_at: row.created_at,
      updated_at: row.updated_at,
      item_count: itemCountArr?.[0]?.count ?? 0,
    };
  });

  const totalCount = count ?? 0;
  return NextResponse.json(
    {
      estimates,
      totalCount,
      hasMore: offset + estimates.length < totalCount,
    },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
}

export async function POST(request: NextRequest) {
  const { supabase, errorResponse } = await requireAdminApi();
  if (errorResponse || !supabase) return errorResponse!;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = saveEstimateSchema.safeParse(body);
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
      id: payload.id ?? null,
      party_name: payload.party_name,
      estimate_date: payload.estimate_date,
      estimate_time: payload.estimate_time,
      status: payload.status,
    },
    p_items: normalizedItems,
  });

  if (error) {
    return NextResponse.json(
      { error: error.message || 'Could not save estimate. Please try again.' },
      { status: 500 }
    );
  }

  return NextResponse.json(
    { estimate: data },
    { status: 201, headers: { 'Cache-Control': 'private, no-store' } }
  );
}
