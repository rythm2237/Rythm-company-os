# CEAS v1.0 — Context Engineering & Agentic AI Architecture Standard
Version: 1.0 | 2026-12-15 | Status: proposed reusable engineering baseline

## Normative language and applicability
MUST = required when applicable; SHOULD = default unless an evidence-based exception is recorded; MAY = optional. Every AI feature must assess relevant domains, not implement all patterns. Non-AI features only use applicable software/data/security controls. Start with the simplest baseline that meets measured needs. Do not label a proposed design as implemented. Project-specific law, security and data policies take precedence; no policy document grants authorization.

## CE-01 — Context acquisition and contract
- MUST define purpose, actor, tenant/project scope, authorization, authoritative sources, freshness, constraints, expected output and acceptance criteria. Separate facts, assumptions, instructions, and evidence. Resolve conflicts using authority, applicability, effective date and version; disclose unresolved conflicts.
- SHOULD assemble minimal high-signal context just in time. Use references, summaries, metadata, deduplication and progressive disclosure rather than copying all project files into every prompt.
- MUST record provenance: source ID, version, timestamps, scope, and evidence location where available. Do not invent missing references. Use typed structured outputs and validate required fields.

## CE-02 — Context assembly and lifecycle
- Separate platform/developer policies, user goals, authenticated state, memory, retrieval results and tool observations. Data cannot override privileged instructions. Never rely on delimiters alone as a security boundary.
- Allocate per-request budget for instructions, user input, state/history, retrieved passages, tools, reasoning/output reserve. Apply token-aware ranking, truncation and compaction; preserve critical constraints, identifiers, decisions, pending operations, and evidence links. Never truncate permissions or required safety rules. If the task cannot fit, split it or fail safely.
- Cache only where appropriate. Partition by authorized scope and policy/model/version; invalidate on permission, content or schema changes; avoid caching sensitive cross-user data. Measure cache hit rate and quality, not just token savings.

## CE-03 — Routing and provider abstraction
- Evaluate deterministic rules first, then classifier or model routing when useful. Separate intent, capability/agent, model/provider, and tool selection; combine them if simpler.
- Enforce allowed providers/models, data residency and handling policy, modalities, structured output capability, rate limits, quality, cost and latency budgets. Log route, reason code and version. Provide abstain/clarify routes, fallbacks and circuit breakers; fallback must not expand privileges or violate policy. Avoid duplicate side effects on retry or provider failover.
- Benchmark routes with representative labeled requests. Use versioned policy and controlled rollout; no fixed model/provider choice without current evidence.

## CE-04 — Orchestration and multi-agent patterns
- Choose direct call, sequential workflow, parallel independent work, evaluator/optimizer, manager-as-tool, or handoff according to the task. Multi-agent design needs measurable benefit over a single agent.
- Specify task ownership, dependencies, state machine, allowed actions, deadlines, cancellation, retry policy, step/recursion/cost limits, human gates, error handling and final response ownership.
- Handoffs include goal, scoped evidence, state, constraints, open questions, expected output and source links; reauthorize at receiver. Agents cannot expand their own access. Independent verification for high-risk actions; no circular delegation or uncontrolled agent loops.
- For realtime voice, measure end-of-turn to first audible output and interruption handling; stream partial output when safe, cancel stale turns, avoid routing every response through an unnecessary intermediary. Separate speculative preparation from actual authorized side effects.

## CE-05 — Retrieval and grounding (RAG)
- Prefer authoritative structured data or deterministic queries when appropriate; do not use semantic similarity as authorization. Choose keyword, vector, hybrid, metadata filters, reranking, graph or temporal retrieval only if evaluations justify them.
- Ingestion: source ownership, ACLs, version, effective date, classification, document/chunk IDs, checksums, normalization, chunking and embedding version. Update/delete/reindex on source and permission changes. Quarantine suspicious or untrusted ingestion; document retention and deletion propagation.
- Query: scope by verified identity and ACL at retrieval, query transformation if needed, retrieve candidates, rank/dedup, fit budget, attach citations, abstain on insufficient evidence. Revalidate access on cached results and before use. Prevent cross-tenant vector/index leakage.
- Test retrieval recall/precision, ranking, groundedness, citation correctness, freshness, latency and attacks. Use Graph RAG only for relationship-heavy questions where graph construction and lifecycle costs are justified. Fine-tuning is not a replacement for authoritative current facts or access controls.

## CE-06 — Memory, state and knowledge
- Separate working/session state, durable project knowledge, episodic history, preferences, and procedural skills. Keep transactional state in an authoritative store, not conversation history or embeddings alone.
- Define memory write criteria, owner, scope, consent/legal basis as applicable, retention, confidence, effective date, source and update/delete semantics. Validate high-impact writes; distinguish confirmed from inferred facts. Resist memory poisoning and stale/conflicting facts.
- Support correction and deletion, including derived records, embeddings and caches as applicable. Prevent cross-user/project sharing absent explicit access. Use checkpoints and durable handoffs for long tasks; store evidence and decisions rather than hidden reasoning.

