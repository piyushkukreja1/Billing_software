import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { NextResponse } from 'next/server';

export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // setAll called from a Server Component render; proxy handles cookie refresh.
          }
        },
      },
    }
  );
}

/**
 * Use in Server Components to enforce authenticated admin access.
 * Redirects unauthenticated or unauthorized users to /login.
 */
export async function requireAdminPage() {
  const supabase = await createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    redirect('/login');
  }

  const { data: isAdmin, error: adminError } = await supabase.rpc('is_admin');
  if (adminError || isAdmin !== true) {
    await supabase.auth.signOut();
    redirect('/login?error=unauthorized');
  }

  return { supabase, user };
}

/**
 * Use in API Route Handlers to enforce authenticated admin access.
 * Returns { supabase, user } on success, or { errorResponse } on failure.
 */
export async function requireAdminApi() {
  const supabase = await createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return {
      supabase: null,
      user: null,
      errorResponse: NextResponse.json(
        { error: 'Authentication required. Please sign in.' },
        { status: 401, headers: { 'Cache-Control': 'private, no-store' } }
      ),
    };
  }

  const { data: isAdmin, error: adminError } = await supabase.rpc('is_admin');
  if (adminError || isAdmin !== true) {
    await supabase.auth.signOut();
    return {
      supabase: null,
      user: null,
      errorResponse: NextResponse.json(
        { error: 'Access denied. Administrator permission required.' },
        { status: 403, headers: { 'Cache-Control': 'private, no-store' } }
      ),
    };
  }

  return { supabase, user, errorResponse: null };
}
