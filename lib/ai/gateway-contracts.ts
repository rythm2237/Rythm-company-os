import type { AgentProvider } from "@/lib/agent-builder";
import type { AgentRoutingPolicy, RoutingDecision, TenantAiPolicy } from "@/lib/ai/routing-types";
import type { RoutingMode } from "@/lib/ai/routing-rollout";

export type AiGatewayActor = {
  type: "user" | "agent" | "system";
  userId?: string | null;
  agentId?: string | null;
};

export type AiGatewayContextReferences = {
  meetingId?: string | null;
  meetingSessionId?: string | null;
  documentId?: string | null;
  projectId?: string | null;
};

export type AiGatewayFeature =
  | "agent.console"
  | "agent.evaluation"
  | "agent.instruction_generation"
  | "agent.knowledge_acquisition"
  | "company.document_extraction"
  | "boardroom.deliberation"
  | "boardroom.summary"
  | "boardroom.legal_triage"
  | "boardroom.legal_review"
  | "internal.unspecified"
  | "workspace.chat"
  | "workspace.prompt_enhancement";

export type AiGatewayAttachment = {
  filename: string;
  mimeType: string;
  base64: string;
};

export type LegacyModelFallback = {
  provider: AgentProvider;
  model: string;
  reason: "legacy_agent" | "explicit_fixed_model" | "compatibility";
};

export type AiResponseSchema = { name: string; schema: Record<string, unknown> };

export type AiGatewayRequest = {
  /** Latest utterance for language detection only. Policy and risk still use the full prompt. */
  languageSample?: string;
  organizationId: string;
  actor: AiGatewayActor;
  context?: AiGatewayContextReferences;
  feature: AiGatewayFeature;
  prompt: string;
  systemInstructions: string;
  correlationId?: string;
  conversation?: string;
  conversationLanguage?: string | null;
  attachments?: AiGatewayAttachment[];
  /** Governed ingestion fails closed instead of issuing a second request without its source file. */
  attachmentFailurePolicy?: "fail" | "retry_without_binary";
  mode?: "chat" | "task";
  maxOutputTokens?: number;
  responseSchema?: AiResponseSchema;
  timeoutMs?: number;
  agentPolicy?: AgentRoutingPolicy;
  tenantPolicy?: TenantAiPolicy;
  legacyFallback?: LegacyModelFallback;
  /** Governance-critical callers may require durable telemetry before returning. */
  telemetryPolicy?: "operational" | "required";
  onRoutingDecision?: (decision: RoutingDecision) => void | Promise<void>;
};

export type AiGatewayResponse = {
  correlationId: string;
  outputText: string;
  routingDecision: RoutingDecision;
  proposedRoutingDecision?: RoutingDecision | null;
  routingMode: RoutingMode;
  executionPolicy: "adaptive" | "legacy_fallback" | "fixed_model";
  fallbackUsed: boolean;
  usage?: {
    inputTokens?: number;
    cachedTokens?: number;
    outputTokens?: number;
    reasoningTokens?: number;
  };
  actualCostUsd?: number | null;
  providerLatencyMs?: number;
  gatewayLatencyMs?: number;
  totalLatencyMs?: number;
};

export type ProviderUsage = {
  inputTokens?: number;
  cachedTokens?: number;
  outputTokens?: number;
  reasoningTokens?: number;
};

export type ProviderExecutionResult = {
  outputText: string;
  actualModel?: string;
  usage?: ProviderUsage;
  providerLatencyMs: number;
};

export type ProviderExecutionInput = {
  provider: AgentProvider;
  model: string;
  systemInstructions: string;
  prompt: string;
  attachments?: AiGatewayAttachment[];
  attachmentFailurePolicy?: "fail" | "retry_without_binary";
  timeoutMs?: number;
  /** Budget-reserved requests permit one transport attempt. */
  singleAttempt?: boolean;
  maxOutputTokens?: number;
  responseSchema?: AiResponseSchema;
  reasoningLevel?: RoutingDecision["reasoningLevel"];
};

export type ProviderInstructionInput = {
  provider: AgentProvider;
  model: string;
  blueprint: string;
  timeoutMs?: number;
};

export type AiProviderAdapter = {
  id: AgentProvider;
  generateSystemInstruction(input: ProviderInstructionInput): Promise<string>;
  execute(input: ProviderExecutionInput): Promise<ProviderExecutionResult>;
};