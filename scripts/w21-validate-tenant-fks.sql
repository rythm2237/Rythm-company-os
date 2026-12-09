-- W21 candidate, NOT an auto-applied migration. Disposable PostgreSQL rehearsal only.
-- Do not run on hosted staging or Production without separate owner approval.
-- No data correction, policy change, trigger disablement or constraint recreation.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '30s';
set local search_path = pg_catalog, public;
do $w21$
declare
  f record;
  actual record;
  bad bigint;
begin
  if not exists (select 1 from pg_roles where rolname=current_user and (rolbypassrls or rolsuper)) then
    raise exception 'W21 requires reviewed full visibility; refusing RLS-filtered verification';
  end if;
  -- Freeze the intended catalog shape, even if a replay already validated a constraint.
  for f in select * from (values
    ('crm_contacts_account_tenant','crm_contacts','account_id','crm_accounts','id'),
    ('crm_opportunities_account_tenant','crm_opportunities','account_id','crm_accounts','id'),
    ('crm_opportunities_contact_tenant','crm_opportunities','primary_contact_id','crm_contacts','id'),
    ('crm_opportunity_stage_tenant','crm_opportunities','stage_code','crm_pipeline_stages','code'),
    ('crm_activities_account_tenant','crm_activities','account_id','crm_accounts','id'),
    ('crm_activity_contact_tenant','crm_activities','contact_id','crm_contacts','id'),
    ('crm_activity_opportunity_tenant','crm_activities','opportunity_id','crm_opportunities','id'),
    ('invoice_lines_tenant','finance_invoice_lines','invoice_id','finance_invoices','id'),
    ('contract_project_tenant','project_contracts','project_id','projects','id')
  ) v(name,child_table,child_key,parent_table,parent_key) loop
    select c.contype,c.confmatchtype,c.confupdtype,c.confdeltype,c.condeferrable,
      c.confrelid,c.convalidated,
      (select array_agg(a.attname::text order by k.ord) from unnest(c.conkey) with ordinality k(n,ord)
       join pg_attribute a on a.attrelid=c.conrelid and a.attnum=k.n) as child_cols,
      (select array_agg(a.attname::text order by k.ord) from unnest(c.confkey) with ordinality k(n,ord)
       join pg_attribute a on a.attrelid=c.confrelid and a.attnum=k.n) as parent_cols
      into actual
    from pg_constraint c
    where c.conrelid=to_regclass(format('public.%I',f.child_table)) and c.conname=f.name;
    if not found or actual.contype <> 'f' or actual.confmatchtype <> 's'
       or actual.confupdtype <> 'a' or actual.confdeltype <> 'a' or actual.condeferrable
       or actual.confrelid is distinct from to_regclass(format('public.%I',f.parent_table))::oid
       or actual.child_cols is distinct from array['organization_id',f.child_key]::text[]
       or actual.parent_cols is distinct from array['organization_id',f.parent_key]::text[] then
      raise exception 'W21 unexpected FK definition: %',f.name;
    end if;
    execute format('select count(*) from public.%I c where c.organization_id is not null and c.%I is not null and not exists (select 1 from public.%I p where p.organization_id=c.organization_id and p.%I=c.%I)',
       f.child_table,f.child_key,f.parent_table,f.parent_key,f.child_key) into bad;
    if bad <> 0 then raise exception 'W21 unresolved FK %: % violations; human review required',f.name,bad; end if;
  end loop;
  -- Parent-side relations first, then CRM activities, invoice lines and contracts.
  -- VALIDATE itself rechecks historical rows and keeps enforcement active.
  for f in select * from (values
    ('crm_contacts_account_tenant','crm_contacts','account_id','crm_accounts','id'),
    ('crm_opportunities_account_tenant','crm_opportunities','account_id','crm_accounts','id'),
    ('crm_opportunities_contact_tenant','crm_opportunities','primary_contact_id','crm_contacts','id'),
    ('crm_opportunity_stage_tenant','crm_opportunities','stage_code','crm_pipeline_stages','code'),
    ('crm_activities_account_tenant','crm_activities','account_id','crm_accounts','id'),
    ('crm_activity_contact_tenant','crm_activities','contact_id','crm_contacts','id'),
    ('crm_activity_opportunity_tenant','crm_activities','opportunity_id','crm_opportunities','id'),
    ('invoice_lines_tenant','finance_invoice_lines','invoice_id','finance_invoices','id'),
    ('contract_project_tenant','project_contracts','project_id','projects','id')
  ) v(name,child_table,child_key,parent_table,parent_key) loop
    execute format('alter table public.%I validate constraint %I',f.child_table,f.name);
    if not exists(select 1 from pg_constraint where conrelid=to_regclass(format('public.%I',f.child_table)) and conname=f.name and convalidated) then
      raise exception 'W21 validation flag not set: %',f.name;
    end if;
    raise notice 'W21 PASS %',f.name;
  end loop;
end $w21$;
commit;
