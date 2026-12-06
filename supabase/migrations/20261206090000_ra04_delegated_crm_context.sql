begin;

-- Only the reviewed server-side start path can attest the execution initiator.
alter table public.project_executions
  add column crm_initiator_verified boolean not null default false;

-- Remove the legacy owner-write paths. Existing tenant read policies remain.
drop policy if exists project_executions_owner_write on public.project_executions;
drop policy if exists project_task_runs_owner_write on public.project_task_runs;
revoke insert, update, delete, truncate on public.project_executions, public.project_task_runs
  from public, anon, authenticated;
grant select, insert, update, delete on public.project_executions, public.project_task_runs to service_role;

create or replace function public.crm_agent_customer_context(p_organization_id uuid,p_customer_id uuid,p_agent_id uuid,p_user_id uuid default null,p_include_contracts boolean default false,p_include_finance boolean default false) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;begin
 -- The project worker uses this RPC for delegated reads. Automation requires
 -- a separately authorized workflow and cannot enter through a missing user.
 if p_user_id is null then
  raise exception 'Initiating human authorization required for CRM context';
 end if;
 if not exists(select 1 from public.agents where id=p_agent_id and organization_id=p_organization_id and enabled) then raise exception 'Agent unavailable';end if;
 if not crm_private.has_capability(p_organization_id,'customer.read','customer',p_customer_id,'agent',p_agent_id) or
 not crm_private.has_capability(p_organization_id,'customer.read','customer',p_customer_id,'user',p_user_id) then raise exception 'Customer authorization required';end if;
 select jsonb_build_object('id',id,'name',name,'status',customer_status,'industry',industry,'preferred_language',preferred_language) into result from public.crm_accounts where id=p_customer_id and organization_id=p_organization_id;
 if result is null then raise exception 'Customer unavailable';end if;
 if p_include_contracts then
  if not crm_private.has_capability(p_organization_id,'contract.read','customer',p_customer_id,'agent',p_agent_id) or not crm_private.has_capability(p_organization_id,'contract.read','customer',p_customer_id,'user',p_user_id) then raise exception 'Contract authorization required';end if;
  result:=result||jsonb_build_object('contracts',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'identifier',contract_number,'status',contract_status,'scope',scope_description)),'[]') from public.project_contracts where organization_id=p_organization_id and customer_id=p_customer_id));
 end if;
 if p_include_finance then
  if not crm_private.has_capability(p_organization_id,'finance.read','customer',p_customer_id,'agent',p_agent_id) or not crm_private.has_capability(p_organization_id,'finance.read','customer',p_customer_id,'user',p_user_id) then raise exception 'Finance authorization required';end if;
  result:=result||jsonb_build_object('invoices',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'currency',currency,'total',total,'amount_paid',amount_paid,'status',status)),'[]') from public.finance_invoices where organization_id=p_organization_id and customer_id=p_customer_id));
 end if;
 return result;
end $$;
revoke all on function public.crm_agent_customer_context(uuid,uuid,uuid,uuid,boolean,boolean) from public,anon,authenticated;
grant execute on function public.crm_agent_customer_context(uuid,uuid,uuid,uuid,boolean,boolean) to service_role;

commit;
