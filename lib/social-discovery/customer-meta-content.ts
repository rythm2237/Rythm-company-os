import "server-only";

import { isOrganizationEntitlementActive, resolveOrganizationContext } from "@/lib/auth/organization-context";
import { inspectStoredCredential, resolveProviderCredential } from "@/lib/integrations/connections/provider-credentials";
import { createExecutionServiceClient } from "@/lib/integrations/service-runner";
import { createMetaContentReader, type MetaResource } from "./meta-content";

type CustomerMetaInput = {
  customerId: string;
  resourceKind: MetaResource["kind"];
  resourceId: string;
};

export async function openCustomerMetaReader(input: CustomerMetaInput) {
  const version = process.env.IGW_META_GRAPH_VERSION;
  if (!version || process.env.IGW_META_ENABLED !== "true" || process.env.VERCEL_ENV === "production") {
    throw new Error("Meta Business discovery is unavailable.");
  }

  const context = await resolveOrganizationContext();
  if (!context || context.role !== "owner" || !isOrganizationEntitlementActive(context.entitlement)) {
    throw new Error("Meta Business discovery requires an authorized organization owner.");
  }

  const { data: customer, error: customerError } = await context.supabase
    .from("crm_accounts")
    .select("id")
    .eq("organization_id", context.organizationId)
    .eq("id", input.customerId)
    .maybeSingle();
  if (customerError || !customer) throw new Error("Customer is unavailable.");

  const service = createExecutionServiceClient();
  const { data: binding, error: bindingError } = await service
    .from("igw_meta_customer_bindings")
    .select("integration_id,resource_id,resource_kind,login_kind")
    .eq("organization_id", context.organizationId)
    .eq("customer_id", customer.id)
    .eq("resource_kind", input.resourceKind)
    .eq("resource_id", input.resourceId)
    .maybeSingle();
  if (bindingError || !binding) throw new Error("Meta Business resource is unavailable.");

  const resource: MetaResource = binding.resource_kind === "instagram"
    ? { kind: "instagram", login: binding.login_kind, id: binding.resource_id }
    : { kind: "facebook_page", login: "facebook", id: binding.resource_id };

  const { data: storedSecret, error: secretError } = await service.rpc(
    "get_organization_integration_secret_service_v1",
    { target_integration_id: binding.integration_id },
  );
  if (secretError || typeof storedSecret !== "string") {
    throw new Error("Meta Business credential is unavailable.");
  }
  const credential = inspectStoredCredential(storedSecret);
  const expiresAt = Date.parse(credential.expiresAt ?? "");
  if (credential.format !== "oauth_envelope" || credential.provider !== "meta_business"
      || !Number.isFinite(expiresAt) || expiresAt <= Date.now() + 60_000) {
    throw new Error("Meta Business authorization must be renewed.");
  }

  const accessToken = await resolveProviderCredential({
    service,
    integrationId: binding.integration_id,
    providerKey: "meta_business",
    storedSecret,
  });

  return createMetaContentReader({ resource, accessToken, version, maxRequests: 12 });
}
