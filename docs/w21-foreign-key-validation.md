# W21 — DATA-01 release candidate (2026-12-09)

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
