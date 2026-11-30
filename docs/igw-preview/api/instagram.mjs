import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const cookieName = "__Host-rythm-igw-state";
const functionPath = "/api/instagram";

function safeEqual(left, right) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createInstagramHandler(env = process.env, request = fetch) {
  const resultPath = env.IGW_RESULT_PATH ?? "/igw-preview/index.html";
  return async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    const unavailable = () => res.status(503).send("Instagram test configuration is pending.");
    const configuredOrigin = env.IGW_TEST_ORIGIN ?? (env.VERCEL_URL && `https://${env.VERCEL_URL}`);
    if (!/^\d{1,32}$/.test(env.IGW_META_APP_ID ?? "") || !env.IGW_META_APP_SECRET ||
        !/^\d{1,32}$/.test(env.IGW_META_CONFIG_ID ?? "") ||
        !/^\d{1,32}$/.test(env.IGW_META_TEST_ACCOUNT_ID ?? "") ||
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
      const authorize = new URL("https://www.facebook.com/dialog/oauth");
      authorize.search = new URLSearchParams({
        client_id: env.IGW_META_APP_ID,
        redirect_uri: callback,
        response_type: "code",
        config_id: env.IGW_META_CONFIG_ID,
        display: "popup",
        override_default_response_type: "true",
        prompt: "login",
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
      return res.redirect(303, `${resultPath}?result=invalid`);
    }
    const code = query.get("code");
    if (query.has("error") || !code || code.length > 2048) {
      return res.redirect(303, `${resultPath}?result=cancelled`);
    }

    try {
      const options = { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10_000) };
      const graph = `https://graph.facebook.com/${env.IGW_META_GRAPH_VERSION}`;
      const exchange = new URL(`${graph}/oauth/access_token`);
      exchange.search = new URLSearchParams({
        client_id: env.IGW_META_APP_ID,
        client_secret: env.IGW_META_APP_SECRET,
        code,
        redirect_uri: callback,
      });
      const tokenResponse = await request(exchange, options);
      if (!tokenResponse.ok) throw new Error("Code exchange failed.");
      const token = (await tokenResponse.json()).access_token;
      if (typeof token !== "string" || !token) throw new Error("No access token.");
      const profile = await request(
        `${graph}/${env.IGW_META_TEST_ACCOUNT_ID}?fields=id,username`,
        { ...options, headers: { Authorization: `Bearer ${token}` } },
      );
      if (!profile.ok) throw new Error("Profile read failed.");
      const data = await profile.json();
      if (data.id !== env.IGW_META_TEST_ACCOUNT_ID || typeof data.username !== "string" || !data.username) throw new Error("No username.");
      return res.redirect(303, `${resultPath}?result=verified`);
    } catch {
      return res.redirect(303, `${resultPath}?result=failed`);
    }
  };
}

export default createInstagramHandler();
