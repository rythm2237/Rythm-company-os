import { checkProviderAttempt } from "@/lib/ai/provider-routing-policy";
import { findRegisteredModel } from "@/lib/ai/model-registry";
import { getProviderEligibility } from "@/lib/ai/provider-eligibility";
import { buildProductionAgentPolicy } from "@/lib/ai/production-path-policy";
import type { TenantAiPolicy } from "@/lib/ai/routing-types";

export const voiceInferenceMaxOutputTokens = 320;
export const voiceInferenceFeature = "boardroom.deliberation" as const;

export function voiceAgentPolicy(model: string, allowance: number, agentId?: string, roleTitle = "Meeting participant") {
  const policy = buildProductionAgentPolicy({agentId, roleTitle, maxCostPerRequest: allowance / 2, maxOutputTokens:850});
  policy.modelPolicy = {...policy.modelPolicy, mode:"fixed", fixedProvider:"openai", fixedModel:model,
    fixedModelFallback:"deny", allowEscalation:false, maxEscalations:0};
  return policy;
}

/** No egress or reservation: check the exact fixed model before audio capture.
 * The gateway still checks the fully framed request and eligibility before every provider attempt. */
export function voiceInferenceReadiness(model: string, environment: string, tenant: TenantAiPolicy, allowance: number) {
  const registered = findRegisteredModel("openai", model);
  if (!registered) return {code:"voice_model_unregistered", message:"Voice cannot start: the configured reasoning model is not registered. Contact the workspace administrator."};
  if (registered.availability !== "available" || !registered.supportedModalities.includes("text")) {
    return {code:"voice_model_unavailable", message:"Voice cannot start: the configured reasoning model is not enabled for text responses."};
  }
  if (![registered.inputCostPerMillionUsd, registered.outputCostPerMillionUsd].every(rate=>typeof rate==="number"&&Number.isFinite(rate)&&rate>0)) {
    return {code:"voice_model_pricing_missing", message:"Voice cannot start: the reasoning model has no valid pricing configuration."};
  }
  if (!getProviderEligibility("openai", environment).eligible) {
    return {code:"voice_provider_unavailable", message:"Voice cannot start: the reasoning provider is not configured or allowed."};
  }
  try {
    checkProviderAttempt({selectedProvider:"openai",selectedModel:model}, {feature:voiceInferenceFeature,tenant,
      agent:voiceAgentPolicy(model,allowance),maxOutputTokens:voiceInferenceMaxOutputTokens,inputBytes:0,hasAttachments:false});
  } catch {
    return {code:"voice_model_policy_denied",message:"Voice cannot start: the model or minimum response cost is outside the workspace policy."};
  }
  return null;
}
