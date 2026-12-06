# RA01–RA12 work packages

Estimates are initial engineering days. Each local package has a USD 0 incremental infrastructure/API budget. Any hosted service or paid model benchmark requires a separately approved cap. Evidence must carry the baseline/head SHA, case or fixture version, test command, observed result, limitations and reviewer identity where applicable. Keep all work on isolated branches. Release approval, sandbox business mutations and paid calls retain separate gates.

| Package | Priority and dependencies | Acceptance, tests and evidence | Estimate, risk and rollback |
| --- | --- | --- | --- |
| RA01 Architecture audit | P0. Read-only. W06–W08, W11, W17, W18, W19 and W20 | Verify source and alias separately, migration ledger and effective schema, runtime flags and agent paths. Record unverifiable details. | 1–2 days. Source/live skew. Revert audit-only changes. |
| RA02 Capability inventory | P0. RA01. AA06 | Map each agent and approved role responsibility to outcome, tools, grants, test, evidence and autonomy. Reconcile row counts and record unassigned duties. | 2–5 days. Confidential source data. Keep detailed mappings tenant-local. |
| RA03 Readiness | P0. RA01–02. W07 | Confirm active rule semantics. Test fail-closed missing/stale/cross-scope evidence, mixed output and incomplete mandatory coverage. Preserve historical ledger. | 2–4 days. Legacy grants and false positives. Keep candidate shadow-only and revert consumer wiring independently. |
| RA04 CRM pilot | P0. RA01–03. W06–W08, W11, W17 and AA06 | Verify synthetic authorized read, denial, redaction, dedup and near-match, proposed diff, timeout and escalation. Compare before/after for explicitly approved mutations only. | 2–5 days. Privilege confusion. Remove fixture data and disable pilot entry point. |
| RA05 Evaluation | P0. RA03–04. AA11 | Compare frozen baseline and candidate using versioned paired fixtures, holdouts, deterministic checks and independent review. Capture failures, quality, cost and latency. | 3–6 days. Bias and leakage. Switch suite version and retain evidence. |
| RA06 Integration adapter | P1. RA01, RA03. AA08 and AA10 | Pin and verify Factory artifacts. Reject mismatched project, tenant, environment, approvals and tampered data. Preserve RYTHM custody of runtime state. | 3–5 days. Schema drift. Remove adapter or restore prior pin. |
| RA07 Factory UI | P1. RA05–06. W20 and AA08 | Extend Agent Studio with create, audit, improve, migrate, test, benchmark and release. Wizard reuses known answers. Verify real adapter results, accessibility and blocked paths. | 4–8 days. UI overlap with W20. Disable feature by default and remove entry. |
| RA08 Readiness UI | P1. RA03, RA05. W20 and AA11 | Display responsibility states, outcomes, governance, release and metrics from scoped evidence. Test incomplete, failed, stale and approved cases across viewports. | 3–5 days. Misleading labels. Fall back to existing UI with release gate intact. |
| RA09 Role migration | P0. RA04–08. W07, W18 and AA11 | Approve each scoped candidate after paired comparisons. Verify migration, rollback, and prevention of duplicate shadow side effects. | 2–5 days per role. Side effects and drift. Switch back per agent and retain history. |
| RA10 Cost and latency | P1. RA05 and RA09 baseline. W15 | Compare comparable invocation and accepted-task cost, model distribution, tokens, failures, retries and p50/p95. Verify caps and safe fallback. | 2–4 days plus approved benchmark charges, if any. Quality regressions. Restore previous routing policy. |
| RA11 Integration regressions | P0. RA04–10. W06–W08, W11–W12, W15, W17–W20 | Test authentication, authorization, privacy, approvals, retries, migrations, desktop/mobile, accessibility and restore. Preserve W18 No-Go until separately cleared. | 3–6 days. Environment mismatch. Roll back candidate and preserve fixtures. |
| RA12 Release preparation | P0. RA01–11. AA12 | Attach ADRs, inventory, evidence matrix, comparisons, release checklist and tested rollback. Require explicit owner authorization for merge and production release. | 1–3 days. Incomplete gates. Hold release and leave previous production deployment in service. |

