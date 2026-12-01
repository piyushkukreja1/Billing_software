import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/supabase/server';
import { passwordChangeSchema } from '@/lib/validation';
import { checkRateLimit } from '@/lib/rate-limit';

export async function POST(request: NextRequest) {
  const { supabase, user, errorResponse } = await requireAdminApi();
  if (errorResponse || !supabase || !user) return errorResponse!;

  const rl = checkRateLimit(`pwd:${user.id}`, 5, 300_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Too many password change attempts. Please wait ${rl.retryAfterSeconds}s.` },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = passwordChangeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid password.' },
      { status: 400 }
    );
  }

  const { error } = await supabase.auth.updateUser({
    password: parsed.data.newPassword,
  });

  if (error) {
    return NextResponse.json(
      { error: error.message || 'Could not update password. Please try again.' },
      { status: 400 }
    );
  }

  return NextResponse.json(
    { ok: true, message: 'Password updated successfully.' },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
}
