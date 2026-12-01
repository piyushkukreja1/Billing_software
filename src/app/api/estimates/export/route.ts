import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/supabase/server';
import { checkRateLimit } from '@/lib/rate-limit';

const PAGE_SIZE = 500;

export async function GET() {
  const { supabase, user, errorResponse } = await requireAdminApi();
  if (errorResponse || !supabase || !user) return errorResponse!;

  const rl = checkRateLimit(`export-estimates:${user.id}`, 10, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Too many backup requests. Please wait ${rl.retryAfterSeconds}s.` },
      { status: 429 }
    );
  }

  const allEstimates: unknown[] = [];
  let offset = 0;

  while (true) {
    const { data, error } = await supabase
      .from('estimates')
      .select(
        'id, estimate_number, party_name, estimate_date, estimate_time, status, subtotal, total, created_at, updated_at, estimate_items(id, inventory_item_id, item_name, quantity, unit, rate, amount, is_amount_overridden, is_custom_item, display_order)'
      )
      .order('estimate_date', { ascending: false })
      .order('created_at', { ascending: false })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) {
      return NextResponse.json(
        { error: 'Failed to export estimates backup.' },
        { status: 500 }
      );
    }

    const batch = data ?? [];
    allEstimates.push(...batch);
    if (batch.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  return NextResponse.json(
    {
      exported_at: new Date().toISOString(),
      application: 'Deepak Electronics — Inventory & Estimate Manager',
      count: allEstimates.length,
      estimates: allEstimates,
    },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
}
