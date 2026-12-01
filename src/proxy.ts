import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

const PUBLIC_PATHS = ['/login'];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  let response = NextResponse.next({ request });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        { error: 'Server configuration error: Supabase environment variables are missing.' },
        { status: 500, headers: { 'Cache-Control': 'private, no-store' } }
      );
    }
    return response;
  }

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        );
      },
    },
  });

  // Always verify user via Supabase Auth server (never trust getSession() alone)
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  const isPublic = PUBLIC_PATHS.includes(pathname);
  const isApi = pathname.startsWith('/api/');

  if (userError || !user) {
    if (isApi) {
      return NextResponse.json(
        { error: 'Authentication required. Please sign in.' },
        { status: 401, headers: { 'Cache-Control': 'private, no-store' } }
      );
    }
    if (!isPublic) {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = '/login';
      loginUrl.search = userError ? '?error=session_expired' : '';
      return NextResponse.redirect(loginUrl);
    }
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  }

  // Verify administrator allowlist membership
  const { data: isAdmin, error: adminError } = await supabase.rpc('is_admin');

  if (adminError || isAdmin !== true) {
    await supabase.auth.signOut();
    if (isApi) {
      return NextResponse.json(
        { error: 'Access denied. This account is not an authorized administrator.' },
        { status: 403, headers: { 'Cache-Control': 'private, no-store' } }
      );
    }
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    loginUrl.search = '?error=unauthorized';
    const redirectResponse = NextResponse.redirect(loginUrl);
    response.cookies.getAll().forEach((c) => {
      redirectResponse.cookies.set(c.name, c.value);
    });
    return redirectResponse;
  }

  if (isPublic) {
    const homeUrl = request.nextUrl.clone();
    homeUrl.pathname = '/items';
    homeUrl.search = '';
    return NextResponse.redirect(homeUrl);
  }

  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|manifest.json|icons/|fonts/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|otf|ttf|woff2)$).*)',
  ],
};
