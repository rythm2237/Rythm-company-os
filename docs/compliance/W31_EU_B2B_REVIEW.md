# W31 | EU B2B contract review

**Status** Engineering work package closed on 13 December 2026. Contract and release approvals are pending. W18 remains NO-GO. W35 independent privacy approval, the external B2B fiscal checks and the W20 launch conditions remain open. The product owner coordinates both reviews. Counsel and tax-adviser decisions are pending; no requests were sent.

## Draft business order schedule

Populate one schedule per customer and keep the signed copy in the approved contract repository. Use only a stable evidence reference in the platform.

| Section | Items to complete before signing |
| --- | --- |
| Parties and authority | Legal names, registered addresses, authorized signatories, billing contacts, jurisdiction and applicable business/tax identifiers. Verify the seller’s actual registration and tax status separately. |
| Service and charges | Offer, agreed deployment and region if applicable, service dates and renewal instructions, service limits, separate AI usage and any implementation charges, net prices, currency, applicable VAT treatment, gross total and payment due date. |
| Payment and invoicing | Identify the external invoice issuer and delivery method, required tax evidence, payment reconciliation and activation milestones. Record signed order, finance review and invoice references separately. |
| Cancellation and refund | Specify the contact, notice deadline, effective paid period end, confirmation method, access and data-return arrangements, unpaid invoice handling, refund entitlement and external credit-note references where applicable. |
| Support and SLA | Set support channels and escalation. If the order commits to an SLA, specify measurement window, exclusions, customer remedies and liability terms. Confirm each security commitment against evidence for the deployment. |
| Order attachments | Version the Terms, DPA, processing instructions, controller/processor roles, TOMs and authorized subprocessor list. Specify precedence and the applicable transfer annexes, customer contacts, notice channel, objection period and escalation. |

## Policy-to-implementation traceability

| Statement | Implementation and evidence boundary |
| --- | --- |
| Business orders and VAT | [Terms](../../app/(public)/terms/page.tsx), [owner billing](../../app/(app)/billing/page.tsx), [operator workflow](../../app/(app)/admin/customers/%5Bid%5D/assisted-billing.tsx), [W16 migration](../../supabase/migrations/20261123120000_w16_assisted_b2b.sql). Operator records signed order, external finance evidence, invoice reference, manually reviewed VAT amount and due date. Settlement checks gross amount and currency. Tax determination, statutory invoice issuance, NAV reporting, movement of funds and credit-note issuance are external. |
| Business cancellation and refund | The W16 operator marks an eligible manual subscription for period-end cancellation, voids pending internal orders and leaves current paid access until the recorded end. An externally completed full refund can be recorded against the original payment and can end current-period access. The billing UI displays payment and period state. Customer requests go through the assisted contact, and external invoices or refunds require reconciliation. |
| Consumer distinction | [Consumer Rights](../../app/(public)/consumer-rights/page.tsx) retains the statutory withdrawal path. [Activation policy](../../lib/commercial/activation-policy.ts) keeps checkout and the portal disabled. Business period-end cancellation goes through assisted billing. |
| Return, export and deletion | [Data Requests](../../app/(public)/data-requests/page.tsx) offers the privacy mailbox. [Intake API](../../app/api/privacy/requests/route.ts) records case status and restricts organization requests to active owners. [Export API](../../app/api/privacy/export/route.ts) covers eligible structured data. W17 has reviewed steps for personal memories and private files, dependency checks and an account-erasure preview. Shared data, actual statutory retention, provider copies and backup reconciliation need record-level evidence. A confirmation of receipt or preview cannot attest deletion. |
| Security and service levels | [DPA and TOMs](../../app/(public)/dpa/page.tsx), [W17 evidence](W17_RELEASE_GATE_EXECUTION.md) and [Trust Center](../../app/(public)/trust/page.tsx) are inputs. Validate the applicable authorization and RLS coverage, confidentiality, data recovery, incident response, logs and support before making customer-specific commitments. |
| Transfer and provider scope | [Subprocessor Register](../../app/(public)/subprocessors/page.tsx), [W17 evidence](W17_FINAL_REVIEW_PACKET.md), [provider routing](../../lib/ai/provider-routing-policy.ts) and [eligibility](../../lib/ai/provider-eligibility.ts) distinguish code and configuration. Verify actual recipients by feature, including fallback and optional voice. |

## Provider review register

For every enabled service confirm the contracting entity, role per data flow, account and service scope, processing and remote-access locations, onward recipients, executed DPA, applicable transfer mechanism, assessment and safeguards, retention/deletion, and customer authorization and notice. Record the evidence in the restricted review record.

| Provider or destination | Evidence available and decision needed |
| --- | --- |
| Supabase | Connected production and Staging database projects in `eu-west-1`. Verify storage and Auth scope, support access, backup/PITR, retention and deletion. |
| Vercel | Production deployment reports `iad1`. Confirm actual runtime and delivery, log access, drains and downstream locations. |
| OpenAI | Source supports invoked inference and Staging voice features. Verify actual production project, endpoints, settings, retention, support access, transfers and any approved restrictions. |
| Cloudflare and receiving mailbox | Existing public register and W17 evidence cover DNS and email routing. Verify enabled routing, destination mailboxes, controller/processor roles and actual retention. |
| Resend, Google Analytics, Google mail/Drive | W17 identifies outbound email, consent-dependent analytics and Google mailbox/backup concerns. Reconcile actual configurations and role per flow. Resolve consumer Gmail/Drive contract suitability before approving any customer processing through that path. |
| Anthropic, Google model services, optional integrations | Current source contains additional providers or integrations. Confirm active environment and tenant eligibility, inputs, fallback, endpoint, contract and transfer path. A source adapter alone does not establish active use. |
| External invoice/credit-note issuer, bank and payment services | Accountant identifies actual vendors, evidence flows, data role, locations and contract/notice requirements. Stripe code paths do not establish active checkout. |

