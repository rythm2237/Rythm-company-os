import type { MetadataRoute } from "next";
import { SITE_ORIGIN } from "@/lib/seo/site";

const NON_PUBLIC_PATHS = [
  "/api/",
  "/auth/callback/",
  "/organization-context/",
  "/actions/",
  "/activation/",
  "/admin/",
  "/agents/",
  "/approvals/",
  "/attention/",
  "/billing/",
  "/calendar/",
  "/command-center/",
  "/communication/",
  "/company/",
  "/company-library/",
  "/crm/",
  "/decisions/",
  "/evaluations/",
  "/executive-review/",
  "/finance/",
  "/ideas/",
  "/integrations/",
  "/meetings/",
  "/notifications/",
  "/onboarding/",
  "/operations/",
  "/orchestrator/",
  "/projects/",
  "/readiness/",
  "/runtime/",
  "/setup/",
  "/studio/",
  "/workflow/",
  "/login",
  "/signup",
  "/forgot-password",
  "/reset-password",
];
// Match both bare directory roots and descendants without blocking unrelated
// paths that merely share a prefix. A literal '?' also covers query variants.
// Preserve the existing unslashed exclusions as-is.
const PRIVATE_CRAWL_EXCLUSIONS = NON_PUBLIC_PATHS.flatMap((path) =>
  path.endsWith("/") ? [path, `${path.slice(0, -1)}$`, `${path.slice(0, -1)}?`] : [path],
);

// Search and user-directed retrieval are distinct from training collection.
const SEARCH_AND_ANSWER_CRAWLERS = [
  "Googlebot",
  "Bingbot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "PerplexityBot",
  "Perplexity-User",
  "Claude-SearchBot",
  "Claude-User",
] as const;

// These provider-specific agents have independently documented training purposes.
// Google-Extended is a separate product token with both training and grounding
// implications; it is deliberately not changed by this narrowly scoped policy.
const TRAINING_CRAWLERS = ["GPTBot", "ClaudeBot"] as const;

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: PRIVATE_CRAWL_EXCLUSIONS,
      },
      ...SEARCH_AND_ANSWER_CRAWLERS.map((userAgent) => ({
        userAgent,
        allow: "/",
        disallow: PRIVATE_CRAWL_EXCLUSIONS,
      })),
      ...TRAINING_CRAWLERS.map((userAgent) => ({
        userAgent,
        disallow: "/",
      })),
    ],
    sitemap: `${SITE_ORIGIN}/sitemap.xml`,
    host: SITE_ORIGIN,
  };
}
