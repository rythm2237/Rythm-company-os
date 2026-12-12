import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { SupabaseCookieToSet } from "@/types/supabase-cookie";

const INTERNAL_ERROR_PATTERNS = [
  /duplicate key/i,
  /violates? .*constraint/i,
  /row-level security/i,
  /permission denied/i,
  /relation .* does not exist/i,
  /column .* does not exist/i,
  /invalid input syntax/i,
  /null value in column/i,
  /foreign key/i,
  /check constraint/i,
  /postgrest|pgrst|supabase/i,
  /sqlstate/i,
  /pl\/pgsql/i,
  /schema cache/i,
  /could not serialize/i,
  /deadlock/i,
  /context:/i,
];

const SAFE_OPERATIONAL_ERROR =
  "The request could not be completed. Refresh and retry. If the problem persists, check Operations Health.";

const PROTECTED_ROUTE_PREFIXES = [
  "/home",
  "/inbox",
  "/crm",
  "/reports",
  "/settings",
  "/more",
  "/actions",
  "/activation",
  "/agents",
  "/approvals",
  "/attention",
  "/command-center",
  "/decisions",
  "/executive-review",
  "/ideas",
  "/meetings",
  "/onboarding",
  "/operations",
  "/orchestrator",
  "/projects",
  "/readiness",
  "/runtime",
  "/setup/company",
  "/studio",
  "/workflow",
] as const;

const MEETING_API_LIMITS: Record<string, { limit: number; windowSeconds: number }> = {
  "/api/meetings/deliberate": { limit: 6, windowSeconds: 60 },
  "/api/meetings/summarize": { limit: 6, windowSeconds: 60 },
  "/api/meetings/legal-review": { limit: 4, windowSeconds: 60 },
  "/api/meetings/legal-triage": { limit: 10, windowSeconds: 60 },
  "/api/meetings/ceo-contribute": { limit: 30, windowSeconds: 60 },
  "/api/meetings/close": { limit: 20, windowSeconds: 60 },
  "/api/meetings/voice": { limit: 75, windowSeconds: 60 },
};

