import { NextResponse } from "next/server";
import { executeAiRequest } from "@/lib/ai/request-gateway";
import { isW24Preview } from "@/lib/ai/w24-preview";
import { resolveOrganizationContext } from "@/lib/auth/organization-context";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!isW24Preview()) return new NextResponse(null, { status: 404 });

  const context = await resolveOrganizationContext();
  if (!context) return new NextResponse(null, { status: 401 });

  const slug = context.organization.slug;
  if (!/^w24-[0-9a-f-]{36}$/.test(slug)
      || context.organization.name !== slug
      || context.organization.owner_user_id !== context.user.id
      || context.user.email !== slug + "@example.invalid"
      || context.role !== "owner") {
    return new NextResponse(null, { status: 404 });
  }

  const result = await executeAiRequest({
    organizationId: context.organizationId,
    actor: { type: "user", userId: context.user.id },
    feature: "internal.unspecified",
    systemInstructions: "W24 synthetic staging smoke test",
    prompt: "Return the synthetic provider response.",
  }, {
    loadRollout: async () => ({ mode: "off", source: "default", policyVersion: "w24-smoke", killSwitchActive: false, reasonCodes: [] }),
    telemetryWriter: async () => {},
  });

  return NextResponse.json({
    synthetic: result.outputText === "Synthetic W24 provider response.",
    actualCostUsd: result.actualCostUsd,
  });
}
