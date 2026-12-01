import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/supabase/server';
import { checkDuplicatesSchema } from '@/lib/validation';

export async function POST(request: NextRequest) {
  const { supabase, errorResponse } = await requireAdminApi();
  if (errorResponse || !supabase) return errorResponse!;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request.' }, { status: 400 });
  }

  const parsed = checkDuplicatesSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid duplicate check request.' },
      { status: 400 }
    );
  }

  const { data, error } = await supabase.rpc('existing_name_indexes', {
    p_names: parsed.data.names,
  });

  if (error) {
    return NextResponse.json(
      { error: 'Failed to check existing inventory duplicates.' },
      { status: 500 }
    );
  }

  return NextResponse.json(
    { existingIndexes: Array.isArray(data) ? data : [] },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
}
