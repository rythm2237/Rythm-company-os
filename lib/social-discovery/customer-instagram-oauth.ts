import "server-only";

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { isOrganizationEntitlementActive, resolveOrganizationContext } from "@/lib/auth/organization-context";
import { canCrm } from "@/lib/crm/access";
import { createExecutionServiceClient } from "@/lib/integrations/service-runner";

const cookieName = "__Host-rythm-customer-instagram";
const callbackPath = "/api/instagram";
const lifetime = 600;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const graphId = /^\d{1,32}$/;
const cookieOptions = { httpOnly: true, secure: true, sameSite: "lax" as const, path: "/" };

function config() {
  const { IGW_META_APP_ID: appId, IGW_META_APP_SECRET: appSecret, IGW_META_CONFIG_ID: configuration,
    IGW_OAUTH_STATE_SECRET: signingKey, IGW_TEST_ORIGIN: origin, IGW_META_GRAPH_VERSION: version,
    IGW_META_TEST_ACCOUNT_ID: accountId, IGW_META_PREVIEW_SUPABASE_URL: previewDatabase,
    NEXT_PUBLIC_SUPABASE_URL: currentDatabase } = process.env;
  if (process.env.VERCEL_ENV !== "preview" || process.env.IGW_META_ENABLED !== "true" ||
      !appId || !graphId.test(appId) || !appSecret || !configuration || !graphId.test(configuration) ||
      !signingKey || signingKey.length < 32 || !origin || !/^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(origin) ||
      !version || !/^v\d{1,3}\.\d{1,2}$/.test(version) || !accountId || !graphId.test(accountId) ||
      !previewDatabase || !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(previewDatabase) ||
      previewDatabase !== currentDatabase || !process.env.SUPABASE_SERVICE_ROLE_KEY) return null;
  return { appId, appSecret, configuration, signingKey, origin, version, accountId };
}

export function customerInstagramEnabled() {
  return config() !== null;
}

async function authorizeCustomer(customerId: string) {
  if (!uuid.test(customerId)) return null;
  const context = await resolveOrganizationContext();
  if (!context || context.role !== "owner" || !isOrganizationEntitlementActive(context.entitlement)) return null;
  const { data: customer, error } = await context.supabase.from("crm_accounts").select("id")
    .eq("organization_id", context.organizationId).eq("id", customerId)
    .neq("customer_status", "archived").maybeSingle();
  if (error || !customer || !await canCrm(context.supabase, context.organizationId, "customer.update", "customer", customerId)) return null;
  return context;
}

type Attempt = { customerId: string; organizationId: string; userId: string; state: string; issued: number };
type Result = "connected" | "cancelled" | "failed" | "disconnected";

function signature(payload: string, key: string) {
  return createHmac("sha256", key).update(payload).digest("base64url");
}

function readAttempt(cookie: string, key: string): Attempt | null {
  const parts = cookie.split(".");
  if (parts.length !== 2 || !/^[\w-]{1,2048}$/.test(parts[0]) || !/^[\w-]{43}$/.test(parts[1])) return null;
  if (!timingSafeEqual(Buffer.from(parts[1]), Buffer.from(signature(parts[0], key)))) return null;
  try {
    const attempt = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")) as Attempt;
    const age = Date.now() - attempt.issued;
    if (!uuid.test(attempt.customerId) || !Number.isFinite(age) || age < 0 || age > lifetime * 1000) return null;
    return attempt;
  } catch {
    return null;
  }
}

function finish(origin: string, customerId?: string, result?: Result) {
  const url = new URL(customerId ? `/crm/${customerId}` : "/crm", origin);
  if (customerId) {
    if (result) url.searchParams.set("instagram", result);
    url.hash = "customer-instagram";
  }
  const response = NextResponse.redirect(url, 303);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.cookies.set(cookieName, "", { ...cookieOptions, maxAge: 0 });
  return response;
}

