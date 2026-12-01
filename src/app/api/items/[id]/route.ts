import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/supabase/server';
import { itemInputSchema } from '@/lib/validation';
import { roundMoney } from '@/lib/money';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { supabase, errorResponse } = await requireAdminApi();
  if (errorResponse || !supabase) return errorResponse!;

  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: 'Invalid item ID.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = itemInputSchema.safeParse(body);
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? 'Invalid item data.';
    return NextResponse.json({ error: msg }, { status: 400 });
  }

  const { name, sale_price, purchase_price } = parsed.data;

  const { data: exists } = await supabase.rpc('name_exists', {
    p_name: name,
    p_exclude: id,
  });
  if (exists === true) {
    return NextResponse.json(
      { error: `Another item named "${name}" already exists.` },
      { status: 409 }
    );
  }

  const { data, error } = await supabase
    .from('items')
    .update({
      name,
      sale_price: roundMoney(sale_price),
      purchase_price: purchase_price === null ? null : roundMoney(purchase_price),
    })
    .eq('id', id)
    .select('id, name, sale_price, purchase_price, created_at, updated_at')
    .single();

  if (error) {
    if (error.code === '23505') {
      return NextResponse.json(
        { error: `Another item named "${name}" already exists.` },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: 'Could not update the item. Please try again.' },
      { status: 500 }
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
    return NextResponse.json({ error: 'Invalid item ID.' }, { status: 400 });
  }

  const { error } = await supabase.from('items').delete().eq('id', id);
  if (error) {
    return NextResponse.json(
      { error: 'Could not delete the item. Please try again.' },
      { status: 500 }
    );
  }

  return NextResponse.json({ deleted: true }, { headers: { 'Cache-Control': 'private, no-store' } });
}
