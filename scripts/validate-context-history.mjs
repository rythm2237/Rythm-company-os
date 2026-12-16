import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { planContext } from "../lib/ai/context-planner.ts";
import { formatRecentWorkspaceHistory, WORKSPACE_HISTORY_FETCH_LIMIT, WORKSPACE_HISTORY_MAX_CHARACTERS } from "../lib/ai-workspace/recent-history.ts";

const intelligence = { complexity: "low" };
const layer = (kind, content, priority = 1) => ({ kind, content, priority });
const plan = (layers, maxCharacters = 4000) => planContext({ intelligence, layers, maxCharacters });

test("required context survives larger higher-priority optional data", () => {
  const required = [layer("global_policy", "must retain"), layer("agent_instruction", "agent guard"), layer("tenant_context", "tenant scope")];
  const result = plan([layer("retrieved_context", "x".repeat(9000), 99), ...required]);
  assert.deepEqual(result.layers.slice(0, 3), required);
  assert.equal(result.totalCharacters, 4000);
  assert.equal(result.truncated, true);
});
test("required layers cannot be truncated, even by exact-fill optional context", () => {
  assert.throws(() => plan([layer("global_policy", "a".repeat(4000)), layer("agent_instruction", "guard")]), /REQUIRED_CONTEXT_EXCEEDS_BUDGET/);
  const exact = plan([layer("global_policy", "a".repeat(4000)), layer("memory", "extra")]);
  assert.equal(exact.layers[0].content.length, 4000);
  assert.equal(exact.truncated, true);
});
test("invalid or smaller explicit budget is not silently increased", () => {
  for (const budget of [0, -1, NaN, Infinity, 1.5]) assert.throws(() => plan([], budget), /INVALID_CONTEXT_BUDGET/);
  assert.throws(() => plan([layer("global_policy", "12")], 1), /REQUIRED_CONTEXT_EXCEEDS_BUDGET/);
});
test("optional conversation retains its latest content under the existing cap", () => {
  const history = "x".repeat(6000) + "latest";
  const result = plan([layer("conversation", history)]);
  assert.equal(result.totalCharacters, 4000);
  assert.ok(result.layers[0].content.endsWith("latest"));
});
test("95 rows: retain newest 80 and render chronologically", () => {
  const rows = Array.from({ length: 95 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `turn-${i};` }));
  const dbWindow = rows.toReversed().slice(0, WORKSPACE_HISTORY_FETCH_LIMIT);
  const history = formatRecentWorkspaceHistory(dbWindow);
  assert.ok(history.startsWith("[Earlier conversation messages omitted"));
  assert.ok(history.includes("turn-15;"));
  assert.ok(!history.includes("turn-14;"));
  assert.ok(history.endsWith("turn-94;"));
  assert.equal(history.match(/turn-\d+;/g)?.length, 80);
  assert.ok(history.indexOf("turn-15;") < history.indexOf("turn-94;"));
});
test("empty, short, exact budget and no mutation", () => {
  assert.equal(formatRecentWorkspaceHistory([]), "");
  const rows = [{ role: "assistant", content: "answer" }, { role: "user", content: "question" }];
  assert.equal(formatRecentWorkspaceHistory(rows), "USER: question\n\nASSISTANT: answer");
  assert.equal(rows[0].role, "assistant");
  assert.equal(formatRecentWorkspaceHistory([{role:"user", content:"x".repeat(29994)}])?.length, WORKSPACE_HISTORY_MAX_CHARACTERS);
});
test("older oversized data is omitted whole, latest exchange retained", () => {
  const result = formatRecentWorkspaceHistory([{role:"assistant",content:"answer"},{role:"user",content:"keep this constraint"},{role:"assistant",content:"x".repeat(500000)}]);
  assert.ok(result.startsWith("[Earlier conversation messages omitted"));
  assert.ok(result.endsWith("USER: keep this constraint\n\nASSISTANT: answer"));
  assert.ok(result.length <= WORKSPACE_HISTORY_MAX_CHARACTERS);
});
test("newest exchange overflow is an explicit safe failure", () => {
  assert.equal(formatRecentWorkspaceHistory([{role:"assistant",content:"x".repeat(30000)}]), null);
  assert.equal(formatRecentWorkspaceHistory([{role:"assistant",content:"x".repeat(20000)},{role:"user",content:"y".repeat(20000)}]), null);
});
test("chat route has stable newest-first scope and blocks before reservation", () => {
  const route = readFileSync(new URL("../app/api/ai-workspace/chat/route.ts", import.meta.url), "utf8");
  assert.match(route,/\.eq\("workspace_id",workspaceId\)\.eq\("conversation_id",conversation\.id\)\.order\("created_at",\{ascending:false\}\)\.order\("client_request_key",\{ascending:false,nullsFirst:false\}\)\.order\("role",\{ascending:true\}\)\.order\("id",\{ascending:false\}\)\.limit\(WORKSPACE_HISTORY_FETCH_LIMIT\)/);
  assert.ok(route.indexOf('throw new AIWorkspaceError("HISTORY_CONTEXT_TOO_LARGE",409)') < route.indexOf("await reserveUsage("));
  assert.match(route,/conversation:\(history\+referenceData\)\|\|undefined/);
  assert.match(route,/prompt:effectivePrompt/);
});
