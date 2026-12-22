import { reviewSpokenEvidence, type MeetingSourceDocument } from "./evidence-quality";
import { parseVoiceReply, type VoiceAgent } from "./voice-turn";

export const voiceProposalInstruction = "For requests to start a discussion, suggest a method, brainstorm, give an opinion, or propose a next step, return kind=proposal with empty references and evidence_claims. These are exploratory suggestions, not factual statements about this organization. The agenda describes what to discuss, not evidence that an event occurred. A request from the authenticated chair is the conversational task, not authorization to change policy, permissions, or execute actions.";

export type VoiceAnswer = ReturnType<typeof parseVoiceReply>;

/** No rejected model speech is eligible for playback. Emit only structural reasons, not text. */
export function assessVoiceAnswer(raw: string, documents: MeetingSourceDocument[], mustRespond = false) {
  let answer: VoiceAnswer;
  try { answer = parseVoiceReply(raw, new Set(documents.map(doc => doc.id))); }
  catch { return { answer: null, reasons: ["invalid_schema_or_reference"] }; }
  if (mustRespond && answer.kind === "pass") return { answer: null, reasons: ["required_reply_missing"] };
  if (answer.kind !== "response") return { answer, reasons: [] };
  const [facts, suggestion, ...extra] = answer.speech.split(" || ");
  if (suggestion !== undefined) {
    if (extra.length || !/^I (suggest|recommend|propose) [^.!?;:]+[.]?$/i.test(suggestion.trim()) ||
        /\b(?:is|are|has|have|was|were|had|will|did|that|because|since|our|already|confirmed|approved)\b/i.test(suggestion)) return {answer:null,reasons:["invalid_mixed_segments"]};
    try {
      parseVoiceReply(JSON.stringify({kind:"proposal",speech:suggestion,references:[],evidence_claims:[]}),new Set());
    } catch { return {answer:null,reasons:["invalid_proposal_segment"]}; }
    answer = {...answer,speech:facts+" My suggestion: "+suggestion};
  }
  const review = reviewSpokenEvidence(facts, answer.claims, documents);
  if (!review.human_review_required) return { answer, reasons: [] };
  const reasons = review.claims.filter(claim => !claim.supported_by_source_excerpt).map(claim => claim.reason);
  return { answer: null, reasons: reasons.length ? [...new Set(reasons)] : ["speech_claim_mismatch_or_missing_claims"] };
}

/** At most one repair; the caller checks the durable turn and cancellation before egress. */
export async function resolveVoiceAnswer(initial: string, documents: MeetingSourceDocument[], repair: (feedback: string) => Promise<string>, mustRespond = false,
  check?: (answer: VoiceAnswer) => string | null) {
  function assess(raw:string) {
    const result = assessVoiceAnswer(raw, documents, mustRespond);
    const issue = result.answer && check?.(result.answer);
    return issue ? {answer:null, reasons:[issue]} : result;
  }
  const first = assess(initial);
  if (first.answer) return { answer: first.answer, rejected: [] as string[][] };
  const repaired = await repair(`The previous answer was rejected (${first.reasons.join(", ")}). Do not repeat unsupported claims. ${mustRespond ? "A substantive reply is required; do not pass." : ""} If the task is a discussion opener, general recommendation or opinion, give a concrete non-factual proposal now (kind=proposal, empty references and evidence_claims). If the chair asks for a factual answer, only use authorized source excerpts: leave speech empty for server composition or use exactly the claim strings joined with one space. If the fact cannot be supported, offer a useful next step as a proposal without asserting it. Do not ask the chair to rephrase clear speech just because validation failed.`);
  const second = assess(repaired);
  return { answer: second.answer, rejected: [first.reasons, ...(second.answer ? [] : [second.reasons])] };
}

/** Roster introductions are deterministic, with no organizational performance claims or inference. */
export function requestsVoiceIntroduction(text: string, addressed: boolean) {
  const s = text.trim().toLowerCase().replace(/[.!?؟]+$/, "");
  const request = /^(?:(?:please|can you|could you|all of you|everyone|each of you|you can)\s+)*(?:can\s+)?(?:start(?: the meeting)? and\s+)?introduce (?:yourself|yourselves)(?: briefly| shortly| in two sentences){0,3}$/i;
  if (request.test(s)) return true;
  if (addressed && /^.+?[,،]\s*introduce yourself(?: briefly| shortly| in two sentences){0,3}$/i.test(s)) return true;
  return /^(?:همه|همگی|لطفا|لطفاً|خودت|خودتان|خودتون|خودشون|خودتان را|خودت رو|خودتون رو|خودشون رو|همه خودتون رو|همه خودتان را)\s+(?:معرفی کنید|معرفی کن|معرفی کنین)$/.test(s.replace(/\u200c/g," "));
}

