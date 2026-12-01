import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/supabase/server';
import { DEFAULT_APP_SETTINGS } from '@/lib/types';
import { settingsUpdateSchema } from '@/lib/validation';

export async function GET() {
  const { supabase, user, errorResponse } = await requireAdminApi();
  if (errorResponse || !supabase || !user) return errorResponse!;

  const [settingsRes, itemsCountRes, savedEstimatesCountRes] = await Promise.all([
    supabase.from('app_settings').select('*').eq('id', 1).maybeSingle(),
    supabase.from('items').select('id', { count: 'exact', head: true }),
    supabase
      .from('estimates')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'saved'),
  ]);

  const settings = settingsRes.data
    ? { ...DEFAULT_APP_SETTINGS, ...settingsRes.data }
    : DEFAULT_APP_SETTINGS;

  return NextResponse.json(
    {
      settings,
      stats: {
        inventoryCount: itemsCountRes.count ?? 0,
        savedEstimateCount: savedEstimatesCountRes.count ?? 0,
      },
      adminEmail: user.email ?? '',
    },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
}

export async function PATCH(request: NextRequest) {
  const { supabase, errorResponse } = await requireAdminApi();
  if (errorResponse || !supabase) return errorResponse!;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = settingsUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid settings update.' },
      { status: 400 }
    );
  }

  const { data, error } = await supabase
    .from('app_settings')
    .upsert({ id: 1, ...parsed.data }, { onConflict: 'id' })
    .select('*')
    .single();

  if (error) {
    return NextResponse.json(
      { error: 'Failed to save settings.' },
      { status: 500 }
    );
  }

  return NextResponse.json(
    { settings: { ...DEFAULT_APP_SETTINGS, ...data } },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
}

/**
 * POST /api/settings -> Reset print & estimate layout settings to reference-photo defaults.
 */
export async function POST() {
  const { supabase, errorResponse } = await requireAdminApi();
  if (errorResponse || !supabase) return errorResponse!;

  const printDefaults = {
    id: 1,
    show_business_name_on_estimate: false,
    default_estimate_heading: 'Estimate',
    paper_size: 'A5',
    paper_orientation: 'portrait',
    show_estimate_number: false,
    show_day: true,
    show_time: true,
    compact_print_spacing: false,
    pdf_filename_pattern: 'Estimate_{PARTY}_{DATE}',
  };

  const { data, error } = await supabase
    .from('app_settings')
    .upsert(printDefaults, { onConflict: 'id' })
    .select('*')
    .single();

  if (error) {
    return NextResponse.json(
      { error: 'Failed to reset print settings.' },
      { status: 500 }
    );
  }

  return NextResponse.json(
    { settings: { ...DEFAULT_APP_SETTINGS, ...data } },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
}
