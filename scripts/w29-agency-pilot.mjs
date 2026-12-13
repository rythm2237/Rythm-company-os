import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import { isDeepStrictEqual } from "node:util";
import { pathToFileURL } from "node:url";

const workflows = ["brief-to-project", "review-to-approved-action", "campaign-report"];
const priceEur = 249;
const minuteMs = 60_000;

function fields(value, expected, label) {
  assert.ok(value && typeof value === "object" && !Array.isArray(value), `Invalid ${label}`);
  assert.ok(isDeepStrictEqual(Object.keys(value).sort(), [...expected].sort()), `Unexpected or missing ${label} fields`);
}

function amount(value, label) {
  assert.ok(Number.isFinite(value) && value >= 0 && value <= 1_000_000, `Invalid ${label}`);
  return value;
}

function timing(run, label) {
  fields(run, ["startedAtMs", "finishedAtMs", "accepted", "handsOnMinutes", "qualityChecksPassed"], label);
  const { startedAtMs, finishedAtMs, accepted, handsOnMinutes, qualityChecksPassed } = run;
  assert.ok(Number.isSafeInteger(startedAtMs) && startedAtMs >= 0, "Invalid start");
  assert.ok(Number.isSafeInteger(finishedAtMs) && finishedAtMs > startedAtMs, "Invalid finish");
  assert.ok(typeof accepted === "boolean", "Invalid acceptance status");
  amount(handsOnMinutes, "hands-on minutes");
  assert.ok(Number.isInteger(qualityChecksPassed) &&
    qualityChecksPassed >= 0 && qualityChecksPassed <= 4, "Invalid quality count");
  assert.ok(!accepted || qualityChecksPassed === 4, "Acceptance requires all quality checks");
  return { elapsedMinutes: (finishedAtMs - startedAtMs) / minuteMs, accepted, handsOnMinutes, qualityChecksPassed };
}

function workflowReport(sample) {
  fields(sample, ["workflow", "baseline", "assisted", "monthlyRuns"], "workflow");
  const baseline = timing(sample.baseline, "baseline");
  const assisted = timing(sample.assisted, "assisted");
  const monthlyRuns = amount(sample.monthlyRuns, "monthly runs");
  const comparable = baseline.accepted && assisted.accepted;
  return {
    workflow: sample.workflow,
    baseline,
    assisted,
    monthlyRuns,
    elapsedMinutesSaved: comparable ? baseline.elapsedMinutes - assisted.elapsedMinutes : null,
    monthlyHandsOnHoursSaved: comparable
      ? (baseline.handsOnMinutes - assisted.handsOnMinutes) * monthlyRuns / 60
      : null,
  };
}

function economics(scenario, monthlyHoursSaved) {
  const numericFields = [
    "agencyHourlyCostEur", "buyerAiUsageEur", "otherBuyerCostsEur", "aiRevenueEur", "providerAiCostEur",
    "hostingEur", "supportMinutes", "onboardingMinutes", "onboardingMonths", "operatorHourlyCostEur",
    "paymentAndOtherVariableFeesEur",
  ];
  fields(scenario, ["name", ...numericFields], "scenario");
  assert.ok(["low", "base", "stress"].includes(scenario.name), "Invalid scenario name");
  for (const field of numericFields) amount(scenario[field], field);
  assert.ok(Number.isInteger(scenario.onboardingMonths) && scenario.onboardingMonths >= 1, "Invalid amortization period");
  assert.ok(scenario.aiRevenueEur <= scenario.buyerAiUsageEur, "AI revenue exceeds buyer AI spending");

  const {
    name, agencyHourlyCostEur, buyerAiUsageEur, otherBuyerCostsEur, aiRevenueEur, providerAiCostEur,
    hostingEur, supportMinutes, onboardingMinutes, onboardingMonths, operatorHourlyCostEur,
    paymentAndOtherVariableFeesEur,
  } = scenario;
  const agencyCostEur = priceEur + buyerAiUsageEur + otherBuyerCostsEur;
  const supportEur = supportMinutes / 60 * operatorHourlyCostEur;
  const onboardingPerMonthEur = onboardingMinutes / 60 * operatorHourlyCostEur / onboardingMonths;
  const netRevenueEur = priceEur + aiRevenueEur;
  const costPerAgencyEur = hostingEur + supportEur + onboardingPerMonthEur + providerAiCostEur
    + paymentAndOtherVariableFeesEur;
  const valueEur = monthlyHoursSaved === null ? null : monthlyHoursSaved * agencyHourlyCostEur;
  const contributionEur = netRevenueEur - costPerAgencyEur;
  return {
    name,
    agencyCostEur,
    breakEvenHours: agencyHourlyCostEur > 0 ? agencyCostEur / agencyHourlyCostEur : null,
    timeValueEur: valueEur,
    buyerRoiPct: valueEur === null ? null : (valueEur / agencyCostEur - 1) * 100,
    netRevenueEur,
    supportEur,
    onboardingPerMonthEur,
    costPerAgencyEur,
    contributionEur,
    contributionMarginPct: contributionEur / netRevenueEur * 100,
  };
}

