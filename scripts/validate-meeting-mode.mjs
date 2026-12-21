import assert from "node:assert/strict";
import { allowsTextDeliberation, canRunTextDeliberation } from "../lib/meetings/meeting-mode-policy.ts";
for (const mode of ["voice", "", undefined, null, "unknown"]) {
  assert.equal(allowsTextDeliberation(mode), false);
  for (const active of [true, false]) for (const state of ["running", "draft", "completed"]) for (const status of ["ready", "running", "completed"]) assert.equal(canRunTextDeliberation(mode, state, status, active), false);
}
assert.equal(allowsTextDeliberation("text"), true);
for (const status of ["ready", "running"]) assert.equal(canRunTextDeliberation("text", "running", status, false), true);
assert.equal(canRunTextDeliberation("text", "running", "ready", true), false);
assert.equal(canRunTextDeliberation("text", "running", "completed", false), false);
assert.equal(canRunTextDeliberation("text", "draft", "ready", false), false);
console.log("Meeting mode isolation: PASS");
