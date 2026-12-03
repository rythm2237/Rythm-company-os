# IGW Meta Business foundation

## Baseline and release hold

- Implementation base: `b30b256b3f097eb63b4393b4ce6c168feee3ece2` on main.
- Live domain deployment verified in Vercel: `dpl_E4kZ4CG2nKpc8dkr4HPA5yxm6wcZ`, commit `8f239106c9b14e1eb2954ed5a3a7de544061667b`.
- W20 has an independent `w20-navigation-accessibility` branch. IGW does not modify app navigation or W19.
- The live provider catalog contained `meta_marketing`. IGW introduces a separate, disabled `meta_business` provider because its authorization and intended use are different.
- Git deployment is disabled for the IGW development branch. No schema change was applied to the live database. A protected preview requires a separately verified disposable backend.

## Implemented foundation

The server-side reader uses fixed Graph hosts, versioned GET endpoints, authorization headers, no redirects and no fetch caching. It extracts cursors without following paging URLs. It returns profile text and eligible post and comment text. It rejects comment reads until the parent post has been admitted by that reader. Instagram video and carousel posts are excluded. Facebook attachment types are allow-listed and ambiguous attachment pages are excluded. No image bytes, video bytes, external URLs, comments author identities, or AI requests are fetched by the reader.

The binding table uses the existing CRM customer key and integration registry. Composite foreign keys keep both parents in the same organization. A resource ID and kind can be assigned to only one customer in an organization. Direct authenticated and anonymous access is denied. The server entry point checks the current owner's entitlement and CRM access, looks up the binding by organization, customer and resource, then retrieves a connected credential through the existing Vault RPC. Expired or untyped credentials fail closed. The per-reader request cap is for transport protection. A persistent budget ledger is pending.

Meta identifiers returned by different login flows may use different namespaces. Cross-flow canonical identity matching must be proven before enabling simultaneous binding from both paths. The constraint covers identical stored identifiers. Any future binding writer must verify the requested asset against a server-discovered grant and implement the canonical identity policy before persisting it.

## Authorization contract to validate in a test app

| Flow | Intended use | Candidate access to verify |
| --- | --- | --- |
| Business Login for Instagram | Professional Instagram profile without a linked Facebook Page | `instagram_business_basic`, plus `instagram_business_manage_comments` only if needed for approved comment reads |
| Facebook Login for Business | Discover authorized Pages and their linked Professional Instagram accounts | Verify `pages_show_list`, `pages_read_engagement`, `pages_read_user_content` for Facebook comments when required, and `instagram_basic` / `instagram_manage_comments` for linked Instagram endpoints |
| Instagram Business Discovery | Eligible public Professional metadata | Verify separately. Do not treat publicly discoverable metadata as consent to collect comments or republish assets |
| Customer export or upload | Personal accounts, unavailable API content, or customer-supplied assets | Customer authorization and explicit asset reuse permission. Import and upload handling is pending |

Test-app administrator actions, once callback endpoints and an isolated origin exist:

1. In [Meta for Developers → My Apps](https://developers.facebook.com/apps/), select or create a development app controlled by Rythm. Configure the Instagram API with Instagram Login and the Facebook Login for Business use case where available. Keep the test app limited to development users.
2. In the relevant login settings, register the exact HTTPS callback URL for each flow. In Facebook Login for Business → Configurations, configure a test user-token flow with only the approved read requirements. Register the deauthorization and data-deletion endpoints once implemented. Do not use the live Rythm domain as a test callback.
3. Add the authorized testers under App Roles and use Professional Instagram accounts and test Facebook Pages that those testers administer. Verify the selected Graph version and endpoint permissions in the corresponding Meta documentation and actual API responses. Use private preview environment configuration for credentials.
4. For deployment to external businesses, check App Review, Advanced Access and Business Verification for each permission in the app dashboard before applying. Evidence for the live contract gate is an authorized callback, a redacted resource-discovery result, two independent customer bindings, and successful scoped reads and revocation. Tokens, personal data and app secrets must stay out of evidence.

Official references: [Instagram API changelog](https://developers.facebook.com/docs/instagram/platform/instagram-api/changelog/), [IG media reference](https://developers.facebook.com/docs/instagram-platform/reference/instagram-media/v21.0/), [User Accounts](https://developers.facebook.com/docs/graph-api/reference/user/accounts/), [Page](https://developers.facebook.com/docs/graph-api/reference/page/).

## Evidence and phase status

| Check | Result |
| --- | --- |
| TypeScript project typecheck | Passed locally |
| Existing connection platform phases 1 and 2 | Passed existing architecture and regression checks |
| W19 discovery validator | Passed locally |
| Meta transport | SIMULATED. Fixed host, GET-only, authorization header, redirect rejection option, cursor handling, request cap, and eligibility filtering passed against fixtures |
| IGW migration | PARTIAL. Executed the actual migration on disposable PostgreSQL via PGlite using minimal prerequisite tables. Tested duplicate binding, tenant and customer mismatches, direct user role denial, and deletion cascade. Full Supabase schema and API isolation remain unverified |
| Authorized live Meta contract | BLOCKED pending usable Meta test app, authorization routes and protected test environment |
| External AI testing cost | USD 0 |

IGW-01 and IGW-02 are in progress. Pending work includes OAuth state lifecycle and callbacks, provider resource discovery, explicit resource selection, refresh/revoke/delete, access for delegated agency users, protected preview and full application isolation tests. IGW-03 through IGW-10 (progressive analysis, commercial limits, provenance, onboarding, agents, generation, previews, and end-to-end acceptance) have not reached implementation acceptance.

## Migration and rollback

Apply `20261128193000_igw_meta_customer_bindings.sql` only to an isolated Supabase project after replaying the existing schema. Leave the integration provider and application flag disabled. Before removing a tested migration, stop consumers and confirm whether bindings need to be preserved. For a disposable database, drop `public.igw_meta_customer_bindings`, drop the `igw_integration_tenant_provider_key` constraint from `public.organization_integrations`, then delete the disabled `meta_business` catalog row if no integration references it. Apply the rollback as a transaction.
