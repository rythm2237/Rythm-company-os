import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { runAgentDetailed } from "../lib/ai/agent-provider";
import { AiGatewayError } from "../lib/ai/gateway-errors";
import { executeAiRequest, type AiGatewayDependencies } from "../lib/ai/request-gateway";
import { createTenantRequestLimiter } from "../lib/ai/tenant-request-limiter";

async function main() {
const staging = "https://viqjdgohtxqkrdgwtull.supabase.co";
assert.equal(process.env.STAGING_URL, staging);
assert.ok(process.env.STAGING_PUBLIC_KEY && process.env.STAGING_ADMIN_KEY, "Missing existing staging environment credentials");
assert.equal(process.env.OPENAI_API_KEY, "synthetic-w25-no-network");
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const network = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  assert.equal(url.origin === staging, true, "Only the existing staging Supabase project is reachable");
  return network(input, { ...init, redirect: "error" });
};
const admin = createClient(staging, process.env.STAGING_ADMIN_KEY, options);
const fixtures: Array<{ id: string; slug: string; userId: string; actor: typeof admin }> = [];
function check<T extends { data: unknown; error: { code?: string } | null }>(result: T, label: string): T["data"] {
  if (result.error) throw new Error(label + ": " + (result.error.code ?? "request failed"));
  return result.data;
}

async function provision() {
  const id = randomUUID();
  const slug = "w25-" + id;
  const email = slug + "@example.invalid";
  const password = randomBytes(32).toString("base64url");
  const actor = createClient(staging, process.env.STAGING_PUBLIC_KEY!, options);
  const created = check(await admin.auth.admin.createUser({ email, password, email_confirm: true }), "create fixture user");
  assert.ok(created.user);
  const userId = created.user.id;
  const tenant = { id, slug, userId, actor };
  fixtures.push(tenant);
  check(await admin.from("organizations").insert({ id, name: slug, slug, owner_user_id: userId, status: "draft" }), "create fixture organization");
  check(await admin.from("organization_members").upsert({
    organization_id: id, user_id: userId, role: "owner", membership_status: "active",
  }, { onConflict: "organization_id,user_id" }), "create fixture membership");
  check(await actor.auth.signInWithPassword({ email, password }), "sign in fixture user");
  assert.equal(check(await actor.auth.getUser(), "validate session").user?.id, userId);
  return tenant;
}

try {
  const a = await provision();
  const b = await provision();
  const membership = async (tenant: typeof a, organizationId: string) => check(
    await tenant.actor.from("organization_members").select("organization_id")
      .eq("user_id", tenant.userId).eq("membership_status", "active").eq("organization_id", organizationId),
    "resolve authenticated membership",
  );
  for (const [owner, foreign] of [[a, b], [b, a]]) {
    assert.deepEqual(await membership(owner, owner.id), [{ organization_id: owner.id }]);
    assert.deepEqual(await membership(owner, foreign.id), []);
  }
  console.log("PASS authenticated staging tenant memberships are isolated");
  let enter!: () => void;
  let unblock!: () => void;
  const entered = new Promise<void>((resolve) => { enter = resolve; });
  const blocked = new Promise<void>((resolve) => { unblock = resolve; });
  const records: Parameters<NonNullable<AiGatewayDependencies["telemetryWriter"]>>[0][] = [];
  let attempts = 0;
  const deps: AiGatewayDependencies = {
    acquireTenantRequest: createTenantRequestLimiter({ concurrentRequests: 1 }),
    loadRollout: async () => ({ mode: "off", source: "organization", policyVersion: "w25-smoke", killSwitchActive: false, reasonCodes: [] }),
    telemetryWriter: async (record) => { records.push(record); },
    execute: (input) => runAgentDetailed(input, (id) => ({
      id,
      async generateSystemInstruction() { throw new Error("unexpected instruction call"); },
      async execute(payload) {
        attempts++;
        assert.equal(id, "openai");
        assert.ok(payload.singleAttempt);
        if (payload.prompt.includes("Synthetic timeout")) {
          enter();
          await blocked;
          throw new AiGatewayError("timeout", "Synthetic timeout", true);
        }
        return { outputText: "Synthetic answer", usage: { inputTokens: 25, outputTokens: 5 }, providerLatencyMs: 1 };
      },
    })),
  };
  const chat = (tenant: typeof a, remainingAiAllowance: number, prompt = "Say hello") => executeAiRequest({
    organizationId: tenant.id,
    actor: { type: "user", userId: tenant.userId },
    feature: "workspace.chat",
    prompt,
    systemInstructions: "Respond briefly",
    tenantPolicy: { remainingAiAllowance },
    telemetryPolicy: "required",
  }, deps);
  const hold = assert.rejects(chat(a, 1, "Synthetic timeout"), { code: "timeout" });
  try {
    await Promise.race([entered, hold.then(() => { throw new Error("Transport did not start"); })]);
    await assert.rejects(chat(a, 1), { code: "rate_limited" });
    await assert.rejects(chat(b, 0), { code: "policy_denied" });
    const answer = await chat(b, 1);
    assert.equal(answer.outputText, "Synthetic answer");
    assert.ok(answer.actualCostUsd && answer.actualCostUsd > 0);
    assert.equal(attempts, 2);
    assert.ok(records.some((record) => record.correlationId === answer.correlationId
      && record.organizationId === b.id && record.userId === b.userId && record.success));
  } finally {
    unblock();
    await hold;
  }
  assert.equal((await chat(a, 1)).outputText, "Synthetic answer");
  assert.equal(attempts, 3);
  assert.ok(records.some((record) => record.organizationId === a.id && record.errorClass === "timeout" && !record.fallbackUsed));
  console.log("PASS tenant concurrency, budget denial, single timeout attempt, recovery and trace attribution");
} finally {
  const results = await Promise.allSettled(fixtures.map(async ({ id, slug, userId, actor }) => {
    await actor.auth.signOut({ scope: "global" });
    check(await admin.from("organization_members").delete().eq("organization_id", id).eq("user_id", userId), "clean fixture membership");
    check(await admin.from("organizations").delete().eq("id", id).eq("slug", slug), "clean fixture organization");
    const deletion = await admin.auth.admin.deleteUser(userId);
    if (deletion.error) {
      check(await admin.auth.admin.updateUserById(userId, { ban_duration: "876000h" }), "quarantine fixture identity");
      console.log("Fixture identity quarantined after deletion was declined");
    }
    assert.deepEqual(check(await admin.from("organizations").select("id").eq("id", id), "verify organization cleanup"), []);
  }));
  for (const result of results) if (result.status === "rejected") throw result.reason;
  console.log("PASS disposable staging organization cleanup");
}
}
main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Staging smoke failed");
  process.exitCode = 1;
});
