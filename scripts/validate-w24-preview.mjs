import assert from "node:assert/strict";

const stagingBranch = "qa/w24-staging-capacity";
if (process.argv.includes("--if-w24-branch") && process.env.VERCEL_GIT_COMMIT_REF !== stagingBranch) {
  process.exit(0);
}

const stagingUrl = "https://viqjdgohtxqkrdgwtull.supabase.co";

assert.equal(process.env.VERCEL_ENV, "preview", "W24 requires a Vercel Preview deployment");
assert.equal(process.env.VERCEL_GIT_COMMIT_REF, stagingBranch, "W24 requires its dedicated branch");
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL, stagingUrl, "W24 requires the designated staging backend");
assert.ok(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.startsWith("sb_publishable_"),
  "W24 requires a Supabase publishable key");
assert.ok(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim(), "W24 requires a server-only service role key");

for (const name of ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY", "CRON_SECRET", "RESEND_API_KEY", "STRIPE_SECRET_KEY"]) {
  assert.ok(!process.env[name]?.trim(), `W24 preview must omit ${name}`);
}

console.log("PASS W24 preview environment preflight");
