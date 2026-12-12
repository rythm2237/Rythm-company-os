import assert from "node:assert/strict";
import { test } from "node:test";
import { runAgentDetailed } from "../lib/ai/agent-provider";
import { routeRequestV2 } from "../lib/ai/adaptive-router";
import type { AiGatewayRequest, AiProviderAdapter, ProviderExecutionInput } from "../lib/ai/gateway-contracts";
import { AiGatewayError } from "../lib/ai/gateway-errors";
import { executeAiRequest, type AiGatewayDependencies } from "../lib/ai/request-gateway";
import { createTenantRequestLimiter } from "../lib/ai/tenant-request-limiter";

process.env.OPENAI_API_KEY = "synthetic-test-key";
process.env.ANTHROPIC_API_KEY = "synthetic-test-key";
const request: AiGatewayRequest = {
  organizationId: "10000000-0000-4000-8000-000000000001",
  actor: { type: "system" },
  feature: "agent.console",
  prompt: "Say hello",
  systemInstructions: "Respond briefly",
};
const otherTenant = "10000000-0000-4000-8000-000000000002";

function harness(execute: AiProviderAdapter["execute"], mode: "off" | "shadow" | "enforced" = "enforced") {
  const calls: ProviderExecutionInput[] = [];
  const records: Parameters<NonNullable<AiGatewayDependencies["telemetryWriter"]>>[0][] = [];
  const deps: AiGatewayDependencies = {
    execute: (input) => runAgentDetailed(input, (id) => ({
      id,
      async generateSystemInstruction() { throw new Error("unexpected instruction call"); },
      async execute(payload) {
        calls.push(payload);
        return execute(payload);
      },
    })),
    loadRollout: async () => ({ mode, source: "organization", policyVersion: "test", killSwitchActive: false, reasonCodes: [] }),
    telemetryWriter: async (record) => { records.push(record); },
    acquireTenantRequest: createTenantRequestLimiter(),
  };
  return { calls, records, deps };
}

const success: AiProviderAdapter["execute"] = async () => ({
  outputText: "Hello",
  usage: { inputTokens: 200, outputTokens: 12, reasoningTokens: 0 },
  providerLatencyMs: 1,
});

test("OpenAI mock uses the canonical contract with token/cost and trace audit", async () => {
  const { calls, records, deps } = harness(success);
  const result = await executeAiRequest({ ...request, timeoutMs: 5000 }, deps);
  assert.equal(result.outputText, "Hello");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].provider, "openai");
  assert.equal(calls[0].timeoutMs, 5000);
  assert.ok(result.actualCostUsd && result.actualCostUsd > 0);
  assert.equal(records[0].correlationId, result.correlationId);
  assert.equal(records[0].organizationId, request.organizationId);
  assert.equal(records[0].usage?.outputTokens, 12);
  assert.equal(JSON.stringify(records).includes(request.prompt), false);
});

test("invalid adapter output fails closed and emits failure audit", async () => {
  const { calls, records, deps } = harness(async () => ({ ...await success({} as ProviderExecutionInput), usage: { outputTokens: -1 } }));
  await assert.rejects(executeAiRequest(request, deps), { code: "invalid_response" });
  assert.equal(calls.length, 1);
  assert.equal(records[0].success, false);
});

test("tenant denial also protects off-mode compatibility and never reaches transport", async () => {
  const { calls, deps } = harness(success, "off");
  const legacyFallback = { provider: "openai", model: "gpt-4o", reason: "legacy_agent" } as const;
  await assert.rejects(executeAiRequest({ ...request, legacyFallback, tenantPolicy: { allowedProviders: [] } }, deps), { code: "policy_denied" });
  await assert.rejects(executeAiRequest({ ...request, legacyFallback, tenantPolicy: { remainingAiAllowance: 0 } }, deps), { code: "policy_denied" });
  await assert.rejects(executeAiRequest({ ...request, legacyFallback: { ...legacyFallback, provider: "anthropic" } }, deps), { code: "policy_denied" });
  assert.equal(calls.length, 0);
  const valid = await executeAiRequest({ ...request, legacyFallback }, deps);
  assert.equal(valid.outputText, "Hello");
  assert.equal(calls[0].model, "gpt-4o");
});

test("shadow maintains one OpenAI execution and never enables transport tools", async () => {
  const { calls, deps } = harness(success, "shadow");
  const result = await executeAiRequest({
    ...request, prompt: "Send an email to the customer",
    legacyFallback: { provider: "openai", model: "gpt-4o", reason: "legacy_agent" },
  }, deps);
  assert.equal(calls.length, 1);
  assert.equal("tools" in calls[0], false);
  assert.equal(result.fallbackUsed, true);
});