## Sign-off checklist

Human decisions from this and earlier work packages are tracked in the [consolidated release approvals register](FINAL_HUMAN_APPROVALS_FA.md).

| Decision owner | Required review and evidence | Status |
| --- | --- | --- |
| Qualified EU privacy counsel, W35 | Approve roles, written instructions and Art. 28 terms, TOMs, breach and audit assistance, signed vendor terms, change notices and objections, GDPR Chapter V route and transfer assessment as applicable. Resolve open destinations and provider/backup deletion. Approve retention and erasure exceptions, clocks, restore reconciliation and rights-response deadlines. | BLOCKED, signed review absent |
| Qualified contract counsel | Approve order schedule, authority, precedence, cancellation and access end, data return, external refunds, service levels, disclaimers, liability and applicable consumer boundaries. | BLOCKED, signed review absent |
| Hungarian/EU tax adviser | Verify EVNY/ÖVTJ, tax status, domestic/EU/non-EU matrix, SaaS versus one-off services, VAT number verification and reverse charge where applicable. Validate invoice, correction/credit note, retention, issuance timing and successful NAV test/reporting evidence as applicable. | BLOCKED, signed review absent |
| Release owner | Confirm each decision has reviewer, qualification, date, exact scope and document versions, evidence link, disposition and a tracked owner for conditions. Carry forward W18, W35 and W20 gates. | OPEN |

Primary sources: [GDPR](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng/), [European Commission SCC guidance](https://commission.europa.eu/law/law-topic/data-protection/international-dimension-data-protection/new-standard-contractual-clauses-questions-and-answers-overview_en), [EU invoicing guidance](https://taxation-customs.ec.europa.eu/taxation/vat/vat-businesses/invoicing_en), [Hungarian NAV](https://nav.gov.hu/Elethelyzetek-adozasa/vallalkozas/Regisztracio-az-Online-Szamla-rendszerben). See the [commercial launch gate](B2B_LAUNCH_GATE.md) and [W17 legal register](W17_LEGAL_REVIEW.md).

## Verification and release status, 13 December 2026

- `git ls-remote https://github.com/rythm2237/Rythm-company-os.git refs/heads/main` returned `80e4491cb1198108ddca3a00a9dee4bc6d1f7a4c`. Production alias `rythm-os.com` points to Vercel `dpl_dPLJ2PvgwbQJ49PTY2bHqUxhvAZH`, READY, source `9e2a9d315c897211dfcf03ad8dfb9498fa3eec2e`. Production and Staging databases were healthy in `eu-west-1`. Production migration history ends at `20261211071708` (W21); Staging ends at `20261212080229` (meeting discovery).
- Read-only catalog checks with `to_regclass` and `to_regprocedure` found `assisted_billing_orders` and `platform_assisted_billing_v1(uuid,text,uuid,jsonb)` in Production. Both were absent from Staging. Both environments had the W17 intake table and the reviewed export, erasure preview and personal memory erasure functions. No production customer rows were read.
- The Vercel project and deployment Flags API returned `403`. The dashboard’s **Active Flags** view displayed the setup state. App checkout is independently set to `false` in source. The Vercel deployment hold includes `main: false` and this review branch. Provider-account settings and live app environment flags were outside the verified evidence.
- `node --import tsx scripts/validate-w31-contract-pages.tsx` checks six rendered public pages and their contract paths. `npm run test:commercial-payment` passed W16 in disposable PostgreSQL and the owner billing UI with synthetic auth. It exercises external-reference requirements, approval and settlement gates, cancellation, refunds and offboarding. `npm run test:w17` passed local privacy intake, export, erasure, restore and consent checks. `npm run test:w25` passed nine mocked routing checks. None of these requires a billable provider call.
- Hosted Staging privacy check used a single SQL transaction with two synthetic identities on the allowlisted Staging project. Under `SET LOCAL ROLE authenticated` it inserted an account deletion request, checked status `received`, a populated deadline and blank completion time, then changed the test subject and verified the other subject could not see the case. The requester role had no table-level update privilege. `ROLLBACK` and an absence check confirmed cleanup. This is hosted intake evidence. Shared Staging lacks the W16 schema. The separate disposable Staging runner below supplies the W16 contractual flow evidence. External statutory invoice, credit note and NAV evidence remain due from the fiscal reviewer.

### Technical closure

The [W31 step on the disposable Staging Supabase runner](https://github.com/rythm2237/Rythm-company-os/actions/runs/49137150994/job/151153441641) passed on candidate `ac6d484b2d76795dcb9ef089a5350cf42f45cbe3`. The runner installed repository migrations, including W16, and ran `psql -v ON_ERROR_STOP=1 -f scripts/fixtures/w31-assisted-billing-staging.sql` against its loopback PostgreSQL instance. The fixture verified operator authorization, reviewed external invoice reference, rejection of insufficient payment, settlement, period-end cancellation, continued paid access through the recorded date, and full refund with access expiry. Test rows were rolled back. Hosted Staging intake and access isolation were independently verified on the existing project. Its optional W16 schema is still absent.

All three W31 engineering acceptance criteria are recorded as PASS. The second criterion passes because missing professional sign-offs are explicitly tracked. The [final approvals register](FINAL_HUMAN_APPROVALS_FA.md) carries those decisions forward. The W31 PR remains draft and release gates still apply.

### Rollback

Close the draft PR to withdraw the proposals. If approved changes are merged later and need reversal, revert the W31 commit on a branch and use the normal review and deployment process. The candidate contains no data or schema migration. Any actual privacy requests and fiscal records already processed through authorized workflows keep their independent retention and audit handling.