function routeMatches(pathname: string, prefix: string) {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function isProtectedRoute(pathname: string) {
  return PROTECTED_ROUTE_PREFIXES.some((prefix) => routeMatches(pathname, prefix));
}

function sanitizeInternalError(request: NextRequest) {
  const rawError = request.nextUrl.searchParams.get("error");
  if (!rawError) return null;

  const internal =
    rawError.length > 500 ||
    INTERNAL_ERROR_PATTERNS.some((pattern) => pattern.test(rawError));

  if (!internal) return null;

  const safeUrl = request.nextUrl.clone();
  safeUrl.searchParams.set("error", SAFE_OPERATIONAL_ERROR);
  return NextResponse.redirect(safeUrl);
}

function carrySessionCookies(source: NextResponse, destination: NextResponse) {
  for (const cookie of source.cookies.getAll()) destination.cookies.set(cookie);
  return destination;
}

function authRedirect(source: NextResponse, url: Parameters<typeof NextResponse.redirect>[0]) {
  const destination = carrySessionCookies(source, NextResponse.redirect(url));
  destination.headers.set("Cache-Control", "no-store, max-age=0");
  return destination;
}

function apiError(error: string, status: number, headers?: HeadersInit) {
  return NextResponse.json(
    { ok: false, error },
    {
      status,
      headers: {
        "Cache-Control": "no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
        ...headers,
      },
    },
  );
}

export async function middleware(request: NextRequest) {
  const sanitizedErrorResponse = sanitizeInternalError(request);
  if (sanitizedErrorResponse) return sanitizedErrorResponse;

  let response = NextResponse.next({ request });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const pathname = request.nextUrl.pathname;
  const isProtected = isProtectedRoute(pathname);
  const isLogin = pathname === "/login";
  const forceLogin = isLogin && request.nextUrl.searchParams.get("force") === "1";
  const meetingApiLimit = request.method === "POST" ? MEETING_API_LIMITS[pathname] : undefined;

  // These pages already enforce authenticated owner/tenant context inside their server components/actions.
  // Avoid duplicating a remote Supabase auth round-trip in routing middleware: a transient auth-network
  // stall can otherwise consume Vercel's middleware response budget and turn a healthy page into a 504.
  // Error sanitization above is still preserved.
  const pageAuthFastPath =
    pathname === "/studio" ||
    pathname.startsWith("/studio/") ||
    pathname === "/command-center" ||
    pathname.startsWith("/command-center/");
  if (pageAuthFastPath && !meetingApiLimit) return response;

  if (!url || !publishableKey) {
    if (meetingApiLimit) {
      return apiError("Authentication service is not configured in this environment.", 503, { "Retry-After": "10" });
    }

    if (!isProtected) return response;

    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.searchParams.set("error", "Authentication service is not configured in this environment.");
    loginUrl.searchParams.set(
      "next",
      `${request.nextUrl.pathname}${request.nextUrl.search}`,
    );
    return authRedirect(response, loginUrl);
  }

  const supabase = createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: SupabaseCookieToSet[]) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = carrySessionCookies(response, NextResponse.next({ request }));
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (meetingApiLimit) {
    if (!user) return carrySessionCookies(response, apiError("Authentication required.", 401));

    const scope = `meeting:${pathname.split("/").at(-1) ?? "unknown"}`;
    const { data: rateData, error: rateError } = await supabase.rpc("consume_api_rate_limit", {
      p_scope: scope,
      p_limit: meetingApiLimit.limit,
      p_window_seconds: meetingApiLimit.windowSeconds,
    });

    if (rateError) {
      console.error("api_rate_limit_failed", { path: pathname, code: rateError.code });
      return carrySessionCookies(response, apiError("Request protection is temporarily unavailable. Retry shortly.", 503, { "Retry-After": "10" }));
    }

    const rate = Array.isArray(rateData) ? rateData[0] : rateData;
    const allowed = Boolean(rate?.allowed);
    const remaining = Math.max(0, Number(rate?.remaining ?? 0));
    const retryAfter = Math.max(1, Number(rate?.retry_after_seconds ?? meetingApiLimit.windowSeconds));

    if (!allowed) {
      return carrySessionCookies(response, apiError("Too many requests. Retry after the current rate-limit window.", 429, {
        "Retry-After": String(retryAfter),
        "X-RateLimit-Limit": String(meetingApiLimit.limit),
        "X-RateLimit-Remaining": "0",
      }));
    }

    response.headers.set("X-RateLimit-Limit", String(meetingApiLimit.limit));
    response.headers.set("X-RateLimit-Remaining", String(remaining));
  }

  if (isProtected && !user) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.searchParams.set(
      "next",
      `${request.nextUrl.pathname}${request.nextUrl.search}`,
    );
    return authRedirect(response, loginUrl);
  }

  if (isLogin && user && !forceLogin) {
    // Sign-in is an access flow, not a commercial onboarding flow.
    // Use the SECURITY DEFINER organization list RPC because direct reads from
    // organization_members are intentionally restricted to the active context.
    const { data: organizations, error: organizationsError } = await supabase.rpc("list_my_organizations");
    if (organizationsError) {
      console.error("login_organization_lookup_failed", { code: organizationsError.code });
      return response;
    }

    if (organizations?.length) {
      const target = request.nextUrl.clone();
      target.pathname = "/home";
      target.search = "";
      return authRedirect(response, target);
    }

    // An authenticated identity with no company access stays on Sign in.
    // Company creation is reached only through the explicit Get Started/signup flow.
    return response;
  }

  return response;
}

export const config = {
  matcher: [
    "/login",
    "/home/:path*",
    "/inbox/:path*",
    "/crm/:path*",
    "/reports/:path*",
    "/settings/:path*",
    "/more/:path*",
    "/activation/:path*",
    "/command-center/:path*",
    "/decisions/:path*",
    "/approvals/:path*",
    "/actions/:path*",
    "/ideas/:path*",
    "/meetings/:path*",
    "/projects/:path*",
    "/workflow/:path*",
    "/attention/:path*",
    "/executive-review/:path*",
    "/operations/:path*",
    "/agents/:path*",
    "/onboarding/:path*",
    "/orchestrator/:path*",
    "/readiness/:path*",
    "/runtime/:path*",
    "/setup/company/:path*",
    "/studio/:path*",
    "/api/meetings/:path*",
  ],
};
