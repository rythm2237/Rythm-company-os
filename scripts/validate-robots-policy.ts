import assert from "node:assert/strict";
import { test } from "node:test";

import robots from "../app/robots";
import sitemap from "../app/sitemap";
import { SITE_ORIGIN } from "../lib/seo/site";

const retrievalAgents = [
  "*", "Googlebot", "Bingbot", "OAI-SearchBot", "ChatGPT-User",
  "PerplexityBot", "Perplexity-User", "Claude-SearchBot", "Claude-User",
];
const trainingAgents = ["GPTBot", "ClaudeBot"];
const privatePaths = [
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
const policy = robots();
const groups = Array.isArray(policy.rules) ? policy.rules : [policy.rules];
const byAgent = new Map(groups.map((group) => [group.userAgent, group]));
const paths = (value: string | string[] | undefined): string[] =>
  typeof value === "string" ? [value] : value ?? [];

function group(agent: string) {
  const match = byAgent.get(agent);
  assert(match, `Missing explicit crawler group: ${agent}`);
  return match;
}

// Limited matcher for this policy's literal prefixes and terminal '$' only.
// The URL path plus query is considered; no wildcard matching is expected.
function matches(rule: string, target: string): boolean {
  assert(!rule.includes("*"), "Review matcher before adding wildcard rules");
  return rule.endsWith("$")
    ? target === rule.slice(0, -1)
    : target.startsWith(rule);
}

function allowed(agent: string, target: string): boolean {
  const rule = group(agent);
  const allow = paths(rule.allow).filter((x) => matches(x, target));
  const disallow = paths(rule.disallow).filter((x) => matches(x, target));
  const longest = (items: string[]) => Math.max(-1, ...items.map((x) => x.replace(/\$$/, "").length));
  return longest(allow) >= longest(disallow);
}

test("all eleven explicit crawler groups are unique and classified", () => {
  assert.equal(groups.length, 11);
  assert.equal(byAgent.size, 11);
  assert.deepEqual([...byAgent.keys()].sort(), [...retrievalAgents, ...trainingAgents].sort());
  assert.equal(policy.sitemap, `${SITE_ORIGIN}/sitemap.xml`);
  assert.equal(policy.host, SITE_ORIGIN);
});

test("retrieval agents allow every one of the 55 public sitemap URLs", () => {
  const urls = sitemap().map((entry) => new URL(entry.url));
  assert.equal(urls.length, 55);
  assert.equal(new Set(urls.map((url) => url.href)).size, 55);
  for (const agent of retrievalAgents) {
    assert.deepEqual(paths(group(agent).allow), ["/"]);
    for (const url of urls) {
      assert.equal(url.origin, SITE_ORIGIN);
      assert(allowed(agent, url.pathname + url.search), `${agent} unexpectedly blocked ${url.pathname}`);
    }
  }
});

test("training-specific agents deny root, all public routes and private samples", () => {
  for (const agent of trainingAgents) {
    assert.deepEqual(paths(group(agent).allow), []);
    assert.deepEqual(paths(group(agent).disallow), ["/"]);
    for (const target of ["/", ...sitemap().map((x) => new URL(x.url).pathname), ...privatePaths]) {
      assert(!allowed(agent, target), `${agent} unexpectedly allowed ${target}`);
    }
  }
});

test("retrieval path rules preserve 37 original exclusions and add the 66 root/query rules", () => {
  const expanded = privatePaths.flatMap((path) =>
    path.endsWith("/") ? [path, `${path.slice(0, -1)}$`, `${path.slice(0, -1)}?`] : [path]);
  assert.equal(expanded.length, 103);
  for (const agent of retrievalAgents) {
    const actual = paths(group(agent).disallow);
    assert.equal(new Set(actual).size, 103);
    assert.deepEqual([...actual].sort(), [...expanded].sort());
  }
});

test("directory roots, queries, children and query-bearing children are denied", () => {
  for (const agent of retrievalAgents) {
    for (const path of privatePaths) {
      const root = path.endsWith("/") ? path.slice(0, -1) : path;
      for (const target of [root, root + "?sample=1", root + "/", root + "/child", root + "/child?q=1"]) {
        assert(!allowed(agent, target), `${agent} unexpectedly allowed ${target}`);
      }
    }
  }
});

test("directory rules do not accidentally block similar public prefixes", () => {
  for (const agent of retrievalAgents) {
    for (const path of privatePaths.filter((x) => x.endsWith("/"))) {
      const sibling = path.slice(0, -1) + "-public-example";
      // The named sibling may intentionally coincide with another private prefix.
      if (privatePaths.some((other) => sibling.startsWith(other))) continue;
      assert(allowed(agent, sibling), `${agent} unexpectedly blocked ${sibling}`);
    }
  }
});

test("Google-Extended combined training/grounding token is not changed implicitly", () => {
  assert(!byAgent.has("Google-Extended"));
});
