import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildPilotReport } from "./w29-agency-pilot.mjs";

const fixtureUrl = new URL("./fixtures/w29-agency-pilot.synthetic.json", import.meta.url);
const fixture = JSON.parse(readFileSync(fixtureUrl, "utf8"));

test("CLI derives the earliest quality-approved value and paired workflow timings", () => {
  const raw = execFileSync(process.execPath, ["scripts/w29-agency-pilot.mjs", "scripts/fixtures/w29-agency-pilot.synthetic.json"]);
  const report = JSON.parse(raw);
  assert.equal(report.timeToFirstValueMinutes, 25);
  assert.deepEqual(report.workflows.map(run => run.elapsedMinutesSaved), [40, 40, 55]);
  assert.equal(report.monthlyHoursSaved, 11);
  assert.equal(report.revenueEvidence, "none-synthetic-only");
  assert.deepEqual(report.pricingExercise.responses.map(response => response.shownMonthlyTotalEur), [289, 264, 329]);
  assert.equal(report.pricingExercise.responses[0].nextStep, "needs-approval");
});

test("cost sensitivity counts pass-through AI once and exposes loss", () => {
  const [low, base, stress] = buildPilotReport(fixture).scenarios;
  assert.equal(low.netRevenueEur, 249);
  assert.equal(base.agencyCostEur, 304);
  assert.equal(base.netRevenueEur, 289);
  assert.equal(base.breakEvenHours, 7.6);
  assert.ok(Math.abs(base.costPerAgencyEur - 164.6666666667) < 1e-8);
  assert.equal(stress.costPerAgencyEur, 450);
  assert.equal(stress.contributionEur, -121);
  assert.ok(stress.buyerRoiPct < 0);
});

test("unfinished or unequal-quality workflows cannot inflate measured value", () => {
  const input = structuredClone(fixture);
  for (const run of input.workflows) {
    run.assisted.accepted = false;
    run.assisted.qualityChecksPassed = 3;
  }
  const report = buildPilotReport(input);
  assert.equal(report.timeToFirstValueMinutes, null);
  assert.equal(report.monthlyHoursSaved, null);
  assert.equal(report.scenarios[0].buyerRoiPct, null);
  assert.equal(report.workflows[0].assisted.elapsedMinutes, 20);
  input.workflows[0].assisted.accepted = true;
  assert.throws(() => buildPilotReport(input), /requires all quality checks/);
});

test("keeps negative savings and rejects invalid, duplicate, or live records", () => {
  const input = structuredClone(fixture);
  input.workflows[0].assisted.finishedAtMs = 5_700_000;
  input.workflows[0].assisted.handsOnMinutes = 95;
  const report = buildPilotReport(input);
  assert.equal(report.timeToFirstValueMinutes, 60);
  assert.equal(report.workflows[0].elapsedMinutesSaved, -30);
  assert.equal(report.workflows[0].monthlyHandsOnHoursSaved, -20 / 3);
  input.workflows[0].assisted.startedAtMs = -1;
  assert.throws(() => buildPilotReport(input), /Invalid start/);
  const duplicate = structuredClone(fixture);
  duplicate.workflows[1] = duplicate.workflows[0];
  assert.throws(() => buildPilotReport(duplicate), /Exactly one record/);
  const invalidCost = structuredClone(fixture);
  invalidCost.scenarios[0].supportMinutes = -1;
  assert.throws(() => buildPilotReport(invalidCost), /Invalid supportMinutes/);
  const duplicatedBudget = structuredClone(fixture);
  duplicatedBudget.pricingExercise.responses[0].aiBudgetEur = 15;
  assert.throws(() => buildPilotReport(duplicatedBudget), /three distinct pricing responses/);
  assert.throws(() => buildPilotReport({ ...fixture, mode: "live" }), /Only synthetic/);
  assert.throws(() => buildPilotReport({ ...fixture, freeText: "" }), /Unexpected or missing record fields/);
});

test("observer timer records accepted and stopped runs on its local clock", () => {
  const capture = input => JSON.parse(execFileSync(process.execPath, ["scripts/w29-agency-pilot.mjs", "--time"], {
    input, stdio: ["pipe", "pipe", "pipe"],
  }));
  const accepted = capture("accept 0\n");
  assert.ok(accepted.finishedAtMs > accepted.startedAtMs);
  assert.equal(accepted.qualityChecksPassed, 4);
  const stopped = capture("stop 0 2\n");
  assert.equal(stopped.accepted, false);
  assert.ok(stopped.finishedAtMs > stopped.startedAtMs);
  assert.equal(stopped.qualityChecksPassed, 2);
});
