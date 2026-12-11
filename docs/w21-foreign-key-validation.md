# W21 — DATA-01 (2026-12-09 to 2026-12-11)

## Final acceptance — 2026-12-11 UTC

**W21 CLOSED / Production validation PASS (9/9).** W18 NO-GO, W35, W06 #453 and W20 residual accessibility gates remain unchanged. Owner explicitly authorized only these nine validations on 2026-12-11 after safety review, no customer data changes, no RLS edits, no application deployment. Earlier status below is historical.

- Source PR #478 merged as 0d2dfa2249d1280ed0e8256833992b051b7874e3; tested head 8bd607932d606623895d30518e51d12f6af42b7d. CI 48315021413 and disposable PostgreSQL 48315021355 passed; all 9 installed FK validations twice, negative historical fixture, W11 SQL and 48 desktop + 48 mobile browser/Auth/RLS checks. No live AI provider calls. No claim of hosted CRM browser testing after Production change.
- Production preflight 2026-12-11 07:16:47 UTC: postgres full visibility, all five child tables empty, all nine violations and cross-tenant key matches zero; all seven CRM release blockers zero; no waiting or conflicting relation locks observed; 9/9 affected relations RLS enabled. No human legacy correction required. Verified historical W09 recoverable development baseline; no fresh backup/PITR independently confirmed. Scoped risk decision: metadata-only validation of already enforced constraints on empty child tables, under existing pre-customer policy; no backup gate waived for real customers. No new backup or restore run, no measured lock duration.
- Supabase apply_migration returned success. Authoritative ledger: 20261211071708 / w21_validate_tenant_fks. Stored statements array length 1; SQL exactly (byte-for-byte as returned) matches scripts/w21-validate-tenant-fks.sql blob d5b417f4e28c54c94d51e42349370605d2802cac. This is the tracked source for the applied migration; do not replay, repair or rewrite the ledger. CLI-generated canonical migration-file reconciliation remains separate from W21 runtime acceptance; no db push until full history mapping (including RA04) is reviewed.
- Production post-check 2026-12-11 07:17:25 UTC: nine specified convalidated=true; total public FKs 571 validated + 9 pending -> 580 validated + 0 pending. All nine zero violations, zero child rows, seven CRM blockers zero. No legacy record updates or deletions. Full-visibility role retained. Before/after identical hashes: table ACL efdb56d842c63a1cc9239ffcf6a6be79; policies db0fa7aae57fddca592f84ebc6a995df; RA04 function definitions/ACL e99435a7f79942d927020a397420ff30; FK shape excluding validation flag 830ae8d2a2e7b30ee0acaf848931a4e3. No waiting or conflicting relation locks at post-check.
- Live Production deployment unchanged: 9e2a9d315c897211dfcf03ad8dfb9498fa3eec2e, READY, dpl_dPLJ2PvgwbQJ49PTY2bHqUxhvAZH. main deployment hold preserved; Feature Flags API inventory previously 403, not independently verified. No hosted staging mutation, AI Roadmap availability change, customer activation or application deployment by W21. No release authorization implied.
- Post-commit rollback: no UNVALIDATE shortcut; do not drop/recreate FKs or directly edit catalog. Retain valid constraints; forward fix or separate approved exceptional recovery only. Existing W09/W18 recovery and legal constraints remain.

## Historical candidate record — 2026-12-09

Status: read-only Production preflight PASS; candidate rehearsal pending; W18 NO-GO. No hosted database changes, data corrections, merge or deployment authorized.

Baseline main e17de480bb6d3c9dca6a80425c08c7d5d50283e6; live RA04 9e2a9d315c897211dfcf03ad8dfb9498fa3eec2e. Production PostgreSQL 17.6; hosted staging INACTIVE; AI Roadmap ACTIVE_HEALTHY. Vercel Flags API 403, not verified. Production ledger RA04 20261206075230 maps to repository 20261206090000; ledger adds transaction-local 4s lock timeout and dispatcher lease guard before otherwise matching DDL. Do not replay or rewrite history. W11 #461 merged and ledger present; W06 #453 open, do not change RLS; W20 #475 source-only, WCAG and human timing remain open. W35 unchanged.

