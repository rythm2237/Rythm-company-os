import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const cookieName = "__Host-rythm-igw-state";
const functionPath = "/api/instagram";

function safeEqual(left, right) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createInstagramHandler(env = process.env, request = fetch) {
  return async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    const unavailable = () => res.status(503).send("Instagram test configuration is pending.");
    const configuredOrigin = env.IGW_TEST_ORIGIN ?? (env.VERCEL_URL && `https://${env.VERCEL_URL}`);
    if (!env.IGW_INSTAGRAM_CLIENT_ID || !env.IGW_INSTAGRAM_CLIENT_SECRET ||
        !env.IGW_OAUTH_STATE_SECRET || env.IGW_OAUTH_STATE_SECRET.length < 32 ||
        !/^v\d{1,3}\.\d{1,2}$/.test(env.IGW_META_GRAPH_VERSION ?? "") ||
        !configuredOrigin || !/^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(configuredOrigin) ||
        env.VERCEL_ENV === "production") return unavailable();
    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");
      return res.status(405).end();
    }

    const query = new URL(req.url, configuredOrigin).searchParams;
    const callback = `${configuredOrigin}${functionPath}`;
    const cookie = (value, maxAge) => `${cookieName}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
    const sign = (payload) => createHmac("sha256", env.IGW_OAUTH_STATE_SECRET).update(payload).digest("base64url");

    if (query.get("action") === "start") {
      const payload = `${randomBytes(32).toString("base64url")}.${Date.now()}`;
      const state = `${payload}.${sign(payload)}`;
      const authorize = new URL("https://www.instagram.com/oauth/authorize");
      authorize.search = new URLSearchParams({
        client_id: env.IGW_INSTAGRAM_CLIENT_ID,
        redirect_uri: callback,
        response_type: "code",
        scope: "instagram_business_basic",
        enable_fb_login: "0",
        force_authentication: "1",
        state,
      });
      res.setHeader("Set-Cookie", cookie(state, 600));
      return res.redirect(303, authorize.href);
    }

    res.setHeader("Set-Cookie", cookie("", 0));
    const state = query.get("state") ?? "";
    const stored = String(req.headers.cookie ?? "").split(";").map((part) => part.trim())
      .find((part) => part.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1) ?? "";
    const fields = state.match(/^([\w-]{43})\.(\d{13})\.([\w-]{43})$/);
    const age = fields ? Date.now() - Number(fields[2]) : Infinity;
    if (!fields || !safeEqual(stored, state) || age < 0 || age > 600_000 ||
        !safeEqual(fields[3], sign(`${fields[1]}.${fields[2]}`))) {
      return res.redirect(303, "/?result=invalid");
    }
    const code = query.get("code");
    if (query.has("error") || !code || code.length > 2048) {
      return res.redirect(303, "/?result=cancelled");
    }

    try {
      const options = { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10_000) };
      const tokenResponse = await request("https://api.instagram.com/oauth/access_token", {
        ...options,
        method: "POST",
        body: new URLSearchParams({
          client_id: env.IGW_INSTAGRAM_CLIENT_ID,
          client_secret: env.IGW_INSTAGRAM_CLIENT_SECRET,
          code,
          grant_type: "authorization_code",
          redirect_uri: callback,
        }),
      });
      if (!tokenResponse.ok) throw new Error("Code exchange failed.");
      const token = (await tokenResponse.json()).access_token;
      if (typeof token !== "string" || !token) throw new Error("No access token.");
      const profile = await request(
        `https://graph.instagram.com/${env.IGW_META_GRAPH_VERSION}/me?fields=user_id,username`,
        { ...options, headers: { Authorization: `Bearer ${token}` } },
      );
      if (!profile.ok) throw new Error("Profile read failed.");
      const data = await profile.json();
      if (typeof data.username !== "string" || !data.username) throw new Error("No username.");
      return res.redirect(303, "/?result=verified");
    } catch {
      return res.redirect(303, "/?result=failed");
    }
  };
}

export default createInstagramHandler();
