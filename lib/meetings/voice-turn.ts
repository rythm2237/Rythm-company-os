export type VoiceAgent = {
  id: string;
  agent_code: string;
  name: string;
  display_name: string | null;
  role_title: string;
  purpose: string | null;
  work_style: string | null;
  session_role: string;
};

export const voiceNames = ["alloy", "nova", "onyx"] as const;

export function addressedAgent(text: string, agents: VoiceAgent[]) {
  const opening = text.trim().slice(0, 100);
  return agents.find((agent) => [agent.agent_code, agent.display_name, agent.name].some((name) =>
    name && new RegExp(`^(?:(?:hey|hi|hello|question for)\\s+)?${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:[\\s,:?!،]|$)`, "iu").test(opening),
  ));
}

const words = (value: string) => value.toLocaleLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];
const ignoredWords = new Set(["the", "and", "for", "that", "this", "with", "what", "about", "can", "could", "would", "from", "our", "how", "was", "are", "does", "who", "when", "est", "der", "die", "das"]);

export function evidenceQuery(chair: string, agenda: string) {
  return [...new Set(words(chair + " " + agenda).filter((word) => !ignoredWords.has(word)))].slice(0, 14).join(" OR ");
}

export function nextVoiceAgent(agents: VoiceAgent[], used: string[], target: string | null, chair: string, agenda: string, prior: string) {
  const terms = new Set(words(chair + " " + prior).filter((word) => !ignoredWords.has(word)));
  const agendaTerms = new Set(words(agenda));
  return agents.filter((agent) => !used.includes(agent.id) && (!target || target === agent.id))
    .map((agent) => ({
      agent,
      score: [...new Set(words(agent.role_title + " " + (agent.purpose ?? "")))]
        .reduce((sum, word) => sum + (terms.has(word) ? 3 : agendaTerms.has(word) ? 1 : 0), 0)
        + (["synthesizer", "facilitator"].includes(agent.session_role) && used.length === 0 ? 4 : 0),
    })).sort((a, b) => b.score - a.score)[0]?.agent;
}

type EvidenceClaim = { claim: string; source_document_id: string; source_excerpt: string };
type VoiceReply = { kind: "pass" | "clarify" | "response"; speech: string; references: string[]; claims: EvidenceClaim[] };

export function parseVoiceReply(value: string, allowed: Set<string>): VoiceReply {
  const parsed = JSON.parse(value.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, ""));
  if (parsed.kind === "pass") return { kind: "pass", speech: "", references: [], claims: [] };
  if (!["response", "clarify"].includes(parsed.kind) || typeof parsed.speech !== "string"
    || !parsed.speech.trim() || parsed.speech.length > 700 || !Array.isArray(parsed.references)
    || parsed.references.length > 6 || parsed.references.some((id: unknown) => typeof id !== "string" || !allowed.has(id))
    || (parsed.kind === "response" && !parsed.references.length)) {
    throw new Error("Invalid voice response or evidence references.");
  }
  const claims: EvidenceClaim[] = parsed.evidence_claims ?? [];
  if (!Array.isArray(claims) || claims.length > 6 || claims.some((claim) => !claim || typeof claim.claim !== "string"
    || typeof claim.source_excerpt !== "string" || !parsed.references.includes(claim.source_document_id))) {
    throw new Error("Invalid voice evidence claim.");
  }
  return { kind: parsed.kind, speech: parsed.speech.trim(), references: [...new Set<string>(parsed.references)], claims };
}
