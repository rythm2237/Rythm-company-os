# Voice meeting start — Staging incident and regression checkpoint

Date: 2026-12-19. Scope: staging only; production / main / public launch not approved by this checkpoint.
Owner: Rythm OS project owner. Status: database startup regression repaired; human browser/audio acceptance pending.

## Evidence and change

- Existing preview: commit `ce211ed39f98a60070e4977d7f0d92b88d6fb175`, Vercel deployment `dpl_cfx7ySMVq8YZb1vzY3oUs3xKJ83H` (READY, Preview). Initial UI could select voice but Start Meeting returned an error. Observed REST PATCH 403 and SQLSTATE 42501 for projects.
- Reproduced the exact meeting update as authenticated test organization owner in Staging. PostgreSQL context identified `resolve_project_workflow_state(uuid)` -> `refresh_project_workflow_state` -> meeting trigger.
- Root cause: `SELECT *` required the deliberately denied budget column. The resolver actually needs only status and blocker_type. Retained existing invoker function, state precedence, owner, execute ACL, search path, RLS and column grants. No new AI components, new provider, or privilege expansion.
- Supabase Staging migration `20261219182841_fix_workflow_resolver_column_privilege`; success receipt and migration history verified. Source commit `467c5f1c5167540cd7ec0ef97ad445674fd39835`; fetched migration matched applied SQL byte-for-byte (plus trailing newline).
- No customer data changes; the authorized test meeting remained draft and mode text after rollback. No voice provider was invoked during SQL evaluation.

## Acceptance and evidence

The acceptance criterion for this incident is an authorized owner starting either mode, zero unauthorized reads/writes, unchanged access configuration, and test fixture restored. One deterministic trial per mode and actor; no claim about stochastic voice quality or SLO.

| Case | Expected outcome | Observed | Result |
|---|---|---|---|
| Baseline | reproduce existing failure | 42501 SELECT * permission denied | reproduced |
| DB-01 voice | running and voice within transaction | verified, rolled back | PASS |
| DB-02 text | running and text within transaction | verified, rolled back | PASS |
| SEC-01 | budget column stays denied | insufficient_privilege caught | PASS |
| SEC-02 | unknown identity cannot read meeting/project, update or resolve project | all denied | PASS |
| SEC-03 | active synthetic other-tenant member cannot read meeting/project, update or resolve project | all denied | PASS |
| SEC-04 | RLS, function owner/ACL, column privileges unchanged | before/after hashes match; projects and meetings RLS true; prosecdef false | PASS |
| REC-01 | fixture restored | draft, text persisted | PASS |
| OBS-01 | no new security advisor categories/counts | 39 INFO; 7 anon definer WARN; 51 authenticated definer WARN; 1 leaked password protection WARN unchanged | PASS (pre-existing warnings remain) |
| E2E-01 | real browser start and microphone/audio response, interruption, latency and budget | not executed | NOT VERIFIED |

DB evidence: `pg_policies` hash `5c653994485bc48db18df4fb140dcfe2` and project column ACL hash `013a6973ea19897433f764fe790d20de` identical before/after. Resolver `prosecdef=false` and function owner/execute ACL matched. Advisors are not proof of total security.

## Repeatable regression procedure

Only in approved Staging with an authorized synthetic fixture; resolve fixture IDs privately, never commit account identifiers or credentials. Start a transaction, set local role authenticated plus the corresponding request.jwt.claim.sub and request.jwt.claims, verify auth.uid(). For voice and text independently run UPDATE public.meetings SET status='running', started_at=now(), meeting_mode=<mode> WHERE id=<fixture meeting> AND organization_id=<fixture organization> AND status IN ('draft','scheduled') RETURNING status,meeting_mode. Assert exactly one row and requested mode; use exception subtransaction rollback or transaction rollback and verify fixture draft. Assert budget_cap_usd SELECT fails with 42501. Repeat with synthetic other-tenant and nonexistent identities: no visible rows, update zero rows, resolver raises Project not found. Compare RLS/policy and column privilege metadata before/after. Never grant broad SELECT or switch to SECURITY DEFINER to make test pass.

## Standards and release

CEAS v1.0, approved project baseline from owner instructions. Central repository commit `9474b7d2a5f6da82159038ab27d141a898bd8b65`, manifest bundle 1.6.0 inspected; bundle approval/pin not independently verified, no silent upgrade. Context skill, CEAS_STANDARD.md, AUDIT_AND_EVALS.md; AISES, AIRES and EEAS v1.0 skills and main referenced evaluation playbooks inspected for applicable guidance. Root AGENTS.md absent on branch (404); current conversation project instructions used. Controls CE-01/06/07/08/09/10/11, AS-02/05/08/12, AR-09/10, EE-01/03/04/07/10/11. Router, RAG, agent orchestration, memory architecture, model changes N/A for this localized SQL defect. Templates reviewed after focused tests; no full formal release assessment or full suite claimed. Local runtime unavailable; SQL performed using Supabase connector; GitHub source verification completed.

Next: owner opens existing authenticated Preview URL, reloads, selects Voice and Start Meeting, then tests microphone and agent speech. Verify REST/UI success, actual audio performance/cancellation, cost and transcript before any promotion. No production migration or merge performed. If new issue, inspect fresh logs and reconcile meeting state before retrying. W18/public launch restrictions unaffected.
