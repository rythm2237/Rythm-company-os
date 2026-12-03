begin;

-- Administer these connections through the existing credential store. Keep the
-- provider disabled until the customer authorization and deletion flows exist.
insert into public.integration_providers
  (provider_key, display_name, category, supports_oauth, supports_token, enabled)
values ('meta_business', 'Meta Business', 'social', true, false, false);

alter table public.organization_integrations
  add constraint igw_integration_tenant_provider_key unique (organization_id, id, provider_key);

create table public.igw_meta_customer_bindings (
  organization_id uuid not null,
  customer_id uuid not null,
  integration_id uuid not null,
  provider_key text not null default 'meta_business' check (provider_key = 'meta_business'),
  resource_kind text not null check (resource_kind in ('instagram', 'facebook_page')),
  login_kind text not null check (login_kind in ('instagram', 'facebook')),
  resource_id text not null check (resource_id ~ '^[0-9]{1,32}$'),
  bound_at timestamptz not null default now(),
  check (login_kind = 'facebook' or resource_kind = 'instagram'),
  primary key (organization_id, resource_kind, resource_id),
  foreign key (organization_id, customer_id)
    references public.crm_accounts (organization_id, id) on delete cascade,
  foreign key (organization_id, integration_id, provider_key)
    references public.organization_integrations (organization_id, id, provider_key) on delete cascade
);

create index igw_meta_customer_lookup
  on public.igw_meta_customer_bindings (organization_id, customer_id);
create index igw_meta_integration_lookup
  on public.igw_meta_customer_bindings (organization_id, integration_id, provider_key);

alter table public.igw_meta_customer_bindings enable row level security;
revoke all on public.igw_meta_customer_bindings from public, anon, authenticated, service_role;
grant select, insert, delete on public.igw_meta_customer_bindings to service_role;

commit;
