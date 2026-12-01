import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/supabase/server';
import { itemInputSchema } from '@/lib/validation';
import { escapeLikePattern } from '@/lib/sanitize';
import { roundMoney } from '@/lib/money';

const DEFAULT_PAGE_SIZE = 40;
const MAX_PAGE_SIZE = 100;

type RawInventoryRow = {
  id: string;
  name: string;
  sale_price: number | string;
  purchase_price?: number | string | null;
  created_at: string;
  updated_at: string;
};

export async function GET(request: NextRequest) {
  const { supabase, errorResponse } = await requireAdminApi();
  if (errorResponse || !supabase) return errorResponse!;

  const { searchParams } = new URL(request.url);
  const rawQuery = (searchParams.get('q') ?? '').trim();
  const offset = Math.max(0, Number.parseInt(searchParams.get('offset') ?? '0', 10) || 0);
  const limit = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, Number.parseInt(searchParams.get('limit') ?? String(DEFAULT_PAGE_SIZE), 10) || DEFAULT_PAGE_SIZE)
  );
  const includePurchase = searchParams.get('includePurchase') !== 'false';

  let query = (includePurchase
    ? supabase.from('items').select(
        'id, name, sale_price, purchase_price, created_at, updated_at',
        { count: 'exact' }
      )
    : supabase.from('items').select(
        'id, name, sale_price, created_at, updated_at',
        { count: 'exact' }
      ))
    .order('name', { ascending: true })
    .order('id', { ascending: true })
    .range(offset, offset + limit - 1);

  if (rawQuery.length > 0) {
    const escaped = escapeLikePattern(rawQuery);
    query = query.ilike('name', `%${escaped}%`);
  }

  const [{ data, count, error }, { count: totalInventoryCount }] = await Promise.all([
    query,
    supabase.from('items').select('id', { count: 'exact', head: true }),
  ]);

  if (error) {
    return NextResponse.json(
      { error: 'Failed to load inventory items. Please try again.' },
      { status: 500, headers: { 'Cache-Control': 'private, no-store' } }
    );
  }

  const normalized = ((data ?? []) as unknown as RawInventoryRow[]).map((r) => {
    return {
      id: String(r.id),
      name: String(r.name),
      sale_price: Number(r.sale_price),
      purchase_price:
        includePurchase && r.purchase_price !== null && r.purchase_price !== undefined
          ? Number(r.purchase_price)
          : null,
      created_at: String(r.created_at),
      updated_at: String(r.updated_at),
    };
  });

  const matchedCount = count ?? 0;

  return NextResponse.json(
    {
      items: normalized,
      matchedCount,
      totalCount: totalInventoryCount ?? matchedCount,
      hasMore: offset + normalized.length < matchedCount,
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
    return NextResponse.json(
      { error: 'Invalid JSON request body.' },
      { status: 400, headers: { 'Cache-Control': 'private, no-store' } }
    );
  }

  const parsed = itemInputSchema.safeParse(body);

  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? 'Invalid item data.';
    return NextResponse.json(
      { error: msg },
      { status: 400, headers: { 'Cache-Control': 'private, no-store' } }
    );
  }

  const { name, sale_price, purchase_price } = parsed.data;

  const { data: exists } = await supabase.rpc('name_exists', { p_name: name });

  if (exists === true) {
    return NextResponse.json(
      { error: `An item named "${name}" already exists in your inventory.` },
      { status: 409, headers: { 'Cache-Control': 'private, no-store' } }
    );
  }

  const { data, error } = await supabase
    .from('items')
    .insert({
      name,
      sale_price: roundMoney(sale_price),
      purchase_price: purchase_price === null ? null : roundMoney(purchase_price),
    })
    .select('id, name, sale_price, purchase_price, created_at, updated_at')
    .single();

  if (error) {
    if (error.code === '23505') {
      return NextResponse.json(
        { error: `An item named "${name}" already exists in your inventory.` },
        { status: 409, headers: { 'Cache-Control': 'private, no-store' } }
      );
    }

    return NextResponse.json(
      { error: 'Could not save the item. Please try again.' },
      { status: 500, headers: { 'Cache-Control': 'private, no-store' } }
    );
  }

  return NextResponse.json(
    {
      item: {
        ...data,
        sale_price: Number(data.sale_price),
        purchase_price: data.purchase_price !== null ? Number(data.purchase_price) : null,
      },
    },
    { status: 201, headers: { 'Cache-Control': 'private, no-store' } }
  );
}
