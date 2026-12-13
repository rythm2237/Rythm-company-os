# W29 agency pricing and ROI
**2026-12-13 · COMM-02 · Market validation open.**

## Baseline and scope

- GitHub `main` resolved to `80e4491cb1198108ddca3a00a9dee4bc6d1f7a4c`. The Vercel alias `rythm-os.com` resolved to READY Production deployment `dpl_dPLJ2PvgwbQJ49PTY2bHqUxhvAZH`, source `9e2a9d315c897211dfcf03ad8dfb9498fa3eec2e` on `release/ra04-crm-production`. Public health reported `ok` and external actions disabled. Vercel's deployment flag inventory returned HTTP 403. The source deployment hold is set in [vercel.json](../../vercel.json).
- Supabase Production and Staging were ACTIVE_HEALTHY. AI Roadmap was INACTIVE. Production migration ledger had 231 entries, latest `20261211071708 / w21_validate_tenant_fks`. Staging had 36 entries, latest `20261212080229 / meeting_discovery_pilot`, after voice and voice summary. The RA04 delegated CRM repository migration remains `20261206090000`, with recorded hosted versions `20261206075230` (Production) and `20261207053247` (Staging). No replay or ledger repair.
- [Public pricing](https://rythm-os.com/pricing) and a read-only query on the public `commercial_offers` catalog agreed: Ready AI Company costs **€249 per month plus AI usage**. The offer is assisted, with `contact_sales=true` and `self_serve=false`. The price is the displayed starting point. Verify the actual monthly usage budget, tax basis and any implementation fees before each discussion.
- [Pricing page](../../app/(public)/pricing/page.tsx) reads the [commercial catalog](../../lib/commercial/catalog.ts). The [public events endpoint](../../app/api/analytics/public-events/route.ts) handles consent-gated acquisition analytics. The [Finance page](../../app/(app)/finance/page.tsx) reads admitted tenant finance data, and [AI routing telemetry](../../lib/ai/routing-telemetry.ts) stores estimated USD cost. W29 adds offline observer tooling. It sends nothing to those surfaces, reads no operational records and does not infer EUR invoices from USD estimates.
- W18 PRIVATE PAID BETA NO-GO, [W35](../compliance/B2B_LAUNCH_GATE.md#w35--mandatory-independent-privacylegal-approval) and the [W20](../W20_ACCEPTANCE_EVIDENCE.md) WCAG 2.2 AA and comparative human task timing conditions remain open. No real-customer activation, data handling, outreach, payments, deployment, provider calls, or change to staging availability was performed for W29.

## Pilot design

Initial ICP hypothesis: 3–15-person marketing agencies with repeatable campaign delivery, at least one buyer who controls the tools budget and a named reviewer who currently spends time coordinating delivery or correcting reports. Screen for work volume and current handoffs before showing pricing. Include agencies at both ends of the size band and retain negative responses. Proposed assisted trial after authorization: one 30-minute kickoff on a single agency workflow, seven calendar days to reach the first accepted result and one follow-up to check whether the team can repeat it independently.

Measure manual or existing-tool baseline and Rythm-assisted delivery on equivalent, fictional briefs and input complexity. Counterbalance order where practical using two matched scenarios to limit learning effects. Record first draft, accepted elapsed time, total staff hands-on minutes across all participants, blocked or failed attempt, revisions and a fixed four-check rubric. Include human approvals, fact checking and rework in hands-on time. Keep waiting time in elapsed duration, and exclude it from labor value. Count unique staff time and distinct work only when projecting monthly savings. Estimate volume from the participant's normal cadence and report variation by workflow and agency.

| Workflow | Start → finish | Four checks required for acceptance |
| --- | --- | --- |
| Brief to accountable project | Same fictional brief in hand → reviewer accepts a project and plan | Brief requirements reflected, owner assigned, tasks have dates, dependencies are visible |
| Review to approved action | Same review packet available → authorized reviewer records a decision and linked action | Decisions traceable, each action has an owner, dates captured, Human CEO approval present where required |
| Campaign performance report | Same synthetic metrics available → reviewer accepts a share-ready internal report | Metrics reconcile, denominators and period stated, limitations documented, next action justified |

Technical precedent: [W10 release review](../security/W10-2026-11-19-release-review.md), [native browser run 44480348458](https://github.com/rythm2237/Rythm-company-os/actions/runs/44480348458) and [fixture evidence](../security/evidence/w10-2026-11-19-full-journey.json) document a synthetic CRM/project setup, a governed review and persisted quantitative deliverables. These establish feasibility in the tested environment. Evidence of equivalent manual baselines, agency adoption and commercial outcomes is still missing.

**Activation metric.** Time-to-first-value is elapsed time from the first agreed assisted kickoff to the earliest of the three outcomes accepted on all four checks. Proposed initial target: at least 3 of 5 observed agencies reach an accepted first outcome within seven calendar days. Include all enrolled agencies in the denominator, even when no outcome is accepted. Report per-workflow paired differences, quality and sample counts separately. Five agencies are directional discovery, not a population estimate.

### Observer tools and results

Use the timer on a local terminal for the synthetic rehearsal and enter the measured hands-on minutes at the stop point. Capture the kickoff timestamp once in epoch milliseconds on the same host. Start the timer immediately before giving the matched input. Type `accept 12.5` when the output has passed all four checks, or `stop 12.5 2` for an unfinished or rejected run. Paste the emitted object into the appropriate baseline or assisted field of a local copy of the fixture. The time to first value uses the earliest assisted acceptance across the three workflows. An unfinished comparison leaves aggregate savings and buyer ROI unknown.

```sh
node scripts/w29-agency-pilot.mjs --time
node scripts/w29-agency-pilot.mjs scripts/fixtures/w29-agency-pilot.synthetic.json
node --test scripts/validate-w29-agency-pilot.mjs
```

All figures here are synthetic assumptions except the public subscription price. The fixture generated 25 minutes to first value, 11 labor hours saved per modeled month and workflow elapsed reductions of 40, 40 and 55 minutes. These numbers verify the calculation. Unit tests also cover incomplete quality, missing acceptances, negative savings, duplicate workflow labels and submitted live mode. The terminal tool carries no participant identifiers or free text and has no hosted runtime integration.

| Illustrative scenario | Agency cost/month | Buyer break-even hours/month | Buyer ROI at 11 hours | Rythm variable cost/month | Rythm contribution margin |
| --- | ---: | ---: | ---: | ---: | ---: |
| Low service burden | €264 | 10.56 | 4.2% | €43.33 | 82.6% |
| Base | €304 | 7.60 | 44.7% | €164.67 | 43.0% |
| Stress | €374 | 12.47 | −11.8% | €450.00 | −36.8% |

Buyer time value equals net staff hours saved times loaded labor rate. A time saving becomes cash ROI only if the capacity can be redeployed, billed or removed. AI usage, workflow adoption, onboarding allocation, hosting and loaded labor rates are assumptions. Provider pass-through is recognized once as revenue and once as matching variable cost only when Rythm bills it and incurs the provider cost. Direct provider spend enters the buyer's total alone. Variable Rythm cost includes hosting, support, amortized onboarding, provider AI and incremental payment/operating fees. EUR values use one net-of-tax basis. Finance must confirm allocation, FX, actual unit costs, and where tax is a buyer cost. Fixed overhead, acquisition, churn and refunds are outside contribution margin. The stress case loses €121 per agency-month. Validate support minutes and onboarding recovery before relying on the base case.

### Interview and pricing script

After the owner and applicable consent/data-handling checks authorize the research, ask the agency budget holder for the last comparable task's workflow, normal monthly volume, time by role, rework and delivery errors. Use ranges and generic examples. Ask what output would be acceptable and who approves it. For observed trials, use fictional campaign data and score both methods against the same rubric.

Read the offer after the workflow and baseline questions: “Ready AI Company starts at €249 per month plus metered AI usage. For this workload, would you consider the listed price at indicative AI budgets of €15, €40 and €80 per month?” Ask for the maximum acceptable total, which budget or tool would fund it, who must approve, the biggest objection and whether the buyer would request a nonbinding quote. Rotate the order of the budget scenarios, label its uncertainty, and repeat the quoted total and scope back to the buyer. Treat a quote request as stronger evidence than verbal interest. Record any cancellation, interruption or refusal. No order, invoice, charge or real product activation is part of the exercise.

Use the approved research location after sign-off. Capture anonymous agency code, size band, workflow, baseline method and time, observed time, hands-on minutes and quality, support minutes, monthly volume, price response by total, authority, objection and quote intent. Keep consent records separately with restricted access and approved retention. Keep real research evidence out of the repo and the synthetic tool.

### Decision and sign-off

Reject the inference that the current €249 offer is already revenue-validated. The price remains a hypothesis. Proposed directional decision threshold: at least three agencies with quality-matched workflow observations and at least three of five budget holders accepting the tested total in principle, with at least two willing to request a nonbinding quote. Require Finance approval of measured contribution and a credible support/usage ceiling. If observed quality or buyer break-even fails, quote intent misses the threshold or measured contribution stays negative within a commercially credible operating range, reject the current offer for this ICP pending redesign. Log uncertainty and keep small-sample results as directional.

- [ ] Owner and applicable reviewer authorize the research mode and approve recruitment, consent, data handling and approved storage. W18/W35 remain gates for live customer processing and paid activation.
- [ ] Product reviewer approves matched tasks, quality checks, activation denominator and missing-outcome treatment, and verifies three paired workflows against observation records.
- [ ] Finance signs off the price evidence, billable AI basis, support/hosting/onboarding cost allocation, tax basis and margin sensitivity.
- [ ] Commercial owner reviews coded budget-holder feedback and records support or rejection of the market hypothesis and reasons. Keep W29 open until the evidence is reviewed.

| W29 criterion | Status |
| --- | --- |
| Three evidence-backed pilot workflows with clear baselines | FAIL for acceptance. Three workflows specified, prior technical proof available, no agency observations or measured agency baselines. |
| Pricing and unit-economics assumptions labeled and reviewed | FAIL for acceptance. Public offer and calculations independently checked against source and automated tests. Finance review and actual cost inputs outstanding. |
| Revenue hypothesis supported or explicitly rejected | FAIL for acceptance. Inference of validated demand rejected. No observed price response or quote intent to decide the hypothesis itself. |

## Executed verification

| Command | Result |
| --- | --- |
| `node --test scripts/validate-w29-agency-pilot.mjs` | PASS, 5 tests including timed accept/stop, quality gate, pricing-card feedback and cost sensitivity. |
| `node scripts/w29-agency-pilot.mjs scripts/fixtures/w29-agency-pilot.synthetic.json` | PASS, structured synthetic report generated and reviewed. |
| `npm run typecheck` | PASS. |
| `npm run lint` and `node_modules/.bin/eslint scripts/w29-agency-pilot.mjs scripts/validate-w29-agency-pilot.mjs` | PASS. Full lint reported 62 existing warnings and zero errors. |
| `env -u VERCEL_ENV -u W06_PROBE_ONCE npm run build` | PASS, including commercial funnel/payment and project regressions in the build lifecycle. Production-only W06 handshake skipped. |
| `npm run test:enterprise-crm && npm run test:crm-sales && npm run test:crm-connected` | PASS, including scoped access and delegated/connected CRM regressions. |
| `node --import tsx scripts/validate-w10-meeting-handoff.ts && node scripts/validate-w10-meeting-approval-boundary.mjs && node --import tsx scripts/validate-w10-task-completion.ts && node --import tsx scripts/validate-w10-project-results.tsx` | PASS, including synthetic PostgreSQL and handler checks for Human CEO approval, isolation, atomic completion and renderable output. |
| `CRM_BROWSER_CHANNEL=chromium node scripts/validate-w10-agency-entry.mjs` | PASS, desktop and Pixel 7 emulation with an isolated local app, the CI fixture environment and Chromium 158. Signup template selection survived reload. No registration submitted. |
| `git diff --check` | PASS. |

Rollback for this source-only branch: revert the W29 commit on the branch or discard the unmerged branch and temporary synthetic outputs. No database or application rollback is needed.
