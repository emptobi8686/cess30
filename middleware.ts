import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { COOKIE_NAME } from "@/lib/supabase/client";

export const config = {
  matcher: [
    /*
     * Match all request paths except for:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon)
     * - public folder static files
     * - api routes (they handle their own auth)
     */
    "/((?!_next/static|_next/image|favicon.ico|api).*)",
  ],
};

export async function middleware(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    return NextResponse.next();
  }

  const response = NextResponse.next();
  const supabase = createServerClient(url, anonKey, {
    cookieOptions: {
      name: COOKIE_NAME,
      httpOnly: false,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
    },
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
  const isApiRoute = path.startsWith("/api");
  const isAdminRoute = path.startsWith("/admin");

  // Skip API routes
  if (isApiRoute) {
    return response;
  }

  // Public routes
  const isPublicRoute = path === "/" || path.startsWith("/login") || path.startsWith("/register") || path.startsWith("/reset-password") || path.startsWith("/access-denied");

  if (isPublicRoute) {
    if (user && (path === "/" || path.startsWith("/login") || path.startsWith("/register"))) {
      return NextResponse.redirect(new URL("/dashboard", request.url));
    }
    return response;
  }

  if (!user) {
    const signInUrl = new URL("/login", request.url);
    signInUrl.searchParams.set("next", path);
    return NextResponse.redirect(signInUrl);
  }

  // Check suspended status
  const { getAccessContext } = await import("@/lib/auth/access-server");
  const access = await getAccessContext();

  if (!access) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  // Protect admin routes
  if (isAdminRoute && !access.isAdmin) {
    return NextResponse.redirect(new URL("/access-denied", request.url));
  }

  return response;
}