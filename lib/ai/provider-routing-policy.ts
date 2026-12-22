import { AiGatewayError } from "@/lib/ai/gateway-errors";
import { findRegisteredModel } from "@/lib/ai/model-registry";
import type { AiGatewayFeature, ProviderExecutionResult } from "@/lib/ai/gateway-contracts";
import type { AgentRoutingPolicy, RoutingDecision, TenantAiPolicy } from "@/lib/ai/routing-types";

const jobProviders = {
  "agent.console": ["openai"],
  "agent.evaluation": ["openai"],
  "agent.instruction_generation": ["openai"],
  "agent.knowledge_acquisition": ["openai"],
  "company.document_extraction": ["openai"],
  "boardroom.deliberation": ["openai"],
  "boardroom.summary": ["openai"],
  "boardroom.legal_triage": ["openai"],
  "boardroom.legal_review": ["openai"],
  "internal.unspecified": ["openai"],
  "workspace.chat": ["openai"],
  "workspace.prompt_enhancement": ["openai"],
} as const satisfies Record<AiGatewayFeature, readonly RoutingDecision["selectedProvider"][]>;

export function isAiGatewayFeature(value: string): value is AiGatewayFeature {
  return Object.hasOwn(jobProviders, value);
}

export function providersForJob(feature: AiGatewayFeature, tenant?: TenantAiPolicy) {
  const providers: readonly RoutingDecision["selectedProvider"][] = jobProviders[feature];
  return providers.filter((provider) => tenant?.allowedProviders?.includes(provider) ?? true);
}

export function checkProviderAttempt(decision: Pick<RoutingDecision, "selectedProvider" | "selectedModel">, policy: {
  feature: AiGatewayFeature;
  tenant?: TenantAiPolicy;
  agent?: AgentRoutingPolicy;
  maxOutputTokens?: number;
  inputBytes: number;
  hasAttachments: boolean;
}) {
  if (!providersForJob(policy.feature, policy.tenant).includes(decision.selectedProvider)) {
    throw new AiGatewayError("policy_denied", "Provider is outside the job or tenant allowlist.");
  }
  const registered = findRegisteredModel(decision.selectedProvider, decision.selectedModel);
  if (registered?.availability === "disabled") {
    throw new AiGatewayError("policy_denied", "The selected model is disabled.");
  }
  const tier = registered?.tier;
  const tenant = policy.tenant;
  if ((tenant?.allowedTiers && (!tier || !tenant.allowedTiers.includes(tier)))
    || (tenant?.advancedReasoningAllowed === false && (!tier || tier === "sol"))
    || (tenant?.maxContextTokens != null && policy.inputBytes > tenant.maxContextTokens)) {
    throw new AiGatewayError("policy_denied", "Model or context exceeds tenant entitlement.");
  }
  const limits = [tenant?.aiBudgetLimit, tenant?.remainingAiAllowance, policy.agent?.modelPolicy?.maxCostPerRequest]
    .filter((limit): limit is number => limit != null);
  if (!limits.length) return;
  // Bound text tokens by UTF-8 bytes with an allowance for transport framing.
  // Binary inputs need separate reservation logic and have no bound here.
  const inputPrice = registered?.inputCostPerMillionUsd;
  const outputPrice = registered?.outputCostPerMillionUsd;
  const upperBound = ((policy.inputBytes + 256) * (inputPrice ?? NaN)
    + (policy.maxOutputTokens ?? 3200) * (outputPrice ?? NaN)) / 1_000_000;
  if (policy.hasAttachments || !Number.isFinite(upperBound)
    || limits.some((limit) => !Number.isFinite(limit) || limit < 0 || upperBound > limit)) {
    throw new AiGatewayError("policy_denied", "The provider attempt cannot fit the configured budget.");
  }
}

export function validateProviderResult<T extends ProviderExecutionResult>(result: T): T {
  if (typeof result.outputText !== "string" || !result.outputText.trim()
    || (result.actualModel != null && (typeof result.actualModel !== "string" || !result.actualModel.trim()))
    || !Number.isFinite(result.providerLatencyMs) || result.providerLatencyMs < 0
    || Object.values(result.usage ?? {}).some((count) => count != null && (!Number.isSafeInteger(count) || count < 0))) {
    throw new AiGatewayError("invalid_response", "The AI provider returned invalid output or usage metadata.");
  }
  return result;
}