W29 pricing and ROI can consume comparable RA10 evidence after applicable W18 and W19 gates. This initiative adds evidence to existing launch decisions. W20 remains the source of navigation conventions. AA06 receives reviewed audit findings, AA08 receives contract and integration feedback, AA10 is covered by RA06–07, AA11 by RA04–05 and RA08–11, and AA12 by RA12. Upstream changes require separate authorization.

## Work Mode prompts

Run one block at a time in the RYTHM repository using Agent Architect v1.1.0 and the linked acceptance table. Preserve launch restrictions, existing providers and tenant isolation. Use synthetic data. Report observed checks and blocked work in Persian. Technical deliverables stay in English.

### RA01

> Execute RA01. Resolve GitHub main, the Vercel production alias and effective Supabase migration/function state read-only. Trace Agent Studio to the registry, router, tool gateway, role contract, evaluation and audit. Compare W-series and AA dependencies. Commit evidence with source and deployment IDs.

### RA02

> Execute RA02. Reconcile the registry with the position contracts and agent policy. For each confirmed responsibility, record outcome, required tools and identity, permissions, acceptance test, independent evidence and permitted autonomy. Keep private details tenant-local. Mark missing evidence unverified.

### RA03

> Execute RA03. Check effective readiness behavior against the seven preliminary findings. Extend the shadow evaluator with validated receipts, reviewer independence, current scope and mandatory coverage. Add behavioral failure and compatibility tests. Capture paired results and keep authorization decisions on the existing path.

### RA04

> Execute RA04 with isolated synthetic A/B tenants. Exercise read-only CRM retrieval and permission denial, redaction, dedup, near matches, proposal validation, timeouts and escalation. Compare exact receipts and hand off policy ambiguities. Pause before real sandbox business mutations unless the owner has authorized the exact scope.

### RA05

> Execute RA05. Freeze fixture digests and baseline revision. Run held-out cases with an independent reviewer, deterministic acceptance checks and separate release review. Compare baseline and candidate under equivalent limits. Preserve failures and wait for approval before any new charged invocation.

### RA06

> Execute RA06. Pin reviewed Agent Architect contracts and create a RYTHM-side adapter. Verify artifact digests, canonical identity, scope, approvals and rollback. Validate requests and results with synthetic fixtures. Document unsupported shared Factory operations.

### RA07

> Execute RA07. Extend Agent Studio with requested Factory modes and an adaptive spec wizard that resolves known requirements first. Connect supported operations to verified local or sandbox execution. Test accessibility and failure states. Keep rollout disabled by default.

### RA08

> Execute RA08. Read scoped responsibility evidence and render demonstrated, unverified and failed states alongside version and release details. Test labels, empty states, access boundaries, desktop and mobile. Require the authoritative governance service for any approval.

### RA09

> Execute RA09 for one authorized role at a time. Freeze baseline, choose the smallest proven fix, run paired scenarios with external side effects disabled in shadow, and verify feature rollback. Put each role behind an independent release decision.

### RA10

> Execute RA10. Compare existing routing against the candidate on identical fixtures. Measure accepted-task costs, failure and retry costs, models, tokens, quality and latency. Enforce the approved budget and record the cap before paid calls. Prepare model policy rollback.

### RA11

> Execute RA11. Run the existing suite plus candidate's security, approval, privacy, retry, migration, rollback and browser checks in isolated fixtures. Compare against the exact release candidate. Keep W-series launch gates in force and record every blocked check.

### RA12

> Execute RA12. Reconcile the exact head, independent evaluation receipts, risk decisions and rollback rehearsal. Prepare the draft release review. Obtain explicit owner authorization before merging or deploying to production.
