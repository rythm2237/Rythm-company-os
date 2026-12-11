# W24 staging capacity validation

Status: blocked before deployment and hosted load. The profile below is a proposed synthetic workload. It contains no capacity measurements.

## Deployment and preflight

- Use a separate Vercel project owned by the Rythm team, with Deployment Protection enabled for every generated URL. Record the deployment ID, immutable URL, commit, function region and plan before testing.
- Leverage the existing staging-only Supabase reference `viqjdgohtxqkrdgwtull`. Verify the effective app backend against that exact reference and verify the host and project independently of public health responses. Keep staging credentials in the protected server/runner environment.
- Record migration versions, connection and pool limits, queue configuration and rate-limit settings. Check the effective runtime settings before test traffic. Disable external actions and substitute the model provider with a deterministic fake at the provider boundary. Verify the fake received a synthetic request and no external provider request was made.
- Disable outbound messages, payment integrations and any automatic dispatch of unowned jobs. Preserve authentication, organization membership checks and Human CEO approvals. Use a uniquely named fixture namespace and disposable non-deliverable identities. Keep a manifest of IDs for scoped cleanup and verify the fixture count before and after each run.
- Refuse traffic to mutable aliases, production domains or redirects away from the verified deployment. Use an authenticated single-request smoke test before any ramp. Preserve local-only test evidence separately from results measured on Vercel.

## Proposed workload

The request mix models light, medium and heavy organizations with 30, 120 and 480 ordinary API requests and 1, 6 and 24 AI requests per active hour respectively. Spread arrivals within each cohort. AI requests are additional to the ordinary requests. Include a heavy organization even at the smallest level.

| Organizations | Light / medium / heavy | Ordinary requests/hour | AI requests/hour |
| ---: | --- | ---: | ---: |
| 10 | 7 / 2 / 1 | 930 | 43 |
| 100 | 70 / 25 / 5 | 7,500 | 340 |
| 1,000 | 700 / 250 / 50 | 75,000 | 3,400 |

Use Playwright for auth and workflow smoke tests. For capacity use an open-loop k6 arrival schedule with baseline, 1×, 2× and at most 4× phases, followed by recovery. Below one arrival per second, schedule per minute. Include organization-scoped reads and synthetic queued work, alongside AI calls to the fake. Record endpoint weights and hold times with the run. Gate later steps on a successful lower-load run and a preflight resource/traffic ceiling. If the run reaches that ceiling without saturating, report only the lower bound actually tested.

## Evidence and closeout

- Report scheduled, started, completed and dropped requests, per-route p50/p95/p99 and n, errors by category, throttling and queue age/depth. Keep server timings and client end-to-end timings separate. Record Vercel function concurrency/duration and invocation count, and Supabase client/pool occupancy, active sessions, waits and connection limits over the same UTC window.
- Add a heavy-organization burst at fixed background load. Compare admitted/offered and completed/admitted across organizations and p95 within comparable cohorts, with sample counts. Inject a retryable failure and a timeout only in the fake provider, then verify bounded retries, duplicate suppression, queue recovery and continued service for other organizations.
- Stop on any wrong backend, real-provider attempt, unexpected side effect, fixture authorization failure or agreed resource ceiling. Stop the runner, wait for disposable jobs to drain and remove only IDs in the fixture manifest. Verify the allocator/queue has no remaining run-scoped work.
- Separate sustainable throughput measured on the hosted setup, the untested interval above it, and deployment differences. Model cost separately with billed input/output tokens, observed calls per workflow, activity range and unit pricing. Include Vercel/Supabase separately if actual plan rates and metered consumption are available.
- Attach run configuration, sanitized metrics, cleanup proof and a verdict for each W24 acceptance criterion. W15 production SLO, W22 and W23 remain release dependencies. W18 NO-GO, W20 open launch conditions and W35 remain in force.
