export const uncertainSpeechMarker = "[Transcription confidence is low. Ask the chair to confirm.]";

export function requiresVoiceClarification(transcript: string) {
  if (transcript.includes(uncertainSpeechMarker)) return true;
  return /\b(?:date|rollout|schedule)\b/i.test(transcript)
    && /\bunspecified\b|\b(?:have not|haven't) (?:given|specified|provided)\b|\bthe other (?:date|day)\b/i.test(transcript);
}

export function clarifyVoiceSpeech(language: string, transcript: string) {
  const lower = language.toLowerCase();
  if (/persian|farsi|فارسی/.test(lower)) return "بخشی از جمله واضح نبود. می‌توانید جزئیاتی را که باید بررسی کنم دوباره بگویید؟";
  if (/german|deutsch/.test(lower)) return "Ein Teil war akustisch nicht klar. Können Sie bitte das Detail wiederholen, das ich prüfen soll?";
  if (/hungarian|magyar/.test(lower)) return "A mondat egy része nem volt érthető. Megismételné, melyik részletet ellenőrizzem?";
  if (/\b(date|rollout|schedule)\b/i.test(transcript)) return "Which date or rollout detail should I confirm?";
  return "Part of that was unclear. Could you repeat the specific detail you want me to check?";
}

export type VoiceAgent = {
  id: string;
  agent_code: string;
  name: string;
  display_name: string | null;
  role_title: string;
  purpose: string | null;
  work_style: string | null;
  session_role: string;
  meeting_voice?: string | null;
};

export const meetingVoices = [
  { id: "nova", label: "Nova · feminine" },
  { id: "shimmer", label: "Shimmer · feminine" },
  { id: "onyx", label: "Onyx · masculine" },
  { id: "echo", label: "Echo · masculine" },
  { id: "alloy", label: "Alloy · neutral" },
] as const;

const configuredVoices = new Map<string, string>([["mira", "nova"], ["sasha", "shimmer"], ["robin", "alloy"]]);

export function voiceForAgent(agent: Pick<VoiceAgent, "name" | "display_name" | "meeting_voice">) {
  const match = meetingVoices.find(({ id }) => id === agent.meeting_voice);
  if (match) return match.id;
  const name = (agent.display_name ?? agent.name).trim().toLowerCase();
  return configuredVoices.get(name) ?? "alloy";
}

const spokenNameAliases = new Map<string, string>([["mira", "میرا"], ["sasha", "ساشا"], ["robin", "رابین"]]);

export function addressedAgent(text: string, agents: VoiceAgent[]) {
  const opening = text.trim().slice(0, 100);
  return agents.find((agent) => {
    const names = [agent.agent_code, agent.display_name, agent.name, spokenNameAliases.get((agent.display_name ?? agent.name).trim().toLowerCase())];
    return names.some((name) => {
      if (!name) return false;
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`^(?:(?:hey|hi|hello|question for|سلام|هی|سؤال از|سوال از|از)[\\s،,]+)?${escaped}(?:[\\s,:?!،؟]|$)`, "iu").test(opening);
    });
  });
}

const words = (value: string) => value.toLocaleLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];
const ignoredWords = new Set(["the", "and", "for", "that", "this", "with", "what", "about", "can", "could", "would", "from", "our", "how", "was", "are", "does", "who", "when", "est", "der", "die", "das"]);

export function evidenceQuery(chair: string, agenda: string) {
  return [...new Set(words(chair + " " + agenda).filter((word) => !ignoredWords.has(word)))].slice(0, 14).join(" OR ");
}

export function nextVoiceAgent(agents: VoiceAgent[], used: string[], target: string | null, chair: string, agenda: string, prior: string) {
  const directTerms = new Set(words(chair).filter((word) => !ignoredWords.has(word)));
  const contextTerms = new Set(words(agenda + " " + prior).filter((word) => !ignoredWords.has(word)));
  return agents.filter((agent) => !used.includes(agent.id) && (!target || target === agent.id))
    .map((agent) => {
      const roleTerms = new Set(words(agent.role_title));
      const purposeTerms = new Set(words(agent.purpose ?? ""));
      const score = [...roleTerms].reduce((sum, word) => sum + (directTerms.has(word) ? 5 : 0), 0)
        + [...purposeTerms].reduce((sum, word) => sum + (directTerms.has(word) ? 2 : 0), 0)
        + [...roleTerms].reduce((sum, word) => sum + (contextTerms.has(word) ? 1 : 0), 0) * 0.1;
      return { agent, score };
    }).sort((a, b) => b.score - a.score)[0]?.agent;
}

type EvidenceClaim = { claim: string; source_document_id: string; source_excerpt: string };
type VoiceReply = { kind: "pass" | "clarify" | "response"; speech: string; references: string[]; claims: EvidenceClaim[] };

export function voiceReplySchema(allowed: string[]) {
  const reference = { type: "string", enum: allowed };
  return {
    name: "boardroom_voice_turn",
    schema: {
      type: "object", additionalProperties: false,
      properties: {
        kind: { type: "string", enum: ["response", "clarify", "pass"] },
        speech: { type: "string" },
        references: { type: "array", items: reference },
        evidence_claims: {
          type: "array",
          items: {
            type: "object", additionalProperties: false,
            properties: { claim: { type: "string" }, source_document_id: reference, source_excerpt: { type: "string" } },
            required: ["claim", "source_document_id", "source_excerpt"],
          },
        },
      },
      required: ["kind", "speech", "references", "evidence_claims"],
    },
  };
}

export function parseVoiceReply(value: string, allowed: Set<string>): VoiceReply {
  const parsed = JSON.parse(value.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, ""));
  if (parsed.kind === "pass") return { kind: "pass", speech: "", references: [], claims: [] };
  if (!["response", "clarify"].includes(parsed.kind) || typeof parsed.speech !== "string"
    || !parsed.speech.trim() || parsed.speech.length > 700 || !Array.isArray(parsed.references)
    || parsed.references.length > 6 || parsed.references.some((id: unknown) => typeof id !== "string" || !allowed.has(id))) {
    throw new Error("Invalid voice response or evidence references.");
  }
  const claims: EvidenceClaim[] = parsed.evidence_claims ?? [];
  if (!Array.isArray(claims) || claims.length > 6 || claims.some((claim) => !claim || typeof claim.claim !== "string"
    || typeof claim.source_excerpt !== "string" || !allowed.has(claim.source_document_id))) {
    throw new Error("Invalid voice evidence claim.");
  }
  const references = [...new Set<string>([...parsed.references, ...claims.map((claim) => claim.source_document_id)])];
  if (parsed.kind === "response" && !references.length) throw new Error("The voice response did not cite evidence.");
  return { kind: parsed.kind, speech: parsed.speech.trim(), references, claims };
}