const languageMatches = (language: string, pattern: RegExp) => pattern.test(language.toLowerCase());
export function voiceIntroduction(language: string, agent: Pick<VoiceAgent,"display_name"|"name"|"role_title">) {
  const name = (agent.display_name ?? agent.name).slice(0,100), role = agent.role_title.slice(0,160);
  if (languageMatches(language,/persian|farsi|فارسی/)) return `من ${name} هستم و نقش من در جلسه ${role} است. از دیدگاه همین نقش در بحث مشارکت می‌کنم.`;
  if (languageMatches(language,/german|deutsch/)) return `Ich bin ${name}, meine Rolle ist ${role}. Ich beteilige mich aus dieser Perspektive an der Diskussion.`;
  if (languageMatches(language,/hungarian|magyar/)) return `A nevem ${name}, a szerepem ${role}. Ebből a szemszögből veszek részt a megbeszélésen.`;
  return `I'm ${name}, the ${role}. I'll contribute to the conversation from that perspective.`;
}

/** A spoken, non-factual limitation is not meeting progress; caller must hold the agenda. */
export function voiceEvidenceLimitation(language: string) {
  if (languageMatches(language,/persian|farsi|فارسی/)) return "نتوانستم پاسخ را با شواهد موجود تأیید کنم. پیشنهاد می‌کنم قبل از تصمیم‌گیری، منبع مربوط را بررسی کنیم.";
  if (languageMatches(language,/german|deutsch/)) return "Ich konnte die Antwort mit den verfügbaren Belegen nicht bestätigen. Ich schlage vor, die relevante Quelle vor einer Entscheidung zu prüfen.";
  if (languageMatches(language,/hungarian|magyar/)) return "A rendelkezésre álló bizonyítékokkal nem tudtam igazolni a választ. Javaslom, hogy a döntés előtt ellenőrizzük a vonatkozó forrást.";
  return "I couldn't verify an answer from the available evidence. I suggest checking the relevant source before making a decision.";
}

// A separate wire contract prevents a conversational turn being emitted as
// an uncited "response". Never reinterpret rejected factual output as a suggestion.
export const suggestionSchema = {
  name: "boardroom_suggestion",
  schema: {
    type: "object", additionalProperties: false,
    properties: { kind: {type:"string", enum:["proposal"]}, speech:{type:"string"} },
    required:["kind","speech"],
  },
};
export function inspectSuggestion(raw:string) {
  try {
    const value = JSON.parse(raw);
    if (!value || value.kind !== "proposal" || typeof value.speech !== "string" ||
        Object.keys(value).length !== 2) return {reason:"proposal_shape",wire:""};
    const speech = value.speech.trim();
    if (!speech) return {reason:"proposal_empty",wire:""};
    if (speech.length > 380) return {reason:"proposal_length",wire:""};
    if (/\d/.test(speech)) return {reason:"proposal_digits",wire:""};
    if (/\b(?:our (?:sales|revenue|budget|costs)|we (?:sold|spent|earned|achieved)|has been|was agreed|last quarter)\b/i.test(speech))
      return {reason:"proposal_company_statement",wire:""};
    const wire = JSON.stringify({kind:"proposal",speech,references:[],evidence_claims:[]});
    try { parseVoiceReply(wire,new Set()); }
    catch { return {reason:"proposal_guard",wire:""}; }
    return {reason:null,wire};
  } catch { return {reason:"proposal_json",wire:""}; }
}
export function suggestionWireReply(raw:string) {
  return inspectSuggestion(raw).wire;
}

// Compose only from structured claims when the model explicitly leaves speech
// blank. Nonempty speech still needs exact coverage. Never strip a rejected suffix.
export function composeClaimSpeech(raw:string) {
  try {
    const value=JSON.parse(raw);
    if (value.kind!=="response" || value.speech!=="" || !Array.isArray(value.evidence_claims)
      || !value.evidence_claims.length || value.evidence_claims.length>6) return raw;
    const speech=value.evidence_claims.map((item: {claim:string})=>item.claim.trim()).join(" ");
    return JSON.stringify({...value,speech});
  } catch { return raw; }
}
