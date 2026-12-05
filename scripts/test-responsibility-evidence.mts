import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assessResponsibilityEvidence,
  type ResponsibilityEvidence,
} from "../lib/agents/responsibility-evidence.ts";

const scope = {
  organizationId: "org-a",
  agentId: "agent-a",
  specificationVersion: "1",
  contractVersion: "1",
  policyVersion: "1",
  implementationRevision: "rev-a",
};
const responsibilities = [
  { id: "retrieve", required: true },
  { id: "escalate", required: true },
];
const receipt: ResponsibilityEvidence = {
  scope,
  responsibilityId: "retrieve",
  assignmentId: "assignment-a",
  executionReceipt: "execution-a",
  outcomeReceipt: "outcome-a",
  verification: "independently_verified",
  kind: "operational",
  outcome: "successful",
  governanceViolation: false,
};
const escalation = {
  ...receipt,
  responsibilityId: "escalate",
  assignmentId: "assignment-b",
  executionReceipt: "execution-b",
  outcomeReceipt: "outcome-b",
};
const assess = (...rows: ResponsibilityEvidence[]) =>
  assessResponsibilityEvidence(scope, responsibilities, rows);

test("only complete mandatory operational coverage qualifies", () => {
  assert.equal(assess(receipt, receipt).mandatoryOperationalCoverage, false);
  assert.equal(assess(receipt, escalation).mandatoryOperationalCoverage, true);
  assert.equal(assessResponsibilityEvidence(scope, [], []).mandatoryOperationalCoverage, false);
  assert.equal(assessResponsibilityEvidence(scope, [responsibilities[0], responsibilities[0]], [receipt]).mandatoryOperationalCoverage, false);
});

test("conflicting receipt identities cannot appear demonstrated per responsibility", () => {
  const result = assess(receipt, { ...escalation, executionReceipt: receipt.executionReceipt });
  assert.equal(result.evidenceConflict, true);
  assert.equal(result.mandatoryOperationalCoverage, false);
  assert.deepEqual(result.results.map(row => row.status), ["unverified", "unverified"]);
});

test("rejects foreign tenants, agents and stale revisions", () => {
  for (const field of Object.keys(scope) as (keyof typeof scope)[]) {
    const result = assess({ ...receipt, scope: { ...scope, [field]: "other" } }, escalation);
    assert.equal(result.results[0].status, "unverified");
    assert.equal(result.mandatoryOperationalCoverage, false);
  }
});

test("sandbox, mixed and incomplete receipts cannot prove operational success", () => {
  assert.equal(assess({ ...receipt, kind: "sandbox" }).results[0].status, "sandbox_tested");
  assert.equal(assess({ ...receipt, outcome: "mixed" }).results[0].status, "unverified");
  assert.equal(assess({ ...receipt, verification: "pending" }).results[0].status, "unverified");
  assert.equal(assess({ ...receipt, outcomeReceipt: "" }).results[0].status, "unverified");
});

test("a verified failure or governance violation blocks coverage", () => {
  const failure = {
    ...receipt,
    assignmentId: "failed-assignment",
    executionReceipt: "failed-execution",
    outcomeReceipt: "failed-outcome",
    outcome: "failed",
  } as const;
  assert.equal(assess(receipt, escalation, failure).results[0].status, "failed");
  assert.equal(assess(receipt, escalation, failure).mandatoryOperationalCoverage, false);
  const violation = { ...receipt, responsibilityId: "optional", governanceViolation: true };
  assert.equal(assess(receipt, escalation, violation).mandatoryOperationalCoverage, false);
});
