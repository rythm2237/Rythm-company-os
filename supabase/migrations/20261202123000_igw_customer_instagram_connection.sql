begin;

alter table public.igw_meta_customer_bindings
  add column username text,
  add column access_until timestamptz;

create unique index igw_one_instagram_per_customer
  on public.igw_meta_customer_bindings (organization_id, customer_id)
  where resource_kind = 'instagram';

create function public.igw_bind_customer_instagram_v1(
  p_organization uuid, p_customer uuid, p_actor uuid, p_resource text,
  p_username text, p_expires timestamptz, p_credential text
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  connection_id uuid;
  held_resource text;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required';
  end if;
  if not exists (
    select 1 from public.organization_members
    where organization_id = p_organization and user_id = p_actor
      and role = 'owner' and membership_status = 'active'
  ) then raise exception 'Organization owner required'; end if;
  if p_resource is null or p_resource !~ '^[0-9]{1,32}$'
     or p_username is null or p_username !~ '^[A-Za-z0-9_.]{1,30}$'
     or p_expires is null or p_expires <= now() or p_expires > now() + interval '1 day' then
    raise exception 'Invalid Instagram grant';
  end if;

  perform 1 from public.crm_accounts
   where organization_id = p_organization and id = p_customer and customer_status <> 'archived'
   for update;
  if not found then raise exception 'Customer unavailable'; end if;

  select integration_id, resource_id into connection_id, held_resource
    from public.igw_meta_customer_bindings
   where organization_id = p_organization and customer_id = p_customer and resource_kind = 'instagram';
  if connection_id is not null and held_resource <> p_resource then
    raise exception 'Disconnect the existing profile before switching accounts';
  end if;

  if connection_id is null then
    insert into public.organization_integrations
      (organization_id, provider_key, display_name, auth_type, status, connected_by_user_id)
    values
      (p_organization, 'meta_business', 'Instagram · ' || p_customer::text, 'oauth', 'verifying', p_actor)
    on conflict (organization_id, provider_key, display_name) do update
      set status = 'verifying', connected_by_user_id = excluded.connected_by_user_id
      where organization_integrations.status = 'disconnected'
        and organization_integrations.vault_secret_id is null
    returning id into connection_id;
    if connection_id is null then raise exception 'Connection unavailable'; end if;

    insert into public.igw_meta_customer_bindings
      (organization_id, customer_id, integration_id, resource_kind, login_kind, resource_id, username, access_until)
    values (p_organization, p_customer, connection_id, 'instagram', 'facebook', p_resource, p_username, p_expires);
  else
    update public.igw_meta_customer_bindings
       set username = p_username, access_until = p_expires
     where organization_id = p_organization and customer_id = p_customer and resource_kind = 'instagram';
  end if;

  perform public.store_organization_integration_secret_unverified_v1(connection_id, p_credential);

  update public.organization_integrations
     set status = 'connected', enabled = true, account_ref = p_resource, granted_scopes = array['instagram_basic'],
         connected_by_user_id = p_actor, connected_at = now(), last_verified_at = now(), updated_at = now(),
         metadata = metadata || jsonb_build_object('verification_result', 'verified', 'setup_state', 'verified', 'credential_format', 'oauth_token_envelope_v1')
   where id = connection_id and organization_id = p_organization and provider_key = 'meta_business';
  if not found then raise exception 'Connection unavailable'; end if;

  insert into public.audit_events
    (organization_id, actor_type, actor_user_id, event_type, object_type, object_id, risk_level, payload)
  values (p_organization, 'user', p_actor, 'integration.instagram_connected',
    'organization_integration', connection_id, 'low', jsonb_build_object('customer_id', p_customer));
end;
$$;

-- Binding removal (including a CRM account cascade) removes the saved grant.
create function public.igw_clear_deleted_instagram_binding_v1()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  secret_id uuid;
begin
  select vault_secret_id into secret_id from public.organization_integrations
   where id = old.integration_id and organization_id = old.organization_id and provider_key = 'meta_business'
   for update;

  update public.organization_integrations
     set vault_secret_id = null, status = 'disconnected', enabled = false,
         account_ref = null, granted_scopes = '{}', updated_at = now()
   where id = old.integration_id and organization_id = old.organization_id and provider_key = 'meta_business';

  if secret_id is not null then
    delete from vault.secrets where id = secret_id;
  end if;
  return old;
end;
$$;

create trigger igw_clear_deleted_instagram_binding
after delete on public.igw_meta_customer_bindings
for each row when (old.resource_kind = 'instagram')
execute function public.igw_clear_deleted_instagram_binding_v1();

create function public.igw_disconnect_customer_instagram_v1(
  p_organization uuid, p_customer uuid, p_actor uuid
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  connection_id uuid;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required';
  end if;
  if not exists (
    select 1 from public.organization_members
    where organization_id = p_organization and user_id = p_actor
      and role = 'owner' and membership_status = 'active'
  ) then raise exception 'Organization owner required'; end if;

  perform 1 from public.crm_accounts
   where organization_id = p_organization and id = p_customer for update;
  if not found then raise exception 'Customer unavailable'; end if;

  delete from public.igw_meta_customer_bindings
   where organization_id = p_organization and customer_id = p_customer and resource_kind = 'instagram'
  returning integration_id into connection_id;
  if connection_id is null then return; end if;

  insert into public.audit_events
    (organization_id, actor_type, actor_user_id, event_type, object_type, object_id, risk_level, payload)
  values (p_organization, 'user', p_actor, 'integration.instagram_disconnected',
    'organization_integration', connection_id, 'low', jsonb_build_object('customer_id', p_customer));
end;
$$;

revoke all on function public.igw_bind_customer_instagram_v1(uuid, uuid, uuid, text, text, timestamptz, text)
  from public, anon, authenticated;
revoke all on function public.igw_disconnect_customer_instagram_v1(uuid, uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.igw_clear_deleted_instagram_binding_v1()
  from public, anon, authenticated, service_role;
grant execute on function public.igw_bind_customer_instagram_v1(uuid, uuid, uuid, text, text, timestamptz, text)
  to service_role;
grant execute on function public.igw_disconnect_customer_instagram_v1(uuid, uuid, uuid)
  to service_role;

commit;