test("same-provider escalation is explicit while workspace provider failures are single-attempt", async () => {
  const failed = async () => { throw new Error("OpenAI returned an empty Agent response."); };
  const { calls, deps } = harness(failed);
  deps.evaluateRouting = (input) => ({
    ...routeRequestV2(input), selectedTier: "luna", allowEscalation: true,
  });
  await assert.rejects(executeAiRequest(request, deps), { code: "invalid_response" });
  assert.ok(calls.length >= 2);
  assert.equal(new Set(calls.map((call) => call.model)).size, calls.length);
  assert.ok(calls.every((call) => call.provider === "openai"));
  calls.length = 0;
  await assert.rejects(executeAiRequest({ ...request, feature: "workspace.chat" }, deps), { code: "invalid_response" });
  assert.equal(calls.length, 1);
});

test("provider timeouts and throttling never trigger cross-provider failover", async () => {
  for (const code of ["timeout", "rate_limited", "provider_unavailable"] as const) {
    const { calls, deps } = harness(async () => { throw new AiGatewayError(code, "Synthetic failure", true); });
    await assert.rejects(executeAiRequest(request, deps), { code });
    assert.equal(calls.length, 1);
  }
});

test("parallel tenant limit rejects only the saturated tenant and releases on failure", async () => {
  let resume!: () => void;
  let entered!: () => void;
  const started = new Promise<void>((resolve) => { entered = resolve; });
  const blocked = new Promise<void>((resolve) => { resume = resolve; });
  const { calls, deps } = harness(async (payload) => {
    if (payload.prompt.includes("hold")) {
      entered();
      await blocked;
      throw new AiGatewayError("timeout", "Synthetic timeout");
    }
    return success(payload);
  });
  let clock = 0;
  deps.acquireTenantRequest = createTenantRequestLimiter({ concurrentRequests: 1, requestsPerMinute: 2, now: () => clock });
  const pending = executeAiRequest({ ...request, prompt: "hold" }, deps);
  const rejected = assert.rejects(pending, { code: "timeout" });
  await started;
  await assert.rejects(executeAiRequest(request, deps), { code: "rate_limited" });
  await assert.rejects(executeAiRequest({ ...request, organizationId: otherTenant, tenantPolicy: { remainingAiAllowance: 0 } }, deps), { code: "policy_denied" });
  assert.equal((await executeAiRequest({ ...request, organizationId: otherTenant }, deps)).outputText, "Hello");
  resume();
  await rejected;
  await executeAiRequest(request, deps);
  await assert.rejects(executeAiRequest(request, deps), { code: "rate_limited" });
  clock = 60_000;
  await executeAiRequest(request, deps);
  assert.equal(calls.length, 4);
});

test("the actual OpenAI adapter sends no tools and disables SDK retries for a reserved job", async (t) => {
  const calls: RequestInit[] = [];
  t.mock.method(globalThis, "fetch", async (_input: unknown, init: RequestInit) => {
    calls.push(init);
    return new Response(JSON.stringify({ error: { message: "Synthetic rate limit" } }), {
      status: 429, headers: { "content-type": "application/json" },
    });
  });
  const { deps } = harness(success, "off");
  delete deps.execute;
  await assert.rejects(executeAiRequest({
    ...request, feature: "workspace.chat", tenantPolicy: { remainingAiAllowance: 1 },
  }, deps), { code: "rate_limited" });
  assert.equal(calls.length, 1);
  const payload = JSON.parse(String(calls[0].body));
  assert.equal(payload.store, false);
  assert.equal(payload.max_output_tokens, 3200);
  assert.equal(payload.tools, undefined);
  assert.ok(calls[0].signal instanceof AbortSignal);
});

test("successful escalation logs the selected model and an explicit fallback reason", async () => {
  let attempts = 0;
  const { calls, records, deps } = harness(async (payload) => {
    if (++attempts === 1) throw new Error("OpenAI returned an empty Agent response.");
    return success(payload);
  });
  deps.evaluateRouting = (input) => ({ ...routeRequestV2(input), selectedTier: "luna", allowEscalation: true });
  const result = await executeAiRequest(request, deps);
  assert.equal(calls.length, 2);
  assert.equal(result.fallbackUsed, true);
  assert.equal(result.executionPolicy, "adaptive");
  assert.notEqual(calls[0].model, result.routingDecision.selectedModel);
  assert.ok(records[0].reasonCodes.includes("same_provider_model_fallback"));
});
