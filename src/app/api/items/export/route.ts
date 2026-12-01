import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/supabase/server';
import { checkRateLimit } from '@/lib/rate-limit';
import { InventoryItem } from '@/lib/types';

const PAGE_SIZE = 1000;

export async function GET() {
  const { supabase, user, errorResponse } = await requireAdminApi();
  if (errorResponse || !supabase || !user) return errorResponse!;

  const rl = checkRateLimit(`export-items:${user.id}`, 10, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Too many export requests. Please wait ${rl.retryAfterSeconds}s.` },
      { status: 429 }
    );
  }

  const allItems: InventoryItem[] = [];
  let offset = 0;

  while (true) {
    const { data, error } = await supabase
      .from('items')
      .select('id, name, sale_price, purchase_price, created_at, updated_at')
      .order('name', { ascending: true })
      .order('id', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) {
      return NextResponse.json(
        { error: 'Failed to export inventory. Please try again.' },
        { status: 500 }
      );
    }

    const batch = (data ?? []).map((row) => ({
      id: row.id,
      name: row.name,
      sale_price: Number(row.sale_price),
      purchase_price: row.purchase_price !== null ? Number(row.purchase_price) : null,
      created_at: row.created_at,
      updated_at: row.updated_at,
    }));

    allItems.push(...batch);
    if (batch.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  return NextResponse.json(
    { items: allItems, totalCount: allItems.length },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
}