Nine public NOT VALID FKs, all MATCH SIMPLE, RLS enabled on parent/child, owned by postgres. Full-visibility counts (postgres BYPASSRLS): all five child tables empty, all nine violations and cross-org matching-key counts zero; CRM release preflight seven checks zero. No legacy attribution, updates or deletes required on observed snapshot. If counts change, stop and preserve rows; obtain owner-approved explicit record-specific attribution, provenance, before/after, reason, reviewer, timestamp in restricted evidence store (never in PR). No ownership inference.

| Constraint | Child key after organization_id | Parent key after organization_id |
|---|---|---|
| crm_contacts_account_tenant | crm_contacts.account_id | crm_accounts.id |
| crm_opportunities_account_tenant | crm_opportunities.account_id | crm_accounts.id |
| crm_opportunities_contact_tenant | crm_opportunities.primary_contact_id | crm_contacts.id |
| crm_opportunity_stage_tenant | crm_opportunities.stage_code | crm_pipeline_stages.code |
| crm_activities_account_tenant | crm_activities.account_id | crm_accounts.id |
| crm_activity_contact_tenant | crm_activities.contact_id | crm_contacts.id |
| crm_activity_opportunity_tenant | crm_activities.opportunity_id | crm_opportunities.id |
| invoice_lines_tenant | finance_invoice_lines.invoice_id | finance_invoices.id |
| contract_project_tenant | project_contracts.project_id | projects.id |

## Lock and index assessment
Child total relation sizes 24–32 KiB; actual child row counts zero. Low expected scan cost, no measured lock duration. PostgreSQL 17 VALIDATE takes SHARE UPDATE EXCLUSIVE on child and ROW SHARE on parent, not a blanket no-lock guarantee. Candidate single transaction, lock_timeout 2s and statement_timeout 30s; retry only after reviewing contention. Existing indexes cover contacts (org,account), opportunities (org,stage), invoice lines (invoice_id), contracts (unique project_id). No exact child FK-leading coverage for activity account/contact/opportunity or opportunity account/primary_contact. Not needed to validate tiny tables; assess query plans and workload before adding five composite indexes, separately and concurrently where appropriate (no concurrent index inside validation transaction). No index changes proposed in this candidate.

## Rehearsal and controlled release
1. Run scripts/w21-fk-preflight.sql with reviewed full-visibility role (counts only). Recheck exact catalog and migration ledger; do not assume snapshot persists.
2. On disposable instance only: run scripts/fixtures/w21-real-fks-local.sql with psql -v ON_ERROR_STOP=1. It tests failure on historic orphan and cross-tenant refs, preservation, NULL behavior, then validates actual installed constraints and repeats. Run existing W11 SQL and CRM app regression. Hosted staging activation requires separate scoped approval, no provider charges.
3. Candidate scripts/w21-validate-tenant-fks.sql is intentionally outside supabase/migrations, not automatically applied. After tests and explicit approval, generate a new migration with installed Supabase CLI and review exact target/ledger, backup, lock window, drift and W06. No db push or Production VALIDATE now.
4. Production approval must be separate from source merge approval. Recount, capture catalog, inspect concurrent activity, run approved validation in a single transaction, record nine convalidated=true and zero orphans, check W11 and RA04 ACLs, rerun CRM regression. W18 remains NO-GO.

Rollback: failure before COMMIT rolls back validation flags; no data or RLS mutations. Source-only rollback: close PR, leave main untouched. After successful validation, do not drop/recreate constraints or edit pg_constraint to revert metadata; PostgreSQL 17 has no simple UNVALIDATE. Keep valid FKs, investigate and forward-fix; if an exceptional schema reversal is required, require independently rehearsed, owner-approved change or restore plan. No automatic destructive rollback. 
