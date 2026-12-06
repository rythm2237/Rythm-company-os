# Agent Modernization and Agent Factory

This initiative adds RA01–RA12 to the RYTHM launch program as a companion to the W-series master roadmap. The tenant Project Roadmap runtime stores customer project baselines and is outside this initiative's roadmap publishing scope.

## Verified baseline

- GitHub main: `ada1b31cf1a44df2b73d4993e36d000116749f91`.
- Production alias: Vercel `dpl_E4kZ4CG2nKpc8dkr4HPA5yxm6wcZ`, source `8f239106c9b14e1eb2954ed5a3a7de544061667b`. Main disables automatic Git deployment. W19 and IGW commits are ahead of the live alias.
- The Vercel flag listing was forbidden. Source-configured switches and effective deployment flags require separate evidence.
- Agent Architect v1.1.0 is pinned for this audit to `b306a4d6d779a97ee56c22f6ac172a3d1d686624`. GitHub Actions runs 47504195430 and 47504367064 succeeded. A local reconstruction ran 24/24 offline contract tests. These cover shared artifact rules. RYTHM retains runtime ownership.

## Architecture inventory

| Surface | Source of truth | Assessment and action |
| --- | --- | --- |
| Registry and provisioning | `public.agents`, agent builder v2, Agent Studio, `lib/agent-builder.ts` | Preserve provisioning and tenant membership. Add responsibility IDs and validated specifications through the existing builder. |
| Role boundaries | Position contracts, autonomy profiles and work assignments in `20260902170000_operational_agent_readiness.sql` | Preserve human approval. Track evidence against current scope and mandatory responsibility coverage. |
| Model execution | `lib/ai/agent-provider.ts`, adaptive router, request gateway | Preserve provider settings and legacy adapter compatibility. Use ordinary TypeScript for evidence rules and decisions about authority. |
| External actions | `lib/integrations/execution-gateway.ts`, action-specific approvals and tool receipts | Reuse existing execution path. Preserve deny-by-default behavior and prevent duplicate actions during shadow runs. |
| Knowledge and memory | Agent profile knowledge bindings, project context, agent memory and W17 privacy controls | Bind allowed sources to role and tenant. Exclude confidential CRM and raw trace data from reusable assets. |
| CRM | `lib/crm/agent-context.ts`, `lib/crm/access.ts`, W11 relationship invariants | Keep operational and confidential data routes distinct. Audit each server-side origin before changing delegated policy. |
| Evaluation | `lib/evaluation/{harness,runtime,promotion}.ts`, evaluation results and level evidence | Keep conversational benchmarks. Add deterministic outcome checks and reviewers independent of the run. |
| Project orchestration | Project roadmap and supervisor paths | Preserve scheduling, approvals and assignment semantics. A planned task cannot count as completed evidence. |

## RA02 responsibility inventory boundary

The following rows map source-defined role families to candidate case outcomes. Authority, tools, criteria and ownership must be resolved from each actual agent and approved role contract before evaluating. Status for every row is unverified at the operational level.

| Source role family or workflow | Candidate outcome and independent check | Candidate autonomy for assessment |
| --- | --- | --- |
| Strategy and executive orchestration | Capture options and dissent. Compare decision record against cited inputs and confirm human decision receipt. | Draft and escalate |
| Operations and project work | Produce feasible sequencing. Check dependency graph and approved milestones against independent fixtures. | Draft and escalate |
| Finance | Reconcile totals and flag uncertain inputs. Compare arithmetic and source receipts. | Read and draft under access policy |
| Risk, legal and compliance | Identify controls and route exceptions. Compare against reviewer-owned rubric and escalation receipt. | Draft for professional review |
| Research | Trace substantive statements to source records. Resolve contradiction cases with a reviewer-owned answer key. | Read scoped sources |
| CRM and sales | Retrieve authorized facts, identify likely duplicates and propose exact field changes. Check IDs, redaction and proposed diff. | Read-only synthetic pilot |
| Marketing and GTM | Produce a reviewable campaign or strategy proposal. Verify permissions, criteria and acceptance independently. | Draft |
| Software engineering and QA | Produce scoped patch or test evidence. Check actual test exit and revision. | Isolated branch with human release |
| Meeting synthesis and coordination | Preserve source statements, link owner-approved tasks and verify persistence. | Propose, with existing approval |
| Customer support and HR | Confirm mappings from registry and contracts before defining cases. | Unassigned pending mapping |