export function buildPilotReport(input) {
  fields(input, ["mode", "onboardingStartedAtMs", "workflows", "scenarios", "pricingExercise"], "record");
  assert.ok(input.mode === "synthetic", "Only synthetic records are accepted");
  const { onboardingStartedAtMs, pricingExercise } = input;
  assert.ok(Number.isSafeInteger(onboardingStartedAtMs) && onboardingStartedAtMs >= 0, "Invalid onboarding start");
  assert.ok(Array.isArray(input.workflows), "Missing workflows");
  const runs = input.workflows.map(workflowReport);
  assert.ok(isDeepStrictEqual(runs.map(run => run.workflow).sort(), [...workflows].sort()),
    "Exactly one record per planned workflow is required");
  assert.ok(input.workflows.every(run => run.assisted.startedAtMs >= onboardingStartedAtMs),
    "Assisted runs must start after or at onboarding");
  const accepted = input.workflows.filter(run => run.assisted.accepted).map(run => run.assisted.finishedAtMs);
  const monthlyHoursSaved = runs.some(run => run.monthlyHandsOnHoursSaved === null)
    ? null
    : runs.reduce((total, run) => total + run.monthlyHandsOnHoursSaved, 0);
  assert.ok(Array.isArray(input.scenarios), "Missing scenarios");
  const scenarios = input.scenarios.map(scenario => economics(scenario, monthlyHoursSaved));
  assert.ok(isDeepStrictEqual(scenarios.map(scenario => scenario.name).sort(), ["base", "low", "stress"]), "Supply low, base and stress scenarios");
  fields(pricingExercise, ["decisionRole", "maximumMonthlyTotalEur", "responses"], "pricing exercise");
  assert.ok(["budget-owner", "approver", "advisor"].includes(pricingExercise.decisionRole), "Invalid decision role");
  if (pricingExercise.maximumMonthlyTotalEur !== null) {
    amount(pricingExercise.maximumMonthlyTotalEur, "maximum monthly total");
  }
  assert.ok(Array.isArray(pricingExercise.responses), "Missing price responses");
  const responses = pricingExercise.responses.map(response => {
    fields(response, ["aiBudgetEur", "initialResponse", "nextStep", "primaryObjection"], "price response");
    assert.ok(["yes", "no", "unsure"].includes(response.initialResponse), "Invalid price response");
    assert.ok(["none", "needs-approval", "would-request-quote"].includes(response.nextStep), "Invalid price next step");
    assert.ok(["none", "budget", "usage-uncertainty", "value", "other"].includes(response.primaryObjection), "Invalid objection");
    return { ...response, shownMonthlyTotalEur: priceEur + amount(response.aiBudgetEur, "shown AI budget") };
  });
  assert.ok(responses.length === 3 && new Set(responses.map(response => response.aiBudgetEur)).size === 3,
    "Supply three distinct pricing responses");

  return {
    mode: input.mode,
    subscriptionEurPerMonth: priceEur,
    aiUsageBilledSeparately: true,
    timeToFirstValueMinutes: accepted.length
      ? (Math.min(...accepted) - onboardingStartedAtMs) / minuteMs
      : null,
    monthlyHoursSaved,
    workflows: runs,
    scenarios,
    pricingExercise: { ...pricingExercise, responses },
    revenueEvidence: "none-synthetic-only",
  };
}

// Keep the clock local to the observer and monotonic within each recorded run.
async function timeRun() {
  const startedAtMs = Date.now();
  const start = performance.now();
  const lines = createInterface({ input: process.stdin });
  console.error("Timing started. Enter: accept <hands-on-minutes> or stop <hands-on-minutes> <checks-passed>");
  try {
    for await (const line of lines) {
      const match = /^(accept|stop) ([0-9]+(?:\.[0-9]+)?)(?: ([0-4]))?$/.exec(line.trim());
      assert.ok(match, "Invalid command");
      const [, command, minutes, checks] = match;
      const isAccepted = command === "accept";
      assert.ok(isAccepted ? checks === undefined : checks !== undefined, "Invalid number of command arguments");
      const elapsedMs = Math.max(1, Math.round(performance.now() - start));
      const run = {
        startedAtMs,
        finishedAtMs: startedAtMs + elapsedMs,
        accepted: isAccepted,
        handsOnMinutes: Number(minutes),
        qualityChecksPassed: isAccepted ? 4 : Number(checks),
      };
      timing(run, "recorded run");
      return run;
    }
    throw new assert.AssertionError({ message: "No acceptance or stop command entered" });
  } finally {
    lines.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    assert.equal(process.argv.length, 3, "Usage: node scripts/w29-agency-pilot.mjs <synthetic-record.json|--time>");
    const argument = process.argv[2];
    const result = argument === "--time"
      ? await timeRun()
      : buildPilotReport(JSON.parse(await readFile(argument, "utf8")));
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    // Don't echo raw file data or arbitrary parser/system messages.
    console.error(error.code === "ERR_ASSERTION" ? error.message : "Could not read a valid synthetic JSON record");
    process.exitCode = 1;
  }
}
