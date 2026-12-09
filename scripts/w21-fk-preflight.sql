-- W21 read-only, counts only. MATCH SIMPLE exempts any NULL key component.
-- Use a reviewed read role with BYPASSRLS; no row identifiers or payloads.
begin read only;
set local statement_timeout='5s';
set local lock_timeout='1s';
select 'crm_contacts_account_tenant' as constraint_name, count(*) as child_rows,
 count(*) filter (where c.organization_id is null or c.account_id is null) as null_exempt,
 count(*) filter (where c.organization_id is not null and c.account_id is not null and not exists
 (select 1 from public.crm_accounts p where p.organization_id=c.organization_id and p.id=c.account_id)) as violations,
 count(*) filter (where c.organization_id is not null and c.account_id is not null and not exists
 (select 1 from public.crm_accounts p where p.organization_id=c.organization_id and p.id=c.account_id)
 and exists (select 1 from public.crm_accounts p where p.id=c.account_id)) as key_exists_other_org
 from public.crm_contacts c
union all
select 'crm_opportunities_account_tenant' as constraint_name, count(*) as child_rows,
 count(*) filter (where c.organization_id is null or c.account_id is null) as null_exempt,
 count(*) filter (where c.organization_id is not null and c.account_id is not null and not exists
 (select 1 from public.crm_accounts p where p.organization_id=c.organization_id and p.id=c.account_id)) as violations,
 count(*) filter (where c.organization_id is not null and c.account_id is not null and not exists
 (select 1 from public.crm_accounts p where p.organization_id=c.organization_id and p.id=c.account_id)
 and exists (select 1 from public.crm_accounts p where p.id=c.account_id)) as key_exists_other_org
 from public.crm_opportunities c
union all
select 'crm_opportunities_contact_tenant' as constraint_name, count(*) as child_rows,
 count(*) filter (where c.organization_id is null or c.primary_contact_id is null) as null_exempt,
 count(*) filter (where c.organization_id is not null and c.primary_contact_id is not null and not exists
 (select 1 from public.crm_contacts p where p.organization_id=c.organization_id and p.id=c.primary_contact_id)) as violations,
 count(*) filter (where c.organization_id is not null and c.primary_contact_id is not null and not exists
 (select 1 from public.crm_contacts p where p.organization_id=c.organization_id and p.id=c.primary_contact_id)
 and exists (select 1 from public.crm_contacts p where p.id=c.primary_contact_id)) as key_exists_other_org
 from public.crm_opportunities c
union all
select 'crm_opportunity_stage_tenant' as constraint_name, count(*) as child_rows,
 count(*) filter (where c.organization_id is null or c.stage_code is null) as null_exempt,
 count(*) filter (where c.organization_id is not null and c.stage_code is not null and not exists
 (select 1 from public.crm_pipeline_stages p where p.organization_id=c.organization_id and p.code=c.stage_code)) as violations,
 count(*) filter (where c.organization_id is not null and c.stage_code is not null and not exists
 (select 1 from public.crm_pipeline_stages p where p.organization_id=c.organization_id and p.code=c.stage_code)
 and exists (select 1 from public.crm_pipeline_stages p where p.code=c.stage_code)) as key_exists_other_org
 from public.crm_opportunities c
union all
select 'crm_activities_account_tenant' as constraint_name, count(*) as child_rows,
 count(*) filter (where c.organization_id is null or c.account_id is null) as null_exempt,
 count(*) filter (where c.organization_id is not null and c.account_id is not null and not exists
 (select 1 from public.crm_accounts p where p.organization_id=c.organization_id and p.id=c.account_id)) as violations,
 count(*) filter (where c.organization_id is not null and c.account_id is not null and not exists
 (select 1 from public.crm_accounts p where p.organization_id=c.organization_id and p.id=c.account_id)
 and exists (select 1 from public.crm_accounts p where p.id=c.account_id)) as key_exists_other_org
 from public.crm_activities c
union all
select 'crm_activity_contact_tenant' as constraint_name, count(*) as child_rows,
 count(*) filter (where c.organization_id is null or c.contact_id is null) as null_exempt,
 count(*) filter (where c.organization_id is not null and c.contact_id is not null and not exists
 (select 1 from public.crm_contacts p where p.organization_id=c.organization_id and p.id=c.contact_id)) as violations,
 count(*) filter (where c.organization_id is not null and c.contact_id is not null and not exists
 (select 1 from public.crm_contacts p where p.organization_id=c.organization_id and p.id=c.contact_id)
 and exists (select 1 from public.crm_contacts p where p.id=c.contact_id)) as key_exists_other_org
 from public.crm_activities c
union all
select 'crm_activity_opportunity_tenant' as constraint_name, count(*) as child_rows,
 count(*) filter (where c.organization_id is null or c.opportunity_id is null) as null_exempt,
 count(*) filter (where c.organization_id is not null and c.opportunity_id is not null and not exists
 (select 1 from public.crm_opportunities p where p.organization_id=c.organization_id and p.id=c.opportunity_id)) as violations,
 count(*) filter (where c.organization_id is not null and c.opportunity_id is not null and not exists
 (select 1 from public.crm_opportunities p where p.organization_id=c.organization_id and p.id=c.opportunity_id)
 and exists (select 1 from public.crm_opportunities p where p.id=c.opportunity_id)) as key_exists_other_org
 from public.crm_activities c
union all
select 'invoice_lines_tenant' as constraint_name, count(*) as child_rows,
 count(*) filter (where c.organization_id is null or c.invoice_id is null) as null_exempt,
 count(*) filter (where c.organization_id is not null and c.invoice_id is not null and not exists
 (select 1 from public.finance_invoices p where p.organization_id=c.organization_id and p.id=c.invoice_id)) as violations,
 count(*) filter (where c.organization_id is not null and c.invoice_id is not null and not exists
 (select 1 from public.finance_invoices p where p.organization_id=c.organization_id and p.id=c.invoice_id)
 and exists (select 1 from public.finance_invoices p where p.id=c.invoice_id)) as key_exists_other_org
 from public.finance_invoice_lines c
union all
select 'contract_project_tenant' as constraint_name, count(*) as child_rows,
 count(*) filter (where c.organization_id is null or c.project_id is null) as null_exempt,
 count(*) filter (where c.organization_id is not null and c.project_id is not null and not exists
 (select 1 from public.projects p where p.organization_id=c.organization_id and p.id=c.project_id)) as violations,
 count(*) filter (where c.organization_id is not null and c.project_id is not null and not exists
 (select 1 from public.projects p where p.organization_id=c.organization_id and p.id=c.project_id)
 and exists (select 1 from public.projects p where p.id=c.project_id)) as key_exists_other_org
 from public.project_contracts c;
commit;
