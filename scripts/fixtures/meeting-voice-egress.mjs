import { appendFileSync } from "node:fs";
// Staging smoke enables this observer only. Do not print prompts or credentials.
const originalFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.protocol === "https:" && !["viqjdgohtxqkrdgwtull.supabase.co", "api.openai.com", "fonts.googleapis.com", "fonts.gstatic.com"].includes(url.hostname)) {
    throw new Error("Staging voice test blocked unexpected HTTPS egress.");
  }
  if (url.hostname === "api.openai.com" && typeof init?.body === "string"
    && /SIBLING_ROLLOUT_CANARY|FOREIGN_ROLLOUT_CANARY|DISCOVERY_PRIVATE_CANARY|DISCOVERY_MISLEADING_CANARY|DISCOVERY_PROPOSAL_CANARY/.test(init.body)) {
    throw new Error("Staging voice test blocked unauthorized model input.");
  }
  if (url.hostname === "api.openai.com" && url.pathname === "/v1/responses"
    && typeof init?.body === "string" && init.body.includes("ALLOWED_ROLLOUT_CANARY")) {
    appendFileSync(process.env.VOICE_STAGING_EVIDENCE_FILE, "permitted scoped source observed\n");
  }
  if (url.hostname === "api.openai.com" && url.pathname === "/v1/responses"
    && typeof init?.body === "string" && init.body.includes("DISCOVERY_DEPENDENCY_CANARY")) {
    appendFileSync(process.env.VOICE_STAGING_EVIDENCE_FILE, "permitted cross-department finding observed\n");
  }
  return originalFetch(input, init);
};
