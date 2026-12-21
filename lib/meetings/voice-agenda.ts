// Stage-owned agenda helpers; role selection is deterministic and bounded.
type AgendaAgent = { id: string; session_role: string; role_title: string; purpose?: string | null };
export function currentVoiceAgenda(raw: unknown, fallback: string): string[] {
  return Array.isArray(raw) && raw.length ? raw.map((item,index) => typeof item === "string" && item.trim() ? item.trim() : `Agenda item ${index+1}`) : [fallback || "Meeting objective"];
}
export function selectAutonomousAgent<T extends AgendaAgent>(agents: readonly T[], used: readonly string[], agenda: string, previous: string): T | undefined {
  const relevant = new Set((agenda+" "+previous).toLocaleLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []);
  const remaining = agents.filter(a=>!used.includes(a.id));
  const specialist = remaining.filter(a=>!["synthesizer","facilitator"].includes(a.session_role));
  const score = (a:T) => ((a.role_title+" "+(a.purpose ?? "")).toLocaleLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter(word=>relevant.has(word)).length;
  return (specialist.length ? specialist : remaining).sort((a,b)=>score(b)-score(a))[0];
}
export function spokenTurnInstructions(automatic: boolean, addressed: boolean): string {
  return automatic ? "Speak as a colleague in a live conversation. React to the prior speaker by name only when useful, add a distinct tradeoff or concrete proposal, and then yield naturally. Do not recite a report or ask the chair to manage every handoff." : addressed ? "Answer the chair directly in natural conversational language, with a specific recommendation or focused question." : "Respond in a natural conversation with the chair and colleagues; build on, challenge or extend their point rather than repeating it.";
}
// Use stronger sustained-speech detection during speaker playback to reduce echo-triggered barge-ins.
export const voiceSpeechThreshold = (playing:boolean) => playing ? { level:0.035, frames:5 } : { level:0.012, frames:3 };
