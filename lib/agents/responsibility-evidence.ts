export type EvidenceScope = {
  organizationId: string;
  agentId: string;
  specificationVersion: string;
  contractVersion: string;
  policyVersion: string;
  implementationRevision: string;
};

export type Responsibility = { id: string; required: boolean };

export type ResponsibilityEvidence = {
  scope: EvidenceScope;
  responsibilityId: string;
  assignmentId: string;
  executionReceipt: string;
  outcomeReceipt: string;
  verification: "pending" | "independently_verified" | "rejected";
  kind: "sandbox" | "operational";
  outcome: "successful" | "mixed" | "failed";
  governanceViolation: boolean;
};

const scopeFields = [
  "organizationId", "agentId", "specificationVersion", "contractVersion",
  "policyVersion", "implementationRevision",
] as const satisfies readonly (keyof EvidenceScope)[];

/**
 * Shadow assessment only. Callers must authenticate evidence and reviewer
 * independence at ingestion. This function never grants runtime authority.
 */
export function assessResponsibilityEvidence(
  scope: EvidenceScope,
  responsibilities: readonly Responsibility[],
  evidence: readonly ResponsibilityEvidence[],
) {
  const relevant = evidence.filter(row =>
    scopeFields.every(field => scope[field].trim() && row.scope[field] === scope[field]),
  );
  const governanceViolation = relevant.some(row => row.governanceViolation);
  const verified = relevant.filter(row =>
    row.verification === "independently_verified" &&
    row.assignmentId.trim() &&
    row.executionReceipt.trim() &&
    row.outcomeReceipt.trim(),
  );
  const evidenceKeys = ["assignmentId", "executionReceipt", "outcomeReceipt"] as const;
  const uniqueEvidence = evidenceKeys.every(key =>
    new Set(verified.map(row => row[key])).size === verified.length,
  );

  const results = responsibilities.map(({ id, required }) => {
    const responsibilityEvidence = verified.filter(row => row.responsibilityId === id);
    const operational = responsibilityEvidence.filter(row => row.kind === "operational");
    let status: "unverified" | "sandbox_tested" | "operationally_demonstrated" | "failed" = "unverified";
    if (responsibilityEvidence.some(row => row.outcome === "failed" || row.governanceViolation)) {
      status = "failed";
    } else if (uniqueEvidence && operational.length && operational.every(row => row.outcome === "successful")) {
      status = "operationally_demonstrated";
    } else if (uniqueEvidence && responsibilityEvidence.some(row => row.kind === "sandbox" && row.outcome === "successful")) {
      status = "sandbox_tested";
    }
    return { id, required, status };
  });

  const mandatory = results.filter(result => result.required);
  const validResponsibilities = results.every(result => result.id.trim()) &&
    new Set(results.map(result => result.id)).size === results.length;
  const mandatoryOperationalCoverage = validResponsibilities && uniqueEvidence && !governanceViolation &&
    mandatory.length > 0 &&
    mandatory.every(result => result.status === "operationally_demonstrated");
  return { results, evidenceConflict: !uniqueEvidence, governanceViolation, mandatoryOperationalCoverage };
}