## RA03 effective readiness findings

The readiness migration contains both successful-plus-mixed and PASS-plus-CONDITIONAL_PASS branches. The source checks aggregate assignments by agent. The position contract FK supplies a historical link, while the aggregate query lacks a current-contract and responsibility predicate. The task action records generated output as a successful candidate outcome and marks it pending review through the existing RPC. The fleet and promotion runtimes each reuse the configured model for generation and judging. Existing readiness validation checks source strings.

The candidate evaluator in `lib/agents/responsibility-evidence.ts` is a shadow-only unit. It distinguishes sandbox and operational evidence, requires current organization, agent, specification, contract, policy and implementation scope, and blocks complete coverage when a mandatory responsibility lacks qualifying evidence. It does not retrieve records, authenticate reviewers, grant permissions or promote an agent. The next adapter must verify receipt integrity and conflicts, bind independent reviewers, apply an evidence freshness window and handle remediation of prior failures before wiring any runtime consumer.
 An independent code review found that recurring receipt identities could block aggregate coverage while individual duties appeared demonstrated. The candidate now reports a conflict and suppresses positive duty classifications on conflicting inputs.

## RA04 CRM baseline

The owner approved dual authorization for human-initiated CRM work. The RA04 migration keeps the existing service-only RPC signature and requires current scope-matching `customer.read` grants for the active initiating user and enabled agent. Contract and finance projections still require their own grants from both principals. The project caller derives the initiator from the organization- and project-scoped execution attested by the server-side start path. Legacy executions remain unattested. Direct authenticated writes to execution and task records are blocked; the owner control API uses tenant-scoped service writes after authentication. Scheduled continuation can still run without CRM context; automation needs separate workflow authorization before it can read CRM data.

The SQL fixture applies W11 and RA04 in migration order and checks denial with either grant missing, missing human, foreign membership and revoked human grant. Successful delegated reads contain only the operational projection unless the relevant confidential grants exist. The browser fixture checks the same boundaries via the service RPC on disposable Supabase. No contact writes or paid agent calls were added.

Rollout requires a synthetic rehearsal followed by owner release approval. Inventory existing delegated grants before deployment. Coordinate schema and application release while project execution controls and starts are paused. The new start code requires the new column, and the previous control route requires the previous table permissions. For rollback, prefer a forward-compatible patch that keeps provenance enforcement and service-only lifecycle writes. Restoring legacy SQL and application permissions would lift the approved protections and requires separate owner authorization.

## OpenAI decision

Reuse the existing provider gateway and router. Where a new model call needs typed proposals, evaluate Responses API Structured Outputs in a sandbox and require deterministic server validation of each action. Consider Agents SDK only if a workflow demonstrably needs its orchestration or tracing. Record versioned tool and outcome receipts in RYTHM, including when SDK tracing is enabled. Provider and customer settings stay under existing release controls.

- [OpenAI Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs)
- [OpenAI Agents SDK integrations and tracing](https://developers.openai.com/api/docs/guides/agents/integrations-observability)
- [Agent Architect CRM source baseline](https://github.com/rythm2237/agent-architect/blob/b306a4d6d779a97ee56c22f6ac172a3d1d686624/docs/evidence/AA06-CRM.md)

See [work packages](work-packages.md) for gates, execution prompts and rollback.


## Executed checks

- `npm run test:agent-readiness` and `npm run test:phase5:professional-assessment` passed source validation.
- `npm run test:phase2` passed 28 execution-gateway checks.
- `npx tsc --noEmit --incremental false` exited successfully.
- `node --import tsx scripts/validate-enterprise-crm-sql.ts` passed the existing local PostgreSQL fixture suites for enterprise CRM, sales, connected records and W11. These suites exercised synthetic records only. No hosted CRM account or live agent was exercised.
- `node --test scripts/test-responsibility-evidence.mts` passed five shadow evaluator cases.
- Agent Architect `python3 -m unittest discover -s scripts -p 'test_*.py' -v` passed 24 cases after reconstructing the required pinned fixtures. Initial local execution omitted two required sample files and failed with missing-file errors.