export async function customerInstagramPost(request: NextRequest) {
  const settings = config();
  if (!settings) return new NextResponse(null, { status: 404 });
  // Keep the application session and Meta callback on the registered host.
  if (request.nextUrl.origin !== settings.origin || request.headers.get("origin") !== settings.origin) {
    return new NextResponse(null, { status: 403 });
  }
  const form = await request.formData();
  const customerId = String(form.get("customerId") ?? "");
  const context = await authorizeCustomer(customerId);
  if (!context) return finish(settings.origin);
  const action = form.get("intent");
  if (action === "disconnect") {
    const { error } = await createExecutionServiceClient().rpc("igw_disconnect_customer_instagram_v1", {
      p_organization: context.organizationId, p_customer: customerId, p_actor: context.user.id,
    });
    return finish(settings.origin, customerId, error ? "failed" : "disconnected");
  }
  if (action !== "connect") return new NextResponse(null, { status: 400 });

  const state = `crm_${randomBytes(32).toString("base64url")}`;
  const attempt = { customerId, organizationId: context.organizationId, userId: context.user.id, state, issued: Date.now() };
  const payload = Buffer.from(JSON.stringify(attempt)).toString("base64url");
  const url = new URL("https://www.facebook.com/dialog/oauth");
  url.search = new URLSearchParams({
    client_id: settings.appId, config_id: settings.configuration, redirect_uri: settings.origin + callbackPath,
    response_type: "code", display: "popup", override_default_response_type: "true", state,
  }).toString();
  const response = NextResponse.redirect(url, 303);
  response.headers.set("Cache-Control", "no-store");
  response.cookies.set(cookieName, `${payload}.${signature(payload, settings.signingKey)}`, { ...cookieOptions, maxAge: lifetime });
  return response;
}

export async function customerInstagramCallback(request: NextRequest) {
  const settings = config();
  if (!settings || request.nextUrl.origin !== settings.origin) return new NextResponse(null, { status: 404 });
  const params = request.nextUrl.searchParams;
  const attempt = readAttempt(request.cookies.get(cookieName)?.value ?? "", settings.signingKey);
  if (!attempt || attempt.state !== params.get("state")) return finish(settings.origin);
  const context = await authorizeCustomer(attempt.customerId);
  if (!context || context.user.id !== attempt.userId || context.organizationId !== attempt.organizationId) {
    return finish(settings.origin);
  }
  const code = params.get("code");
  if (params.has("error") || !code || code.length > 2048) return finish(settings.origin, attempt.customerId, "cancelled");
  try {
    const graph = `https://graph.facebook.com/${settings.version}`;
    const exchange = new URL(`${graph}/oauth/access_token`);
    exchange.search = new URLSearchParams({
      client_id: settings.appId, client_secret: settings.appSecret, code, redirect_uri: settings.origin + callbackPath,
    }).toString();
    const options = { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000) } as const;
    const response = await fetch(exchange, options);
    if (!response.ok) return finish(settings.origin, attempt.customerId, "failed");
    const { access_token: token, expires_in: expiresIn } = await response.json();
    if (typeof token !== "string" || !token) return finish(settings.origin, attempt.customerId, "failed");
    const profile = await fetch(`${graph}/${settings.accountId}?fields=id,username`, {
      ...options, headers: { Authorization: `Bearer ${token}` },
    });
    if (!profile.ok) return finish(settings.origin, attempt.customerId, "failed");
    const { id, username } = await profile.json();
    if (id !== settings.accountId || typeof username !== "string" || !/^[a-z0-9_.]{1,30}$/i.test(username)) {
      return finish(settings.origin, attempt.customerId, "failed");
    }

    // The preview grant is usable for at most one day, even for a non-expiring Meta token.
    const seconds = typeof expiresIn === "number" && Number.isFinite(expiresIn) ? Math.min(expiresIn, 86400) : 86400;
    if (seconds <= 300) return finish(settings.origin, attempt.customerId, "failed");
    const expiresAt = new Date(Date.now() + seconds * 1000).toISOString();
    const { error } = await createExecutionServiceClient().rpc("igw_bind_customer_instagram_v1", {
      p_organization: context.organizationId, p_customer: attempt.customerId, p_actor: context.user.id,
      p_resource: id, p_username: username, p_expires: expiresAt,
      p_credential: JSON.stringify({ version: 1, provider: "meta_business", auth_mode: "oauth", access_token: token,
        scope: "instagram_basic", expires_at: expiresAt }),
    });
    return finish(settings.origin, attempt.customerId, error ? "failed" : "connected");
  } catch {
    return finish(settings.origin, attempt.customerId, "failed");
  }
}

export async function getCustomerInstagram(customerId: string) {
  if (!config()) return null;
  try {
    const context = await authorizeCustomer(customerId);
    if (!context) return null;
    const { data, error } = await createExecutionServiceClient().from("igw_meta_customer_bindings")
      .select("username, resource_id, access_until").eq("organization_id", context.organizationId).eq("customer_id", customerId)
      .eq("resource_kind", "instagram").maybeSingle();
    if (error) return { status: "unavailable" as const };
    if (!data) return { status: "unconnected" as const };
    const active = Date.parse(data.access_until ?? "") > Date.now() + 300_000;
    return { status: active ? "connected" as const : "expired" as const, username: data.username as string | null,
      resourceId: data.resource_id as string, accessUntil: data.access_until as string | null };
  } catch {
    return { status: "unavailable" as const };
  }
}
