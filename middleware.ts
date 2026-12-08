import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function middleware(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  // Refresh the session cookies (required for SSR auth) and learn whether anyone is
  // signed in. getClaims verifies the JWT locally when the project signs with asymmetric
  // keys (falling back to a getUser round trip otherwise); pages re-check the user and
  // role authoritatively in lib/auth/gate.ts, so this is only the "anyone?" redirect.
  const { data } = await supabase.auth.getClaims();
  const user = data?.claims?.sub ?? null;

  const { pathname } = request.nextUrl;

  // Public paths (no auth required). startsWith, not includes — `includes` would treat
  // any path merely *containing* "/login" or "/auth" as public.
  const publicPaths = ["/login", "/auth"];
  const isPublic = publicPaths.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  if (!user && !isPublic) {
    // Not logged in → send to worker login (default)
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}

// /api is excluded: every route authenticates itself through lib/auth/gate.ts (whose
// cookie client also refreshes an expired session), so running the middleware there only
// added an extra Supabase Auth round trip to every API call.
export const config = {
  matcher: [
    "/((?!api/|_next/static|_next/image|favicon.ico|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
