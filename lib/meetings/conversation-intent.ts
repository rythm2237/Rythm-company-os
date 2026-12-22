import type { VoiceAgent } from './voice-turn';

// A deterministic control-plane parser. Model-generated text NEVER enters this parser.
export type ChairCommand = 'advance' | 'revisit' | 'resume' | 'pause' | 'next_slide' | 'previous_slide' | 'slow' | 'brief' | 'end_discussion';
export type ConversationIntent = { kind: 'direct_question' | 'general_question' | 'follow_up' | 'clarification' | 'correction' | 'agreement' | 'disagreement' | 'proposal' | 'summary' | 'team_discussion' | 'command' | 'ambiguous'; recipientId: string | null; question: string; command: ChairCommand | null; uncertainty: 'none' | 'recipient' | 'speech'; knowledgeScope: 'meeting' | 'professional_or_project'; };
const norm = (s:string) => s.normalize('NFKC').toLowerCase().replace(/[’‘]/g,"'").replace(/\u200c/g,' ').trim();
const esc = (s:string) => s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const aliases: Record<string,string[]> = { elias:['الیاس','ایلیاس'], noah:['نوآ','نوح','نوا'], mira:['میرا'], sasha:['ساشا'], robin:['رابین'] };
function names(a:VoiceAgent) { return [...new Set([a.name,a.display_name,a.agent_code,...(aliases[norm(a.display_name??a.name)]??[])].filter((v):v is string=>Boolean(v)).map(norm))]; }
export function resolveParticipant(text:string,agents:readonly VoiceAgent[]): {agent?:VoiceAgent; ambiguous:boolean} {
  const s=norm(text);
  const matched=agents.filter(a=>names(a).some(n=>{
    const e=esc(n);
    if(new RegExp(`^(?:and|و)\\s+${e}[?.!؟]*$`,'u').test(s)) return true;
    if(new RegExp(`^(?:and )?(?:how|what) about ${e}(?:[?,.! ]+(?:what's your opinion|your thoughts|what do you think))?[.!?]*$`,'u').test(s)) return true;
    // Vocative first or mid-sentence, direct request, and possessive opinion. A bare mention is not an address.
    if(new RegExp(`^${e}\\s+(?:was|is|has|had|said|mentioned|thinks|believes)\\b`,'u').test(s)) return false;
    return new RegExp(`(?:^|[،,]\\s*|(?:hey|hi|hello|tell me|ask|سوال از|سؤال از|سلام|نظر)\\s+)${e}(?=$|[\\s،,:.!?؟])`,'u').test(s)
      || new RegExp(`(?:hear|ask|from|what does|what would|opinion of|نظر)\\s+(?:our\\s+)?${e}(?:'s)?(?=$|[\\s،,:.!?؟])`,'u').test(s)
      || new RegExp(`(?:^|[\\s،,])${e}(?:'s|’s)\\s+(?:opinion|view|thoughts?)`,'u').test(s);
  }));
  if(matched.length) return {agent:matched.length===1?matched[0]:undefined,ambiguous:matched.length>1};
  const roleMatches=agents.filter(a=>{
    const role=norm(a.role_title);
    if(!role) return false;
    if(new RegExp(`(?:what does|what would|hear from|ask|someone from|our|نظر)\\s+(?:the\\s+|our\\s+)?${esc(role)}(?=$|[^\\p{L}\\p{N}])`,'u').test(s)) return true;
    return /(?:someone from|anyone from|someone in)\s+/.test(s) && role.split(/\s+/).some(w=>w.length>3&&!['lead','manager','director','specialist','agent'].includes(w)&&new RegExp(`(?:someone from|anyone from|someone in)\\s+${esc(w)}\\b`,'u').test(s));
  });
  return {agent:roleMatches.length===1?roleMatches[0]:undefined,ambiguous:roleMatches.length>1};
}
const controlPatterns: [ChairCommand,RegExp][] = [
 ['next_slide', /^(?:(?:ok(?:ay)?|please|let's|can we)[, ]+)*(?:move on to (?:the )?)?next slide(?:,? please)?[.!?]*$|^(?:لطفاً? )?برو به اسلاید بعدی[.!؟]*$/u],
 ['resume', /^(?:(?:ok(?:ay)?|please)[, ]+)*go on(?:,? please)?[.!?]*$/u],
 ['next_slide', /^(?:(?:and|okay|please|we can|let's|can we)\s+)*(?:go to|move to|show|advance to)\s+(?:the\s+)?next slide(?:\s+to continue)?[.!?\s]*$|^(?:اسلاید بعدی|برو اسلاید بعدی)[.!؟\s]*$/u],
 ['previous_slide', /^(?:please\s+)?(?:go (?:back )?to|show)\s+(?:the\s+)?previous slide[.!?\s]*$/u],
 ['advance', /^(?:(?:and|okay|please|we can|let's|can we)\s+)*(?:move on|go to (?:the )?next (?:agenda item|topic)|advance (?:the )?agenda|skip (?:this )?(?:item|topic)|we have discussed this enough)[.!?\s]*$|^(?:بریم (?:موضوع|بخش) بعدی|برو موضوع بعدی)[.!؟\s]*$/u],
 ['revisit', /^(?:(?:please|let's|can we)\s+)*(?:return to|go back to|revisit)\s+(?:the\s+)?previous (?:topic|agenda item)[.!?\s]*$|^برگرد (?:به )?موضوع قبلی[.!؟\s]*$/u],
 ['resume', /^(?:(?:and|okay|please|let's|we can|can we)\s+)*(?:continue|resume)(?:\s+(?:the\s+)?(?:meeting|discussion|agenda))?[.!?\s]*$|^(?:ادامه بده|جلسه رو ادامه بده|ادامه بدیم)[.!؟\s]*$/u],
 ['pause', /^(?:(?:please|let's|can we)\s+)*(?:pause|hold)(?:\s+(?:the\s+)?(?:meeting|discussion))?[.!?\s]*$|^(?:جلسه رو متوقف کن|مکث کن)[.!؟\s]*$/u],
 ['end_discussion', /^(?:(?:please|let's)\s+)*(?:end|stop|close)\s+(?:the\s+)?(?:discussion|meeting)[.!?\s]*$|^جلسه رو تموم کن[.!؟\s]*$/u],
 ['slow', /^(?:(?:could you|can you|please)\s+)*speak (?:more )?slowly(?:[.!?\s]*$|\s+and\s+)/u],
 ['brief', /^(?:(?:could you|can you|please)\s+)*(?:speak briefly|be brief|keep it short)[.!?\s]*$/u],
];
export function interpretChairUtterance(text:string,agents:readonly VoiceAgent[],uncertain=false):ConversationIntent {
  const question=text.trim().slice(0,4000), s=norm(question);
  const resolution=resolveParticipant(question,agents);
  const command=!uncertain&&!resolution.agent&&!resolution.ambiguous ? controlPatterns.find(([,p])=>p.test(s))?.[0]??null:null;
  let kind:ConversationIntent['kind']='general_question';
  if (resolution.ambiguous || (uncertain && s.split(/\s+/).length<4)) kind='ambiguous';
  else if(command) kind='command';
  else if(/\b(?:summary|summarize|recap)\b|خلاصه/u.test(s)) kind='summary';
  else if(/\b(?:whole team|everyone|all of you|you guys|you all)\b|همه تیم/u.test(s)) kind='team_discussion';
  else if(/\b(?:i disagree|don't agree|disagree with)\b|مخالفم/u.test(s)) kind='disagreement';
  else if(/\b(?:i meant|actually|correction|that's not)\b|منظورم/u.test(s)) kind='correction';
  else if(/\b(?:i agree|that's right)\b|موافقم/u.test(s)) kind='agreement';
  else if(/\b(?:what do you mean|explain that|clarify|what did you mean)\b|منظورت/u.test(s)) kind='clarification';
  else if(/\b(?:those|that|this|previous|earlier|more detail)\b|\b(?:it|them)\b/u.test(s)) kind='follow_up';
  else if(/\b(?:i suggest|i propose|we should|my suggestion)\b/u.test(s)) kind='proposal';
  else if(resolution.agent) kind='direct_question';
  return {kind,recipientId:resolution.agent?.id??null,question,command,uncertainty:resolution.ambiguous?'recipient':uncertain?'speech':'none',knowledgeScope:kind==='summary'||kind==='follow_up'||kind==='clarification'?'meeting':'professional_or_project'};
}
export function silenceForUtterance(partial:string,elapsedMs:number) {
  const unfinished=/(?:\b(?:and|or|the|to|because|uh|um|this|that|we can)|\.\.\.|\b(?:و|که|این))\s*$/iu.test(partial.trim());
  return unfinished ? 1700 : elapsedMs<1500 ? 1400 : 1050;
}
export function uncertainTranscription(text:string,failed:boolean,logprobs:unknown):boolean {
  if(failed||!text.trim()) return true;
  if(!Array.isArray(logprobs)) return false;
  const values=logprobs.flatMap(x=>typeof x?.logprob==='number'&&Number.isFinite(x.logprob)?[x.logprob]:[]);
  return values.length>0&&(values.filter(x=>x< -1.5).length/values.length>=0.45 || values.reduce((a,b)=>a+b,0)/values.length< -1.5);
}
export function repeatedClarification(previous:string[],candidate:string) {
  const clean=(s:string)=>norm(s).replace(/[^\p{L}\p{N} ]/gu,'').replace(/\s+/g,' ');
  return previous.some(p=>clean(p.split('\n[Sources:')[0])===clean(candidate));
}

// Resolve only a short continuation of the adjacent chair turn in this agenda.
export function discussionContext(text:string, previous:string, agents:readonly VoiceAgent[], automatic=false) {
  const clean = norm(text).replace(/[.!?؟]+$/, "");
  const continuation = /^(?:what do you think|your thoughts|how about you|(?:do you(?: guys| all)? have )?any ideas?(?: about (?:it|this|that))?|نظرت چیه)$/.test(clean);
  const fragment = /^(?:(?:and|و)\s+|(?:what|how) about )/.test(clean) && resolveParticipant(text,agents).agent;
  const inherited = !automatic && !/\b(?:you guys|you all)\b/.test(clean) && continuation && /^(?:and|و)\s+/i.test(previous)
    ? resolveParticipant(previous,agents).agent?.id : undefined;
  const factual = (q:string) => /\b(?:how much|how many|actual|confirmed|did we|our revenue|our costs|approved|when did|already|currently|which (?:teams?|departments?) (?:are|is|was|were)|what (?:is|was) our)\b/.test(norm(q));
  const advice = /\b(?:ideas?|opinions?|suggest(?:ions?)?|recommend(?:ations?)?|should|would you|could we|brainstorm|proposal|think|ought to)\b|پیشنهاد|نظر/.test(clean);
  const related = Boolean(fragment || continuation);
  const mode = factual(clean) || (related && factual(previous)) ? "evidence"
    : automatic || related || advice ? "proposal"
    : /^(hi|hello|سلام)$/.test(clean) ? "greeting" : "discussion";
  return {mode, inherited, continuation:related, subject:related ? previous.slice(0,500) : ""};
}

export function usesProposalContract(mode:string,kind:ConversationIntent["kind"]) {
  return mode==="proposal" && !["summary","clarification","correction","command","ambiguous"].includes(kind);
}

// Compare only delivered proposals. Preserve disagreement and changed quantities.
export function repeatsProposal(previous: string[], speech: string) {
  const clean = (s: string) => norm(s.split("\n[Sources:")[0]).replace(/^(?:my suggestion|پیشنهاد من):\s*/, "");
  const candidate = clean(speech);
  const tokens = (s: string) => new Set((s
    .replace(/\breal[- ]time\b/g, "realtime")
    .replace(/\binclude\b/g, "involve")
    .replace(/\bassessment\b/g, "review")
    .match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter(word => word.length > 2 && !/^(?:the|for|and|with|our|that|this|let|should|could|would|suggest|recommend)$/.test(word)));
  const words = tokens(candidate);
  const contrast = /\p{N}|n't\b|\b(?:no|not|never|instead|avoid|except|without|rather|but|disagree|stop|against|before|after|reverse|replace)\b/u;
  return previous.some(raw => {
    const prior = clean(raw);
    if (prior === candidate) return true;
    if (/[^\x00-\x7F]/.test(candidate + prior) || contrast.test(candidate) || contrast.test(prior)) return false;
    const other = tokens(prior);
    // A changed sequence can change the assignment or dependency.
    const overlap = [...words].filter(word => other.has(word));
    const ordered = (items: string[]) => items.filter(word => word !== "realtime").join(" ");
    if (ordered(overlap) !== ordered([...other].filter(word => words.has(word)))) return false;
    const shared = overlap.length;
    return shared >= 6 && shared >= 0.65 * Math.min(words.size, other.size)
      && shared >= 0.55 * Math.max(words.size, other.size);
  });
}

// A script change is a review signal only, never evidence of another speaker.
export function dominantScript(text:string) {
  const latin=(text.match(/\p{Script=Latin}/gu)??[]).length;
  const arabic=(text.match(/\p{Script=Arabic}/gu)??[]).length;
  return latin>=6 && latin>arabic*2 ? 'latin' : arabic>=6 && arabic>latin*2 ? 'arabic' : undefined;
}
export function reviewBeforeSharing(text:string, previous:ReturnType<typeof dominantScript>) {
  const current=dominantScript(text);
  return Boolean(previous && current && current!==previous && text.trim().split(/\s+/).length>=8 && !/[?؟]/.test(text));
}
