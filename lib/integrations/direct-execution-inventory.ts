export type ExecutionPathClass = "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H";
export type ExecutionDisposition =
  | "gateway_migrated"
  | "adapter_boundary"
  | "platform_control_boundary"
  | "temporary_exception";

export type DirectExecutionInventoryItem = {
  path: string;
  classification: ExecutionPathClass[];
  disposition: ExecutionDisposition;
  owner: string;
  scope: string;
  risk: string;
  reason: string;
  migrationPlan: string;
  reviewPoint: string;
};

export const CUSTOMER_INSTAGRAM_OAUTH_PATH = "lib/social-discovery/customer-instagram-oauth.ts";

export const MEETING_VOICE_MEDIA_PATH = "lib/meetings/voice-openai.ts";

export const DIRECT_EXECUTION_INVENTORY: DirectExecutionInventoryItem[] = [
  {
    path: MEETING_VOICE_MEDIA_PATH,
    classification: ["B", "D"],
    disposition: "adapter_boundary",
    owner: "Boardroom",
    scope: "Staging-only OpenAI Realtime transcription signaling and authorized speech playback",
    risk: "Synthetic microphone audio and spoken text are transmitted to OpenAI under a bounded meeting reservation",
    reason: "The text AI Gateway does not transport WebRTC signaling or audio bytes. All agent reasoning remains inside the text Gateway.",
    migrationPlan: "Keep media transport separate from text inference under the same meeting authorization.",
    reviewPoint: "Provider, credential scope, audio retention, and session budget changes",
  },
  {
    path: CUSTOMER_INSTAGRAM_OAUTH_PATH,
    classification: ["B", "D"],
    disposition: "platform_control_boundary",
    owner: "Integration Gateway",
    scope: "Owner-initiated Meta OAuth code exchange and read-only verification of the allowlisted Instagram test account",
    risk: "External authorization and provider credential issuance",
    reason: "The preview checks the signed customer context and organization before saving the verified grant. This boundary cannot perform operational provider actions.",
    migrationPlan: "Keep OAuth on the control plane; any operational actions require registered adapters and capabilities.",
    reviewPoint: "Every change to supported assets, OAuth permissions, or credential storage",
  },
  {
    path: "lib/integrations/computer-use/runtime.ts",
    classification: ["B", "D", "H"],
    disposition: "platform_control_boundary",
    owner: "Integration Gateway / Connection Setup Agent",
    scope: "Allowlisted secure cloud-browser session lifecycle used only for connection setup control-plane navigation, observation, and Human Takeover",
    risk: "External browser infrastructure network access; provider credentials remain Human-only and browser recording/logging is disabled",
    reason: "Computer Use is infrastructure for establishing a verified connection, not authority to execute business actions. URLs/actions are allowlisted and consequential provider actions remain governed by the Integration & Execution Gateway.",
    migrationPlan: "Permanent platform control-plane boundary. Any future business-action capability discovered through Computer Use must be represented as a registered governed tool and executed through the Gateway.",
    reviewPoint: "Every browser provider, allowlist, Human Takeover, recording, credential-handling, or action-capability change",
  },
  {
    path: "lib/integrations/adapters/customer-connections.ts",
    classification: ["B", "D"],
    disposition: "adapter_boundary",
    owner: "Integration Gateway",
    scope: "Read-only credential verification, health checks, and resource discovery",
    risk: "External provider metadata reads",
    reason: "Company connection operations are isolated behind the registered adapter contract",
    migrationPlan: "Permanent provider adapter boundary",
    reviewPoint: "Every provider or granted-capability addition",
  },
  ...["google-analytics", "google-search-console", "microsoft-365"].map((provider) => ({
    path: `app/api/integrations/${provider}/callback/route.ts`,
    classification: ["B", "D"] as ExecutionPathClass[],
    disposition: "platform_control_boundary" as const,
    owner: "Integration Gateway",
    scope: `Human Owner initiated ${provider} OAuth code exchange and account verification`,
    risk: "External authorization and provider credential issuance",
    reason: "The callback establishes a company-owned read credential after explicit provider consent and is not Agent-reachable execution",
    migrationPlan: "Permanent OAuth control-plane boundary; operational provider actions remain behind capabilities and adapters",
    reviewPoint: "Every OAuth scope or credential-flow change",
  })),
  {
    path: "lib/integrations/provider-executors.ts",
    classification: ["B", "D", "E", "F", "G"],
    disposition: "adapter_boundary",
    owner: "Integration Gateway",
    scope:
      "Provider-specific HTTP implementation reached only through registered adapters",
    risk: "Provider mutations",
    reason: "Compatibility transport behind the canonical adapter lifecycle",
    migrationPlan:
      "Split transports by provider without changing the adapter contract",
    reviewPoint: "Phase 2.1 adapter maintenance",
  },
  {
    path: "lib/integrations/adapters/http.ts",
    classification: ["B", "D", "E"],
    disposition: "adapter_boundary",
    owner: "Integration Gateway",
    scope: "SSRF-safe HTTP transport",
    risk: "External network access",
    reason: "Only approved adapter code may perform provider HTTP",
    migrationPlan: "Permanent boundary",
    reviewPoint: "Every provider addition",
  },
  {
    path: "app/api/integrations/google-workspace/callback/route.ts",
    classification: ["B", "D"],
    disposition: "platform_control_boundary",
    owner: "Integration Gateway",
    scope: "Human Owner initiated Google OAuth code exchange and account verification",
    risk: "External authorization and provider credential issuance",
    reason:
      "This route establishes a company-owned credential after an explicit Google consent screen; it is not Agent-reachable operational execution and cannot perform Gmail or Calendar business actions",
    migrationPlan:
      "Permanent OAuth control-plane boundary; all subsequent provider operations remain behind registered Phase 2 adapters and capabilities",
    reviewPoint: "Every Google OAuth scope or credential-flow change",
  },
  {
    path: "app/api/communication/outbound/resend/route.ts",
    classification: ["E"],
    disposition: "gateway_migrated",
    owner: "Communication Center",
    scope: "Exact Human CEO approved outbound email",
    risk: "External communication",
    reason:
      "Route now proposes through requestToolExecution and contains no direct provider call",
    migrationPlan: "Remain on resend.email adapter",
    reviewPoint: "Each transport change",
  },
  {
    path: "lib/ai/agent-provider.ts",
    classification: ["B"],
    disposition: "platform_control_boundary",
    owner: "AI Request Gateway",
    scope: "Phase 1 AI inference transport",
    risk: "Model-provider data transfer",
    reason: "Phase 1 adapter boundary; not an operational execution tool",
    migrationPlan: "Preserve Phase 1 contract",
    reviewPoint: "Phase 1 provider inventory review",
  },
  {
    path: "app/(app)/studio/agents/[id]/run/actions.ts",
    classification: ["A", "C"],
    disposition: "temporary_exception",
    owner: "Agent Runtime",
    scope:
      "Image/visual QA plus internal evidence writes; external actions remain false",
    risk: "Provider inference and tenant evidence mutation",
    reason:
      "Existing Phase 1 approved multimodal exception and platform-authored runtime evidence",
    migrationPlan:
      "Move multimodal inference through its specialized AI Gateway profile; keep evidence writes platform-owned",
    reviewPoint: "Phase 2.1 / multimodal gateway",
  },
  {
    path: "app/api/runtime/execute-validation/route.ts",
    classification: ["A", "C"],
    disposition: "temporary_exception",
    owner: "Runtime Assurance",
    scope: "Owner-triggered dry-run validation only",
    risk: "Internal validation records",
    reason:
      "Existing dual-lock validation exception; no external business action",
    migrationPlan: "Retire in favor of internal.validation adapter",
    reviewPoint: "After Release Gate 2 Production validation",
  },
  {
    path: "lib/evaluation/runtime.ts",
    classification: ["A", "C"],
    disposition: "temporary_exception",
    owner: "Evaluation",
    scope: "Fixed-model isolated benchmark evidence",
    risk: "Internal evidence writes",
    reason: "Benchmark comparability; no tool authority or external action",
    migrationPlan: "Auditable fixed-model AI Gateway profile",
    reviewPoint: "Evaluation phase",
  },
  {
    path: "lib/evaluation/promotion.ts",
    classification: ["A", "C"],
    disposition: "temporary_exception",
    owner: "Evaluation",
    scope: "Fixed-model promotion evidence; no automatic promotion",
    risk: "Internal evidence writes",
    reason: "Human certification remains mandatory",
    migrationPlan: "Auditable fixed-model AI Gateway profile",
    reviewPoint: "Evaluation phase",
  },
  {
    path: "lib/trusted-agent-knowledge.ts",
    classification: ["A", "B", "C"],
    disposition: "platform_control_boundary",
    owner: "Knowledge Provisioning",
    scope:
      "Trusted-source acquisition and versioned internal knowledge evidence",
    risk: "External read and tenant-scoped internal mutation",
    reason:
      "Platform provisioning service, not prompt-authorized Agent execution",
    migrationPlan: "Route any future external write through Execution Gateway",
    reviewPoint: "Every acquisition-provider addition",
  },
  {
    path: "lib/trusted-specialization-acquisition.ts",
    classification: ["A", "B", "C"],
    disposition: "platform_control_boundary",
    owner: "Knowledge Provisioning",
    scope: "Allowlisted research reads and internal specialization evidence",
    risk: "External read",
    reason:
      "Document/source content is untrusted data and cannot grant execution authority",
    migrationPlan: "Permanent read boundary; no external mutations allowed",
    reviewPoint: "Every source-provider addition",
  },
  {
    path: "lib/billing/stripe-rest.ts",
    classification: ["F"],
    disposition: "temporary_exception",
    owner: "Commercial Billing",
    scope:
      "Authenticated Human Owner self-service Checkout and Portal session creation",
    risk: "Commercial commitment",
    reason:
      "Human-initiated billing UI is not reachable by Agents; provider idempotency is enforced",
    migrationPlan:
      "Adopt a platform-owned Stripe adapter profile with exact checkout preview",
    reviewPoint: "Phase 2.1 before Agent-accessible billing tools",
  },
  {
    path: "app/api/billing/checkout/route.ts",
    classification: ["F"],
    disposition: "temporary_exception",
    owner: "Commercial Billing",
    scope: "Authenticated Owner creates a Stripe-hosted checkout session",
    risk: "Subscription commitment",
    reason:
      "The Human CEO click is the initiating authority; Agents have no route or capability to invoke it",
    migrationPlan:
      "Move session creation behind the platform Stripe adapter before exposing any billing capability to Agents",
    reviewPoint: "Phase 2.1 commercial execution review",
  },
  {
    path: "app/api/billing/portal/route.ts",
    classification: ["F"],
    disposition: "temporary_exception",
    owner: "Commercial Billing",
    scope: "Authenticated Owner opens the Stripe billing portal",
    risk: "Customer-controlled billing mutation",
    reason:
      "Portal mutations happen in Stripe's authenticated user surface and are not Agent reachable",
    migrationPlan:
      "Record portal-session creation through the platform Stripe adapter",
    reviewPoint: "Phase 2.1 commercial execution review",
  },
  {
    path: "app/api/billing/webhook/route.ts",
    classification: ["C", "F", "G"],
    disposition: "platform_control_boundary",
    owner: "Commercial Billing",
    scope: "Signature-verified inbound Stripe lifecycle events",
    risk: "Financial record mutation",
    reason:
      "Provider-initiated inbound event, not Agent execution; duplicate ledger exists",
    migrationPlan: "Permanent signed webhook boundary with reconciliation",
    reviewPoint: "Every Stripe event expansion",
  },
  {
    path: "app/api/communication/inbound/resend/route.ts",
    classification: ["C", "G"],
    disposition: "platform_control_boundary",
    owner: "Communication Transport",
    scope: "Signature-verified inbound email",
    risk: "Tenant message creation",
    reason: "Provider-initiated inbound event, not Agent execution",
    migrationPlan: "Permanent inbound transport boundary",
    reviewPoint: "Every webhook schema change",
  },
  {
    path: "app/api/communication/inbound/cloudflare/route.ts",
    classification: ["C", "G"],
    disposition: "platform_control_boundary",
    owner: "Communication Transport",
    scope: "Shared-secret verified inbound email",
    risk: "Tenant message creation",
    reason: "Provider-initiated inbound event, not Agent execution",
    migrationPlan:
      "Prefer asymmetric webhook signing when Cloudflare supports it",
    reviewPoint: "Phase 2.1 security review",
  },
];
