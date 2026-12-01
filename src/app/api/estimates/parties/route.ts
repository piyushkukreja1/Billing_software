import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/supabase/server';

export async function GET(request: NextRequest) {
  const { supabase, errorResponse } = await requireAdminApi();
  if (errorResponse || !supabase) return errorResponse!;

  const q = (new URL(request.url).searchParams.get('q') ?? '').trim();

  const { data, error } = await supabase.rpc('suggest_party_names', {
    p_query: q,
    p_limit: 8,
  });

  if (error) {
    return NextResponse.json({ parties: [] }, { headers: { 'Cache-Control': 'private, no-store' } });
  }

  const parties = Array.isArray(data)
    ? data.map((row: { party_name: string }) => row.party_name)
    : [];

  return NextResponse.json(
    { parties },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
}
