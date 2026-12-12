// Staging smoke enables this observer only. Do not print prompts or credentials.
const originalFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.protocol === "https:" && !["viqjdgohtxqkrdgwtull.supabase.co", "api.openai.com", "fonts.googleapis.com", "fonts.gstatic.com"].includes(url.hostname)) {
    throw new Error("Staging voice test blocked unexpected HTTPS egress.");
  }
  if (url.hostname === "api.openai.com" && typeof init?.body === "string"
    && /SIBLING_ROLLOUT_CANARY|FOREIGN_ROLLOUT_CANARY/.test(init.body)) {
    throw new Error("Staging voice test blocked unauthorized model input.");
  }
  return originalFetch(input, init);
};
