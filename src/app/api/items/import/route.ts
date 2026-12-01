import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/supabase/server';
import { importAddSchema, importReplaceSchema } from '@/lib/validation';
import { checkRateLimit } from '@/lib/rate-limit';

export async function POST(request: NextRequest) {
  const { supabase, user, errorResponse } = await requireAdminApi();
  if (errorResponse || !supabase || !user) return errorResponse!;

  const rl = checkRateLimit(`import:${user.id}`, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Too many import requests. Please wait ${rl.retryAfterSeconds}s and retry.` },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  if (body?.mode === 'add') {
    const parsed = importAddSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid import batch.' },
        { status: 400 }
      );
    }

    const { data, error } = await supabase.rpc('import_add_items', {
      p_rows: parsed.data.rows,
    });

    if (error) {
      return NextResponse.json(
        { error: error.message || 'Failed to add inventory items.' },
        { status: 500 }
      );
    }

    return NextResponse.json(
      { result: data },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  }

  if (body?.mode === 'replace') {
    const parsed = importReplaceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid replacement payload.' },
        { status: 400 }
      );
    }

    const { data, error } = await supabase.rpc('import_replace_inventory', {
      p_rows: parsed.data.rows,
    });

    if (error) {
      return NextResponse.json(
        {
          error:
            error.message ||
            'Atomic inventory replacement failed. Your previous inventory remains unchanged.',
        },
        { status: 500 }
      );
    }

    return NextResponse.json(
      { result: data },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  }

  return NextResponse.json(
    { error: 'Unsupported import mode. Must be "add" or "replace".' },
    { status: 400 }
  );
}
