import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

const rolePortals: Record<string, string> = {
  ADMIN: "/admin",
  DOCTOR: "/doctor",
  NURSE: "/nurse",
};

function isPortalPath(pathname: string) {
  return Object.values(rolePortals).some(
    (portal) => pathname === portal || pathname.startsWith(`${portal}/`),
  );
}

function redirectWithCookies(
  request: NextRequest,
  response: NextResponse,
  pathname: string,
) {
  const destination = request.nextUrl.clone();
  destination.pathname = pathname;
  destination.search = "";

  const redirectResponse = NextResponse.redirect(destination);
  response.cookies
    .getAll()
    .forEach((cookie) => redirectResponse.cookies.set(cookie));

  return redirectResponse;
}

export async function proxy(request: NextRequest) {
  const cookieStore = await cookies();
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error("Missing Supabase environment variables.");
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });

        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  let user = null;

  try {
    const {
      data: { user: authenticatedUser },
      error,
    } = await supabase.auth.getUser();

    if (error?.name === "AuthSessionMissingError") {
      user = null;
    } else if (error) {
      throw error;
    } else {
      user = authenticatedUser;
    }
  } catch (error) {
    if (error instanceof Error && error.name === "AuthSessionMissingError") {
      user = null;
    } else {
      throw error;
    }
  }

  const pathname = request.nextUrl.pathname;
  const isLandingPage = pathname === "/" || pathname === "/login";
  const isProtectedPortal = isPortalPath(pathname);

  if (!user) {
    if (pathname === "/" || isProtectedPortal) {
      return redirectWithCookies(request, response, "/login");
    }

    return response;
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError) {
    throw profileError;
  }

  const userPortal = profile ? rolePortals[profile.role] : undefined;

  if (!userPortal) {
    if (isLandingPage) {
      return response;
    }

    return redirectWithCookies(request, response, "/login");
  }

  if (isLandingPage || (isProtectedPortal && pathname !== userPortal && !pathname.startsWith(`${userPortal}/`))) {
    return redirectWithCookies(request, response, userPortal);
  }

  return response;
}

export const config = {
  matcher: ["/", "/login", "/admin/:path*", "/doctor/:path*", "/nurse/:path*"],
};