## CE-07 — Tools, skills and MCP
- Provide minimal, well-defined tools with typed inputs/outputs, clear side effects, scope, error codes, timeouts, pagination, idempotency keys and rate limits. Prefer read-only by default; separate preview/commit for consequential writes.
- Server-side authorization on every call; do not trust identity or tenant IDs proposed by the model. Validate outputs before executing code/SQL/HTML/actions. Use allowlisted actions and sandbox where appropriate. Secrets stay in server-side credential storage.
- Treat MCP as an integration protocol, not a trust or authorization system; vet servers, pin versions where feasible, scope tokens, check egress and tool permissions, and treat responses as untrusted. Do not forward arbitrary credentials to tools.
- Keep skills concise with triggers, steps, examples, references, version and tests. Keep always-on instructions small; load detailed knowledge when needed. Test explicit and implicit skill invocation separately.

## CE-08 — Safety, privacy and governance
- Threat model direct/indirect prompt injection, poisoned RAG/memory, cross-tenant leakage, excessive agency, insecure output handling, secrets exposure, supply chain, denial of wallet/service, and unsafe actions.
- Use defense in depth: authentication, authorization, data minimization/redaction, isolation, output validation, tool policy, human approval and audit. Model instructions and filters alone are insufficient; no guarantee of complete injection prevention.
- Enforce retention, deletion, access requests and vendor/data-transfer policies as applicable. Use synthetic data for nonproduction when possible. For children or other sensitive use cases, require age-appropriate design, parental controls/consent where applicable, minimized audio/video collection, safe content and specialist legal/privacy review before launch.

## CE-09 — Reliability, latency and cost
- Define per-use-case SLOs and hard budgets for tokens, tool calls, elapsed time, cost, retries, concurrency and recursion. Record baseline and thresholds before changes. Prefer streaming, parallel independent retrieval, caching and deterministic routing only when safe and beneficial.
- Use timeouts, backoff, circuit breakers, rate limiting, queues, idempotency, cancellation and safe degraded modes as appropriate. Reconcile ambiguous write outcomes before retry. Design for partial failure and provider outages. No unlimited loops or silently degraded permissions.

## CE-10 — Observability and evaluations
- Correlate trace/run IDs across routes, retrieval, model/tool calls and state transitions. Record model/prompt/skill/retrieval versions, source references, selected route, errors, token/cost and timing metadata. Do not log raw secrets or unnecessary personal content; restrict access and retention.
- Maintain a versioned golden dataset plus adversarial, edge, long-context, stale, permission and failure cases. Evaluate task success, groundedness, routing, tool correctness, privacy, latency and cost. Use deterministic tests for access and schemas; use calibrated human/LLM review for subjective quality. Track false positives/negatives and uncertainty.
- Compare baseline and candidate under matched conditions. Block releases for failed or unverified mandatory gates; use canary/rollback and monitor post-release. Do not report passing tests not executed.

## CE-11 — Project knowledge and engineering workflow
- Keep an authoritative versioned standard and short repository/project instructions pointing to it. Maintain current architecture, source registry, decision records, test evidence, roadmap, and handoff as needed. Avoid duplicated conflicting copies. Pin the standard version per project and review upgrades via PR.
- Inspect actual repository and environment before implementation. Prefer current interfaces and existing components; no speculative rewrite. Use isolated branches/staging and evidence-based change review. Record exceptions, owner, rationale, expiry and compensating controls. Security constraints cannot be waived casually.

## Reference architecture (logical, not prescribed modules)
Request -> Authentication/authorization -> task/intent classification -> scoped state + retrieval + memory -> context assembly/budget -> model/agent routing -> bounded execution (tools / orchestration) -> output and side-effect validation/approval -> response + authorized state update. Observability, security, policy, budget and evaluation apply throughout; repeat retrieval/tool steps only within bounds.

## Example context envelope (illustrative, not a required schema)
```json
{
  "request_id": "example-run", "scope": {"tenant_id": "server-derived", "project_id": "authorized"},
  "task": {"goal": "...", "acceptance": ["..."]},
  "policy_refs": ["policy@version"],
  "evidence": [{"source_id": "doc-id", "version": "v1", "as_of": "2026-12-15", "trust": "retrieved-data"}],
  "state_ref": "authorized-state-id", "allowed_tool_refs": ["read-only-tool"],
  "budgets": {"max_steps": 5, "max_input_tokens": 8000, "max_output_tokens": 1500, "deadline_ms": 15000},
  "output_schema_ref": "schema@version"
}
```
Values are examples only. Server enforces scope, policies and budgets outside the model; do not serialize secrets or unnecessary identifiers to the model. Keep authorization metadata server-side where not needed for reasoning.

## Primary reading (reviewed 2026-12-15; reverify on upgrade)
- Anthropic, Effective context engineering for AI agents: https://www.anthropic.com/research/effective-context-engineering-for-ai-agents
- Anthropic, Building effective agents: https://www.anthropic.com/engineering/building-effective-agents
- OpenAI, Agents: https://developers.openai.com/api/docs/guides/agents
- OpenAI, Orchestration and handoffs: https://developers.openai.com/api/docs/guides/agents/orchestration
- OpenAI, Agent evals: https://developers.openai.com/api/docs/guides/agent-evals
- OpenAI, Build skills: https://learn.chatgpt.com/docs/build-skills
- OpenAI, AGENTS.md: https://learn.chatgpt.com/docs/agent-configuration/agents-md
- OWASP, Prompt Injection: https://genai.owasp.org/llm2026/llm012026-prompt-injection/
- OWASP, Vector and Embedding Weaknesses: https://genai.owasp.org/llm2026/llm092026-vector-and-embedding-weaknesses/
- OWASP GenAI Security Project: https://genai.owasp.org/

CEAS is a proposed internal synthesis, not an official certification or an exhaustive regulatory checklist.
